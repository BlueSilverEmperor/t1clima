// State Management
let currentLat, currentLon, currentCityLabel;
let currentUnits = "Metric";
let forecastChart = null, aqiForecastChart = null;
let map, marker, heatmapLayer, trafficLayer, baseLayers;
let aiChatHistoryBuffer = [];
let favorites = JSON.parse(localStorage.getItem('climaflow_favs') || '[]');
let symptomLogs = JSON.parse(localStorage.getItem('climaflow_symptoms') || '[]');
const sessionDataCache = new Map();
let currentAQI = 0;
let hotspots = []; // For platform-wide pollution parity

// Initialize Theme
const currentTheme = localStorage.getItem('theme') || 'dark';
document.documentElement.setAttribute('data-theme', currentTheme);
if (currentTheme === 'light') document.getElementById('themeToggle').innerText = '🌙';

// Global frontend cache

// --- Related Places / Suggestions Logic ---
const cityInput = document.getElementById('cityInput');
const suggestionsList = document.getElementById('searchSuggestions');

cityInput.oninput = async (e) => {
    const query = e.target.value.trim();
    if (query.length < 3) {
        suggestionsList.classList.add('hidden');
        return;
    }

    try {
        const resp = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const data = await resp.json();
        suggestionsList.innerHTML = '';
        if (data.length > 0) {
            suggestionsList.classList.remove('hidden');
            data.forEach(place => {
                const item = document.createElement('div');
                item.className = 'suggestion-item';
                item.innerText = place.display_name;
                item.onclick = () => {
                    cityInput.value = place.display_name;
                    suggestionsList.classList.add('hidden');
                    handleSearch();
                };
                suggestionsList.appendChild(item);
            });
        }
    } catch (e) {
        console.error("Suggestions fetch failed", e);
    }
};

window.onclick = (e) => {
    if (!suggestionsList.contains(e.target) && e.target !== cityInput) {
        suggestionsList.classList.add('hidden');
    }
};

document.getElementById('themeToggle').onclick = () => {
    let theme = document.documentElement.getAttribute('data-theme');
    let newTheme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
    document.getElementById('themeToggle').innerText = newTheme === 'light' ? '🌙' : '☀️';
};

const THEME_COLORS = {
    "Clear": { bg: "#FFCC33", accent: "#FF8C00" },
    "Clouds": { bg: "#708090", accent: "#4682B4" },
    "Rain": { bg: "#1E3B70", accent: "#4A90E2" },
    "Thunderstorm": { bg: "#4B0082", accent: "#9370DB" },
    "Snow": { bg: "#E0FFFF", accent: "#A5F2F3" },
    "Default": { bg: "#2b2b2b", accent: "#1f6aa5" }
};

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
    initMap();
    initTabs();
    initEventListeners();
    renderFavorites();
    locateUser();
    initResizer();
});

// --- Initialization ---

function initMap() {
    const googleRoadmap = L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
        attribution: '© Google'
    });
    const satellite = L.tileLayer('https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
        attribution: '© Google'
    });
    const terrain = L.tileLayer('https://{s}.google.com/vt/lyrs=p&x={x}&y={y}&z={z}', {
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
        attribution: '© Google'
    });

    map = L.map('map', {
        center: [20.5937, 78.9629],
        zoom: 5,
        layers: [googleRoadmap]
    });

    baseLayers = { "streets": googleRoadmap, "satellite": satellite, "terrain": terrain };

    map.on('contextmenu', async (e) => {
        const lat = e.latlng.lat;
        const lon = e.latlng.lng;
        try {
            const resp = await fetch(`/api/reverse?lat=${lat}&lon=${lon}`);
            const data = await resp.json();
            searchByCoords(lat, lon, data.display_name || "Selected Location");
        } catch (e) {
            searchByCoords(lat, lon);
        }
    });
}

function initTabs() {
    const tabBtns = document.querySelectorAll('.tab-btn');
    const panes = document.querySelectorAll('.tab-pane');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            panes.forEach(p => p.classList.remove('active'));

            btn.classList.add('active');
            document.getElementById(btn.dataset.tab).classList.add('active');

            // V24: Auto-refresh stats when Settings tab is active
            if (btn.dataset.tab === 'settings') {
                fetchServerStats();
                if (!window.statsInterval) {
                    window.statsInterval = setInterval(fetchServerStats, 5000); // Live update every 5s
                }
            } else {
                if (window.statsInterval) {
                    clearInterval(window.statsInterval);
                    window.statsInterval = null;
                }
            }
        });
    });
}

