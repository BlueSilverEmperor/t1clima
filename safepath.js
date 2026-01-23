// ClimaFlow SafePath - Frontend Logic

// State Management
let map, control = null;
let hotspots = []; // Array of circle objects
let hotpsotsLayerGroup = null; // Layer group for easy toggling
let startMarker = null;
let endMarker = null;
let activeInput = 'end';
let transportMode = 'driving';

// MINIMAL INITIALIZATION - Only essential features
document.addEventListener('DOMContentLoaded', function () {
    console.log('🚀 Starting Safe Nav initialization...');

    // Set dark theme immediately
    document.documentElement.setAttribute('data-theme', 'dark');

    // Initialize map first
    try {
        initMap();
        console.log('✅ Map initialized');
    } catch (err) {
        console.error('❌ Map init failed:', err);
    }

    // Initialize voice control
    try {
        initVoiceControl();
        console.log('✅ Voice control initialized');
    } catch (err) {
        console.error('Voice control failed:', err);
    }

    // Initialize URL params
    try {
        initUrlParams();
        console.log('✅ URL params initialized');
    } catch (err) {
        console.error('URL params failed:', err);
    }

    // Initialize input handlers
    try {
        const startInput = document.getElementById('start');
        const endInput = document.getElementById('end');

        if (startInput) {
            startInput.oninput = (e) => fetchSuggestions(e.target.value, 'start-suggestions');
        }
        if (endInput) {
            endInput.oninput = (e) => fetchSuggestions(e.target.value, 'end-suggestions');
        }
        console.log('✅ Input handlers initialized');
    } catch (err) {
        console.error('Input handlers failed:', err);
    }

    console.log('✅ Safe Nav ready!');
});

// Social & Accessibility
function initUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const start = params.get('start');
    const end = params.get('end');

    if (start) document.getElementById('start').value = start;
    if (end) document.getElementById('end').value = end;

    if (start && end) {
        // Delay slightly for map init
        setTimeout(() => findSafePath(), 500);
    }
}

