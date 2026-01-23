#http://127.0.0.1:5000/
import os
import requests
from flask import Flask, render_template, request, jsonify
from flask_cors import CORS
try:
    from flask_compress import Compress
    COMPRESS_AVAILABLE = True
except ImportError:
    COMPRESS_AVAILABLE = False
from dotenv import load_dotenv
import google.generativeai as genai
import time
import json
import random
import math

load_dotenv()

app = Flask(__name__)
CORS(app)

# Performance Optimizations
if COMPRESS_AVAILABLE:
    Compress(app)  # Enable gzip compression
    
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 31536000  # 1 year cache for static files
app.config['JSON_SORT_KEYS'] = False  # Faster JSON serialization

# Persistent storage for V4 Social features
community_reports = []
odor_reports = []
air_guard_rules = []
citizen_obstacles = []

# Improved In-Memory Cache with TTL
data_cache = {}  # { "key": (timestamp, data) }

# Configuration
API_KEY = os.getenv("OPENWEATHERMAP_API_KEY", "YOUR_OPENWEATHERMAP_API_KEY")
GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY", "YOUR_GOOGLE_AI_STUDIO_API_KEY")

# Configure Gemini
if GOOGLE_API_KEY != "YOUR_GOOGLE_AI_STUDIO_API_KEY":
    genai.configure(api_key=GOOGLE_API_KEY)
    model = genai.GenerativeModel('gemini-flash-latest')
else:
    model = None

CACHE_DURATION_SEC = 600  # 10 minutes

# Deterministic random for consistent mock data
def get_seeded_random(lat, lon, feature_name):
    """Generate consistent random values based on location and current hour"""
    current_hour = time.localtime().tm_hour
    seed_value = int((lat * 1000 + lon * 1000 + current_hour) * 100) + hash(feature_name)
    random.seed(seed_value)
    return random

# Performance: Cache decorator with HTTP headers
def cache_response(ttl=300):
    """Decorator to cache API responses with HTTP cache headers"""
    def decorator(f):
        from functools import wraps
        @wraps(f)
        def wrapper(*args, **kwargs):
            # Build cache key from function name and args
            cache_key = f"{f.__name__}:{str(request.args)}"
            
            # Check cache
            if cache_key in data_cache:
                cached_time, cached_data = data_cache[cache_key]
                if time.time() - cached_time < ttl:
                    response = jsonify(cached_data)
                    response.headers['X-Cache'] = 'HIT'
                    response.headers['Cache-Control'] = f'public, max-age={ttl}'
                    return response
            
            # Execute function
            result = f(*args, **kwargs)
            
            # Cache the result
            if isinstance(result, tuple):
                data = result[0].get_json() if hasattr(result[0], 'get_json') else {}
            else:
                data = result.get_json() if hasattr(result, 'get_json') else {}
            
            data_cache[cache_key] = (time.time(), data)
            
            # Clean old cache entries (keep last 100)
            if len(data_cache) > 100:
                oldest_keys = sorted(data_cache.keys(), key=lambda k: data_cache[k][0])[:20]
                for key in oldest_keys:
                    del data_cache[key]
            
            if isinstance(result, tuple):
                result[0].headers['X-Cache'] = 'MISS'
                result[0].headers['Cache-Control'] = f'public, max-age={ttl}'
            else:
                result.headers['X-Cache'] = 'MISS'
                result.headers['Cache-Control'] = f'public, max-age={ttl}'
            
            return result
        return wrapper
    return decorator

def calculate_us_aqi(pm25, pm10):
    def calc(conc, breakpoints):
        for low_c, high_c, low_i, high_i in breakpoints:
            if low_c <= conc <= high_c:
                return ((high_i - low_i) / (high_c - low_c)) * (conc - low_c) + low_i
        return 500

    pm25_bp = [
        (0.0, 12.0, 0, 50), (12.1, 35.4, 51, 100), (35.5, 55.4, 101, 150),
        (55.5, 150.4, 151, 200), (150.5, 250.4, 201, 300), (250.5, 500.4, 301, 500)
    ]
    pm10_bp = [
        (0, 54, 0, 50), (55, 154, 51, 100), (155, 254, 101, 150),
        (255, 354, 151, 200), (355, 424, 201, 300), (425, 604, 301, 500)
    ]

    aqi_pm25 = calc(pm25, pm25_bp)
    aqi_pm10 = calc(pm10, pm10_bp)
    us_aqi = max(aqi_pm25, aqi_pm10)
    
    if us_aqi <= 50: return int(us_aqi), "Good", "#00E400"
    if us_aqi <= 100: return int(us_aqi), "Moderate", "#FFFF00"
    if us_aqi <= 150: return int(us_aqi), "Unhealthy for Sensitive", "#FF7E00"
    if us_aqi <= 200: return int(us_aqi), "Unhealthy", "#FF0000"
    if us_aqi <= 300: return int(us_aqi), "Very Unhealthy", "#8F3F97"
    return int(us_aqi), "Hazardous", "#7E0023"

# --- usage stats ---
usage_stats = {
    'ai': 0,
    'weather': 0,
    'geocoding': 0,
    'routing': 0,
    'total': 0,
    'start_time': time.time()
}

def track_usage(category):
    usage_stats[category] += 1
    usage_stats['total'] += 1

@app.route('/')
def home():
    return render_template('dashboard.html')

@app.route('/safepath')
def safepath_page():
    return render_template('safepath.html')

@app.route('/3dview')
def view_3d():
    lat = request.args.get('lat', '12.97')
    lon = request.args.get('lon', '77.59')
    name = request.args.get('name', 'Digital Twin')
    return render_template('3dview.html', 
                          lat=lat, 
                          lon=lon, 
                          location_name=name,
                          google_key=GOOGLE_API_KEY)

@app.route('/dashboard')
def dashboard_page():
    return render_template('dashboard.html', google_key=GOOGLE_API_KEY)

@app.route('/ultimate')
def ultimate_dashboard():
    return render_template('index.html')