// V24: Fetch Usage Stats
async function fetchServerStats() {
    try {
        const resp = await fetch('/api/usage');
        const data = await resp.json();

        document.getElementById('stat-ai').innerText = data.ai;
        document.getElementById('stat-weather').innerText = data.weather;
        document.getElementById('stat-geo').innerText = data.geocoding;
        document.getElementById('stat-uptime').innerText = data.uptime;
        document.getElementById('stat-total').innerText = data.total;
    } catch (e) {
        console.error("Stats fetch failed", e);
    }
}

function initEventListeners() {
    document.getElementById('searchBtn').onclick = () => handleSearch();
    document.getElementById('locateBtn').onclick = () => locateUser();
    document.getElementById('cityInput').onkeypress = (e) => { if (e.key === 'Enter') handleSearch(); };
    document.getElementById('unitSelect').onchange = (e) => {
        currentUnits = e.target.value;
        if (currentLat) fetchData(currentLat, currentLon, currentCityLabel);
    };
    document.getElementById('layerSelect').onchange = (e) => updateMapLayer(e.target.value);
    document.getElementById('styleSelect').onchange = (e) => updateMapStyle(e.target.value);
    document.getElementById('trafficToggle').onchange = (e) => toggleTraffic(e.target.checked);
    document.getElementById('saveFavoriteBtn').onclick = saveFavorite;
    document.getElementById('voiceBtn').onclick = startVoiceSearch;
    document.getElementById('speakInsightBtn').onclick = speakAIExplanation;
    document.getElementById('exportPdfBtn').onclick = exportReport;
    document.getElementById('kioskBtn').onclick = toggleKioskMode;
    document.getElementById('refreshAiBtn').onclick = () => {
        if (currentLat) fetchData(currentLat, currentLon, currentCityLabel);
    };
    document.getElementById('aiChatSendBtn').onclick = sendChatMessage;
    document.getElementById('aiChatInput').onkeypress = (e) => {
        if (e.key === 'Enter') sendChatMessage();
    };
    initResizer();
}

async function sendChatMessage() {
    const input = document.getElementById('aiChatInput');
    const msg = input.value.trim();
    if (!msg) return;

    // Add user message to UI
    appendMessage('User', msg);
    input.value = '';

    const history = document.getElementById('aiChatHistory');
    const symptomsText = symptomLogs.slice(0, 3).map(l => l.type).join(', ');
    const url = `/api/ai?location=${encodeURIComponent(currentCityLabel)}&question=${encodeURIComponent(msg)}&aqi=${currentAQI}&history=${encodeURIComponent(JSON.stringify(aiChatHistoryBuffer))}&symptoms=${encodeURIComponent(symptomsText)}`;
    const aiMsgEl = appendMessage('...', 'ai');

    try {
        let weatherData, aqiData, forecastData;
        const cacheKey = `${currentLat}_${currentLon}_${currentUnits}`;

        if (sessionDataCache.has(cacheKey)) {
            const cached = sessionDataCache.get(cacheKey);
            weatherData = cached.weather;
            aqiData = cached.aqi;
            forecastData = cached.forecast;
        } else {
            const [wResp, aResp, fResp] = await Promise.all([
                fetch(`/api/weather?lat=${currentLat}&lon=${currentLon}&units=${currentUnits.toLowerCase()}`),
                fetch(`/api/aqi?lat=${currentLat}&lon=${currentLon}`),
                fetch(`/api/forecast?lat=${currentLat}&lon=${currentLon}&units=${currentUnits.toLowerCase()}`)
            ]);
            [weatherData, aqiData, forecastData] = await Promise.all([wResp.json(), aResp.json(), fResp.json()]);
        }

        const tempText = `${weatherData.main.temp}${currentUnits === "Metric" ? "°C" : "°F"}`;
        const condText = weatherData.weather[0].main;
        const aqiText = `AQI ${aqiData.aqi} (${aqiData.category})`;
        const forecastSummary = forecastData.list.slice(0, 3).map(f => {
            const time = new Date(f.dt * 1000).toLocaleTimeString([], { hour: '2-digit' });
            return `${time}: ${f.main.temp}${currentUnits === "Metric" ? "°C" : "°F"}, ${f.weather[0].main}`;
        }).join("; ");

        const historyJson = JSON.stringify(aiChatHistoryBuffer.slice(-5)); // Send last 5 messages for context
        const url = `/api/ai?location=${encodeURIComponent(weatherData.name)}&temp=${tempText}&cond=${condText}&aqi=${aqiText}&forecast=${encodeURIComponent(forecastSummary)}&question=${encodeURIComponent(question)}&history=${encodeURIComponent(historyJson)}`;
        const resp = await fetch(url);
        const data = await resp.json();

        if (data.error) {
            aiMsgEl.innerText = `Error: ${data.error}`;
        } else {
            const reply = data.text || "Insight unavailable";
            aiMsgEl.innerText = reply;
            // Update history buffer
            aiChatHistoryBuffer.push({ role: 'user', text: question });
            aiChatHistoryBuffer.push({ role: 'ai', text: reply });
        }
        history.scrollTop = history.scrollHeight;
    } catch (e) {
        aiMsgEl.innerText = "Error fetching AI response";
    }
}

