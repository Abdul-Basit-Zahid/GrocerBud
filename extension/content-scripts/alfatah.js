// GrocerBud Alfatah.pk Content Script v2
console.log("[GrocerBud] Alfatah script injected on:", window.location.href);

async function waitForEl(selector, timeout = 18000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const el = document.querySelector(selector);
    if (el) return el;
    await new Promise(r => setTimeout(r, 400));
  }
  return null;
}

/** Dispatch native input + change events so React/Vue/Alpine bindings fire */
function setNativeValue(el, value) {
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (nativeInputValueSetter) {
    nativeInputValueSetter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input',  { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// ── ON EVERY PAGE LOAD: drive the state machine ──────────────────────────
chrome.storage.local.get(['isAutofilling', 'currentList', 'currentIndex', 'progressLog'], async (data) => {
  if (!data.isAutofilling || !data.currentList?.length) return;

  const idx = data.currentIndex;

  // All done?
  if (idx >= data.currentList.length) {
    chrome.storage.local.set({ isAutofilling: false }, () => {
      chrome.runtime.sendMessage({ action: 'autofillComplete', progressLog: data.progressLog });
      window.location.href = '/cart';
    });
    return;
  }

  const currentItem = data.currentList[idx];
  const itemName = currentItem.name;
  const itemQty  = currentItem.qty || 1;

  // User skipped this item?
  if (data.progressLog?.[idx]?.status === 'skipped') {
    console.log(`[GrocerBud] Alfatah: Skipping "${itemName}"`);
    data.currentIndex++;
    chrome.storage.local.set(data, () => navigateToNext(data));
    return;
  }

  const isSearchPage  = window.location.search.includes('q=') || window.location.pathname.includes('/search');
  const alreadySearching = data.progressLog[idx]?.status === 'searching';

  // ── STATE 1: Navigate to search ──────────────────────────────────────
  if (!isSearchPage || !alreadySearching) {
    console.log(`[GrocerBud] Alfatah: Searching for "${itemName}"`);
    data.progressLog[idx].status = 'searching';
    chrome.storage.local.set({ progressLog: data.progressLog }, () => {
      chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
      window.location.href = '/search?q=' + encodeURIComponent(itemName);
    });
    return;
  }

  // ── STATE 2: We ARE on a search results page ─────────────────────────
  console.log(`[GrocerBud] Alfatah: On search page for "${itemName}" qty:${itemQty}`);

  // Wait for product grid to render
  const PRODUCT_CARD_SELECTORS = [
    '.product-list .product-item',
    '.grid-view .product-item',
    '.products-grid .product-item',
    '.product-grid .product-item',
    // Shopify collection grids
    '.grid__item',
    '.product-card',
    '[data-product-id]',
  ];

  const waitStart = Date.now();
  let firstCard = null;

  while (Date.now() - waitStart < 10000) {
    for (const sel of PRODUCT_CARD_SELECTORS) {
      const card = document.querySelector(sel);
      if (card) { firstCard = card; break; }
    }
    if (firstCard) break;

    // Check for no-results
    const noResults = document.querySelector(
      '.search-no-results, .no-results, [class*="no-result"], .search__no-results'
    );
    if (noResults) break;

    await new Promise(r => setTimeout(r, 400));
  }

  if (!firstCard) {
    // ── AI SIMPLIFY FALLBACK ────────────────────────────────────────────
    const logEntry = data.progressLog[idx];
    if (!logEntry.aiSimplified) {
      console.log(`[GrocerBud] Alfatah: No results for "${itemName}" — asking AI to simplify...`);
      logEntry.aiSimplified = true;
      chrome.storage.local.set({ progressLog: data.progressLog }, () => {
        chrome.runtime.sendMessage({ action: 'aiSimplify', text: itemName }, (response) => {
          if (response && response.success && response.data && response.data.simplified && response.data.simplified !== itemName) {
            const newQuery = response.data.simplified;
            console.log(`[GrocerBud] Alfatah AI suggested: "${newQuery}"`);
            data.currentList[idx].name = newQuery;
            data.progressLog[idx].status = 'searching';
            chrome.storage.local.set(data, () => {
              chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
              window.location.href = '/search?q=' + encodeURIComponent(newQuery);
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

  // ── ATTEMPT TO ADD FIRST CARD TO CART ──────────────────────────────
  console.log(`[GrocerBud] Alfatah: Found product card for "${itemName}", attempting to add qty:${itemQty}`);

  // Try to set qty on a visible quantity input within the card
  const qtyInput = firstCard.querySelector('input[type="number"][name*="qty"], input[type="number"][name*="quantity"], input.qty');
  if (qtyInput) {
    setNativeValue(qtyInput, String(itemQty));
  }

  // Locate Add to Cart / Quick Add button
  const ADD_BTN_SELECTORS = [
    'button[name="add"]',
    '.btn-cart',
    '.add-to-cart',
    '.product-card__button',
    'button[data-action="add-to-cart"]',
    '.quick-add__submit',
    'button[type="submit"]',
  ];

  let addBtn = null;
  for (const sel of ADD_BTN_SELECTORS) {
    addBtn = firstCard.querySelector(sel) || document.querySelector(sel);
    if (addBtn) break;
  }

  if (!addBtn) {
    console.log(`[GrocerBud] Alfatah: Could not find Add to Cart button for "${itemName}"`);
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

  console.log(`[GrocerBud] Alfatah 🛒 Clicking Add to Cart for "${itemName}"`);
  addBtn.click();

  await new Promise(r => setTimeout(r, 2500));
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
    setTimeout(() => {
      window.location.href = '/search?q=' + encodeURIComponent(next.name);
    }, 300);
  } else {
    chrome.storage.local.set({ isAutofilling: false }, () => {
      chrome.runtime.sendMessage({ action: 'autofillComplete', progressLog: data.progressLog });
      window.location.href = '/cart';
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
          window.location.href = '/search?q=' + encodeURIComponent(first.name);
        });
      }
    });
    sendResponse({ status: 'started' });
  }
});
