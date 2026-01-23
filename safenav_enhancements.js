// ClimaFlow Safe Nav Enhancements

// ========== FEATURE 1: CUMULATIVE EXPOSURE DASHBOARD ==========
async function displayCumulativeExposure(routes, mode) {
    try {
        const response = await fetch('/api/safenav/cumulative-exposure', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ routes, mode })
        });
        const data = await response.json();

        // Create comparison widget
        const widget = document.createElement('div');
        widget.id = 'cumulativeExposureWidget';
        widget.style.cssText = `
            position: fixed;
            top: 100px;
            right: 20px;
            background: rgba(15, 23, 42, 0.98);
            padding: 20px;
            border-radius: 12px;
            z-index: 9997;
            min-width: 300px;
            max-width: 400px;
            box-shadow: 0 10px 40px rgba(0,0,0,0.5);
        `;

        let html = '<h3 style="margin-top: 0; color: #10b981;">📊 Cumulative Exposure</h3>';

        // Display each route
        data.routes.forEach((route, idx) => {
            const isFastest = idx === 0;
            const isCleanest = route.total_dose_micrograms === Math.min(...data.routes.map(r => r.total_dose_micrograms));

            html += `
                <div style="margin: 15px 0; padding: 12px; background: rgba(255,255,255,0.05); border-radius: 8px; border-left: 3px solid ${isCleanest ? '#10b981' : '#64748b'};">
                    <div style="font-weight: bold; margin-bottom: 5px;">
                        Route ${idx + 1} ${isFastest ? '⚡' : ''} ${isCleanest ? '🌿' : ''}
                    </div>
                    <div style="font-size: 0.85rem; opacity: 0.9;">
                        <strong>Dose:</strong> ${route.total_dose_micrograms} µg<br>
                        <strong>Cigarettes:</strong> ${route.cigarette_equivalent}<br>
                        <strong>Time:</strong> ${route.duration_minutes} min
                    </div>
                </div>
            `;
        });

        // Comparison message
        if (data.comparison) {
            html += `
                <div style="margin-top: 15px; padding: 15px; background: rgba(16, 185, 129, 0.1); border-radius: 8px; border: 1px solid rgba(16, 185, 129, 0.3);">
                    <div style="font-size: 0.9rem; line-height: 1.5;">
                        ${data.comparison.message}
                    </div>
                </div>
            `;
        }

        html += '<button onclick="this.parentElement.remove()" style="width: 100%; margin-top: 15px; padding: 8px; background: #64748b; border: none; border-radius: 6px; color: white; cursor: pointer;">Close</button>';

        widget.innerHTML = html;

        // Remove old widget if exists
        const old = document.getElementById('cumulativeExposureWidget');
        if (old) old.remove();

        document.body.appendChild(widget);
    } catch (error) {
        console.error('Failed to display cumulative exposure:', error);
    }
}