function appendMessage(text, side) {
    const history = document.getElementById('aiChatHistory');
    const msg = document.createElement('div');
    msg.className = `chat-message ${side}-message`;
    msg.innerText = text;
    history.appendChild(msg);
    history.scrollTop = history.scrollHeight;
    return msg;
}


function initResizer() {
    // Right Resizer (AI)
    const aiResizer = document.getElementById('aiResizer');
    const aiSidebar = document.getElementById('aiSidebar');
    let isResizingRight = false;

    aiResizer.addEventListener('mousedown', () => { isResizingRight = true; document.body.style.cursor = 'col-resize'; });

    // Left Resizer (Sidebar)
    const sidebarResizer = document.getElementById('sidebarResizer');
    const sidebar = document.getElementById('sidebar');
    let isResizingLeft = false;

    sidebarResizer.addEventListener('mousedown', () => { isResizingLeft = true; document.body.style.cursor = 'col-resize'; });

    document.addEventListener('mousemove', (e) => {
        if (isResizingRight) {
            const width = window.innerWidth - e.clientX;
            if (width > 200 && width < 600) aiSidebar.style.width = `${width}px`;
        }
        if (isResizingLeft) {
            const width = e.clientX;
            if (width > 200 && width < 500) sidebar.style.width = `${width}px`;
        }
    });

    document.addEventListener('mouseup', () => {
        isResizingRight = false;
        isResizingLeft = false;
        document.body.style.cursor = 'default';
    });
}

// --- Data Fetching ---

async function locateUser() {
    updateStatus("Locating you...");
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (pos) => searchByCoords(pos.coords.latitude, pos.coords.longitude, "Your Location"),
            (err) => {
                console.warn("Geolocation failed:", err);
                updateStatus("Location denied/unavailable. Please search manually.", "orange");
                // Don't auto-fallback to India immediately, let user decide
            }
        );
    } else {
        updateStatus("Geolocation not supported by this browser.", "red");
    }
}

async function handleSearch(cityName) {
    const city = cityName || document.getElementById('cityInput').value;
    if (!city) return;

    updateStatus(`Searching for ${city}...`);
    try {
        const resp = await fetch(`/api/search?q=${encodeURIComponent(city)}`);
        const data = await resp.json();
        if (data.length > 0) {
            searchByCoords(parseFloat(data[0].lat), parseFloat(data[0].lon), data[0].display_name);
        } else {
            updateStatus("Location not found", "red");
        }
    } catch (e) {
        updateStatus("Search Error", "red");
    }
}

function searchByCoords(lat, lon, label = "Selected Location") {
    currentLat = lat;
    currentLon = lon;
    currentCityLabel = label.split(',')[0]; // Store shorter name

    map.setView([lat, lon], 12);
    if (marker) map.removeLayer(marker);
    marker = L.marker([lat, lon]).addTo(map).bindPopup(label).openPopup();

    fetchData(lat, lon, currentCityLabel);

    // V13: Generate platform-wide simulated hotspots for this area
    generateHotspots(lat, lon);
}

