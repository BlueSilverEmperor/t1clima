# ClimaFlow - Modern Dashboard Interface
import sys
import os
import json
import threading
import webbrowser
import ctypes
import requests
import customtkinter as ctk
import tkintermapview
from geopy.geocoders import Nominatim
import geocoder
from tkinter import messagebox
from dotenv import load_dotenv
import google.generativeai as genai

import matplotlib.pyplot as plt
from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg
import pyttsx3
import speech_recognition as sr
from datetime import datetime
from PIL import Image, ImageTk
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas as pdf_canvas
import time
import re
import subprocess
import atexit

load_dotenv()

# Backend API Helper Class
class BackendAPI:
    """Helper class to communicate with webpage.py backend"""
    def __init__(self, base_url="http://127.0.0.1:5000"):
        self.base_url = base_url
        self.backend_process = None
        self.connected = False
    
    def start_backend(self):
        """Auto-start webpage.py backend if not running"""
        try:
            response = requests.get(f"{self.base_url}/", timeout=2)
            if response.status_code == 200:
                self.connected = True
                print("✓ Backend already running")
                return True
        except:
            pass
        
        try:
            script_path = os.path.join(os.path.dirname(__file__), "program_webpage.py")
            if os.path.exists(script_path):
                self.backend_process = subprocess.Popen(
                    [sys.executable, script_path],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL
                )
                for _ in range(10):
                    time.sleep(0.5)
                    try:
                        response = requests.get(f"{self.base_url}/", timeout=1)
                        if response.status_code == 200:
                            self.connected = True
                            print("✓ Backend started successfully")
                            return True
                    except:
                        continue
        except Exception as e:
            print(f"✗ Failed to start backend: {e}")
        
        return False
    
    def stop_backend(self):
        if self.backend_process:
            self.backend_process.terminate()
            self.backend_process = None
    
    def get(self, endpoint, params=None):
        try:
            response = requests.get(f"{self.base_url}{endpoint}", params=params, timeout=10)
            return response.json()
        except Exception as e:
            print(f"API GET error: {e}")
            return {"error": str(e)}
    
    def post(self, endpoint, data=None):
        try:
            response = requests.post(f"{self.base_url}{endpoint}", json=data, timeout=10)
            return response.json()
        except Exception as e:
            print(f"API POST error: {e}")
            return {"error": str(e)}

backend_api = BackendAPI()

def cleanup_backend():
    backend_api.stop_backend()

atexit.register(cleanup_backend)

# Configuration
API_KEY = os.getenv("OPENWEATHERMAP_API_KEY", "YOUR_OPENWEATHERMAP_API_KEY")
GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY", "YOUR_GOOGLE_AI_STUDIO_API_KEY")

if GOOGLE_API_KEY != "YOUR_GOOGLE_AI_STUDIO_API_KEY":
    genai.configure(api_key=GOOGLE_API_KEY)
    model = genai.GenerativeModel('gemini-flash-latest')
else:
    model = None

def resource_path(relative_path):
    try:
        base_path = sys._MEIPASS
    except Exception:
        base_path = os.path.abspath(".")
    return os.path.join(base_path, relative_path)


