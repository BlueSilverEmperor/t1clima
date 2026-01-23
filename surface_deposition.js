// Surface Deposition Forecast Integration

async function showSurfaceDepositionForecast(lat, lon) {
    try {
        const response = await fetch(`/api/surface-deposition?lat=${lat}&lon=${lon}`);
        const data = await response.json();

        // Create forecast widget
        const widget = document.createElement('div');
        widget.id = 'surfaceDepositionWidget';
        widget.style.cssText = `
            position: fixed;
            bottom: 20px;
            left: 20px;
            background: rgba(15, 23, 42, 0.98);
            padding: 25px;
            border-radius: 16px;
            z-index: 9996;
            min-width: 350px;
            max-width: 450px;
            box-shadow: 0 10px 40px rgba(0,0,0,0.5);
        `;

        // Risk level colors
        const riskColors = {
            'high': '#ef4444',
            'moderate': '#f59e0b',
            'low': '#10b981'
        };

        let html = `
            <h3 style="margin-top: 0; color: #3b82f6;">🧺 Surface Deposition Forecast</h3>
            <div style="font-size: 0.8rem; opacity: 0.7; margin-bottom: 15px;">
                Deposition Index: <strong>${data.deposition_index}</strong>
            </div>
        `;

        // Laundry Section
        html += `
            <div style="margin: 15px 0; padding: 15px; background: rgba(${data.laundry.risk_level === 'high' ? '239, 68, 68' :
                data.laundry.risk_level === 'moderate' ? '245, 158, 11' : '16, 185, 129'
            }, 0.1); border-radius: 10px; border-left: 4px solid ${riskColors[data.laundry.risk_level]};">
                <div style="font-weight: bold; margin-bottom: 8px; display: flex; align-items: center; gap: 8px;">
                    <span style="font-size: 1.2rem;">👕</span> Laundry
                </div>
                <div style="font-size: 0.85rem; line-height: 1.5; opacity: 0.95;">
                    ${data.laundry.message}
                </div>
                ${data.laundry.particles.length > 0 ? `
                    <div style="margin-top: 8px; font-size: 0.75rem; opacity: 0.7;">
                        High: ${data.laundry.particles.join(', ')}
                    </div>
                ` : ''}
            </div>
        `;

        // Car Wash Section
        html += `
            <div style="margin: 15px 0; padding: 15px; background: rgba(${data.car_wash.recommendation === 'wait' ? '239, 68, 68' : '16, 185, 129'
            }, 0.1); border-radius: 10px; border-left: 4px solid ${data.car_wash.recommendation === 'wait' ? '#ef4444' : '#10b981'
            };">
                <div style="font-weight: bold; margin-bottom: 8px; display: flex; align-items: center; gap: 8px;">
                    <span style="font-size: 1.2rem;">🚗</span> Car Wash
                </div>
                <div style="font-size: 0.85rem; line-height: 1.5; opacity: 0.95;">
                    ${data.car_wash.message}
                </div>
            </div>
        `;

        // 3-Day Forecast
        html += `
            <div style="margin-top: 15px;">
                <div style="font-weight: bold; margin-bottom: 10px; font-size: 0.85rem;">3-Day Forecast:</div>
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;">
        `;

        data.forecast.forEach(day => {
            const isRecommended = day.recommended;
            html += `
                <div style="padding: 10px; background: rgba(255,255,255,0.05); border-radius: 8px; text-align: center; border: 2px solid ${isRecommended ? '#10b981' : 'transparent'};">
                    <div style="font-size: 0.7rem; opacity: 0.7;">${day.day.substring(0, 3)}</div>
                    <div style="font-size: 0.75rem; margin-top: 4px;">${isRecommended ? '✅' : '⚠️'}</div>
                    <div style="font-size: 0.65rem; opacity: 0.6; margin-top: 2px;">${Math.round(day.deposition_index)}</div>
                </div>
            `;
        });

        html += `
                </div>
            </div>
        `;

        html += `
            <button onclick="this.parentElement.remove()" style="width: 100%; margin-top: 20px; padding: 10px; background: #3b82f6; border: none; border-radius: 8px; color: white; cursor: pointer; font-weight: bold;">
                Close
            </button>
        `;

        widget.innerHTML = html;

        // Remove old widget if exists
        const old = document.getElementById('surfaceDepositionWidget');
        if (old) old.remove();

        document.body.appendChild(widget);

        return data;
    } catch (error) {
        console.error('Failed to load surface deposition forecast:', error);
    }
}

// Add floating button to trigger forecast
function initSurfaceDepositionButton() {
    const btn = document.createElement('button');
    btn.id = 'surfaceDepositionBtn';
    btn.innerHTML = '🧺 Laundry & Car';
    btn.style.cssText = `
        position: fixed;
        bottom: 200px;
        right: 20px;
        z-index: 9999;
        background: #3b82f6;
        color: white;
        border: none;
        padding: 12px 20px;
        border-radius: 50px;
        font-weight: bold;
        cursor: pointer;
        box-shadow: 0 4px 15px rgba(59, 130, 246, 0.4);
    `;

    btn.onclick = () => {
        const lat = window.currentLat || 12.97;
        const lon = window.currentLon || 77.59;
        showSurfaceDepositionForecast(lat, lon);
    };

    document.body.appendChild(btn);
}

// Initialize on page load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSurfaceDepositionButton);
} else {
    initSurfaceDepositionButton();
}
