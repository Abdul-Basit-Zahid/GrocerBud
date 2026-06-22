/**
 * GrocerBud Store Registry — stores.js
 *
 * ⚠️  DEVELOPER REFERENCE ONLY — NOT LOADED AT RUNTIME.
 *
 * Chrome MV3 service workers do not reliably support importScripts().
 * The canonical, live copy of GROCERBUD_STORES lives inside background.js.
 * When adding or editing a store, update background.js directly.
 * This file exists purely as documentation and for IDE tooling / code search.
 *
 * SINGLE SOURCE OF TRUTH for every supported store.
 * Adding a new worldwide store (e.g. Walmart, Tesco, Carrefour) requires
 * ONLY appending one entry here. background.js, popup.js, and manifest.json
 * derive everything from this map automatically.
 *
 * Schema per entry:
 *   id          {string}  Unique machine key — used in storage and routing.
 *   name        {string}  Human-readable display name.
 *   domains     {string[]} URL substrings that identify the store's tab.
 *   script      {string}  Path to the content script relative to extension root.
 *   cartPath    {string}  Path to navigate to after all items are processed.
 *   searchUrl   {fn}      (query: string) => full search URL string.
 *   color       {string}  Accent hex used in progress UI per store.
 */

const GROCERBUD_STORES = [
  {
    id:       'naheed',
    name:     'Naheed.pk',
    domains:  ['naheed.pk'],
    script:   'content-scripts/naheed.js',
    cartPath: '/checkout/cart/',
    searchUrl: q => `/catalogsearch/result/?q=${encodeURIComponent(q)}`,
    color:    '#10b981',
  },
  {
    id:       'alfatah',
    name:     'Al-Fatah',
    domains:  ['alfatah.pk'],
    script:   'content-scripts/alfatah.js',
    cartPath: '/cart',
    searchUrl: q => `/search?q=${encodeURIComponent(q)}`,
    color:    '#3b82f6',
  },
  {
    id:       'pandamart',
    name:     'Pandamart',
    domains:  ['foodpanda.pk'],
    script:   'content-scripts/pandamart.js',
    cartPath: '/groceries',
    searchUrl: q => `/groceries?q=${encodeURIComponent(q)}`,
    color:    '#f43f5e',
  },
  // ── FUTURE STORES ────────────────────────────────────────────────────────
  // Uncomment and fill in to activate a new worldwide store.
  // {
  //   id:       'walmart',
  //   name:     'Walmart',
  //   domains:  ['walmart.com'],
  //   script:   'content-scripts/walmart.js',
  //   cartPath: '/cart',
  //   searchUrl: q => `/search?q=${encodeURIComponent(q)}`,
  //   color:    '#0071ce',
  // },
  // {
  //   id:       'tesco',
  //   name:     'Tesco',
  //   domains:  ['tesco.com'],
  //   script:   'content-scripts/tesco.js',
  //   cartPath: '/groceries/en-GB/trolley',
  //   searchUrl: q => `/groceries/en-GB/search?query=${encodeURIComponent(q)}`,
  //   color:    '#e31837',
  // },
  // {
  //   id:       'carrefour',
  //   name:     'Carrefour',
  //   domains:  ['carrefour.com', 'carrefoururecipes.sa'],
  //   script:   'content-scripts/carrefour.js',
  //   cartPath: '/en/cart',
  //   searchUrl: q => `/en/search?keyword=${encodeURIComponent(q)}`,
  //   color:    '#004a97',
  // },
];

// Export for use in background.js (service worker — no ES module syntax in MV3)
// background.js loads this via importScripts(); all other scripts access
// the global GROCERBUD_STORES array directly.
