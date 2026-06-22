// GrocerBud Pandamart (Foodpanda) Content Script v2
// Foodpanda is a heavy React SPA — we avoid full page reloads wherever possible.
console.log('[GrocerBud] Pandamart script injected on:', window.location.href);

async function waitForEl(selector, timeout = 18000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const el = document.querySelector(selector);
    if (el) return el;
    await new Promise(r => setTimeout(r, 500));
  }
  return null;
}

async function waitForElGone(selector, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (!document.querySelector(selector)) return true;
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

/**
 * Dispatch React-compatible synthetic events so the SPA's controlled
 * <input> components pick up the programmatic value change.
 */
function setReactValue(el, value) {
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input',  { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// ── Search input selectors (Foodpanda updates these periodically) ─────────
const SEARCH_INPUT_SELECTORS = [
  'input[data-testid="search-input"]',
  'input[data-testid="groceries-search-input"]',
  'input[placeholder*="Search"]',
  'input[placeholder*="search"]',
  'input[name="q"]',
  '.search-input input',
  '#search-input',
];

// ── Product card selectors ────────────────────────────────────────────────
const PRODUCT_CARD_SELECTORS = [
  '[data-testid="product-card"]',
  '[data-testid="grocery-product-card"]',
  '.product-card',
  '[class*="ProductCard"]',
  '[class*="product-card"]',
  '[class*="item-card"]',
];

// ── Add-to-cart button selectors (the "+" button on product cards) ────────
const ADD_BTN_SELECTORS = [
  '[data-testid="product-add-button"]',
  '[data-testid="add-button"]',
  'button[aria-label="Add"]',
  'button[aria-label="add"]',
  '[class*="AddButton"]',
  '[class*="add-button"]',
  'button[class*="plus"]',
  'button[class*="Plus"]',
];

// ── ON EVERY PAGE LOAD: drive the state machine ───────────────────────────
chrome.storage.local.get(['isAutofilling', 'currentList', 'currentIndex', 'progressLog'], async (data) => {
  if (!data.isAutofilling || !data.currentList?.length) return;

  const idx = data.currentIndex;

  // All done?
  if (idx >= data.currentList.length) {
    chrome.storage.local.set({ isAutofilling: false }, () => {
      chrome.runtime.sendMessage({ action: 'autofillComplete', progressLog: data.progressLog });
      // Navigate to Pandamart groceries page (SPA root, no hard reload needed)
      window.location.href = '/groceries';
    });
    return;
  }

  const currentItem = data.currentList[idx];
  const itemName = currentItem.name;
  const itemQty  = currentItem.qty || 1;

  // User skipped this item?
  if (data.progressLog?.[idx]?.status === 'skipped') {
    console.log(`[GrocerBud] Pandamart: Skipping "${itemName}"`);
    data.currentIndex++;
    chrome.storage.local.set(data, () => navigateToNext(data));
    return;
  }

  // ── STATE 1: Use the SPA search input ────────────────────────────────
  // Foodpanda is a SPA — we try to use the in-page search first.
  // If we're already on a groceries/search page, we skip navigation.
  const alreadySearching = data.progressLog[idx]?.status === 'searching';

  if (!alreadySearching) {
    console.log(`[GrocerBud] Pandamart: Searching for "${itemName}"`);
    data.progressLog[idx].status = 'searching';
    chrome.storage.local.set({ progressLog: data.progressLog }, () => {
      chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
    });
  }

  // ── Try in-page SPA search (avoids full reload) ───────────────────────
  let searchInput = null;
  for (const sel of SEARCH_INPUT_SELECTORS) {
    searchInput = document.querySelector(sel);
    if (searchInput) break;
  }

  if (searchInput) {
    console.log(`[GrocerBud] Pandamart: Found search input, typing "${itemName}"`);
    searchInput.focus();
    setReactValue(searchInput, itemName);

    // Simulate Enter keypress to trigger the SPA search
    searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    searchInput.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    searchInput.dispatchEvent(new KeyboardEvent('keyup',   { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
  } else {
    // Fallback: navigate to Foodpanda's search URL structure
    console.log(`[GrocerBud] Pandamart: No search input found, navigating to search URL`);
    window.location.href = `/groceries?q=${encodeURIComponent(itemName)}`;
    return;
  }

  // ── STATE 2: Wait for product results to appear ───────────────────────
  console.log(`[GrocerBud] Pandamart: Waiting for product cards...`);

  const waitStart = Date.now();
  let firstCard = null;

  while (Date.now() - waitStart < 12000) {
    for (const sel of PRODUCT_CARD_SELECTORS) {
      const card = document.querySelector(sel);
      if (card) { firstCard = card; break; }
    }
    if (firstCard) break;

    // Detect "no results" messaging
    const noResults = document.querySelector(
      '[data-testid="empty-state"], [class*="empty-state"], [class*="no-results"], [class*="EmptyState"]'
    );
    if (noResults) {
      console.log(`[GrocerBud] Pandamart: No results UI detected for "${itemName}"`);
      break;
    }

    await new Promise(r => setTimeout(r, 500));
  }

  if (!firstCard) {
    // ── AI SIMPLIFY FALLBACK ──────────────────────────────────────────────
    const logEntry = data.progressLog[idx];
    if (!logEntry.aiSimplified) {
      console.log(`[GrocerBud] Pandamart: No results for "${itemName}" — asking AI to simplify...`);
      logEntry.aiSimplified = true;
      chrome.storage.local.set({ progressLog: data.progressLog }, () => {
        chrome.runtime.sendMessage({ action: 'aiSimplify', text: itemName }, (response) => {
          // Phase 1 guard: verify response integrity before accessing .simplified
          if (response && response.success && response.data && response.data.simplified && response.data.simplified !== itemName) {
            const newQuery = response.data.simplified;
            console.log(`[GrocerBud] Pandamart AI suggested: "${newQuery}"`);
            data.currentList[idx].name = newQuery;
            data.progressLog[idx].status = 'searching';
            chrome.storage.local.set(data, () => {
              chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
              window.location.href = `/groceries?q=${encodeURIComponent(newQuery)}`;
            });
          } else {
            data.progressLog[idx].status = 'not_found';
            data.currentIndex++;
            chrome.storage.local.set(data, () => navigateToNext(data));
          }
        });
      });
      return;
    }

    data.progressLog[idx].status = 'not_found';
    data.currentIndex++;
    chrome.storage.local.set(data, () => navigateToNext(data));
    return;
  }

  // Re-read storage — user may have skipped while we waited
  const fresh = await new Promise(r => chrome.storage.local.get(['progressLog'], r));
  if (fresh.progressLog?.[idx]?.status === 'skipped') {
    data.progressLog = fresh.progressLog;
    data.currentIndex++;
    chrome.storage.local.set(data, () => navigateToNext(data));
    return;
  }

  // ── STATE 3: Click "+" itemQty times on the first product card ────────
  console.log(`[GrocerBud] Pandamart: Found product card for "${itemName}", clicking Add x${itemQty}`);

  let addBtn = null;
  for (const sel of ADD_BTN_SELECTORS) {
    addBtn = firstCard.querySelector(sel);
    if (addBtn) break;
  }

  if (!addBtn) {
    // Try document-level fallback (some cards render the button outside the card node)
    for (const sel of ADD_BTN_SELECTORS) {
      addBtn = document.querySelector(sel);
      if (addBtn) break;
    }
  }

  if (!addBtn) {
    console.log(`[GrocerBud] Pandamart: Could not find Add button for "${itemName}"`);
    data.progressLog[idx].status = 'not_found';
    data.currentIndex++;
    chrome.storage.local.set(data, () => navigateToNext(data));
    return;
  }

  // Save state BEFORE clicking
  data.progressLog[idx].status = 'added';
  data.currentIndex++;
  await new Promise(r => chrome.storage.local.set(data, r));
  chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });

  // Click itemQty times with a short pause between clicks so the SPA can update its cart state
  console.log(`[GrocerBud] Pandamart 🛒 Clicking Add to Cart x${itemQty} for "${itemName}"`);
  for (let i = 0; i < itemQty; i++) {
    addBtn.click();
    if (i < itemQty - 1) await new Promise(r => setTimeout(r, 600));
  }

  await new Promise(r => setTimeout(r, 1800));
  navigateToNext(data);
});

function navigateToNext(data) {
  chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });

  if (data.currentIndex < data.currentList.length) {
    const next = data.currentList[data.currentIndex];
    if (data.progressLog[data.currentIndex]) {
      data.progressLog[data.currentIndex].status = 'searching';
      chrome.storage.local.set({ progressLog: data.progressLog });
      chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
    }
    // For SPA: navigate to search URL rather than full reload where possible
    setTimeout(() => {
      window.location.href = `/groceries?q=${encodeURIComponent(next.name)}`;
    }, 300);
  } else {
    chrome.storage.local.set({ isAutofilling: false }, () => {
      chrome.runtime.sendMessage({ action: 'autofillComplete', progressLog: data.progressLog });
      window.location.href = '/groceries';
    });
  }
}

// ── POPUP MESSAGE: startAutoFill ──────────────────────────────────────────
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'startAutoFill') {
    chrome.storage.local.get(['currentList', 'progressLog'], (data) => {
      if (data.currentList?.length > 0) {
        const first = data.currentList[0];
        if (data.progressLog[0]) data.progressLog[0].status = 'searching';
        chrome.storage.local.set({ progressLog: data.progressLog }, () => {
          chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
          window.location.href = `/groceries?q=${encodeURIComponent(first.name)}`;
        });
      }
    });
    sendResponse({ status: 'started' });
  }
});
