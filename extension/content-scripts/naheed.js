// GrocerBud Naheed.pk Content Script v3
console.log("[GrocerBud] injected on:", window.location.href);

async function waitForEl(selector, timeout = 18000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const el = document.querySelector(selector);
    if (el) return el;
    await new Promise(r => setTimeout(r, 400));
  }
  return null;
}

/** Dismiss common site-wide overlays (city picker, newsletter) */
function dismissModals() {
  const selectors = [
    // "Select your City" popup close buttons
    '.modal-popup .action-close',
    '.modal-overlay .action-close',
    // Newsletter / promo overlays
    '#newsletter-modal .close',
    '.popup-close',
    '.close-button',
    '[data-role="closeBtn"]',
    // Generic dismiss-by-backdrop (Magento overlays)
    '.modal-popup._show .action-close',
  ];
  selectors.forEach(sel => {
    const btn = document.querySelector(sel);
    if (btn) {
      console.log(`[GrocerBud] Dismissing overlay: ${sel}`);
      btn.click();
    }
  });
}

function getFormKey() {
  const input = document.querySelector('input[name="form_key"]');
  if (input?.value) return input.value;
  const m = document.cookie.match(/form_key=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

// ── ON EVERY PAGE LOAD: drive the state machine ──────────────────────
chrome.storage.local.get(['isAutofilling', 'currentList', 'currentIndex', 'progressLog'], async (data) => {
  if (!data.isAutofilling || !data.currentList?.length) return;

  // Phase 3: Dismiss any site-wide overlay modals on every page load
  setTimeout(dismissModals, 1500);

  const idx = data.currentIndex;

  // All done?
  if (idx >= data.currentList.length) {
    chrome.storage.local.set({ isAutofilling: false }, () => {
      chrome.runtime.sendMessage({ action: 'autofillComplete', progressLog: data.progressLog });
      window.location.href = '/checkout/cart/';
    });
    return;
  }

  const currentItem = data.currentList[idx];
  const itemName = currentItem.name;
  const itemQty  = currentItem.qty || 1;

  // User skipped this item?
  if (data.progressLog?.[idx]?.status === 'skipped') {
    console.log(`[GrocerBud] Skipping "${itemName}"`);
    data.currentIndex++;
    chrome.storage.local.set(data, () => navigateToNext(data));
    return;
  }

  const isSearchPage = window.location.pathname.includes('/catalogsearch/result');
  const alreadySearching = data.progressLog[idx].status === 'searching';

  if (!isSearchPage || !alreadySearching) {
    // Navigate to the search page for this item
    console.log(`[GrocerBud] Going to search for "${itemName}"`);
    data.progressLog[idx].status = 'searching';
    chrome.storage.local.set({ progressLog: data.progressLog }, () => {
      chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
      window.location.href = '/catalogsearch/result/?q=' + encodeURIComponent(itemName);
    });
    return;
  }

  // ── We ARE on the correct search page ────────────────────────────────
  console.log(`[GrocerBud] On search page for "${itemName}" qty:${itemQty}`);

  // Wait for Knockout.js to render product list OR "no results" message
  const waitStart = Date.now();
  let foundElement = null;
  let isNotFound = false;
  let noResultsMsg = null;

  while (Date.now() - waitStart < 8000) {
    // 1. Fast-fail check
    noResultsMsg = document.querySelector('.message.notice');
    if (noResultsMsg && noResultsMsg.innerText.toLowerCase().includes('did not match')) {
      isNotFound = true;
      break;
    }
    // 2. Success check
    const el = document.querySelector('.mst__add_to_cart, form[data-role="tocart-form"]');
    if (el) {
      foundElement = el;
      break;
    }
    await new Promise(r => setTimeout(r, 400));
  }

  if (isNotFound) {
    // Attempt to click "Did you mean" link if Naheed suggests a closest match
    const didYouMean = noResultsMsg ? noResultsMsg.querySelector('a') : null;
    const logEntry = data.progressLog[idx];
    
    if (didYouMean && didYouMean.href && !logEntry.didYouMeanFollowed) {
      console.log(`[GrocerBud] Following 'Did you mean' suggestion: ${didYouMean.innerText}`);
      logEntry.didYouMeanFollowed = true; // Prevent infinite did-you-mean loops
      chrome.storage.local.set({ progressLog: data.progressLog }, () => {
        window.location.href = didYouMean.href;
      });
      return;
    }

    // 🧠 AI SMART AUTO-CORRECTION FALLBACK
    if (!logEntry.aiSimplified) {
      console.log(`[GrocerBud] 🧠 Asking AI to simplify "${itemName}"...`);
      logEntry.aiSimplified = true;
      chrome.storage.local.set({ progressLog: data.progressLog }, () => {
        chrome.runtime.sendMessage({ action: "aiSimplify", text: itemName }, (response) => {
          // Phase 1/2: Guard against offline backend before accessing .simplified
          if (response && response.success && response.data && response.data.simplified && response.data.simplified !== itemName) {
            const newQuery = response.data.simplified;
            console.log(`[GrocerBud] 🧠 AI suggested: "${newQuery}"`);
            data.currentList[idx].name = newQuery;
            data.progressLog[idx].status = 'searching';
            chrome.storage.local.set(data, () => {
              chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
              window.location.href = '/catalogsearch/result/?q=' + encodeURIComponent(newQuery);
            });
          } else {
            // AI failed or returned same thing
            console.log(`[GrocerBud] Page explicitly said no results found (AI fallback exhausted).`);
            data.progressLog[idx].status = 'not_found';
            data.currentIndex++;
            chrome.storage.local.set(data, () => navigateToNext(data));
          }
        });
      });
      return; // wait for async response
    }

    console.log(`[GrocerBud] Page explicitly said no results found.`);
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

  if (foundElement) {
    // ── Strategy 1: submit the tocart form (Most Reliable) ──────────────
    const form = document.querySelector('form[data-role="tocart-form"]');
    const submitBtn = form?.querySelector('button[type="submit"], button.tocart, .action.tocart.primary');
    
    if (form && submitBtn) {
      const qtyInput = form.querySelector('input[name="qty"]');
      if (qtyInput) {
        qtyInput.value = itemQty;
        // Phase 3: Fire Knockout.js binding events so Magento 2 registers the value
        qtyInput.dispatchEvent(new Event('input',  { bubbles: true }));
        qtyInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // CRITICAL: save incremented state BEFORE click
      data.progressLog[idx].status = 'added';
      data.currentIndex++;
      await new Promise(r => chrome.storage.local.set(data, r));
      chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
      
      console.log(`[GrocerBud] 🛒 Clicking Add to Cart button for "${itemName}"`);
      submitBtn.click();
      await new Promise(r => setTimeout(r, 2000));
      navigateToNext(data);
      return; 
    }

    // ── Strategy 2: click the anchor link (Fallback) ────────────────
    const link = document.querySelector('.mst__add_to_cart, .action.tocart');
    if (link) {
      // Save state BEFORE click
      data.progressLog[idx].status = 'added';
      data.currentIndex++;
      await new Promise(r => chrome.storage.local.set(data, r));
      chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
      
      console.log(`[GrocerBud] 🛒 Fallback: clicking add-to-cart link for "${itemName}"`);
      link.click();
      await new Promise(r => setTimeout(r, 2500));
      navigateToNext(data);
      return;
    }
  }

  // Mark result as not found if strategies failed or element wasn't found
  data.progressLog[idx].status = 'not_found';
  data.currentIndex++;
  chrome.storage.local.set(data, () => navigateToNext(data));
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
      window.location.href = '/catalogsearch/result/?q=' + encodeURIComponent(next.name);
    }, 300);
  } else {
    chrome.storage.local.set({ isAutofilling: false }, () => {
      chrome.runtime.sendMessage({ action: 'autofillComplete', progressLog: data.progressLog });
      window.location.href = '/checkout/cart/';
    });
  }
}

// ── POPUP MESSAGE: startAutoFill ──────────────────────────────────────
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'startAutoFill') {
    chrome.storage.local.get(['currentList', 'progressLog'], (data) => {
      if (data.currentList?.length > 0) {
        const first = data.currentList[0];
        if (data.progressLog[0]) data.progressLog[0].status = 'searching';
        chrome.storage.local.set({ progressLog: data.progressLog }, () => {
          chrome.runtime.sendMessage({ action: 'autofillProgress', currentList: data.currentList, progressLog: data.progressLog });
          window.location.href = '/catalogsearch/result/?q=' + encodeURIComponent(first.name);
        });
      }
    });
    sendResponse({ status: 'started' });
  }
});
