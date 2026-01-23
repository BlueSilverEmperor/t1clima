// Performance Optimization Script for ClimaFlow

// ========== LAZY LOADING ==========
// Defer loading of non-critical features until needed
const lazyFeatures = {
    smellReporting: false,
    citizenShield: false,
    surfaceDeposition: false,
    maskMode: false,
    realFeel: false
};

function initFeatureOnDemand(featureName, initFunction) {
    if (!lazyFeatures[featureName]) {
        initFunction();
        lazyFeatures[featureName] = true;
    }
}

// ========== API CALL DEBOUNCING ==========
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// ========== REQUEST BATCHING ==========
class APIBatcher {
    constructor(batchDelay = 100) {
        this.queue = [];
        this.batchDelay = batchDelay;
        this.timeout = null;
    }

    add(endpoint, params, callback) {
        this.queue.push({ endpoint, params, callback });

        if (this.timeout) clearTimeout(this.timeout);

        this.timeout = setTimeout(() => {
            this.flush();
        }, this.batchDelay);
    }

    async flush() {
        if (this.queue.length === 0) return;

        const batch = [...this.queue];
        this.queue = [];

        // Group by endpoint
        const grouped = {};
        batch.forEach(item => {
            if (!grouped[item.endpoint]) grouped[item.endpoint] = [];
            grouped[item.endpoint].push(item);
        });

        // Execute batched requests
        for (const [endpoint, items] of Object.entries(grouped)) {
            try {
                const responses = await Promise.all(
                    items.map(item => fetch(`${endpoint}?${new URLSearchParams(item.params)}`))
                );
                const data = await Promise.all(responses.map(r => r.json()));

                items.forEach((item, idx) => {
                    if (item.callback) item.callback(data[idx]);
                });
            } catch (error) {
                console.error(`Batch request failed for ${endpoint}:`, error);
            }
        }
    }
}

const apiBatcher = new APIBatcher(150);

// ========== IMAGE LAZY LOADING ==========
function setupLazyImages() {
    const images = document.querySelectorAll('img[data-src]');

    const imageObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                const img = entry.target;
                img.src = img.dataset.src;
                img.removeAttribute('data-src');
                observer.unobserve(img);
            }
        });
    });

    images.forEach(img => imageObserver.observe(img));
}

// ========== LOCAL STORAGE CACHING ==========
class LocalCache {
    constructor(ttl = 300000) { // 5 minutes default
        this.ttl = ttl;
    }

    set(key, data) {
        const item = {
            data: data,
            timestamp: Date.now()
        };
        try {
            localStorage.setItem(`climaflow_${key}`, JSON.stringify(item));
        } catch (e) {
            console.warn('LocalStorage full, clearing old entries');
            this.cleanup();
        }
    }

    get(key) {
        try {
            const item = JSON.parse(localStorage.getItem(`climaflow_${key}`));
            if (!item) return null;

            if (Date.now() - item.timestamp > this.ttl) {
                localStorage.removeItem(`climaflow_${key}`);
                return null;
            }

            return item.data;
        } catch (e) {
            return null;
        }
    }

    cleanup() {
        const keys = Object.keys(localStorage);
        keys.forEach(key => {
            if (key.startsWith('climaflow_')) {
                try {
                    const item = JSON.parse(localStorage.getItem(key));
                    if (Date.now() - item.timestamp > this.ttl) {
                        localStorage.removeItem(key);
                    }
                } catch (e) {
                    localStorage.removeItem(key);
                }
            }
        });
    }
}

const localCache = new LocalCache(300000); // 5 min cache

// ========== OPTIMIZED FETCH WRAPPER ==========
async function optimizedFetch(url, options = {}) {
    // Check local cache first
    const cacheKey = url + JSON.stringify(options);
    const cached = localCache.get(cacheKey);

    if (cached) {
        console.log('Cache HIT:', url);
        return cached;
    }

    // Fetch with timeout
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000); // 10s timeout

    try {
        const response = await fetch(url, {
            ...options,
            signal: controller.signal
        });

        clearTimeout(timeout);

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();

        // Cache successful responses
        localCache.set(cacheKey, data);

        return data;
    } catch (error) {
        clearTimeout(timeout);
        if (error.name === 'AbortError') {
            console.error('Request timeout:', url);
        }
        throw error;
    }
}

// ========== THROTTLE MAP UPDATES ==========
let mapUpdateQueue = [];
let mapUpdateTimer = null;

function throttledMapUpdate(updateFunction) {
    mapUpdateQueue.push(updateFunction);

    if (mapUpdateTimer) return;

    mapUpdateTimer = setTimeout(() => {
        // Execute all queued updates in one batch
        mapUpdateQueue.forEach(fn => fn());
        mapUpdateQueue = [];
        mapUpdateTimer = null;
    }, 100); // 100ms throttle
}

// ========== PERFORMANCE MONITORING ==========
class PerformanceMonitor {
    constructor() {
        this.metrics = {};
    }

    start(label) {
        this.metrics[label] = performance.now();
    }

    end(label) {
        if (!this.metrics[label]) return;

        const duration = performance.now() - this.metrics[label];
        console.log(`⚡ ${label}: ${duration.toFixed(2)}ms`);
        delete this.metrics[label];

        return duration;
    }
}

const perfMonitor = new PerformanceMonitor();

// ========== INITIALIZATION ==========
document.addEventListener('DOMContentLoaded', () => {
    perfMonitor.start('Page Load');

    // Setup lazy image loading
    setupLazyImages();

    // Cleanup old cache on load
    localCache.cleanup();

    perfMonitor.end('Page Load');

    // Log performance metrics
    if (window.performance && window.performance.timing) {
        const timing = window.performance.timing;
        const loadTime = timing.loadEventEnd - timing.navigationStart;
        console.log(`📊 Total page load: ${loadTime}ms`);
    }
});

// Export for global use
window.ClimaFlowPerf = {
    debounce,
    apiBatcher,
    localCache,
    optimizedFetch,
    throttledMapUpdate,
    perfMonitor,
    initFeatureOnDemand
};
