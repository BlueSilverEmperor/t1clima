// Mask Mode and Real-Feel AQI Integration

// ========== MASK MODE (PPE ADVISOR) ==========
async function showMaskRecommendation(lat, lon) {
    try {
        const response = await fetch(`/api/mask-recommendation?lat=${lat}&lon=${lon}`);
        const data = await response.json();

        const widget = document.createElement('div');
        widget.id = 'maskRecommendationWidget';
        widget.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: rgba(15, 23, 42, 0.98);
            padding: 30px;
            border-radius: 16px;
            z-index: 10002;
            min-width: 400px;
            max-width: 500px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.5);
        `;

        const riskColors = {
            'high': '#ef4444',
            'moderate': '#f59e0b',
            'low': '#10b981'
        };

        let html = `
            <h3 style="margin-top: 0; color: ${riskColors[data.risk_level]};">😷 Mask Recommendation</h3>
            <div style="margin: 20px 0; padding: 20px; background: rgba(${data.risk_level === 'high' ? '239, 68, 68' :
                data.risk_level === 'moderate' ? '245, 158, 11' : '16, 185, 129'
            }, 0.1); border-radius: 12px; border-left: 4px solid ${riskColors[data.risk_level]};">
                <div style="font-size: 0.8rem; opacity: 0.7; margin-bottom: 5px;">
                    Dominant Pollutant: <strong>${data.dominant_pollutant}</strong> (${data.dominant_value})
                </div>
                <div style="font-size: 1.1rem; font-weight: bold; margin: 10px 0;">
                    ${data.mask_type}
                </div>
                <div style="font-size: 0.9rem; line-height: 1.6; margin-top: 10px;">
                    ${data.message}
                </div>
            </div>
        `;

        // Effectiveness badge
        if (data.effectiveness_percent > 0) {
            html += `
                <div style="display: flex; align-items: center; gap: 10px; margin: 15px 0; padding: 12px; background: rgba(255,255,255,0.05); border-radius: 8px;">
                    <div style="flex: 1;">
                        <div style="font-size: 0.75rem; opacity: 0.7;">Effectiveness</div>
                        <div style="font-size: 1.2rem; font-weight: bold; color: #10b981;">${data.effectiveness_percent}%</div>
                    </div>
                    <div style="flex: 1;">
                        <div style="font-size: 0.75rem; opacity: 0.7;">Outdoor Limit</div>
                        <div style="font-size: 1.2rem; font-weight: bold; color: #3b82f6;">${data.outdoor_threshold_minutes} min</div>
                    </div>
                </div>
            `;
        }

        // Additional advice
        html += `
            <div style="margin: 15px 0; padding: 12px; background: rgba(59, 130, 246, 0.1); border-radius: 8px;">
                <div style="font-size: 0.75rem; font-weight: bold; margin-bottom: 5px; color: #3b82f6;">💡 Advice</div>
                <div style="font-size: 0.85rem; opacity: 0.9;">${data.additional_advice}</div>
            </div>
        `;

        // Alternatives
        if (data.alternatives && data.alternatives.length > 0) {
            html += `
                <div style="margin: 15px 0;">
                    <div style="font-size: 0.75rem; font-weight: bold; margin-bottom: 8px; opacity: 0.7;">Alternatives:</div>
                    <ul style="margin: 0; padding-left: 20px; font-size: 0.8rem; opacity: 0.9;">
                        ${data.alternatives.map(alt => `<li style="margin: 5px 0;">${alt}</li>`).join('')}
                    </ul>
                </div>
            `;
        }

        html += `
            <button onclick="this.parentElement.remove()" style="width: 100%; margin-top: 20px; padding: 12px; background: ${riskColors[data.risk_level]}; border: none; border-radius: 8px; color: white; cursor: pointer; font-weight: bold;">
                Got It
            </button>
        `;

        widget.innerHTML = html;

        const old = document.getElementById('maskRecommendationWidget');
        if (old) old.remove();

        document.body.appendChild(widget);

        return data;
    } catch (error) {
        console.error('Failed to load mask recommendation:', error);
    }
}

// ========== REAL-FEEL AIR QUALITY (RESPIRATORY STRESS) ==========
async function showRespiratoryStress(lat, lon) {
    try {
        const response = await fetch(`/api/respiratory-stress?lat=${lat}&lon=${lon}`);
        const data = await response.json();

        const widget = document.createElement('div');
        widget.id = 'respiratoryStressWidget';
        widget.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: rgba(15, 23, 42, 0.98);
            padding: 30px;
            border-radius: 16px;
            z-index: 10002;
            min-width: 400px;
            max-width: 500px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.5);
        `;

        // Color based on comfort score
        const comfortColor = data.comfort_score > 7 ? '#10b981' :
            data.comfort_score > 4 ? '#f59e0b' : '#ef4444';

        let html = `
            <h3 style="margin-top: 0; color: #3b82f6;">🌡️ Real-Feel Air Quality</h3>
            
            <div style="text-align: center; margin: 25px 0;">
                <div style="font-size: 3rem; font-weight: bold; color: ${comfortColor};">
                    ${data.comfort_score}
                </div>
                <div style="font-size: 0.9rem; opacity: 0.7; margin-top: 5px;">
                    Respiratory Comfort Score (1-10)
                </div>
                <div style="font-size: 0.75rem; opacity: 0.6; margin-top: 8px; font-style: italic;">
                    ${data.interpretation}
                </div>
            </div>
            
            <div style="margin: 20px 0; padding: 15px; background: rgba(${data.comfort_score > 7 ? '16, 185, 129' :
                data.comfort_score > 4 ? '245, 158, 11' : '239, 68, 68'
            }, 0.1); border-radius: 10px; border-left: 4px solid ${comfortColor};">
                <div style="font-size: 0.9rem; line-height: 1.5;">
                    ${data.recommendation}
                </div>
            </div>
        `;

        // Weather factors
        html += `
            <div style="margin: 20px 0;">
                <div style="font-weight: bold; margin-bottom: 10px; font-size: 0.85rem;">Weather Modifiers:</div>
                <div style="display: grid; gap: 10px;">
        `;

        Object.entries(data.modifiers).forEach(([key, mod]) => {
            const icon = key === 'humidity' ? '💧' : key === 'temperature' ? '🌡️' : '💨';
            const color = mod.factor > 1 ? '#ef4444' : mod.factor < 1 ? '#10b981' : '#64748b';

            html += `
                <div style="padding: 10px; background: rgba(255,255,255,0.05); border-radius: 8px; border-left: 3px solid ${color};">
                    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 5px;">
                        <span style="font-size: 1.2rem;">${icon}</span>
                        <span style="font-size: 0.75rem; font-weight: bold; text-transform: capitalize;">${key}</span>
                        <span style="margin-left: auto; font-size: 0.75rem; opacity: 0.7;">${mod.factor}x</span>
                    </div>
                    <div style="font-size: 0.75rem; opacity: 0.8; line-height: 1.4;">
                        ${mod.note}
                    </div>
                </div>
            `;
        });

        html += `</div></div>`;

        // Warnings
        if (data.warnings && data.warnings.length > 0) {
            html += `
                <div style="margin: 20px 0; padding: 15px; background: rgba(239, 68, 68, 0.1); border-radius: 8px; border: 1px solid rgba(239, 68, 68, 0.3);">
                    <div style="font-size: 0.75rem; font-weight: bold; margin-bottom: 8px; color: #ef4444;">⚠️ Warnings</div>
                    <ul style="margin: 0; padding-left: 20px; font-size: 0.8rem;">
                        ${data.warnings.map(w => `<li style="margin: 5px 0;">${w}</li>`).join('')}
                    </ul>
                </div>
            `;
        }

        html += `
            <button onclick="this.parentElement.remove()" style="width: 100%; margin-top: 20px; padding: 12px; background: #3b82f6; border: none; border-radius: 8px; color: white; cursor: pointer; font-weight: bold;">
                Close
            </button>
        `;

        widget.innerHTML = html;

        const old = document.getElementById('respiratoryStressWidget');
        if (old) old.remove();

        document.body.appendChild(widget);

        return data;
    } catch (error) {
        console.error('Failed to load respiratory stress:', error);
    }
}

