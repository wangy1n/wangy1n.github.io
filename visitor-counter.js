(function () {
    'use strict';

    var container = document.getElementById('site-visit-counter');
    var views = document.getElementById('site-total-views');
    var visitors = document.getElementById('site-total-visitors');
    var endpoint = window.VISITOR_COUNTER_CONFIG && window.VISITOR_COUNTER_CONFIG.endpoint;
    if (!container || !views || !visitors || !endpoint) return;

    var localPreview = location.protocol === 'file:' ||
        location.hostname === 'localhost' || location.hostname === '127.0.0.1';

    try {
        var base = new URL(endpoint);
        if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname))) return;
    } catch (_) { return; }

    var visitorKey = 'yin-wang-visitor-id-v1';
    var cacheKey = 'yin-wang-visit-totals-v1:' + base.origin;
    var uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    function valid(data) {
        return data && Number.isSafeInteger(data.totalViews) && data.totalViews >= 0 &&
            Number.isSafeInteger(data.visitors) && data.visitors >= 0;
    }
    function show(data, cached) {
        views.textContent = data.totalViews.toLocaleString('en-US');
        visitors.textContent = data.visitors.toLocaleString('en-US');
        container.title = cached ? 'Last successful update: ' + new Date(data.savedAt).toLocaleString() : 'Site visit statistics';
        container.style.display = '';
    }

    try {
        var cached = JSON.parse(localStorage.getItem(cacheKey));
        if (valid(cached) && Number.isFinite(cached.savedAt)) show(cached, true);
    } catch (_) { /* Statistics still work when browser storage is unavailable. */ }

    if (!window.crypto || typeof window.crypto.randomUUID !== 'function') return;
    var visitorId;
    try { visitorId = localStorage.getItem(visitorKey); } catch (_) {}
    if (!uuidPattern.test(visitorId || '')) {
        visitorId = window.crypto.randomUUID();
        try { localStorage.setItem(visitorKey, visitorId); } catch (_) {}
    }
    // Keep the same event ID across retries so a slow response cannot count twice.
    var payload = JSON.stringify({ visitorId: visitorId, eventId: window.crypto.randomUUID() });

    async function recordVisit() {
        // Local previews read the current total without recording test page loads.
        if (localPreview) {
            try {
                var localResult = await fetch(new URL('/api/stats', base.origin), {
                    method: 'GET',
                    credentials: 'omit',
                    cache: 'no-store'
                });
                if (!localResult.ok) return;
                var localData = await localResult.json();
                if (valid(localData)) show(localData, false);
            } catch (_) { /* Keep the local preview quiet when the API is unavailable. */ }
            return;
        }
        for (var attempt = 0; attempt < 2; attempt++) {
            var controller = new AbortController();
            var timer = setTimeout(function () { controller.abort(); }, 8000);
            try {
                var result = await fetch(new URL('/api/visit', base.origin), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: payload,
                    credentials: 'omit',
                    cache: 'no-store',
                    signal: controller.signal
                });
                if (!result.ok) {
                    if (result.status >= 400 && result.status < 500 && result.status !== 429) return;
                    throw new Error('Statistics unavailable');
                }
                var data = await result.json();
                if (!valid(data)) throw new Error('Invalid statistics');
                show(data, false);
                try { localStorage.setItem(cacheKey, JSON.stringify({ ...data, savedAt: Date.now() })); } catch (_) {}
                return;
            } catch (_) {
                if (attempt === 0) await new Promise(function (resolve) { setTimeout(resolve, 1000); });
            } finally {
                clearTimeout(timer);
            }
        }
    }
    recordVisit();
}());