async function generateHotspots(lat, lon) {
    hotspots.forEach(h => map.removeLayer(h));
    hotspots = [];
    try {
        const resp = await fetch(`/api/hotspots?lat=${lat}&lon=${lon}`);
        const points = await resp.json();

        points.forEach(pt => {
            const circle = L.circle([pt.lat, pt.lon], {
                color: 'red', fillColor: '#f03', fillOpacity: 0.1, radius: pt.radius, stroke: false
            }).addTo(map).bindPopup("Simulated Urban Pollution Spike");
            hotspots.push(circle);
        });
    } catch (e) { console.error("Hotspot fetch failed", e); }
}

async function fetchData(lat, lon, locationLabel) {
    const cacheKey = `${lat}_${lon}_${currentUnits}`;

    // Check local session cache for "instant" load
    if (sessionDataCache.has(cacheKey)) {
        const cached = sessionDataCache.get(cacheKey);
        updateWeatherUI(cached.weather);
        updateAQIUI(cached.aqi);
        updateForecastChart(cached.forecast);
        renderForecastTable(cached.forecast);
        updateStatus("Loaded from cache", "green");
        // Start AI refresh in background without blocking
        processAI(cached.weather, cached.aqi, cached.forecast);
        return;
    }

    updateStatus("Fetching data...");
    currentCityLabel = locationLabel;

    try {
        // Parallel fetching for 4x speedup
        const [weatherResp, aqiResp, forecastResp, aqiForecastResp] = await Promise.all([
            fetch(`/api/weather?lat=${lat}&lon=${lon}&units=${currentUnits.toLowerCase()}`),
            fetch(`/api/aqi?lat=${lat}&lon=${lon}`),
            fetch(`/api/forecast?lat=${lat}&lon=${lon}&units=${currentUnits.toLowerCase()}`),
            fetch(`/api/aqi/forecast?lat=${lat}&lon=${lon}`)
        ]);

        const [weatherData, aqiData, forecastData, aqiForecastData] = await Promise.all([
            weatherResp.json(),
            aqiResp.json(),
            forecastResp.json(),
            aqiForecastResp.json()
        ]);

        // Validate data segments
        if (weatherData.cod && weatherData.cod != 200) throw new Error(weatherData.message || "Weather Error");
        if (aqiData.error) throw new Error(aqiData.error);
        if (forecastData.cod && forecastData.cod != "200") throw new Error(forecastData.message || "Forecast Error");

        if (!currentCityLabel || currentCityLabel === "Selected Location") currentCityLabel = weatherData.name;

        // Update UI immediately
        updateWeatherUI(weatherData);
        updateAQIUI(aqiData);
        updateForecastChart(forecastData);
        renderForecastTable(forecastData);
        renderWeeklyForecast(forecastData);
        checkWeatherAlerts(weatherData);
        updateAQIForecastUI(aqiForecastData);
        updateHealthInsights(aqiData);
        renderSymptomLog();
        fetchCommunityAlerts();
        syncIndoorSensor();

        // Save to cache
        sessionDataCache.set(cacheKey, { weather: weatherData, aqi: aqiData, forecast: forecastData });

        // AI Background processing
        processAI(weatherData, aqiData, forecastData);

        updateStatus("All data loaded", "green");
    } catch (e) {
        updateStatus(`Error: ${e.message || "Failed to Fetch"}`, "red");
        console.error("Dashboard error:", e);
    }
}

async function processAI(weatherData, aqiData, forecastData) {
    const tempText = `${weatherData.main.temp}${currentUnits === "Metric" ? "°C" : "°F"}`;
    const condText = weatherData.weather[0].main;
    const aqiText = `AQI ${aqiData.aqi} (${aqiData.category})`;

    const forecastSummary = forecastData.list.slice(0, 3).map(f => {
        const time = new Date(f.dt * 1000).toLocaleTimeString([], { hour: '2-digit' });
        return `${time}: ${f.main.temp}${currentUnits === "Metric" ? "°C" : "°F"}, ${f.weather[0].main}`;
    }).join("; ");

    await fetchAIInsight(currentCityLabel, tempText, condText, aqiText, forecastSummary);
}

// --- UI Updates ---

function updateWeatherUI(data) {
    if (!data || !data.main) return;
    const tempSymbol = currentUnits === "Metric" ? "°C" : "°F";
    document.getElementById('tempDisplay').innerText = `${Math.round(data.main.temp)} ${tempSymbol}`;
    document.getElementById('conditionDisplay').innerText = data.weather[0].description.toUpperCase();

    updateTheme(data.weather[0].main);
    updateWeatherIcon(data.weather[0].main);
    updateDynamicBackground(data.weather[0].main);
}