@app.route('/api/search')
def search_location():
    track_usage('geocoding')
    query = request.args.get('q')
    if not query: return jsonify([])
    
    cache_key = f"search_{query}"
    if cache_key in data_cache:
        ts, data = data_cache[cache_key]
        if time.time() - ts < CACHE_DURATION_SEC:
            return jsonify(data)

    headers = {'User-Agent': 'ClimaFlow/1.0'}
    url = f"https://nominatim.openstreetmap.org/search?format=json&q={requests.utils.quote(query)}&limit=5"
    try:
        resp = requests.get(url, headers=headers)
        data = resp.json()
        data_cache[cache_key] = (time.time(), data)
        return jsonify(data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/reverse')
def reverse_geocode():
    track_usage('geocoding')
    lat = request.args.get('lat')
    lon = request.args.get('lon')
    if not lat or not lon: return jsonify({"error": "Missing coords"})

    cache_key = f"reverse_{lat}_{lon}"
    if cache_key in data_cache:
        ts, data = data_cache[cache_key]
        if time.time() - ts < CACHE_DURATION_SEC:
            return jsonify(data)

    headers = {'User-Agent': 'ClimaFlow/1.0'}
    url = f"https://nominatim.openstreetmap.org/reverse?format=json&lat={lat}&lon={lon}"
    try:
        resp = requests.get(url, headers=headers)
        data = resp.json()
        data_cache[cache_key] = (time.time(), data)
        return jsonify(data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/carbon/calculate')
def calculate_carbon():
    try:
        dist = float(request.args.get('distance', 0))
        active_mode = request.args.get('mode', 'car')
        
        # Factors (g CO2 per km)
        CAR_FACTOR = 171
        BIKE_FACTOR = 80
        BUS_FACTOR = 30 # Shared transport factor
        
        results = {
            "car": f"{(dist * CAR_FACTOR / 1000):.2f} kg",
            "bike": f"{(dist * BIKE_FACTOR / 1000):.2f} kg",
            "transit": f"{(dist * BUS_FACTOR / 1000):.2f} kg",
            "cycle_saved": f"{(dist * CAR_FACTOR / 1000):.2f} kg Saved",
            "walk_saved": f"{(dist * CAR_FACTOR / 1000):.2f} kg Saved",
            "active_mode": active_mode
        }
        return jsonify(results)
    except Exception as e:
        return jsonify({"error": str(e)}), 400

@app.route('/api/weather')
def get_weather():
    track_usage('weather')
    lat = request.args.get('lat')
    lon = request.args.get('lon')
    units = request.args.get('units', 'metric')
    cache_key = f"weather_{lat}_{lon}_{units}"
    
    if cache_key in data_cache:
        ts, data = data_cache[cache_key]
        if time.time() - ts < CACHE_DURATION_SEC:
            return jsonify(data)

    if API_KEY == "YOUR_OPENWEATHERMAP_API_KEY":
        return jsonify({"temperature": 0, "humidity": 0, "wind_speed": 0, "description": "No API Key"})

    url = f"https://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={API_KEY}&units={units}"
    try:
        response = requests.get(url)
        raw_data = response.json()
        if response.status_code == 200:
            flattened = {
                "temperature": raw_data['main'].get('temp', 0),
                "humidity": raw_data['main'].get('humidity', 0),
                "wind_speed": raw_data['wind'].get('speed', 0),
                "description": raw_data['weather'][0]['description'],
                "icon": raw_data['weather'][0]['icon'],
                "main": raw_data['main'],  # Keep original main for backward compatibility if needed
                "wind": raw_data['wind'],
                "weather": raw_data['weather']
            }
            data_cache[cache_key] = (time.time(), flattened)
            return jsonify(flattened)
        return jsonify(raw_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/forecast')
def get_forecast():
    track_usage('weather')
    lat = request.args.get('lat')
    lon = request.args.get('lon')
    units = request.args.get('units', 'metric')
    cache_key = f"forecast_{lat}_{lon}_{units}"

    if cache_key in data_cache:
        ts, data = data_cache[cache_key]
        if time.time() - ts < CACHE_DURATION_SEC:
            return jsonify(data)

    if API_KEY == "YOUR_OPENWEATHERMAP_API_KEY":
        return jsonify({"list": []})

    url = f"https://api.openweathermap.org/data/2.5/forecast?lat={lat}&lon={lon}&appid={API_KEY}&units={units}"
    try:
        response = requests.get(url)
        data = response.json()
        if response.status_code == 200:
            data_cache[cache_key] = (time.time(), data)
        return jsonify(data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/aqi')
def get_aqi():
    track_usage('weather')
    lat = request.args.get('lat')
    lon = request.args.get('lon')
    cache_key = f"aqi_{lat}_{lon}"
    
    if cache_key in data_cache:
        ts, data = data_cache[cache_key]
        if time.time() - ts < CACHE_DURATION_SEC:
            return jsonify(data)

    if API_KEY == "YOUR_OPENWEATHERMAP_API_KEY":
        return jsonify({"aqi": 0, "category": "N/A", "color": "gray"})

    url = f"https://api.openweathermap.org/data/2.5/air_pollution?lat={lat}&lon={lon}&appid={API_KEY}"
    try:
        response = requests.get(url)
        data = response.json()
        if response.status_code == 200:
            pollutants = data['list'][0]['components']
            pm25 = pollutants.get('pm2_5', 0)
            pm10 = pollutants.get('pm10', 0)
            aqi_val, category, color = calculate_us_aqi(pm25, pm10)
            res = {"aqi": aqi_val, "category": category, "color": color, "components": pollutants}
            data_cache[cache_key] = (time.time(), res)
            return jsonify(res)
        return jsonify(data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/aqi/forecast')
def get_aqi_forecast():
    track_usage('weather')
    lat = request.args.get('lat')
    lon = request.args.get('lon')
    cache_key = f"aqi_forecast_{lat}_{lon}"
    if cache_key in data_cache:
        ts, data = data_cache[cache_key]
        if time.time() - ts < CACHE_DURATION_SEC:
            return jsonify(data)
    url = f"https://api.openweathermap.org/data/2.5/air_pollution/forecast?lat={lat}&lon={lon}&appid={API_KEY}"
    try:
        response = requests.get(url)
        data = response.json()
        if response.status_code == 200:
            data_cache[cache_key] = (time.time(), data)
        return jsonify(data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/community/report', methods=['POST'])
def post_community_report():
    data = request.json
    report = {
        "type": data.get("type"),
        "time": time.strftime("%H:%M"),
        "lat": data.get("lat"),
        "lon": data.get("lon")
    }
    community_reports.append(report)
    if len(community_reports) > 50: community_reports.pop(0)
    return jsonify({"status": "success"})

@app.route('/api/community/alerts')
def get_community_alerts():
    return jsonify(community_reports)

@app.route('/api/sensor/sync')
def sync_indoor_sensor():
    # Mocking a smart home sensor (Dyson/PurpleAir)
    return jsonify({"indoor_aqi": 18, "status": "Filtered", "source": "Mock Sensor"})

@app.route('/api/ai')
def get_ai_insight():
    track_usage('ai')
    if not model:
        return jsonify({"error": "Gemini API key not configured."}), 500
        
    location = request.args.get('location')
    temp = request.args.get('temp')
    cond = request.args.get('cond')
    aqi = request.args.get('aqi')
    forecast = request.args.get('forecast', '')
    symptoms = request.args.get('symptoms', '')
    question = request.args.get('question')
    history = request.args.get('history', '[]') # JSON string of previous messages
    
    try:
        past_messages = json.loads(history)
    except:
        past_messages = []

    cache_key = f"ai_{location}_{temp}_{cond}_{aqi}_{question if question else 'insight'}"
    if not question and cache_key in data_cache:
        ts, data = data_cache[cache_key]
        if time.time() - ts < CACHE_DURATION_SEC:
            return jsonify(data)

    if question:
        history_context = "\n".join([f"{m['role']}: {m['text']}" for m in past_messages[-4:]]) # Last 2 exchanges
        prompt = (
            f"Context: Weather for {location}. Status: {temp}, {cond}. {aqi}.\n"
            f"Forecast: {forecast}\n"
            f"Recent Conversation:\n{history_context}\n"
            f"User Question: {question}\n"
            "Task: Answer the user's question accurately using the weather context and conversation history. Keep it concise (max 50 words)."
        )
    else:
        prompt = (
            f"Context: Weather for {location}. Status: {temp}, {cond}. {aqi}.\n"
            f"Forecast (next few hours): {forecast}\n"
            "Task: 1. Predict weather for next 3-6 hours. 2. Insights on comfort. "
            "3. Recommendations: What to do or carry (be specific). Max 60 words."
        )
    try:
        response = model.generate_content(prompt)
        # Handle cases where response might be blocked or empty
        res_text = ""
        if response and hasattr(response, 'text') and response.text:
            res_text = response.text
        elif response and response.candidates:
            res_text = response.candidates[0].content.parts[0].text
        
        if res_text:
            res = {"text": res_text}
            if not question:
                data_cache[cache_key] = (time.time(), res)
            return jsonify(res)
        else:
            return jsonify({"error": "AI response was blocked or empty."}), 500
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/ai/route-insights')
def get_route_ai_insight():
    track_usage('ai')
    if not model:
        return jsonify({"text": "AI Route guidance is currently offline. Please follow standard safety markers."})
        
    start = request.args.get('start', 'Unknown')
    end = request.args.get('end', 'Unknown')
    exposure = request.args.get('exposure', 'Moderate')
    dist = request.args.get('distance', '0')
    time_min = request.args.get('time', '0')
    mode = request.args.get('mode', 'driving')

    prompt = (
        f"Context: Navigation from {start} to {end} via {mode}.\n"
        f"Trip Stats: {dist}km, {time_min} mins. Air Pollution Exposure Level: {exposure}.\n"
        f"Task: Provide 2 short, high-impact safety tips for this {mode} trip. "
        "Recommend specific health precautions if exposure is not LOW. Keep it encouraging. Max 45 words."
    )
    try:
        response = model.generate_content(prompt)
        res_text = response.text if response and hasattr(response, 'text') else "Stay hydrated and limit deep breaths in high-traffic zones."
        return jsonify({"text": res_text})
    except:
        return jsonify({"text": "Focus on deep breathing in green zones and limit exertion in red clusters."})

@app.route('/api/usage')
def get_usage_stats():
    # Calculate uptime
    uptime_sec = time.time() - usage_stats['start_time']
    # Format HH:MM:SS
    m, s = divmod(uptime_sec, 60)
    h, m = divmod(m, 60)
    uptime_str = f"{int(h)}h {int(m)}m {int(s)}s"
    
    return jsonify({
        **usage_stats,
        "uptime": uptime_str
    })

# --- V25: Backend Logic Centralization ---

@app.route('/api/route/v1/<profile>/<coords>')
def proxy_route(profile, coords):
    track_usage('routing')
    # OSRM router proxy
    try:
        url = f"https://router.project-osrm.org/route/v1/{profile}/{coords}"
        # Forward query params (like alternatives, steps, overview)
        resp = requests.get(url, params=request.args)
        return jsonify(resp.json()), resp.status_code
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/hotspots')
def get_hotspots():
    try:
        lat = float(request.args.get('lat', 0))
        lon = float(request.args.get('lon', 0))
        
        # Generate 6 random hotspots server-side
        hotspots = []
        for _ in range(6):
            h_lat = lat + (random.uniform(-0.5, 0.5) * 0.08)
            h_lon = lon + (random.uniform(-0.5, 0.5) * 0.08)
            radius = random.uniform(400, 1000)
            hotspots.append({'lat': h_lat, 'lon': h_lon, 'radius': radius})
            
        return jsonify(hotspots)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/commute/inhaled-dose', methods=['POST'])
def calculate_inhaled_dose():
    try:
        data = request.json
        route_points = data.get('route', [])
        mode = data.get('mode', 'walking')
        duration_minutes = float(data.get('duration_minutes', 20))
        
        # Breathing rates (L/min) by activity
        breathing_rates = {
            'walking': 15,
            'cycling': 30,
            'driving': 8,
            'transit': 10
        }
        
        breathing_rate = breathing_rates.get(mode, 15)
        
        # Get average PM2.5 along route (simplified - use first point's AQI)
        if not route_points:
            return jsonify({"error": "No route provided"}), 400
            
        # For demo, use a mock PM2.5 value (in production, query AQI API for each point)
        avg_pm25 = 35  # µg/m³ (moderate pollution)
        
        # Calculate inhaled dose
        # Dose (µg) = concentration (µg/m³) × breathing_rate (L/min) × time (min) × 0.001 (L to m³)
        total_inhaled_micrograms = avg_pm25 * breathing_rate * duration_minutes * 0.001
        
        # Cigarette equivalent: 22 µg/m³ daily exposure = 1 cigarette/day
        # For a commute, we calculate the "equivalent cigarettes" for this single exposure
        cigarette_equivalent = round(total_inhaled_micrograms / 22, 1)
        
        # Health impact assessment
        if cigarette_equivalent < 1:
            health_impact = "Low risk - minimal exposure"
        elif cigarette_equivalent < 3:
            health_impact = "Moderate risk for sensitive groups"
        else:
            health_impact = "High risk - consider alternative route or transport"
        
        return jsonify({
            "cigarette_equivalent": cigarette_equivalent,
            "pm25_micrograms": round(total_inhaled_micrograms, 1),
            "health_impact": health_impact,
            "breathing_rate": breathing_rate,
            "duration_minutes": duration_minutes
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/analyze/exposure', methods=['POST'])
def analyze_exposure():
    try:
        data = request.json
        route_points = data.get('route', [])
        hotspots = data.get('hotspots', [])
        
        total_exposure = 0
        
        # Simple Haversine implementation
        def get_dist_meters(lat1, lon1, lat2, lon2):
            R = 6371000 # Earth radius in meters
            phi1 = math.radians(lat1)
            phi2 = math.radians(lat2)
            dphi = math.radians(lat2 - lat1)
            dlambda = math.radians(lon2 - lon1)
            a = math.sin(dphi/2)**2 + math.cos(phi1)*math.cos(phi2) * math.sin(dlambda/2)**2
            c = 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
            return R * c

        for pt in route_points:
            p_lat = float(pt.get('lat', 0))
            p_lon = float(pt.get('lng', 0)) # Leaflet usually sends 'lng'
            
            for h in hotspots:
                h_lat = float(h.get('lat', 0))
                h_lon = float(h.get('lon', 0))
                radius = float(h.get('radius', 500))
                
                dist = get_dist_meters(p_lat, p_lon, h_lat, h_lon)
                if dist < radius:
                    total_exposure += (radius - dist) / 100
                    
        return jsonify({"score": round(total_exposure, 1)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ========== FEATURE 4: SMELL-SOURCING ==========
@app.route('/api/odor/report', methods=['POST'])
def report_odor():
    try:
        data = request.json
        report = {
            "type": data.get("type", "Unknown"),
            "lat": float(data.get("lat")),
            "lon": float(data.get("lon")),
            "timestamp": time.time(),
            "description": data.get("description", "")
        }
        odor_reports.append(report)
        # Keep only last 1000 reports
        if len(odor_reports) > 1000:
            odor_reports.pop(0)
        return jsonify({"status": "success", "id": len(odor_reports)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/odor/alerts')
def get_odor_alerts():
    try:
        # Simple clustering: find areas with 3+ reports within 1 mile in last hour
        current_time = time.time()
        recent_reports = [r for r in odor_reports if current_time - r['timestamp'] < 3600]
        
        alerts = []
        processed = set()
        
        for i, report in enumerate(recent_reports):
            if i in processed:
                continue
                
            cluster = [report]
            for j, other in enumerate(recent_reports[i+1:], start=i+1):
                if j in processed:
                    continue
                # Calculate distance (simplified)
                dist = math.sqrt((report['lat'] - other['lat'])**2 + (report['lon'] - other['lon'])**2)
                if dist < 0.015:  # ~1 mile in degrees
                    cluster.append(other)
                    processed.add(j)
            
            if len(cluster) >= 3:
                avg_lat = sum(r['lat'] for r in cluster) / len(cluster)
                avg_lon = sum(r['lon'] for r in cluster) / len(cluster)
                alerts.append({
                    "lat": avg_lat,
                    "lon": avg_lon,
                    "type": cluster[0]['type'],
                    "count": len(cluster),
                    "severity": "high" if len(cluster) > 5 else "medium"
                })
        
        return jsonify(alerts)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ========== FEATURE 1: AGENTIC AIR GUARD ==========
@app.route('/api/agent/rules', methods=['GET', 'POST', 'DELETE'])
def manage_air_guard_rules():
    global air_guard_rules
    try:
        if request.method == 'GET':
            return jsonify(air_guard_rules)
        
        elif request.method == 'POST':
            rule = request.json
            rule['id'] = len(air_guard_rules) + 1
            rule['created_at'] = time.time()
            air_guard_rules.append(rule)
            return jsonify({"status": "success", "rule": rule})
        
        elif request.method == 'DELETE':
            rule_id = request.args.get('id', type=int)
            air_guard_rules = [r for r in air_guard_rules if r.get('id') != rule_id]
            return jsonify({"status": "success"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/agent/check', methods=['POST'])
def check_air_guard_conditions():
    """Check if any rules should trigger based on current conditions"""
    try:
        data = request.json
        current_aqi = data.get('aqi', 0)
        current_pm25 = data.get('pm25', 0)
        
        triggered_actions = []
        
        for rule in air_guard_rules:
            condition = rule.get('condition', '')
            # Simple condition parser
            if 'pm25' in condition:
                threshold = float(condition.split('>')[-1].strip())
                if current_pm25 > threshold:
                    triggered_actions.extend(rule.get('actions', []))
            elif 'aqi' in condition:
                threshold = float(condition.split('>')[-1].strip())
                if current_aqi > threshold:
                    triggered_actions.extend(rule.get('actions', []))
        
        return jsonify({"triggered": len(triggered_actions) > 0, "actions": triggered_actions})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/industrial/sources')
def get_industrial_sources():
    """Mock industrial facilities data (in production, query EPA FRS API)"""
    try:
        lat = float(request.args.get('lat', 0))
        lon = float(request.args.get('lon', 0))
        
        # Mock facilities within 10 mile radius
        facilities = [
            {
                "name": "Metro Power Plant",
                "lat": lat + 0.05,
                "lon": lon + 0.03,
                "type": "Coal Power",
                "emissions": {"SO2": 450, "NOx": 320, "PM2.5": 85}
            },
            {
                "name": "Industrial Refinery Co.",
                "lat": lat - 0.04,
                "lon": lon + 0.06,
                "type": "Petroleum",
                "emissions": {"SO2": 680, "NOx": 520, "PM2.5": 120}
            }
        ]
        
        return jsonify(facilities)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/realestate/air-score')
def get_realestate_air_score():
    """Mock Real Estate Air Score data"""
    try:
        lat = float(request.args.get('lat', 0))
        lon = float(request.args.get('lon', 0))
        
        # Mock logic based on coordinates
        # Simple hash-like generation for consistent mock data
        seed = int((lat + lon) * 100)
        base_score = 70 + (seed % 30)  # 70-99
        
        rating = "Excellent"
        if base_score < 60: rating = "Poor"
        elif base_score < 80: rating = "Good"
        
        data = {
            "air_score": base_score,
            "rating": rating,
            "10_year_trend": "Improving (+2.3%)" if seed % 2 == 0 else "Stable",
            "recommendation": "Great area for outdoor activities." if base_score > 80 else "Consider air purifiers for indoor spaces."
        }
        
        return jsonify(data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/wind/attribution')
def calculate_wind_attribution():
    """Calculate pollution attribution based on wind direction"""
    try:
        user_lat = float(request.args.get('lat', 0))
        user_lon = float(request.args.get('lon', 0))
        wind_direction = float(request.args.get('wind_deg', 0))  # degrees
        
        # Get facilities
        facilities_resp = get_industrial_sources()
        facilities = facilities_resp.get_json()
        
        attributions = []
        for facility in facilities:
            # Calculate bearing from facility to user
            dlat = user_lat - facility['lat']
            dlon = user_lon - facility['lon']
            bearing = math.degrees(math.atan2(dlon, dlat)) % 360
            
            # Check if wind is blowing from facility to user (within 45 degree cone)
            wind_diff = abs(bearing - wind_direction)
            if wind_diff > 180:
                wind_diff = 360 - wind_diff
            
            if wind_diff < 45:  # Facility is upwind
                distance = math.sqrt(dlat**2 + dlon**2) * 111  # km
                # Simple attribution: closer + higher emissions = more contribution
                contribution = (facility['emissions'].get('PM2.5', 0) / (distance + 1)) * 10
                attributions.append({
                    "facility": facility['name'],
                    "contribution_percent": min(round(contribution, 1), 100),
                    "distance_km": round(distance, 1),
                    "bearing": round(bearing, 1)
                })
        
        # Normalize to 100%
        total = sum(a['contribution_percent'] for a in attributions)
        if total > 0:
            for a in attributions:
                a['contribution_percent'] = round((a['contribution_percent'] / total) * 100, 1)
        
        return jsonify(attributions)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ========== FEATURE 6: REAL ESTATE AIR SCORE ==========
@app.route('/api/realestate/air-score')
def calculate_air_score():
    """Calculate 10-year air quality score for a property"""
    try:
        lat = float(request.args.get('lat', 0))
        lon = float(request.args.get('lon', 0))
        
        # Mock historical analysis (in production, query 5+ years of data)
        # Simulate scoring based on location factors
        
        # Factor 1: Proximity to industrial zones
        industrial_penalty = random.uniform(0, 2)
        
        # Factor 2: Topography (valleys trap pollution)
        elevation_factor = random.uniform(-1, 1)
        
        # Factor 3: Traffic density
        traffic_penalty = random.uniform(0, 1.5)
        
        # Calculate base score (0-10, higher is better)
        base_score = 8.0 - industrial_penalty - traffic_penalty + elevation_factor
        score = max(0, min(10, base_score))
        
        # Estimate unhealthy days per year
        unhealthy_days = int((10 - score) * 15)
        
        # Trend analysis
        trend = "stable" if score > 6 else "worsening"
        
        risk_factors = []
        if industrial_penalty > 1:
            risk_factors.append("Downwind of industrial zone")
        if elevation_factor < 0:
            risk_factors.append("Valley topology traps winter smoke")
        if traffic_penalty > 1:
            risk_factors.append("High traffic corridor nearby")
        
        return jsonify({
            "10_year_score": round(score, 1),
            "unhealthy_days_per_year": unhealthy_days,
            "trend": trend,
            "risk_factors": risk_factors,
            "recommendation": "Good air quality" if score > 7 else "Consider air purification systems"
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ========== FEATURE 2: 3D DIGITAL TWIN ==========
@app.route('/api/3d/pollution-mesh')
def generate_pollution_mesh():
    """Generate 3D volumetric pollution data with seeded hotspots"""
    try:
        lat = float(request.args.get('lat', 12.97))
        lon = float(request.args.get('lon', 77.59))
        
        # Grid: 12x12 horizontal, 6 vertical layers for more depth
        mesh_data = []
        
        # Seeded random for consistency in the same location
        seed = int(abs(lat * 100) + abs(lon * 100))
        random.seed(seed)
        
        # Create a few "pollution hotspots"
        hotspots = [
            (random.uniform(-0.005, 0.005), random.uniform(-0.005, 0.005)) 
            for _ in range(3)
        ]
        
        for i in range(12):
            for j in range(12):
                rel_lat = (i - 6) * 0.0015
                rel_lon = (j - 6) * 0.0015
                
                for k in range(6):
                    height_m = k * 40
                    # Distance to nearest hotspot affects pollution
                    min_dist = min([math.sqrt((rel_lat - hl)**2 + (rel_lon - hlo)**2) for hl, hlo in hotspots])
                    
                    concentration = 100 * math.exp(-min_dist * 500) * (1 - (k * 0.15))
                    concentration += random.uniform(5, 15) # background level
                    
                    mesh_data.append({
                        "lat": lat + rel_lat,
                        "lon": lon + rel_lon,
                        "height": height_m,
                        "pm25": round(concentration, 1),
                        "opacity": min(concentration / 150, 0.8)
                    })
        
        return jsonify(mesh_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ========== SAFE NAV ENHANCEMENTS ==========

# Feature 1: Cumulative Exposure Dashboard
@app.route('/api/safenav/cumulative-exposure', methods=['POST'])
def calculate_cumulative_exposure():
    """Compare total inhaled dose between routes"""
    try:
        data = request.json
        routes = data.get('routes', [])  # List of route objects
        mode = data.get('mode', 'walking')
        
        # Breathing rates (L/min)
        breathing_rates = {'walking': 15, 'cycling': 30, 'driving': 8, 'transit': 10}
        base_rate = breathing_rates.get(mode, 15)
        
        # Active mode multiplier (cycling breathes harder)
        activity_multiplier = {'walking': 1.0, 'cycling': 3.5, 'driving': 0.5, 'transit': 0.8}
        multiplier = activity_multiplier.get(mode, 1.0)
        
        results = []
        for route in routes:
            duration_min = route.get('duration', 20)
            distance_km = route.get('distance', 5)
            
            # Mock PM2.5 based on route type
            avg_pm25 = route.get('avg_pm25', 35)  # Default moderate
            
            # Calculate dose with activity multiplier
            dose = avg_pm25 * base_rate * multiplier * duration_min * 0.001
            cigarette_eq = round(dose / 22, 2)
            
            results.append({
                'route_id': route.get('id', 'unknown'),
                'total_dose_micrograms': round(dose, 1),
                'cigarette_equivalent': cigarette_eq,
                'duration_minutes': duration_min,
                'distance_km': distance_km
            })
        
        # Compare routes
        if len(results) >= 2:
            fast = min(results, key=lambda x: x['duration_minutes'])
            clean = min(results, key=lambda x: x['total_dose_micrograms'])
            
            time_diff = clean['duration_minutes'] - fast['duration_minutes']
            dose_reduction = ((fast['total_dose_micrograms'] - clean['total_dose_micrograms']) / 
                            fast['total_dose_micrograms'] * 100)
            
            comparison = {
                'time_penalty_minutes': round(time_diff, 1),
                'dose_reduction_percent': round(dose_reduction, 1),
                'message': f"By taking this {abs(time_diff):.0f}-minute {'longer' if time_diff > 0 else 'shorter'} route, you will inhale {abs(dose_reduction):.0f}% {'less' if dose_reduction > 0 else 'more'} PM2.5"
            }
        else:
            comparison = None
        
        return jsonify({'routes': results, 'comparison': comparison})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# Feature 3: Temporal Rerouting (Fresh Air Window)
@app.route('/api/safenav/temporal-analysis')
def analyze_temporal_pollution():
    """Analyze pollution patterns by time of day"""
    try:
        current_hour = int(request.args.get('hour', time.localtime().tm_hour))
        route_id = request.args.get('route_id', 'default')
        
        # Mock traffic-pollution correlation
        # Peak hours: 7-9 AM, 5-7 PM
        pollution_multipliers = {
            7: 1.8, 8: 2.0, 9: 1.6,  # Morning rush
            17: 1.9, 18: 2.1, 19: 1.7,  # Evening rush
        }
        
        current_multiplier = pollution_multipliers.get(current_hour, 1.0)
        
        # Find optimal departure time (next 2 hours)
        recommendations = []
        for offset in range(0, 121, 15):  # Every 15 min for 2 hours
            future_hour = (current_hour + offset // 60) % 24
            future_multiplier = pollution_multipliers.get(future_hour, 1.0)
            
            improvement = ((current_multiplier - future_multiplier) / current_multiplier * 100)
            
            if improvement > 10:  # Significant improvement
                recommendations.append({
                    'delay_minutes': offset,
                    'departure_time': f"{future_hour:02d}:{offset % 60:02d}",
                    'pollution_reduction': round(improvement, 1),
                    'message': f"If you leave in {offset} minutes, the route becomes {improvement:.0f}% cleaner"
                })
        
        return jsonify({
            'current_pollution_index': round(current_multiplier, 2),
            'recommendations': recommendations[:3]  # Top 3
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# Feature 4: Elevation-Aware Routing
@app.route('/api/safenav/elevation-score')
def calculate_elevation_score():
    """Score route based on elevation (higher = cleaner)"""
    try:
        route_points = request.args.get('points', '').split(';')
        
        # Mock elevation data (in production, use SRTM/Google Elevation API)
        elevation_bonus = 0
        valley_penalty = 0
        
        for point in route_points:
            if point:
                # Simulate elevation check
                mock_elevation = random.uniform(0, 500)  # meters
                
                if mock_elevation > 200:
                    elevation_bonus += 5  # High ground bonus
                elif mock_elevation < 50:
                    valley_penalty += 10  # Valley pollution trap
        
        score = max(0, 100 - valley_penalty + elevation_bonus)
        
        return jsonify({
            'elevation_score': round(score, 1),
            'high_ground_segments': elevation_bonus // 5,
            'valley_segments': valley_penalty // 10,
            'recommendation': 'Route stays on clean air ridges' if score > 80 else 'Route passes through pollution valleys'
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# Feature 5: Micro-Climate POIs
@app.route('/api/safenav/poi-oxygen-pockets')
def find_oxygen_pockets():
    """Identify clean air zones along route"""
    try:
        lat = float(request.args.get('lat', 0))
        lon = float(request.args.get('lon', 0))
        
        # Mock POI data (parks, water bodies, green corridors)
        pois = [
            {
                'type': 'park',
                'name': 'Central Park Green Zone',
                'lat': lat + 0.01,
                'lon': lon + 0.01,
                'air_quality_bonus': 30,
                'message': '500 meters of Park Air. Take a deep breath!'
            },
            {
                'type': 'tunnel',
                'name': 'Highway Tunnel',
                'lat': lat - 0.02,
                'lon': lon + 0.02,
                'air_quality_penalty': -50,
                'message': 'Entering Tunnel Zone—close windows and turn on air recirculation now.'
            },
            {
                'type': 'waterfront',
                'name': 'Lakeside Breeze',
                'lat': lat + 0.03,
                'lon': lon - 0.01,
                'air_quality_bonus': 20,
                'message': 'Wind corridor ahead—fresh air zone!'
            }
        ]
        
        return jsonify(pois)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# Feature 6: Vehicle Sync (Recirculation Triggers)
@app.route('/api/safenav/vehicle-commands')
def get_vehicle_commands():
    """Generate automatic vehicle commands for air quality zones"""
    try:
        current_lat = float(request.args.get('lat', 0))
        current_lon = float(request.args.get('lon', 0))
        
        # Check if in high-pollution zone
        # Mock: check proximity to industrial areas or tunnels
        in_red_zone = random.choice([True, False])
        
        command = {
            'action': 'recirculate' if in_red_zone else 'fresh_air',
            'reason': 'High pollution zone detected' if in_red_zone else 'Clean air zone',
            'obd2_command': 'SET_RECIRC_ON' if in_red_zone else 'SET_RECIRC_OFF',
            'user_message': '🚗 Switching to internal air recirculation' if in_red_zone else '🌿 Switching to fresh air intake'
        }
        
        return jsonify(command)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# Feature 7: Citizen Shield (Crowdsourced Obstacles)
@app.route('/api/safenav/report-obstacle', methods=['POST'])
def report_citizen_obstacle():
    """Report localized pollution source"""
    global citizen_obstacles
    try:
        data = request.json
        obstacle = {
            'type': data.get('type', 'smoke'),  # smoke, dust, fire, etc.
            'lat': float(data.get('lat')),
            'lon': float(data.get('lon')),
            'timestamp': time.time(),
            'expires_at': time.time() + 1800,  # 30 minutes
            'description': data.get('description', '')
        }
        
        citizen_obstacles.append(obstacle)
        
        # Clean expired obstacles
        citizen_obstacles = [o for o in citizen_obstacles if o['expires_at'] > time.time()]
        
        return jsonify({'status': 'success', 'id': len(citizen_obstacles), 'active_obstacles': len(citizen_obstacles)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/safenav/active-obstacles')
def get_active_obstacles():
    """Get all active citizen-reported obstacles"""
    try:
        # Clean expired
        active = [o for o in citizen_obstacles if o['expires_at'] > time.time()]
        return jsonify(active)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ========== SURFACE DEPOSITION FORECAST ==========
@app.route('/api/surface-deposition')
def get_surface_deposition_forecast():
    """Forecast for surface particle deposition (laundry, car wash)"""
    try:
        lat = float(request.args.get('lat', 0))
        lon = float(request.args.get('lon', 0))
        
        # Use deterministic random for consistent results
        rng = get_seeded_random(lat, lon, 'deposition')
        
        # Mock forecast data (consistent per location per hour)
        current_hour = time.localtime().tm_hour
        current_day = time.localtime().tm_wday
        
        # Simulate different particle types
        particle_types = {
            'pollen': rng.uniform(0, 100),
            'dust': rng.uniform(0, 100),
            'ash': rng.uniform(0, 50),
            'construction_dust': rng.uniform(0, 80)
        }
        
        # Calculate total deposition risk
        total_deposition = sum(particle_types.values())
        
        # Laundry recommendation
        if total_deposition > 150:
            laundry_advice = {
                'recommendation': 'dry_indoors',
                'risk_level': 'high',
                'message': 'High pollen and dust today. If you hang clothes outside, they will trap allergens. Best to dry them indoors today.',
                'particles': [k for k, v in particle_types.items() if v > 50]
            }
        elif total_deposition > 80:
            laundry_advice = {
                'recommendation': 'morning_only',
                'risk_level': 'moderate',
                'message': 'Moderate particle levels. Hang laundry early morning (before 9 AM) when deposition is lower.',
                'particles': [k for k, v in particle_types.items() if v > 30]
            }
        else:
            laundry_advice = {
                'recommendation': 'safe',
                'risk_level': 'low',
                'message': 'Low particle deposition. Safe to dry clothes outside today.',
                'particles': []
            }
        
        # Car wash recommendation (forecast next 3 days)
        forecast_days = []
        for day_offset in range(3):
            future_day = (current_day + day_offset) % 7
            day_names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
            
            # Simulate varying conditions
            future_deposition = random.uniform(20, 180)
            
            forecast_days.append({
                'day': day_names[future_day],
                'day_offset': day_offset,
                'deposition_index': round(future_deposition, 1),
                'recommended': future_deposition < 60
            })
        
        # Find best day to wash car
        best_day = min(forecast_days, key=lambda x: x['deposition_index'])
        
        if particle_types['ash'] > 30 or particle_types['construction_dust'] > 50:
            car_wash_advice = {
                'recommendation': 'wait',
                'best_day': best_day['day'],
                'days_to_wait': best_day['day_offset'],
                'message': f"Wildfire ash or construction dust is forecasted. Wait until {best_day['day']} to wash your car.",
                'reason': 'ash' if particle_types['ash'] > 30 else 'construction_dust'
            }
        else:
            car_wash_advice = {
                'recommendation': 'safe_now',
                'best_day': 'today',
                'days_to_wait': 0,
                'message': 'Low particle deposition. Safe to wash your car today.',
                'reason': None
            }
        
        return jsonify({
            'deposition_index': round(total_deposition, 1),
            'particle_breakdown': particle_types,
            'laundry': laundry_advice,
            'car_wash': car_wash_advice,
            'forecast': forecast_days
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ========== MASK MODE (PPE ADVISOR) ==========
@app.route('/api/mask-recommendation')
def get_mask_recommendation():
    """Recommend PPE based on dominant pollutant"""
    try:
        lat = float(request.args.get('lat', 0))
        lon = float(request.args.get('lon', 0))
        
        # Use deterministic random for consistent results
        rng = get_seeded_random(lat, lon, 'mask')
        
        # Mock pollutant levels (consistent per location per hour)
        pollutants = {
            'pm25': rng.uniform(0, 150),
            'pm10': rng.uniform(0, 200),
            'o3': rng.uniform(0, 180),
            'no2': rng.uniform(0, 100),
            'so2': rng.uniform(0, 80),
            'co': rng.uniform(0, 50)
        }
        
        # Find dominant pollutant
        dominant = max(pollutants, key=pollutants.get)
        dominant_value = pollutants[dominant]
        
        # PPE recommendations based on pollutant type
        recommendations = {
            'pm25': {
                'mask_type': 'N95 or KN95',
                'effectiveness': 95,
                'duration_threshold': 15,
                'message': 'N95 mask recommended for outdoor stays longer than 15 mins.',
                'additional_advice': 'Ensure proper fit. Replace mask every 8 hours of use.',
                'alternatives': ['P100 respirator for extended exposure', 'Surgical mask (60% effective)']
            },
            'pm10': {
                'mask_type': 'N95 or surgical mask',
                'effectiveness': 85,
                'duration_threshold': 30,
                'message': 'N95 or surgical mask recommended for outdoor activities.',
                'additional_advice': 'PM10 particles are larger; surgical masks offer decent protection.',
                'alternatives': ['Cloth mask with filter insert (50% effective)']
            },
            'o3': {
                'mask_type': 'None (masks ineffective)',
                'effectiveness': 0,
                'duration_threshold': 0,
                'message': "Masks won't help; stay indoors in a room with an activated carbon filter.",
                'additional_advice': 'Ozone is a gas that passes through mask materials. Avoid outdoor exercise.',
                'alternatives': ['Indoor air purifier with activated carbon', 'Wait for ozone levels to drop']
            },
            'no2': {
                'mask_type': 'Activated carbon mask',
                'effectiveness': 70,
                'duration_threshold': 20,
                'message': 'Activated carbon mask recommended. Standard masks are less effective.',
                'additional_advice': 'NO2 is a gas. Look for masks with carbon filters.',
                'alternatives': ['Limit outdoor exposure', 'Indoor filtration']
            },
            'so2': {
                'mask_type': 'Activated carbon mask',
                'effectiveness': 65,
                'duration_threshold': 20,
                'message': 'Activated carbon mask needed for SO2 protection.',
                'additional_advice': 'Sulfur dioxide requires gas filtration, not particle filtration.',
                'alternatives': ['Stay indoors', 'Use HEPA + carbon air purifier']
            },
            'co': {
                'mask_type': 'None (requires respirator)',
                'effectiveness': 0,
                'duration_threshold': 0,
                'message': 'Carbon monoxide requires specialized respirator. Evacuate area immediately.',
                'additional_advice': 'Standard masks cannot filter CO. Seek fresh air urgently.',
                'alternatives': ['Leave area', 'Call emergency services if levels are dangerous']
            }
        }
        
        recommendation = recommendations.get(dominant, recommendations['pm25'])
        
        # Risk level
        if dominant_value > 100:
            risk_level = 'high'
        elif dominant_value > 50:
            risk_level = 'moderate'
        else:
            risk_level = 'low'
        
        return jsonify({
            'dominant_pollutant': dominant.upper(),
            'dominant_value': round(dominant_value, 1),
            'risk_level': risk_level,
            'mask_type': recommendation['mask_type'],
            'effectiveness_percent': recommendation['effectiveness'],
            'outdoor_threshold_minutes': recommendation['duration_threshold'],
            'message': recommendation['message'],
            'additional_advice': recommendation['additional_advice'],
            'alternatives': recommendation['alternatives'],
            'all_pollutants': pollutants
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ========== REAL-FEEL AIR QUALITY (RESPIRATORY STRESS INDEX) ==========
@app.route('/api/respiratory-stress')
def calculate_respiratory_stress():
    """Calculate 'Real-Feel' air quality combining AQI, weather, and personal factors"""
    try:
        lat = float(request.args.get('lat', 0))
        lon = float(request.args.get('lon', 0))
        
        # Use deterministic random for consistent results
        rng = get_seeded_random(lat, lon, 'respiratory')
        
        # Mock data (consistent per location per hour)
        base_aqi = rng.uniform(20, 150)
        temperature = rng.uniform(15, 40)
        humidity = rng.uniform(30, 95)
        wind_speed = rng.uniform(0, 30)
        
        # Calculate Respiratory Stress Index (1-10 scale)
        # Lower is better (easier to breathe)
        
        # Base stress from AQI
        aqi_stress = (base_aqi / 150) * 5  # 0-5 range
        
        # Humidity modifier (high humidity makes breathing harder)
        if humidity > 70:
            humidity_modifier = 1.5
            humidity_note = 'High humidity makes pollutants feel worse'
        elif humidity > 50:
            humidity_modifier = 1.2
            humidity_note = 'Moderate humidity slightly increases respiratory stress'
        else:
            humidity_modifier = 1.0
            humidity_note = 'Low humidity - normal breathing conditions'
        
        # Temperature modifier (extreme temps increase stress)
        if temperature > 35 or temperature < 5:
            temp_modifier = 1.4
            temp_note = 'Extreme temperature increases respiratory strain'
        elif temperature > 30 or temperature < 10:
            temp_modifier = 1.2
            temp_note = 'Temperature adds mild respiratory stress'
        else:
            temp_modifier = 1.0
            temp_note = 'Comfortable temperature'
        
        # Wind modifier (high wind helps clear pollutants)
        if wind_speed > 20:
            wind_modifier = 0.7
            wind_note = 'Strong winds are clearing pollutants - conditions may improve soon'
        elif wind_speed > 10:
            wind_modifier = 0.85
            wind_note = 'Moderate winds helping to disperse pollution'
        else:
            wind_modifier = 1.0
            wind_note = 'Stagnant air - pollutants lingering'
        
        # Calculate final stress index
        respiratory_stress = aqi_stress * humidity_modifier * temp_modifier * wind_modifier
        respiratory_stress = min(10, max(1, respiratory_stress))  # Clamp to 1-10
        
        # Comfort score (inverse of stress)
        comfort_score = 11 - respiratory_stress
        
        # Recommendations based on stress level
        if respiratory_stress > 7:
            recommendation = 'Stay indoors. High respiratory stress for all groups.'
            activity_level = 'avoid_outdoor'
        elif respiratory_stress > 5:
            recommendation = 'Limit outdoor activities. Sensitive groups should stay inside.'
            activity_level = 'light_only'
        elif respiratory_stress > 3:
            recommendation = 'Moderate outdoor activity okay. Monitor symptoms.'
            activity_level = 'moderate'
        else:
            recommendation = 'Good conditions for outdoor activities.'
            activity_level = 'unrestricted'
        
        # Special population warnings
        warnings = []
        if humidity > 70 and base_aqi > 50:
            warnings.append('Seniors and asthmatics: Extra caution - high humidity + pollution')
        if temperature > 32 and base_aqi > 75:
            warnings.append('Heat + pollution combo: Risk of heat stress and respiratory distress')
        if wind_speed < 5 and base_aqi > 60:
            warnings.append('Stagnant conditions: Pollutants not dispersing')
        
        return jsonify({
            'respiratory_stress_index': round(respiratory_stress, 1),
            'comfort_score': round(comfort_score, 1),
            'base_aqi': round(base_aqi, 1),
            'weather_factors': {
                'temperature': round(temperature, 1),
                'humidity': round(humidity, 1),
                'wind_speed': round(wind_speed, 1)
            },
            'modifiers': {
                'humidity': {'factor': humidity_modifier, 'note': humidity_note},
                'temperature': {'factor': temp_modifier, 'note': temp_note},
                'wind': {'factor': wind_modifier, 'note': wind_note}
            },
            'recommendation': recommendation,
            'activity_level': activity_level,
            'warnings': warnings,
            'interpretation': f"Feels like AQI {round(base_aqi * humidity_modifier * temp_modifier * wind_modifier, 0)} (actual: {round(base_aqi, 0)})"
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/ai/chat', methods=['POST'])
def chat_with_ai():
    """AI Assistant Chat Endpoint"""
    try:
        data = request.json
        user_message = data.get('message', '')
        if not user_message:
            return jsonify({"error": "Empty message"}), 400
            
        if model:
            # Context prompt
            prompt = f"You are ClimaFlow AI. Answer briefly about air quality/weather. User: {user_message}"
            response = model.generate_content(prompt)
            reply = response.text
        else:
            # Offline / Mock response
            responses = [
                "Air quality is stable today.",
                "I recommend wearing a mask if AQI > 100.",
                "Industrial emissions are low nearby.",
                "Please configure your Google AI API key for full features."
            ]
            reply = random.choice(responses)
            
        return jsonify({"reply": reply})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    app.run(debug=True, port=5000)
