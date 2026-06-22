// GrocerBud Background Service Worker — v1.1
// MV3-compliant: no importScripts(), registry inlined directly.

// ── Store Registry ────────────────────────────────────────────────────────
// SINGLE SOURCE OF TRUTH for routing & store validation.
// To add a new worldwide store, append one entry here AND add the matching
// content_scripts block + host_permission in manifest.json.
const GROCERBUD_STORES = [
  {
    id:          'naheed',
    name:        'Naheed.pk',
    domains:     ['naheed.pk'],
    script:      'content-scripts/naheed.js',
    cartPath:    '/checkout/cart/',
    searchParam: '/catalogsearch/result/?q=',
    color:       '#10b981',
  },
  {
    id:          'alfatah',
    name:        'Al-Fatah',
    domains:     ['alfatah.pk'],
    script:      'content-scripts/alfatah.js',
    cartPath:    '/cart',
    searchParam: '/search?q=',
    color:       '#3b82f6',
  },
  {
    id:          'pandamart',
    name:        'Pandamart',
    domains:     ['foodpanda.pk'],
    script:      'content-scripts/pandamart.js',
    cartPath:    '/groceries',
    searchParam: '/groceries?q=',
    color:       '#f43f5e',
  },
  // ── FUTURE STORES ─────────────────────────────────────────────────────
  // { id: 'walmart', name: 'Walmart', domains: ['walmart.com'],
  //   script: 'content-scripts/walmart.js', cartPath: '/cart',
  //   searchParam: '/search?q=', color: '#0071ce' },
];


// ── Lifecycle ─────────────────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(() => {
  console.log('[GrocerBud] Installed. Registered stores:', GROCERBUD_STORES.map(s => s.name).join(', '));
});

// ── Shared helper: POST to the local FastAPI backend ──────────────────────
async function callBackend(endpoint, body) {
  const res = await fetch(`http://127.0.0.1:8001${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ── Utility: resolve which store a tab URL belongs to ────────────────────
function storeForUrl(url) {
  if (!url) return null;
  return GROCERBUD_STORES.find(s => s.domains.some(d => url.includes(d))) || null;
}

// ── Message Router ────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {

  // aiParse: parse raw grocery text via DeepSeek
  if (request.action === 'aiParse') {
    callBackend('/api/parse', { text: request.text })
      .then(data => sendResponse({ success: true, data }))
      .catch(err  => sendResponse({ success: false, error: err.toString() }));
    return true;
  }

  // aiSimplify: broaden a failed search query via DeepSeek
  if (request.action === 'aiSimplify') {
    callBackend('/api/simplify', { text: request.text })
      .then(data => sendResponse({ success: true, data }))
      .catch(err  => sendResponse({ success: false, error: err.toString() }));
    return true;
  }

  // aiCompare: price-compare items across stores
  if (request.action === 'aiCompare') {
    callBackend('/api/compare', { items: request.items })
      .then(data => sendResponse({ success: true, data }))
      .catch(err  => sendResponse({ success: false, error: err.toString() }));
    return true;
  }

  // getStores: return the live registry to popup for dynamic UI
  if (request.action === 'getStores') {
    sendResponse({
      success: true,
      stores: GROCERBUD_STORES.map(({ id, name, domains, color }) => ({ id, name, domains, color })),
    });
    return false; // sync response
  }

  // resolveStore: given a tab URL, return the matching store descriptor
  if (request.action === 'resolveStore') {
    const store = storeForUrl(request.url);
    sendResponse({
      success: !!store,
      store: store ? { id: store.id, name: store.name, color: store.color } : null,
    });
    return false; // sync response
  }
});