function shareRoute() {
    const start = document.getElementById('start').value;
    const end = document.getElementById('end').value;
    if (!start || !end) return showToast("Enter a route first to share", "warning");

    const url = `${window.location.protocol}//${window.location.host}${window.location.pathname}?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;

    navigator.clipboard.writeText(url).then(() => {
        showToast("Link copied to clipboard! 🔗", "success");
    }).catch(() => {
        showToast("Failed to copy link", "error");
    });
}

function readDirections() {
    const instructions = document.querySelectorAll('.instruction-step');

    if (instructions.length === 0) {
        showToast("No directions available. Please find a route first.", "warning");
        return;
    }

    // Stop any ongoing speech
    window.speechSynthesis.cancel();

    showToast(`Reading ${instructions.length} directions...`, "info");

    const utterance = new SpeechSynthesisUtterance();
    utterance.text = Array.from(instructions).map(el => el.innerText).join(". Then, ");
    utterance.rate = 0.9; // Slightly slower for clarity
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    utterance.onend = () => {
        showToast("Directions complete", "success");
    };

    utterance.onerror = (event) => {
        showToast("Voice guide error: " + event.error, "error");
    };

    window.speechSynthesis.speak(utterance);
}

// Toast Notification System
function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.style.cssText = "position: fixed; bottom: 20px; right: 20px; z-index: 9999; display: flex; flex-direction: column; gap: 10px;";
        document.body.appendChild(container);
    }

    const colors = { info: '#3b82f6', success: '#10b981', error: '#ef4444', warning: '#f59e0b' };
    const toast = document.createElement('div');
    toast.style.cssText = `
        background: rgba(15, 23, 42, 0.95);
        color: white;
        padding: 12px 20px;
        border-radius: 8px;
        border-left: 4px solid ${colors[type] || colors.info};
        box-shadow: 0 4px 15px rgba(0,0,0,0.3);
        font-size: 0.9rem;
        opacity: 0;
        transform: translateX(100%);
        transition: 0.3s ease;
        display: flex;
        align-items: center;
        gap: 10px;
    `;
    toast.innerHTML = `<span>${message}</span>`;

    container.appendChild(toast);

    // Animate in
    requestAnimationFrame(() => {
        toast.style.opacity = '1';
        toast.style.transform = 'translateX(0)';
    });

    // Auto dismiss
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// Voice Integration
function initVoiceControl() {
    const btn = document.getElementById('voiceBtn');
    if (!btn) return;

    if (!('webkitSpeechRecognition' in window)) {
        btn.style.display = 'none';
        return;
    }

    const recognition = new webkitSpeechRecognition();
    recognition.lang = 'en-US';
    recognition.continuous = false;

    btn.onclick = () => {
        recognition.start();
        showToast("Listening...", "info");
        btn.classList.add('listening');
    };

    recognition.onresult = (event) => {
        const cmd = event.results[0][0].transcript.toLowerCase();
        showToast(`Heard: "${cmd}"`, "success");
        btn.classList.remove('listening');
        processVoiceCommand(cmd);
    };

    recognition.onerror = (e) => {
        showToast("Voice Error: " + e.error, "error");
        btn.classList.remove('listening');
    };

    recognition.onend = () => btn.classList.remove('listening');
}

function processVoiceCommand(cmd) {
    if (cmd.includes("navigate to") || cmd.includes("go to")) {
        const dest = cmd.replace("navigate to", "").replace("go to", "").trim();
        document.getElementById('end').value = dest;
        showToast(`Destination set to ${dest}`, "info");
        // Start from current location if empty
        if (!document.getElementById('start').value) {
            useCurrentLocation('start');
        } else {
            findSafePath();
        }
    } else if (cmd.includes("start from")) {
        const start = cmd.replace("start from", "").trim();
        document.getElementById('start').value = start;
        showToast(`Start point set to ${start}`, "info");
    } else if (cmd.includes("optimize") || cmd.includes("find path")) {
        findSafePath();
    } else {
        // Default to entering into active input (or destination)
        document.getElementById('end').value = cmd;
    }
}

// Core Map Logic
function initMap() {
    map = L.map('map').setView([51.505, -0.09], 13);
    // Google Maps tiles
    L.tileLayer('http://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
        maxZoom: 20,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
        attribution: '&copy; Google Maps'
    }).addTo(map);

    // Map Click
    map.on('click', async (e) => {
        const lat = e.latlng.lat;
        const lon = e.latlng.lng;
        setWaypointMarker(lat, lon, activeInput);

        try {
            const resp = await fetch(`/api/reverse?lat=${lat}&lon=${lon}`);
            const data = await resp.json();
            const address = data.display_name || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
            document.getElementById(activeInput).value = address;
            activeInput = (activeInput === 'start') ? 'end' : 'start';
        } catch (err) { console.error(err); }
    });

    // Auto-locate start
    map.locate({ setView: true, maxZoom: 13 });
    map.on('locationfound', (e) => {
        document.getElementById('start').value = `${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)}`;
        showToast("Located you!", "success");
    });
}

// Draggable Markers & Interactions
function setWaypointMarker(lat, lon, type) {
    const iconColor = type === 'start' ? '#10b981' : '#ef4444';
    const iconHtml = `<div style='background-color:${iconColor}; width:12px; height:12px; border:2px solid white; border-radius:50%; box-shadow:0 0 5px rgba(0,0,0,0.5);'></div>`;

    // Remove existing marker if present
    if (type === 'start' && startMarker) map.removeLayer(startMarker);
    if (type === 'end' && endMarker) map.removeLayer(endMarker);

    const marker = L.marker([lat, lon], {
        draggable: true,
        icon: L.divIcon({ className: 'custom-div-icon', html: iconHtml, iconSize: [12, 12], iconAnchor: [6, 6] })
    }).addTo(map);

    if (type === 'start') startMarker = marker;
    else endMarker = marker;

    // Drag Event: Live Route Update
    marker.on('dragend', async (e) => {
        const newLat = e.target.getLatLng().lat;
        const newLon = e.target.getLatLng().lng;

        try {
            // Reverse geocode to update input
            const resp = await fetch(`/api/reverse?lat=${newLat}&lon=${newLon}`);
            const data = await resp.json();
            document.getElementById(type).value = data.display_name || `${newLat.toFixed(4)}, ${newLon.toFixed(4)}`;

            showToast(`${type === 'start' ? 'Start' : 'Destination'} updated`, "info");

            // Auto-recalculate if both points exist
            if (startMarker && endMarker) {
                findSafePath();
            }
        } catch (err) { console.error("Drag update failed", err); }
    });
}

async function findSafePath() {
    const startStr = document.getElementById('start').value;
    const endStr = document.getElementById('end').value;

    if (!startStr || !endStr) return showToast("Please enter both locations", "warning");

    showToast("Calculating optimal route...", "info");

    try {
        const q1 = await fetch(`/api/search?q=${encodeURIComponent(startStr)}`);
        const r1 = await q1.json();
        const q2 = await fetch(`/api/search?q=${encodeURIComponent(endStr)}`);
        const r2 = await q2.json();

        if (!r1[0] || !r2[0]) return showToast("Location not found", "error");

        if (control) map.removeControl(control);

        generateHotspots(r1[0], r2[0]);

        // Route Options Logic (Safely handle missing elements)
        const avoidTollsEl = document.getElementById('avoidTolls');
        const avoidHighwaysEl = document.getElementById('avoidHighways');
        const avoidTolls = avoidTollsEl ? avoidTollsEl.checked : false;
        const avoidHighways = avoidHighwaysEl ? avoidHighwaysEl.checked : false;

        let excludeParams = [];
        if (avoidTolls) excludeParams.push('toll');
        if (avoidHighways) excludeParams.push('motorway');

        control = L.Routing.control({
            waypoints: [
                L.latLng(r1[0].lat, r1[0].lon),
                L.latLng(r2[0].lat, r2[0].lon)
            ],
            router: L.Routing.osrmv1({
                serviceUrl: '/api/route/v1',
                profile: transportMode === 'transit' ? 'driving' : transportMode,
                alternatives: true,
                useHints: false,
                exclude: excludeParams.length > 0 ? excludeParams.join(',') : undefined
            }),
            lineOptions: {
                styles: [
                    { color: '#fbbf24', weight: 8, opacity: 0.5 },
                    { color: '#10b981', weight: 6, opacity: 0.9 }
                ],
                addWaypoints: false
            },
            createMarker: () => null,
            show: false
        }).on('routesfound', async function (e) {
            await handleRoutesFound(e.routes);
        }).on('routingerror', function (err) {
            showToast("Routing Error: Could not find path.", "error");
        }).addTo(map);

    } catch (e) {
        console.error(e);
        showToast("Error processing route: " + (e.message || e), "error");
    }
}

async function handleRoutesFound(routes) {
    console.log('🔍 handleRoutesFound called with routes:', routes);

    // Ensure hotspots is initialized
    if (!hotspots || !Array.isArray(hotspots)) {
        console.warn('⚠️ Hotspots not initialized, using empty array');
        hotspots = [];
    }

    // Prepare hotspots data for backend
    const hotspotData = hotspots.map(h => ({
        lat: h.getLatLng().lat,
        lon: h.getLatLng().lng,
        radius: h.getRadius()
    }));

    console.log('📍 Hotspots data:', hotspotData);

    // Calculate score for each route via Backend API
    const scoredPaths = await Promise.all(routes.map(async (r) => {
        try {
            const resp = await fetch('/api/analyze/exposure', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ route: r.coordinates, hotspots: hotspotData })
            });
            const data = await resp.json();
            return { route: r, score: data.score || 0 };
        } catch (e) {
            console.error("Analysis failed", e);
            return { route: r, score: 999 };
        }
    }));

    const safest = [...scoredPaths].sort((a, b) => a.score - b.score)[0];
    const fastest = [...scoredPaths].sort((a, b) => a.route.summary.totalTime - b.route.summary.totalTime)[0];

    const exposureReduction = Math.round(((fastest.score || 100) - safest.score) / (fastest.score || 100) * 100);

    console.log('📊 Route stats:', {
        distance: safest.route.summary.totalDistance / 1000,
        time: safest.route.summary.totalTime / 60,
        exposureReduction
    });

    // Update summary tiles
    const badge = document.getElementById('exposure');
    console.log('🛡️ Exposure badge element:', badge);
    if (badge) {
        const newText = exposureReduction > 10 ? `${exposureReduction}% CLEANER` : "OPTIMIZED";
        console.log('Setting exposure to:', newText);
        badge.innerText = newText;
        badge.style.background = "#10b981"; // Always green for optimized
    } else {
        console.error('❌ Exposure badge element NOT FOUND!');
    }

    const distEl = document.getElementById('dist');
    console.log('📏 Distance element:', distEl);
    if (distEl) {
        const newDist = (safest.route.summary.totalDistance / 1000).toFixed(1) + " km";
        console.log('Setting distance to:', newDist);
        distEl.innerText = newDist;
    } else {
        console.error('❌ Distance element NOT FOUND!');
    }

    const timeEl = document.getElementById('time');
    console.log('⏱️ Time element:', timeEl);
    if (timeEl) {
        const newTime = Math.round(safest.route.summary.totalTime / 60) + " mins";
        console.log('Setting time to:', newTime);
        timeEl.innerText = newTime;
    } else {
        console.error('❌ Time element NOT FOUND!');
    }

    updateCarbonSavings();

    // Display instructions and route info in AI Chat
    displayRouteInstructions(safest.route, exposureReduction, hotspots.length);

    // Update AI Chat with route insights
    updateAIChat(exposureReduction, safest.route.summary.totalDistance / 1000);

    showToast(`Route optimized by Python! ${exposureReduction}% cleaner air.`, "success");
    console.log('✅ handleRoutesFound completed');
}


// Global storage for route instructions (for voice guide)
let currentRouteInstructions = [];

function displayRouteInstructions(route, reduction, hotspotCount) {
    // Store instructions globally for voice guide
    currentRouteInstructions = route.instructions || [];

    const chatBox = document.getElementById('aiChat');
    if (!chatBox) return;

    // Create instructions display
    let instructionsHTML = `
        <div style="margin-bottom: 15px; padding: 12px; background: rgba(16, 185, 129, 0.1); border-radius: 8px; border-left: 3px solid #10b981;">
            <h4 style="margin: 0 0 8px 0; font-size: 0.9rem; color: #10b981;">🛡️ Safe Path Analysis</h4>
            <p style="font-size: 0.75rem; opacity: 0.8; margin: 0 0 8px 0;">Redirected to avoid ${hotspotCount} high-pollution zones.</p>
            <div style="font-size: 0.8rem;">
                <strong>Health Gain:</strong> ${reduction}% less particulate inhalation compared to standard routes.
            </div>
        </div>
    `;

    // Add turn-by-turn directions
    if (currentRouteInstructions.length > 0) {
        instructionsHTML += `
            <div style="margin-top: 10px;">
                <h4 style="margin: 0 0 8px 0; font-size: 0.85rem; color: #cbd5e1;">📍 Turn-by-Turn Directions</h4>
                <div style="max-height: 200px; overflow-y: auto;">
        `;

        currentRouteInstructions.forEach((step, index) => {
            instructionsHTML += `
                <div class="instruction-step" style="padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 0.75rem; line-height: 1.4;">
                    <span style="opacity: 0.6; margin-right: 6px;">${index + 1}.</span>${step.text}
                </div>
            `;
        });

        instructionsHTML += `
                </div>
            </div>
        `;
    }

    // Prepend to chat (instructions first, then AI insights will follow)
    chatBox.innerHTML = instructionsHTML + '<div id="ai-insights-section"></div>';
}




async function generateHotspots(p1, p2) {
    // Clear old
    if (hotpsotsLayerGroup) {
        map.removeLayer(hotpsotsLayerGroup);
    }
    hotspots = [];
    hotpsotsLayerGroup = L.layerGroup();

    try {
        const resp = await fetch(`/api/hotspots?lat=${p1.lat}&lon=${p1.lon}`);
        const points = await resp.json();
        points.forEach(pt => {
            const circle = L.circle([pt.lat, pt.lon], {
                color: 'red', fillColor: '#f03', fillOpacity: 0.1, radius: pt.radius, stroke: false
            }).bindPopup("Simulated Urban Pollution Spike");

            hotspots.push(circle); // Keep reference for calculation
            hotpsotsLayerGroup.addLayer(circle);
        });

        // Add to map if toggle is checked
        if (document.getElementById('showHotspots').checked) {
            hotpsotsLayerGroup.addTo(map);
        }
    } catch (e) { console.warn("Hotspot fetch failed"); }
}

function toggleHotspotsLayer(isVisible) {
    if (!hotpsotsLayerGroup) return;
    if (isVisible) {
        map.addLayer(hotpsotsLayerGroup);
        showToast("Pollution layer visible", "info");
    } else {
        map.removeLayer(hotpsotsLayerGroup);
        showToast("Pollution layer hidden", "info");
    }
}

// UI Helpers
function initTheme() {
    try {
        console.log('Initializing theme...');
        const themeToggle = document.getElementById('themeToggle');

        // Set default theme first
        const currentTheme = localStorage.getItem('theme') || 'dark';
        document.documentElement.setAttribute('data-theme', currentTheme);

        if (!themeToggle) {
            // Theme toggle not available on this page
            console.log('Theme toggle not found, using default dark theme');
            return;
        }

        // Only set innerText if element exists
        try {
            themeToggle.innerText = currentTheme === 'light' ? '🌙' : '☀️';
        } catch (err) {
            console.error('Error setting theme toggle text:', err);
            return;
        }

        themeToggle.onclick = () => {
            try {
                const theme = document.documentElement.getAttribute('data-theme');
                const newTheme = theme === 'dark' ? 'light' : 'dark';
                document.documentElement.setAttribute('data-theme', newTheme);
                localStorage.setItem('theme', newTheme);
                if (themeToggle) {
                    themeToggle.innerText = newTheme === 'light' ? '🌙' : '☀️';
                }
            } catch (err) {
                console.error('Error toggling theme:', err);
            }
        };
        console.log('Theme initialized successfully');
    } catch (err) {
        console.error('Error in initTheme:', err);
        // Ensure dark theme is set even if there's an error
        try {
            document.documentElement.setAttribute('data-theme', 'dark');
        } catch (e) {
            // Ignore
        }
    }
}

function initResizers() {
    const resizer = document.getElementById('resizer');
    const aiResizer = document.getElementById('aiResizer');
    const sidePanel = document.getElementById('sidePanel');
    const aiPanel = document.getElementById('aiPanel');

    let isResizingLeft = false;
    let isResizingRight = false;

    resizer.addEventListener('mousedown', () => { isResizingLeft = true; document.body.style.cursor = 'col-resize'; });
    aiResizer.addEventListener('mousedown', () => { isResizingRight = true; document.body.style.cursor = 'col-resize'; });

    document.addEventListener('mousemove', (e) => {
        if (isResizingLeft) {
            const width = e.clientX;
            if (width > 250 && width < 600) sidePanel.style.width = width + 'px';
        }
        if (isResizingRight) {
            const width = window.innerWidth - e.clientX;
            if (width > 250 && width < 600) aiPanel.style.width = width + 'px';
        }
    });

    document.addEventListener('mouseup', () => {
        isResizingLeft = false; isResizingRight = false;
        document.body.style.cursor = 'default';
    });
}

function setMode(mode, btn) {
    transportMode = mode;
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const start = document.getElementById('start').value;
    const end = document.getElementById('end').value;
    if (start && end) findSafePath();
}

function clearInput(id) {
    document.getElementById(id).value = '';
    if (id === 'start' && startMarker) map.removeLayer(startMarker);
    if (id === 'end' && endMarker) map.removeLayer(endMarker);
}

function useCurrentLocation(id) {
    map.locate({ setView: true, maxZoom: 14 });
    showToast("Locating you...", "info");
    map.once('locationfound', (e) => {
        const lat = e.latlng.lat;
        const lon = e.latlng.lng;
        document.getElementById(id).value = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
        setWaypointMarker(lat, lon, id);
        if (document.getElementById('start').value && document.getElementById('end').value) findSafePath();
    });
}

// Suggestions
async function fetchSuggestions(query, targetId) {
    const container = document.getElementById(targetId);
    if (query.length < 3) return container.style.display = 'none';

    try {
        const resp = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const data = await resp.json();
        container.innerHTML = '';
        if (data.length > 0) {
            container.style.display = 'block';
            data.forEach(place => {
                const div = document.createElement('div');
                div.className = 'suggestion-item';
                div.innerText = place.display_name;
                div.onclick = () => {
                    document.getElementById(targetId.replace('-suggestions', '')).value = place.display_name;
                    container.style.display = 'none';
                    const lat = parseFloat(place.lat); const lon = parseFloat(place.lon);
                    map.setView([lat, lon], 14);
                    setWaypointMarker(lat, lon, targetId.replace('-suggestions', ''));
                    findSafePath();
                };
                container.appendChild(div);
            });
        }
    } catch (e) { console.error(e); }
}


// Safe initialization of input handlers - moved to end of file
function initInputHandlers() {
    try {
        const startInput = document.getElementById('start');
        const endInput = document.getElementById('end');

        if (startInput) {
            startInput.oninput = (e) => fetchSuggestions(e.target.value, 'start-suggestions');
            console.log('✅ Start input handler initialized');
        } else {
            console.warn('⚠️ Start input not found');
        }

        if (endInput) {
            endInput.oninput = (e) => fetchSuggestions(e.target.value, 'end-suggestions');
            console.log('✅ End input handler initialized');
        } else {
            console.warn('⚠️ End input not found');
        }
    } catch (err) {
        console.error('❌ Error initializing input handlers:', err);
    }
}

// Initialize everything when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initInputHandlers);
} else {
    // DOM already loaded
    initInputHandlers();
}

window.onclick = (e) => {
    if (!e.target.classList.contains('suggestion-item')) {
        document.querySelectorAll('.suggestions').forEach(s => s.style.display = 'none');
    }
};

// Carbon & AI
async function updateCarbonSavings() {
    const distanceText = document.getElementById('dist').innerText;
    if (distanceText === "-- km" || !distanceText) return;
    const dist = parseFloat(distanceText);
    try {
        const resp = await fetch(`/api/carbon/calculate?distance=${dist}&mode=${transportMode}`);
        const data = await resp.json();

        const el = document.getElementById('carbon-saved');
        if (!el) return;

        if (transportMode === 'cycling') el.innerText = data.cycle_saved;
        else if (transportMode === 'walking') el.innerText = data.walk_saved;
        else if (transportMode === 'transit') {
            // Basic estimate for transit savings vs car
            const saved = (parseFloat(data.car) - parseFloat(data.transit)).toFixed(2);
            el.innerText = saved > 0 ? `${saved} kg Saved` : "0 kg";
        }
        else el.innerText = "0 kg"; // Driving

        // Color update
        el.style.color = transportMode === 'driving' ? '#cbd5e1' : '#10b981';

    } catch (err) { console.error(err); }
}

async function updateAIChat(exposureReduction, distance) {
    const insightsSection = document.getElementById('ai-insights-section');
    const chatBox = document.getElementById('aiChat');

    // Use insights section if available, otherwise use chatBox
    const targetEl = insightsSection || chatBox;
    if (!targetEl) return;

    const startStr = document.getElementById('start').value;
    const endStr = document.getElementById('end').value;

    // Show loading state
    targetEl.innerHTML = `<div style="opacity: 0.7; font-style: italic; margin-top: 10px;">🤖 Analyzing route safety...</div>`;

    try {
        const url = `/api/ai/route-insights?start=${encodeURIComponent(startStr)}&end=${encodeURIComponent(endStr)}&exposure=${exposureReduction}% CLEANER&distance=${distance.toFixed(1)}&mode=${transportMode}`;
        const resp = await fetch(url);
        const data = await resp.json();

        // Update with AI insights
        targetEl.innerHTML = `
            <div style="padding: 10px; background: rgba(16, 185, 129, 0.1); border-radius: 8px; border-left: 3px solid #10b981; line-height: 1.5; margin-top: 10px;">
                <strong style="color: #10b981;">🤖 AI Safety Advisor:</strong><br>
                <span style="margin-top: 5px; display: block; font-size: 0.85rem;">${data.text}</span>
            </div>
        `;
    } catch (err) {
        console.error('AI insights failed:', err);
        targetEl.innerHTML = `
            <div style="padding: 10px; background: rgba(59, 130, 246, 0.1); border-radius: 8px; border-left: 3px solid #3b82f6; margin-top: 10px;">
                <strong>Route Optimized!</strong><br>
                <span style="font-size: 0.85rem;">Your route avoids ${exposureReduction}% more pollution than standard routes. Stay safe!</span>
            </div>
        `;
    }
}