function updateAQIUI(data) {
    if (!data || data.aqi === undefined) return;
    const el = document.getElementById('aqiDisplay');
    el.innerText = `AQI: ${data.aqi} (${data.category})`;
    el.style.backgroundColor = data.color;
    el.style.color = (data.aqi > 50 && data.aqi < 150) ? 'black' : 'white';

    updateCigaretteMetric(data);

    // Pollutant List
    const list = document.getElementById('pollutantList');
    list.innerHTML = '';
    const names = { pm2_5: "PM2.5", pm10: "PM10", co: "CO", no2: "NO2", o3: "Ozone", so2: "SO2" };
    const pollutants = data.components || data.pollutants || {};

    Object.entries(pollutants).forEach(([key, val]) => {
        if (names[key]) {
            const item = document.createElement('div');
            item.className = 'pollutant-item';
            const source = getPollutantSource(key);
            item.innerHTML = `<div><strong>${names[key]}</strong>: ${val} µg/m³</div><div style='font-size:0.75rem; opacity:0.6'>${source}</div>`;
            list.appendChild(item);
        }
    });

    if (data.aqi > 150) {
        updateStatus("⚠️ AIR QUALITY ALERT!", "red");
    }
}

function updateAQIForecastUI(data) {
    if (!data || !data.list) return;

    // 1. Predictive Chart
    const ctx = document.getElementById('aqiForecastChart').getContext('2d');
    const points = data.list.slice(0, 24); // next 72 hours (3-hour steps)
    const labels = points.map(p => new Date(p.dt * 1000).toLocaleTimeString([], { hour: '2-digit' }));

    // We need to calculate US AQI for each point in forecast
    const aqiVals = points.map(p => {
        const pm25 = p.components.pm2_5;
        const pm10 = p.components.pm10;
        // Simple approximation of the US AQI formula
        const pm25_aqi = pm25 <= 12 ? (pm25 / 12) * 50 : (pm25 / 35.4) * 100;
        return Math.round(pm25_aqi);
    });

    if (aqiForecastChart) aqiForecastChart.destroy();
    aqiForecastChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Predicted AQI',
                data: aqiVals,
                backgroundColor: aqiVals.map(v => v <= 50 ? '#00E400' : (v <= 100 ? '#FFFF00' : '#FF7E00')),
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { beginAtZero: true, grid: { display: false } }, x: { grid: { display: false } } },
            plugins: { legend: { display: false } }
        }
    });

    // 2. Time to Fresh Air logic
    const freshAirPoint = points.find(p => {
        const pm25 = p.components.pm2_5;
        return pm25 <= 12; // "Good" threshold approximation
    });

    const widget = document.getElementById('freshAirWidget');
    const display = document.getElementById('freshAirCountdown');

    if (freshAirPoint) {
        const now = new Date();
        const target = new Date(freshAirPoint.dt * 1000);
        const diffHrs = Math.max(0, Math.round((target - now) / 3600000));

        widget.classList.remove('hidden');
        display.innerText = diffHrs === 0 ? "Fresh air is here now! ✨" : `Fresh air expected in ~${diffHrs} hours.`;
    } else {
        widget.classList.add('hidden');
    }
}

function renderWeeklyForecast(data) {
    const container = document.getElementById('weeklyForecast');
    container.innerHTML = '';

    // Group forecast into daily chunks
    const daily = {};
    data.list.forEach(p => {
        const date = new Date(p.dt * 1000).toDateString();
        if (!daily[date]) daily[date] = [];
        daily[date].push(p);
    });

    Object.keys(daily).slice(0, 7).forEach(date => {
        const dayPoints = daily[date];
        const temps = dayPoints.map(p => p.main.temp);
        const high = Math.max(...temps);
        const low = Math.min(...temps);
        const condition = dayPoints[Math.floor(dayPoints.length / 2)].weather[0].main;
        const icon = getWeatherIcon(condition);
        const unit = currentUnits === "Metric" ? "°" : "°";

        const card = document.createElement('div');
        card.className = 'weekly-card';
        card.innerHTML = `
            <div class="date">${date.split(' ').slice(0, 3).join(' ')}</div>
            <div class="icon">${icon}</div>
            <div class="temp-high">${Math.round(high)}${unit}</div>
            <div class="temp-low">${Math.round(low)}${unit}</div>
        `;
        container.appendChild(card);
    });
}