// ========== FEATURE 3: TEMPORAL REROUTING ==========
async function showFreshAirWindow() {
    try {
        const response = await fetch('/api/safenav/temporal-analysis');
        const data = await response.json();

        if (data.recommendations.length === 0) {
            showToast('Current time is optimal for air quality!', 'success');
            return;
        }

        const dialog = document.createElement('div');
        dialog.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: rgba(15, 23, 42, 0.98);
            padding: 30px;
            border-radius: 16px;
            z-index: 10001;
            min-width: 350px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.5);
        `;

        let html = '<h3 style="margin-top: 0; color: #3b82f6;">⏰ Fresh Air Window</h3>';
        html += `<p style="opacity: 0.8; font-size: 0.9rem;">Current pollution index: ${data.current_pollution_index}</p>`;

        data.recommendations.forEach(rec => {
            html += `
                <div style="margin: 15px 0; padding: 15px; background: rgba(59, 130, 246, 0.1); border-radius: 8px; border-left: 3px solid #3b82f6;">
                    <div style="font-weight: bold; margin-bottom: 5px;">Depart at ${rec.departure_time}</div>
                    <div style="font-size: 0.85rem; opacity: 0.9;">${rec.message}</div>
                </div>
            `;
        });

        html += '<button onclick="this.parentElement.remove()" style="width: 100%; margin-top: 15px; padding: 10px; background: #3b82f6; border: none; border-radius: 8px; color: white; cursor: pointer; font-weight: bold;">Got It</button>';

        dialog.innerHTML = html;
        document.body.appendChild(dialog);
    } catch (error) {
        console.error('Failed to analyze temporal pollution:', error);
    }
}

// ========== FEATURE 5: MICRO-CLIMATE POIs ==========
async function loadOxygenPockets(lat, lon) {
    try {
        const response = await fetch(`/api/safenav/poi-oxygen-pockets?lat=${lat}&lon=${lon}`);
        const pois = await response.json();

        // Remove old POI markers
        if (window.poiMarkers) {
            window.poiMarkers.forEach(marker => {
                if (map && map.removeLayer) map.removeLayer(marker);
            });
        }
        window.poiMarkers = [];

        // Add POI markers
        pois.forEach(poi => {
            if (map && L) {
                const icon = poi.type === 'park' ? '🌳' : poi.type === 'tunnel' ? '🚇' : '💨';
                const color = poi.air_quality_bonus > 0 ? '#10b981' : '#ef4444';

                const marker = L.marker([poi.lat, poi.lon], {
                    icon: L.divIcon({
                        className: 'poi-icon',
                        html: `<div style="font-size: 1.5rem; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.3));">${icon}</div>`,
                        iconSize: [30, 30],
                        iconAnchor: [15, 15]
                    })
                }).addTo(map);

                marker.bindPopup(`<strong>${poi.name}</strong><br>${poi.message}`);
                window.poiMarkers.push(marker);
            }
        });

        showToast(`Found ${pois.length} micro-climate zones`, 'info');
    } catch (error) {
        console.error('Failed to load oxygen pockets:', error);
    }
}

// ========== FEATURE 6: VEHICLE SYNC ==========
async function checkVehicleCommands(lat, lon) {
    try {
        const response = await fetch(`/api/safenav/vehicle-commands?lat=${lat}&lon=${lon}`);
        const command = await response.json();

        // Display command notification
        if (typeof showToast === 'function') {
            showToast(command.user_message, command.action === 'recirculate' ? 'warning' : 'success');
        }

        // In production, send OBD-II command via Bluetooth
        console.log('Vehicle Command:', command.obd2_command);

        return command;
    } catch (error) {
        console.error('Failed to get vehicle commands:', error);
    }
}

// ========== FEATURE 7: CITIZEN SHIELD ==========
function initCitizenShield() {
    // Create floating report button
    const reportBtn = document.createElement('button');
    reportBtn.id = 'citizenShieldBtn';
    reportBtn.innerHTML = '🚨 Report Obstacle';
    reportBtn.style.cssText = `
        position: fixed;
        bottom: 140px;
        right: 20px;
        z-index: 9999;
        background: #dc2626;
        color: white;
        border: none;
        padding: 12px 20px;
        border-radius: 50px;
        font-weight: bold;
        cursor: pointer;
        box-shadow: 0 4px 15px rgba(220, 38, 38, 0.4);
    `;
    document.body.appendChild(reportBtn);

    reportBtn.onclick = () => showCitizenShieldDialog();

    // Load and display active obstacles
    loadActiveObstacles();
    setInterval(loadActiveObstacles, 20000); // Refresh every 20s
}

function showCitizenShieldDialog() {
    const dialog = document.createElement('div');
    dialog.style.cssText = `
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background: rgba(15, 23, 42, 0.98);
        padding: 30px;
        border-radius: 16px;
        z-index: 10000;
        min-width: 300px;
        box-shadow: 0 20px 60px rgba(0,0,0,0.5);
    `;

    dialog.innerHTML = `
        <h3 style="margin-top: 0; color: #dc2626;">🚨 Report Pollution Obstacle</h3>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 20px 0;">
            <button class="obstacle-type" data-type="smoke">🔥 Smoke</button>
            <button class="obstacle-type" data-type="dust">💨 Dust</button>
            <button class="obstacle-type" data-type="fire">🚒 Fire</button>
            <button class="obstacle-type" data-type="traffic">🚗 Traffic Jam</button>
        </div>
        <p style="font-size: 0.75rem; opacity: 0.7;">Other users will be rerouted for 30 minutes</p>
        <button id="cancelObstacle" style="width: 100%; padding: 10px; background: #64748b; border: none; border-radius: 8px; color: white; cursor: pointer;">Cancel</button>
    `;

    document.body.appendChild(dialog);

    dialog.querySelectorAll('.obstacle-type').forEach(btn => {
        btn.style.cssText = 'padding: 15px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: white; cursor: pointer; font-size: 0.9rem;';
        btn.onclick = async () => {
            const type = btn.dataset.type;
            await submitObstacleReport(type);
            document.body.removeChild(dialog);
        };
    });

    document.getElementById('cancelObstacle').onclick = () => {
        document.body.removeChild(dialog);
    };
}

async function submitObstacleReport(type) {
    try {
        const response = await fetch('/api/safenav/report-obstacle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                type: type,
                lat: currentLat || 12.97,
                lon: currentLon || 77.59,
                description: ''
            })
        });
        const data = await response.json();
        if (typeof showToast === 'function') {
            showToast(`Obstacle reported! ${data.active_obstacles} active alerts.`, 'success');
        }
        loadActiveObstacles();
    } catch (error) {
        console.error('Failed to submit obstacle report:', error);
    }
}

async function loadActiveObstacles() {
    try {
        const response = await fetch('/api/safenav/active-obstacles');
        const obstacles = await response.json();

        // Remove old obstacle markers
        if (window.obstacleMarkers) {
            window.obstacleMarkers.forEach(marker => {
                if (map && map.removeLayer) map.removeLayer(marker);
            });
        }
        window.obstacleMarkers = [];

        // Add obstacle markers
        obstacles.forEach(obstacle => {
            if (map && L) {
                const circle = L.circle([obstacle.lat, obstacle.lon], {
                    color: '#dc2626',
                    fillColor: '#dc2626',
                    fillOpacity: 0.3,
                    radius: 300
                }).addTo(map);

                const timeLeft = Math.round((obstacle.expires_at - Date.now() / 1000) / 60);
                circle.bindPopup(`<strong>⚠️ ${obstacle.type.toUpperCase()}</strong><br>Expires in ${timeLeft} min`);
                window.obstacleMarkers.push(circle);
            }
        });
    } catch (error) {
        console.error('Failed to load active obstacles:', error);
    }
}

// Initialize Safe Nav enhancements when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        if (typeof map !== 'undefined') {
            initCitizenShield();
        }
    });
} else {
    if (typeof map !== 'undefined') {
        initCitizenShield();
    }
}