// Add floating buttons
function initHealthAdvisors() {
    // Mask Mode button
    const maskBtn = document.createElement('button');
    maskBtn.id = 'maskModeBtn';
    maskBtn.innerHTML = '😷 Mask Mode';
    maskBtn.style.cssText = `
        position: fixed;
        bottom: 260px;
        right: 20px;
        z-index: 9999;
        background: #8b5cf6;
        color: white;
        border: none;
        padding: 12px 20px;
        border-radius: 50px;
        font-weight: bold;
        cursor: pointer;
        box-shadow: 0 4px 15px rgba(139, 92, 246, 0.4);
    `;
    maskBtn.onclick = () => {
        const lat = window.currentLat || 12.97;
        const lon = window.currentLon || 77.59;
        showMaskRecommendation(lat, lon);
    };
    document.body.appendChild(maskBtn);

    // Real-Feel AQI button
    const realFeelBtn = document.createElement('button');
    realFeelBtn.id = 'realFeelBtn';
    realFeelBtn.innerHTML = '🌡️ Real-Feel';
    realFeelBtn.style.cssText = `
        position: fixed;
        bottom: 320px;
        right: 20px;
        z-index: 9999;
        background: #06b6d4;
        color: white;
        border: none;
        padding: 12px 20px;
        border-radius: 50px;
        font-weight: bold;
        cursor: pointer;
        box-shadow: 0 4px 15px rgba(6, 182, 212, 0.4);
    `;
    realFeelBtn.onclick = () => {
        const lat = window.currentLat || 12.97;
        const lon = window.currentLon || 77.59;
        showRespiratoryStress(lat, lon);
    };
    document.body.appendChild(realFeelBtn);
}

// Initialize on page load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHealthAdvisors);
} else {
    initHealthAdvisors();
}