function getWeatherIcon(cond) {
    const icons = {
        "Clear": "☀️", "Clouds": "☁️", "Rain": "🌧️", "Drizzle": "🌦️",
        "Thunderstorm": "⛈️", "Snow": "❄️", "Mist": "🌫️", "Haze": "🌫️", "Smoke": "💨"
    };
    return icons[cond] || "🌍";
}

function updateDynamicBackground(cond) {
    document.body.className = '';
    if (cond.includes('Clear')) document.body.classList.add('weather-clear');
    else if (cond.includes('Rain') || cond.includes('Drizzle')) document.body.classList.add('weather-rain');
    else if (cond.includes('Snow')) document.body.classList.add('weather-snow');
    else if (cond.includes('Storm')) document.body.classList.add('weather-storm');
}

function checkWeatherAlerts(data) {
    const banner = document.getElementById('alertsBanner');
    banner.classList.add('hidden');

    let alertText = "";
    if (data.main.temp > 35) alertText = "🔥 Extreme Heat Warning: Stay Hydrated!";
    else if (data.main.temp < 0) alertText = "❄️ Freeze Alert: Extreme Cold Detected!";

    if (alertText) {
        banner.innerText = alertText;
        banner.classList.remove('hidden');
    }
}

function toggleKioskMode() {
    document.body.classList.toggle('kiosk');
    updateStatus(document.body.classList.contains('kiosk') ? "Kiosk Mode Active" : "Dashboard Restored");
}

// --- V4 Health & Social Logic ---

function updateCigaretteMetric(data) {
    const pm25 = data.components.pm2_5 || 0;
    // Calculation: 22 micrograms/m3 is roughly equivalent to 1 cigarette per day
    const cigs = (pm25 / 22).toFixed(1);
    document.getElementById('cigaretteMetric').innerText = `🚬 Equivalent to ${cigs} cigarettes/day`;
}

function updateHealthInsights(data) {
    const advice = document.getElementById('healthAdvice');
    const aqi = data.aqi;

    if (aqi <= 50) advice.innerText = "🌟 Pristine air. Perfect for outdoor marathons and deep breathing exercises. No risks detected.";
    else if (aqi <= 100) advice.innerText = "🏃 Safe for most runners. Sensitive individuals (Asthma/COPD) should monitor for slight coughing.";
    else if (aqi <= 150) advice.innerText = "⚠️ High risk for Asthma. Keep windows closed and consider using an air purifier indoors. Limit heavy exertion.";
    else advice.innerText = "🚫 DANGER. Stay indoors. Outdoor activity at this level carries significant cardiac and respiratory risk.";
}

function getPollutantSource(key) {
    const sources = {
        pm2_5: "Car exhaust, wildfires, and power plants.",
        pm10: "Road dust, construction, and pollen.",
        co: "Incomplete combustion from vehicles/furnaces.",
        no2: "Heavy traffic and gas stoves.",
        o3: "Chemical reactions between smog and sunlight.",
        so2: "Burning of fossil fuels like coal and oil."
    };
    return sources[key] || "Common environmental pollutant.";
}

function logSymptom(type) {
    const log = { type, time: new Date().toLocaleString(), city: currentCityLabel };
    symptomLogs.unshift(log);
    localStorage.setItem('climaflow_symptoms', JSON.stringify(symptomLogs));
    renderSymptomLog();
    updateStatus(`Saved health log: ${type}`, "green");
}

function renderSymptomLog() {
    const container = document.getElementById('symptomLog');
    if (!container) return;
    container.innerHTML = symptomLogs.slice(0, 5).map(l => `
        <div class="log-entry"><strong>${l.type}</strong> - ${l.time} (${l.city})</div>
    `).join('');
}

async function reportObservation(type) {
    try {
        await fetch('/api/community/report', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type, lat: currentLat, lon: currentLon })
        });
        updateStatus(`🚀 neighborhood Alert: "${type}" Shared!`, "yellow");
        fetchCommunityAlerts();
    } catch (e) {
        console.error("Report failed:", e);
    }
}

async function fetchCommunityAlerts() {
    try {
        const resp = await fetch('/api/community/alerts');
        const reports = await resp.json();
        const list = document.getElementById('safeZonesList');
        // Prepend reports to the list
        reports.reverse().forEach(r => {
            const item = document.createElement('div');
            item.className = 'zone-item';
            item.innerHTML = `<span><strong>ALERT:</strong> ${r.type}</span> <span class="badge danger">${r.time}</span>`;
            list.prepend(item);
        });
    } catch (e) { console.warn("Social fetch failed"); }
}

