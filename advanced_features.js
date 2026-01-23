// ClimaFlow Advanced Features Integration

// ========== FEATURE 4: SMELL-SOURCING ==========
function initSmellReporting() {
    // Create floating report button
    const reportBtn = document.createElement('button');
    reportBtn.id = 'smellReportBtn';
    reportBtn.innerHTML = '👃 Report Smell';
    reportBtn.style.cssText = `
        position: fixed;
        bottom: 80px;
        right: 20px;
        z-index: 9999;
        background: #ef4444;
        color: white;
        border: none;
        padding: 12px 20px;
        border-radius: 50px;
        font-weight: bold;
        cursor: pointer;
        box-shadow: 0 4px 15px rgba(239, 68, 68, 0.4);
    `;
    document.body.appendChild(reportBtn);

    reportBtn.onclick = () => showSmellReportDialog();

    // Load and display alert zones
    loadOdorAlerts();
    setInterval(loadOdorAlerts, 30000); // Refresh every 30s
}

function showSmellReportDialog() {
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
        <h3 style="margin-top: 0; color: #ef4444;">Report an Odor</h3>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 20px 0;">
            <button class="odor-type" data-type="Chemical">🧪 Chemical</button>
            <button class="odor-type" data-type="Smoke">🔥 Smoke</button>
            <button class="odor-type" data-type="Garbage">🗑️ Garbage</button>
            <button class="odor-type" data-type="Fresh">🌿 Fresh</button>
        </div>
        <button id="cancelReport" style="width: 100%; padding: 10px; background: #64748b; border: none; border-radius: 8px; color: white; cursor: pointer;">Cancel</button>
    `;

    document.body.appendChild(dialog);

    dialog.querySelectorAll('.odor-type').forEach(btn => {
        btn.style.cssText = 'padding: 15px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: white; cursor: pointer; font-size: 0.9rem;';
        btn.onclick = async () => {
            const type = btn.dataset.type;
            await submitOdorReport(type);
            document.body.removeChild(dialog);
        };
    });

    document.getElementById('cancelReport').onclick = () => {
        document.body.removeChild(dialog);
    };
}

async function submitOdorReport(type) {
    try {
        const response = await fetch('/api/odor/report', {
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
            showToast(`Odor report submitted! ID: ${data.id}`, 'success');
        } else {
            alert('Report submitted successfully!');
        }
        loadOdorAlerts();
    } catch (error) {
        console.error('Failed to submit odor report:', error);
    }
}

async function loadOdorAlerts() {
    try {
        const response = await fetch('/api/odor/alerts');
        const alerts = await response.json();

        // Remove old alert zones
        if (window.odorAlertLayers) {
            window.odorAlertLayers.forEach(layer => {
                if (map && map.removeLayer) map.removeLayer(layer);
            });
        }
        window.odorAlertLayers = [];

        // Add new alert zones
        alerts.forEach(alert => {
            if (map && L) {
                const circle = L.circle([alert.lat, alert.lon], {
                    color: alert.severity === 'high' ? '#dc2626' : '#f59e0b',
                    fillColor: alert.severity === 'high' ? '#dc2626' : '#f59e0b',
                    fillOpacity: 0.2,
                    radius: 800
                }).addTo(map);

                circle.bindPopup(`<strong>Citizen Alert</strong><br>${alert.type}<br>${alert.count} reports`);
                window.odorAlertLayers.push(circle);
            }
        });
    } catch (error) {
        console.error('Failed to load odor alerts:', error);
    }
}

// ========== FEATURE 3: COMMUTE BREATH CALCULATOR ==========
async function calculateCommuteBreath(route, mode, duration) {
    try {
        const response = await fetch('/api/commute/inhaled-dose', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                route: route,
                mode: mode,
                duration_minutes: duration
            })
        });
        const data = await response.json();

        // Update UI
        const cigaretteEl = document.getElementById('cigaretteCount');
        const healthEl = document.getElementById('healthImpact');

        if (cigaretteEl) {
            cigaretteEl.innerText = data.cigarette_equivalent;
            cigaretteEl.style.color = data.cigarette_equivalent > 3 ? '#dc2626' : '#f59e0b';
        }
        if (healthEl) {
            healthEl.innerText = data.health_impact;
        }

        // Show the widget
        const widget = document.getElementById('breathCalculator');
        if (widget) widget.style.display = 'block';

        return data;
    } catch (error) {
        console.error('Failed to calculate breath impact:', error);
    }
}

// ========== FEATURE 5: INDUSTRIAL ATTRIBUTION ==========
async function loadIndustrialAttribution(lat, lon, windDeg) {
    try {
        const response = await fetch(`/api/wind/attribution?lat=${lat}&lon=${lon}&wind_deg=${windDeg}`);
        const attributions = await response.json();

        // Remove old arrows
        if (window.blameArrows) {
            window.blameArrows.forEach(arrow => {
                if (map && map.removeLayer) map.removeLayer(arrow);
            });
        }
        window.blameArrows = [];

        // Add blame arrows
        attributions.forEach(attr => {
            if (map && L && attr.contribution_percent > 10) {
                // Fetch facility location
                fetch(`/api/industrial/sources?lat=${lat}&lon=${lon}`)
                    .then(r => r.json())
                    .then(facilities => {
                        const facility = facilities.find(f => f.name === attr.facility);
                        if (facility) {
                            const arrow = L.polyline(
                                [[facility.lat, facility.lon], [lat, lon]],
                                {
                                    color: '#dc2626',
                                    weight: 3,
                                    opacity: attr.contribution_percent / 100,
                                    dashArray: '10, 10'
                                }
                            ).addTo(map);

                            arrow.bindPopup(`<strong>${attr.facility}</strong><br>${attr.contribution_percent}% contribution`);
                            window.blameArrows.push(arrow);
                        }
                    });
            }
        });
    } catch (error) {
        console.error('Failed to load industrial attribution:', error);
    }
}

// ========== FEATURE 1: AIR GUARD ==========
async function checkAirGuardRules(aqi, pm25) {
    try {
        const response = await fetch('/api/agent/check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ aqi, pm25 })
        });
        const data = await response.json();

        if (data.triggered && data.actions.length > 0) {
            console.log('Air Guard triggered:', data.actions);
            // Show notification
            if (typeof showToast === 'function') {
                showToast(`🤖 Air Guard: ${data.actions.length} automation(s) triggered`, 'warning');
            }
        }
    } catch (error) {
        console.error('Failed to check Air Guard rules:', error);
    }
}

// ========== FEATURE 6: REAL ESTATE AIR SCORE ==========
async function getPropertyAirScore(lat, lon) {
    try {
        const response = await fetch(`/api/realestate/air-score?lat=${lat}&lon=${lon}`);
        const score = await response.json();

        // Display score
        const scoreDisplay = document.createElement('div');
        scoreDisplay.style.cssText = `
            position: fixed;
            top: 80px;
            right: 20px;
            background: rgba(15, 23, 42, 0.95);
            padding: 20px;
            border-radius: 12px;
            z-index: 9998;
            min-width: 250px;
        `;
        scoreDisplay.innerHTML = `
            <h3 style="margin-top: 0; color: #10b981;">🏠 Air Health Score</h3>
            <div style="font-size: 2rem; font-weight: bold; text-align: center; margin: 15px 0;">
                ${score['10_year_score']}/10
            </div>
            <div style="font-size: 0.8rem; opacity: 0.7;">
                <strong>Unhealthy Days/Year:</strong> ${score.unhealthy_days_per_year}<br>
                <strong>Trend:</strong> ${score.trend}<br><br>
                <strong>Risk Factors:</strong><br>
                ${score.risk_factors.map(f => `• ${f}`).join('<br>')}
            </div>
            <button onclick="this.parentElement.remove()" style="width: 100%; margin-top: 15px; padding: 8px; background: #64748b; border: none; border-radius: 6px; color: white; cursor: pointer;">Close</button>
        `;
        document.body.appendChild(scoreDisplay);

        return score;
    } catch (error) {
        console.error('Failed to get air score:', error);
    }
}

// Initialize features when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        if (typeof map !== 'undefined') {
            initSmellReporting();
        }
    });
} else {
    if (typeof map !== 'undefined') {
        initSmellReporting();
    }
}