class DashboardApp(ctk.CTk):
    def __init__(self):
        super().__init__()

        self.title("ClimaFlow - Air Quality Intelligence Dashboard")
        self.geometry("1600x900")
        
        # Modern dark theme
        ctk.set_appearance_mode("Dark")
        ctk.set_default_color_theme("blue")
        
        # Configure grid layout for dashboard
        self.grid_rowconfigure(0, weight=0)  # Top bar
        self.grid_rowconfigure(1, weight=0)  # Info cards row
        self.grid_rowconfigure(2, weight=1)  # Main content (map + chart)
        self.grid_rowconfigure(3, weight=0)  # Action cards row
        
        self.grid_columnconfigure(0, weight=2)  # Map column
        self.grid_columnconfigure(1, weight=1)  # Chart column
        
        # Data
        self.current_location = None
        self.current_weather = None
        
        # Build UI
        self.setup_top_bar()
        self.setup_info_cards()
        self.setup_main_content()
        self.setup_action_cards()
        
        # Start backend
        threading.Thread(target=backend_api.start_backend, daemon=True).start()
        
        # Maximize
        self.after(100, lambda: self.state("zoomed"))
        
        # Auto-locate
        self.after(2000, self.auto_locate)
    
    def auto_locate(self):
        """Auto-detect user location on launch"""
        try:
            g = geocoder.ip('me')
            if g.latlng:
                lat, lon = g.latlng
                self.current_location = (lat, lon)
                
                # Update map
                self.map_widget.set_position(lat, lon)
                self.map_widget.set_zoom(14)
                self.map_widget.set_marker(lat, lon, text=f"{g.city} (Current)")
                
                # Search bar text
                if g.city:
                    self.search_entry.delete(0, ct.END) if 'ct' in globals() else self.search_entry.delete(0, "end")
                    self.search_entry.insert(0, f"{g.city}, {g.country}")
                
                # Update data
                self.update_weather_data()
        except Exception as e:
            print(f"Auto-locate failed: {e}")

    def setup_top_bar(self):
        """Modern top navigation bar"""
        top_bar = ctk.CTkFrame(self, height=70, corner_radius=0, 
                              fg_color="#0B0E14")
        top_bar.grid(row=0, column=0, columnspan=2, sticky="ew", padx=0, pady=0)
        top_bar.grid_propagate(False)
        top_bar.grid_columnconfigure(1, weight=1)
        
        # Logo
        logo_label = ctk.CTkLabel(top_bar, text="🌍 ClimaFlow", 
                                  font=ctk.CTkFont(size=20, weight="bold"),
                                  text_color="#00F2FF")
        logo_label.grid(row=0, column=0, padx=20, pady=15, sticky="w")
        
        # Search bar
        search_frame = ctk.CTkFrame(top_bar, fg_color="transparent")
        search_frame.grid(row=0, column=1, padx=20, pady=15, sticky="ew")
        
        self.search_entry = ctk.CTkEntry(search_frame, 
                                        placeholder_text="🔍 Search any location...",
                                        height=40,
                                        width=400,
                                        corner_radius=20,
                                        border_width=2,
                                        border_color="#00F2FF")
        self.search_entry.pack(side="left", padx=10)
        self.search_entry.bind("<Return>", self.search_location)
        
        search_btn = ctk.CTkButton(search_frame, text="Search", width=100, height=40,
                                   corner_radius=20, fg_color="#00F2FF", text_color="#0B0E14",
                                   hover_color="#00B8C4",
                                   command=lambda: self.search_location(None))
        search_btn.pack(side="left")
        
        # Right actions
        actions_frame = ctk.CTkFrame(top_bar, fg_color="transparent")
        actions_frame.grid(row=0, column=2, padx=20, pady=15, sticky="e")
        
        btn_config = {"width": 40, "height": 40, "corner_radius": 20, 
                     "fg_color": "#1A1F26", "hover_color": "#252b36"}
        
        ctk.CTkButton(actions_frame, text="🎤", **btn_config).pack(side="left", padx=5)
        ctk.CTkButton(actions_frame, text="⚙️", **btn_config).pack(side="left", padx=5)
        ctk.CTkButton(actions_frame, text="✖", fg_color="#FF3D71", 
                     hover_color="#E63462", width=40, height=40, 
                     corner_radius=20, command=self.quit).pack(side="left", padx=5)
    
    def setup_info_cards(self):
        """Top row of info cards"""
        cards_frame = ctk.CTkFrame(self, fg_color="transparent", height=120)
        cards_frame.grid(row=1, column=0, columnspan=2, sticky="ew", padx=15, pady=(10, 5))
        cards_frame.grid_propagate(False)
        cards_frame.grid_columnconfigure((0,1,2,3), weight=1)
        
        # Card 1: Current Weather
        self.weather_card = self.create_info_card(cards_frame, "Current Weather", 
                                                  "--°C", "🌡️", "#00F2FF")
        self.weather_card.grid(row=0, column=0, padx=5, sticky="ew")
        
        # Card 2: AQI
        self.aqi_card = self.create_info_card(cards_frame, "Air Quality Index",
                                              "--", "💨", "#00FF95")
        self.aqi_card.grid(row=0, column=1, padx=5, sticky="ew")
        
        # Card 3: Mask Recommendation
        self.mask_card = self.create_info_card(cards_frame, "Mask Mode",
                                               "N/A", "😷", "#8b5cf6")
        self.mask_card.grid(row=0, column=2, padx=5, sticky="ew")
        
        # Card 4: Real-Feel
        self.realfeel_card = self.create_info_card(cards_frame, "Real-Feel",
                                                   "--/10", "🌡️", "#00F2FF")
        self.realfeel_card.grid(row=0, column=3, padx=5, sticky="ew")
    
    def create_info_card(self, parent, title, value, icon, color):
        """Create a modern info card"""
        card = ctk.CTkFrame(parent, corner_radius=12, fg_color="#1A1F26",
                           border_width=1, border_color="#334155")
        
        # Icon
        icon_label = ctk.CTkLabel(card, text=icon, font=ctk.CTkFont(size=32))
        icon_label.pack(side="left", padx=15, pady=10)
        
        # Text
        text_frame = ctk.CTkFrame(card, fg_color="transparent")
        text_frame.pack(side="left", fill="both", expand=True, pady=10)
        
        title_label = ctk.CTkLabel(text_frame, text=title, 
                                   font=ctk.CTkFont(size=11),
                                   text_color=("#64748b", "#94a3b8"))
        title_label.pack(anchor="w")
        
        value_label = ctk.CTkLabel(text_frame, text=value,
                                   font=ctk.CTkFont(size=24, weight="bold"),
                                   text_color=color)
        value_label.pack(anchor="w")
        
        # Store value label for updates
        card.value_label = value_label
        
        return card
    
    def setup_main_content(self):
        """Map and chart area"""
        # Map frame (left, larger)
        map_frame = ctk.CTkFrame(self, corner_radius=12, fg_color="#1A1F26",
                                border_width=1, border_color="#334155")
        map_frame.grid(row=2, column=0, sticky="nsew", padx=(15, 7.5), pady=10)
        
        map_label = ctk.CTkLabel(map_frame, text="🗺️ Map View",
                                font=ctk.CTkFont(size=14, weight="bold"))
        map_label.pack(pady=10)
        
        # Map widget
        self.map_widget = tkintermapview.TkinterMapView(map_frame, corner_radius=8)
        self.map_widget.pack(fill="both", expand=True, padx=10, pady=(0, 10))
        self.map_widget.set_tile_server("https://mt0.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}&s=Ga", max_zoom=22)  # Google Maps
        self.map_widget.set_position(12.97, 77.59)
        self.map_widget.set_zoom(12)
        
        # Chart frame (right, smaller)
        chart_frame = ctk.CTkFrame(self, corner_radius=12, fg_color="#1A1F26",
                                  border_width=1, border_color="#334155")
        chart_frame.grid(row=2, column=1, sticky="nsew", padx=(7.5, 15), pady=10)
        
        chart_label = ctk.CTkLabel(chart_frame, text="📊 Forecast & Trends",
                                   font=ctk.CTkFont(size=14, weight="bold"))
        chart_label.pack(pady=10)
        
        # Scrollable content
        self.chart_scroll = ctk.CTkScrollableFrame(chart_frame, fg_color="transparent")
        self.chart_scroll.pack(fill="both", expand=True, padx=10, pady=(0, 10))
    
    def setup_action_cards(self):
        """Bottom row of action cards"""
        cards_frame = ctk.CTkFrame(self, fg_color="transparent", height=100)
        cards_frame.grid(row=3, column=0, columnspan=2, sticky="ew", padx=15, pady=(5, 10))
        cards_frame.grid_propagate(False)
        cards_frame.grid_columnconfigure((0,1,2,3), weight=1)
        
        # Action cards
        self.create_action_card(cards_frame, "🗺️ Routes", "Safe Navigation",
                               "#00FF95", 0, self.open_route_planner)
        self.create_action_card(cards_frame, "🏭 Industry", "Attribution",
                               "#FF3D71", 1, self.show_industrial_data)
        self.create_action_card(cards_frame, "🏠 Air Score", "Real Estate",
                               "#00F2FF", 2, self.show_air_score)
    
    def create_action_card(self, parent, title, subtitle, color, col, command):
        """Create action card button"""
        card = ctk.CTkButton(parent, text=f"{title}\n{subtitle}",
                            corner_radius=12, height=80,
                            fg_color=color, hover_color=self.darken_color(color),
                            font=ctk.CTkFont(size=13, weight="bold"),
                            command=command)
        card.grid(row=0, column=col, padx=5, sticky="ew")
        return card

    def open_route_planner(self):
        """Open web-based safe navigation"""
        webbrowser.open("http://127.0.0.1:5000/safepath")
        
    def show_industrial_data(self):
        """Show industrial source attribution"""
        if not self.current_location:
            messagebox.showwarning("Location Needed", "Please search for a location first.")
            return
            
        lat, lon = self.current_location
        try:
            data = backend_api.get("/api/industrial/sources", {"lat": lat, "lon": lon})
            if data and "sources" in data:
                sources = data["sources"]
                msg = "🏭 Industrial Sources Nearby:\n\n"
                for source in sources:
                    msg += f"• {source['name']} ({source['type']})\n"
                    msg += f"  Distance: {source['distance_km']:.1f}km\n"
                    msg += f"  Impact: {source['pollution_contribution']}%\n\n"
                
                messagebox.showinfo("Industrial Attribution", msg)
                
                # Add markers to map
                for source in sources:
                    self.map_widget.set_marker(source['lat'], source['lon'], 
                                             text=f"{source['name']} ({source['type']})",
                                             marker_color_circle="red",
                                             marker_color_outside="black")
        except Exception as e:
            messagebox.showerror("Error", f"Failed to fetch industrial data: {e}")

    def show_air_score(self):
        """Show real estate air score"""
        if not self.current_location:
            messagebox.showwarning("Location Needed", "Please search for a location first.")
            return

        lat, lon = self.current_location
        try:
            data = backend_api.get("/api/realestate/air-score", {"lat": lat, "lon": lon})
            if "air_score" in data:
                score = data["air_score"]
                trend = data.get("10_year_trend", "Stable")
                msg = f"🏠 Real Estate Air Score\n\n"
                msg += f"Score: {score}/100\n"
                msg += f"Rating: {data.get('rating', 'Unknown')}\n"
                msg += f"10-Year Trend: {trend}\n\n"
                msg += "Recommendation: " + data.get("recommendation", "N/A")
                
                messagebox.showinfo("Air Score", msg)
        except Exception as e:
            messagebox.showerror("Error", f"Failed to fetch air score: {e}")

    def open_3d_view(self):
        """Open 3D visualization in browser"""
        webbrowser.open("http://127.0.0.1:5000/3dview")
    
    def darken_color(self, hex_color):
        """Darken a hex color by 10%"""
        hex_color = hex_color.lstrip('#')
        r, g, b = tuple(int(hex_color[i:i+2], 16) for i in (0, 2, 4))
        r, g, b = int(r * 0.9), int(g * 0.9), int(b * 0.9)
        return f"#{r:02x}{g:02x}{b:02x}"
    
    def search_location(self, event=None):
        """Search for location"""
        query = self.search_entry.get()
        if not query:
            return
        
        try:
            geolocator = Nominatim(user_agent="climaflow")
            location = geolocator.geocode(query)
            
            if location:
                self.current_location = (location.latitude, location.longitude)
                self.map_widget.set_position(location.latitude, location.longitude)
                self.map_widget.set_zoom(13)
                self.map_widget.set_marker(location.latitude, location.longitude, text=query)
                
                # Update cards
                self.update_weather_data()
            else:
                messagebox.showwarning("Not Found", f"Location '{query}' not found")
        except Exception as e:
            messagebox.showerror("Error", f"Search failed: {e}")
    
    def update_weather_data(self):
        """Update all dashboard cards with data"""
        if not self.current_location:
            return
        
        lat, lon = self.current_location
        
        # Update weather card
        try:
            url = f"http://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={API_KEY}&units=metric"
            response = requests.get(url, timeout=5)
            data = response.json()
            
            temp = data['main']['temp']
            desc = data['weather'][0]['description'].title()
            self.weather_card.value_label.configure(text=f"{int(temp)}°C")
        except:
            pass
        
        # Update AQI card
        try:
            aqi_data = backend_api.get("/api/aqi", {"lat": lat, "lon": lon})
            if "aqi" in aqi_data:
                self.aqi_card.value_label.configure(text=str(aqi_data['aqi']))
        except:
            pass
        
        # Update mask card
        try:
            mask_data = backend_api.get("/api/mask-recommendation", {"lat": lat, "lon": lon})
            if "mask_type" in mask_data:
                mask_type = mask_data['mask_type'].split()[0]  # First word
                self.mask_card.value_label.configure(text=mask_type)
        except:
            pass
        
        # Update real-feel card
        try:
            stress_data = backend_api.get("/api/respiratory-stress", {"lat": lat, "lon": lon})
            if "comfort_score" in stress_data:
                score = stress_data['comfort_score']
                self.realfeel_card.value_label.configure(text=f"{score}/10")
        except:
            pass


if __name__ == "__main__":
    app = DashboardApp()
    app.mainloop()