async function syncIndoorSensor() {
    try {
        const resp = await fetch('/api/sensor/sync');
        const data = await resp.json();
        const widget = document.getElementById('freshAirWidget');
        const display = document.getElementById('freshAirCountdown');

        widget.classList.remove('hidden');
        display.innerHTML += `<br><span style="font-size:0.8rem; opacity:0.8">🏠 Indoor AQI: ${data.indoor_aqi} (${data.status}) via ${data.source}</span>`;
    } catch (e) { console.warn("Sensor sync failed"); }
}
function updateForecastChart(data) {
    if (!data || !data.list || !window.Chart) {
        console.warn("Chart data or library not ready");
        return;
    }
    const ctx = document.getElementById('forecastChart').getContext('2d');
    const points = data.list.slice(0, 8); // 24 hours
    const labels = points.map(p => new Date(p.dt * 1000).toLocaleTimeString([], { hour: '2-digit' }));
    const temps = points.map(p => p.main.temp);

    if (forecastChart) forecastChart.destroy();

    forecastChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: `Temp (${currentUnits === "Metric" ? "°C" : "°F"})`,
                data: temps,
                borderColor: '#4A90E2',
                backgroundColor: 'rgba(74, 144, 226, 0.2)',
                fill: true,
                tension: 0.4,
                pointRadius: 4,
                pointBackgroundColor: '#4A90E2'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: 'rgba(255,255,255,0.7)' } },
                x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: 'rgba(255,255,255,0.7)' } }
            },
            plugins: { legend: { display: false } }
        }
    });
}

function renderForecastTable(data) {
    const tbody = document.querySelector('#forecastTable tbody');
    tbody.innerHTML = '';
    const points = data.list.slice(0, 8);
    const unit = currentUnits === "Metric" ? "°C" : "°F";

    points.forEach(p => {
        const time = new Date(p.dt * 1000).toLocaleTimeString([], { hour: '2-digit' });
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${time}</td>
            <td>${Math.round(p.main.temp)}${unit}</td>
            <td>${p.weather[0].main}</td>
        `;
        tbody.appendChild(tr);
    });
}

async function fetchAIInsight(location, temp, cond, aqi, forecast) {
    const elInsight = document.getElementById('aiInsight');
    const elPredict = document.getElementById('aiPredictText');
    const elRecommend = document.getElementById('aiRecommendText');

    elInsight.innerText = "Consulting Gemini...";
    elPredict.innerText = "Analyzing forecast...";
    elRecommend.innerText = "Gathering suggestions...";

    try {
        const resp = await fetch(`/api/ai?location=${encodeURIComponent(location)}&temp=${temp}&cond=${cond}&aqi=${aqi}&forecast=${encodeURIComponent(forecast)}`);
        const data = await resp.json();

        if (data.error) {
            elInsight.innerText = `AI Error: ${data.error}`;
            elPredict.innerText = "Details in main insight.";
            elRecommend.innerText = "Details in main insight.";
            return;
        }

        const fullText = data.text || "Insight unavailable";
        elInsight.innerText = fullText;

        // Split or reuse text for side panel
        const parts = fullText.split(/\d\.\s/);
        if (parts.length >= 4) {
            elPredict.innerText = parts[1].trim();
            elRecommend.innerText = parts[3].trim();
        } else {
            elPredict.innerText = fullText;
            elRecommend.innerText = "See main insight for details.";
        }

    } catch (e) {
        elInsight.innerText = "Error fetching AI insight";
        elPredict.innerText = "Error.";
    }
}


function updateTheme(cond) {
    const theme = THEME_COLORS[cond] || THEME_COLORS.Default;
    document.documentElement.style.setProperty('--accent', theme.accent);
    // Subtle side-bar tint
    document.querySelector('.sidebar').style.borderLeft = `4px solid ${theme.accent}`;
}

function updateWeatherIcon(cond) {
    const icons = {
        "Clear": "☀️", "Clouds": "☁️", "Rain": "🌧️", "Drizzle": "🌦️",
        "Thunderstorm": "⛈️", "Snow": "❄️", "Mist": "🌫️", "Haze": "🌫️", "Smoke": "💨"
    };
    document.getElementById('weatherIcon').innerText = icons[cond] || "🌍";
}

function updateMapLayer(layer) {
    if (heatmapLayer) map.removeLayer(heatmapLayer);
    if (layer !== 'none') {
        const apiKey = "eb2327771f28b2455e2e8e97495b4e85"; // OpenWeather API Key
        heatmapLayer = L.tileLayer(`https://tile.openweathermap.org/map/${layer}/{z}/{x}/{y}.png?appid=${apiKey}`).addTo(map);
    }
}

function updateMapStyle(style) {
    if (!baseLayers) return;
    Object.values(baseLayers).forEach(layer => {
        if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    if (baseLayers[style]) {
        map.addLayer(baseLayers[style]);
    }
}

function toggleTraffic(show) {
    if (trafficLayer) map.removeLayer(trafficLayer);
    if (show) {
        // Using a publicly available traffic layer from TomTom (requires key usually, but dummy example here)
        // For actual functionality without complex API keys, OSM doesn't have native traffic.
        // We'll use a tile layer that visualizes traffic if available.
        updateStatus("Traffic layer activated (Global View)", "yellow");
        trafficLayer = L.tileLayer('https://mt0.google.com/vt?lyrs=h,traffic&x={x}&y={y}&z={z}').addTo(map);
    }
}

// --- Premium Features ---

function startVoiceSearch() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        updateStatus("Speech not supported", "orange");
        return;
    }
    const recognition = new SpeechRecognition();
    recognition.start();
    updateStatus("Listening...", "yellow");

    recognition.onresult = (e) => {
        const transcript = e.results[0][0].transcript;
        document.getElementById('cityInput').value = transcript;
        searchByCity(transcript);
    };

    recognition.onerror = () => updateStatus("Voice Error", "red");
}

function speakAIExplanation() {
    const text = document.getElementById('aiInsight').innerText;
    if (text.includes("Consulting")) return;
    const msg = new SpeechSynthesisUtterance(text);
    msg.rate = 1.0;
    window.speechSynthesis.speak(msg);
}

function exportReport() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    updateStatus("Generating PDF...");

    doc.setFontSize(22);
    doc.text("ClimaFlow Weather Report", 10, 20);

    doc.setFontSize(14);
    doc.text(`Location: ${currentCityLabel}`, 10, 35);
    doc.text(`Temperature: ${document.getElementById('tempDisplay').innerText}`, 10, 45);
    doc.text(`Condition: ${document.getElementById('conditionDisplay').innerText}`, 10, 55);
    doc.text(document.getElementById('aqiDisplay').innerText, 10, 65);

    doc.text("AI Outlook:", 10, 80);
    const splitText = doc.splitTextToSize(document.getElementById('aiInsight').innerText, 180);
    doc.text(splitText, 10, 90);

    doc.text("Generated on: " + new Date().toLocaleString(), 10, 280);

    doc.save(`${currentCityLabel}_Weather_Report.pdf`);
    updateStatus("Report Saved!", "green");
}

function saveFavorite() {
    if (!currentCityLabel || !currentLat) return;
    if (favorites.some(f => f.name === currentCityLabel)) {
        updateStatus("Already in favorites", "orange");
        return;
    }
    favorites.push({ name: currentCityLabel, lat: currentLat, lon: currentLon });
    localStorage.setItem('climaflow_favs', JSON.stringify(favorites));
    renderFavorites();
    updateStatus("Favorite Saved!", "green");
}

function renderFavorites() {
    const list = document.getElementById('favoritesList');
    list.innerHTML = '';
    favorites.forEach((fav, index) => {
        const item = document.createElement('div');
        item.className = 'favorite-item';
        item.innerHTML = `
            <span style="cursor:pointer" onclick="goToFavorite('${fav.name}', ${fav.lat}, ${fav.lon})">${fav.name}</span>
            <span class="remove-fav" onclick="removeFavorite(${index})">×</span>
        `;
        list.appendChild(item);
    });
}

window.goToFavorite = (name, lat, lon) => {
    searchByCoords(lat, lon, name);
};

window.removeFavorite = (index) => {
    favorites.splice(index, 1);
    localStorage.setItem('climaflow_favs', JSON.stringify(favorites));
    renderFavorites();
};

function updateStatus(msg, color = "gray") {
    const el = document.getElementById('statusLabel');
    el.innerText = msg;
    el.style.color = color;
}
