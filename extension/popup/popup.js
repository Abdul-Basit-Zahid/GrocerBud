document.addEventListener('DOMContentLoaded', () => {

  // ── DOM refs ────────────────────────────────────────────────
  const viewInput   = document.getElementById('view-input');
  const viewReview  = document.getElementById('view-review');
  const viewRunning = document.getElementById('view-running');

  const textarea      = document.getElementById('grocery-list-input');
  const parseBtn      = document.getElementById('parse-btn');
  const backBtn       = document.getElementById('back-btn');
  const confirmBtn    = document.getElementById('confirm-btn');
  const compareBtn    = document.getElementById('compare-btn');
  const reviewList    = document.getElementById('review-list');
  const comparePanel  = document.getElementById('compare-panel');
  const progressList  = document.getElementById('progress-list');
  const progressTitle = document.getElementById('progress-title');
  const statusMsg     = document.getElementById('status-msg');
  const newListBtn    = document.getElementById('new-list-btn');

  // In-memory parsed items array [{ name, qty }]
  let parsedItems = [];

  // ── Restore running state if autofill is mid-progress ──────
  chrome.storage.local.get(['isAutofilling', 'currentList', 'progressLog'], (data) => {
    if (data.isAutofilling && data.currentList && data.currentList.length > 0) {
      showView('running');
      renderProgress(data.currentList, data.progressLog || []);
    }
  });

  // ── Wire new-list button ─────────────────────────────────────
  newListBtn.addEventListener('click', () => {
    chrome.storage.local.set({
      isAutofilling: false,
      currentList: [],
      currentIndex: 0,
      progressLog: []
    }, () => {
      textarea.value = '';
      newListBtn.style.display = 'none';
      statusMsg.textContent = '';
      showView('input');
    });
  });

  // ── STEP 1: Parse pasted text ────────────────────────────────
  parseBtn.addEventListener('click', async () => {
    const raw = textarea.value.trim();
    if (!raw) return;

    // Show AI loading state
    const originalBtnText = parseBtn.textContent;
    parseBtn.textContent = '🧠 AI Parsing...';
    parseBtn.disabled = true;
    statusMsg.textContent = '';

    try {
      // Phase 1: Route through background.js to comply with MV3 CSP
      const response = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action: 'aiParse', text: raw }, (resp) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(resp);
        });
      });

      // Phase 4: Detect missing/invalid DeepSeek key
      if (response && response.success && response.data) {
        if (response.data.error === 'DEEPSEEK_AUTH_FAILED') {
          console.warn('[GrocerBud] DeepSeek auth failed — using regex fallback.');
          statusMsg.textContent = '⚠️ DeepSeek API key missing or invalid in backend/.env. Falling back to basic text parsing.';
          statusMsg.style.color = '#f59e0b';
          parsedItems = parseGroceryList(raw);
        } else if (response.data.items && response.data.items.length > 0) {
          parsedItems = response.data.items.map(i => {
            const fullName = `${i.brand || ''} ${i.name || ''} ${i.size || ''}`.replace(/\s+/g, ' ').trim();
            return { name: fullName, qty: i.qty || 1 };
          });
          console.log('[GrocerBud] AI Parsed:', parsedItems);
        } else {
          throw new Error('Empty AI response');
        }
      } else {
        throw new Error(response?.error || 'Backend unreachable');
      }
    } catch (e) {
      console.log('[GrocerBud] AI Parse failed, falling back to Regex:', e);
      parsedItems = parseGroceryList(raw);
    }

    parseBtn.textContent = originalBtnText;
    parseBtn.disabled = false;
    
    if (parsedItems.length === 0) return;

    renderReviewList();
    showView('review');
  });

  // ── STEP 2a: Go back to edit ─────────────────────────────────
  backBtn.addEventListener('click', () => {
    showView('input');
  });

  // ── STEP 2b: Compare Prices ───────────────────────────────────
  compareBtn.addEventListener('click', () => {
    if (parsedItems.length === 0) return;
    comparePanel.innerHTML = '<p style="color:#6b7280;font-size:12px;padding:8px 0;">⚖️ Comparing prices across stores...</p>';
    comparePanel.style.display = 'block';

    // Build the items payload that /api/compare expects
    const itemsPayload = parsedItems.map(i => ({ name: i.name, qty: i.qty }));

    chrome.runtime.sendMessage({ action: 'aiCompare', items: itemsPayload }, (response) => {
      if (chrome.runtime.lastError || !response || !response.success) {
        comparePanel.innerHTML = '<p style="color:#ef4444;font-size:12px;padding:8px 0;">⚠️ Could not reach backend. Is the GrocerBud server running?</p>';
        return;
      }
      renderComparePanel(response.data);
    });
  });

  // ── STEP 2c: Confirm → start autofill (store-registry aware) ─────────
  confirmBtn.addEventListener('click', () => {
    if (parsedItems.length === 0) return;

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      const url = activeTab ? activeTab.url : '';

      // Phase 6: use registry via background to validate the active tab
      chrome.runtime.sendMessage({ action: 'resolveStore', url }, (resp) => {
        if (!resp || !resp.success) {
          const supportedStores = 'naheed.pk, alfatah.pk, or foodpanda.pk';
          alert(`Please navigate to a supported store (${supportedStores}) first, then try again!`);
          return;
        }

        const storeName = resp.store.name;
        const progressLog = parsedItems.map(item => ({ name: item.name, qty: item.qty, status: 'pending' }));

        chrome.storage.local.set({
          isAutofilling: true,
          currentList: parsedItems,
          currentIndex: 0,
          progressLog: progressLog
        }, () => {
          showView('running');
          renderProgress(parsedItems, progressLog);

          // Kick off the content script
          chrome.tabs.sendMessage(activeTab.id, { action: 'startAutoFill' }, () => {
            if (chrome.runtime.lastError) {
              statusMsg.textContent = `⚠️ Refresh ${storeName} and try again.`;
              statusMsg.style.color = '#ef4444';
            }
          });
        });
      });
    });
  });

  // ── Listen for progress updates from content script ──────────
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === 'autofillProgress') {
      renderProgress(msg.currentList, msg.progressLog);
    } else if (msg.action === 'autofillComplete') {
      const added = (msg.progressLog || []).filter(i => i.status === 'added').length;
      statusMsg.textContent = `🎉 Done! ${added} item(s) added. Taking you to cart...`;
      statusMsg.style.color = '#10b981';
    }
  });

  // ══════════════════════════════════════════════════════════════
  //  HELPERS
  // ══════════════════════════════════════════════════════════════

  /** Render the /api/compare store_summary into comparePanel */
  function renderComparePanel(data) {
    const summary = data.store_summary || [];
    if (summary.length === 0) {
      comparePanel.innerHTML = '<p style="color:#6b7280;font-size:12px;padding:8px 0;">No price data returned.</p>';
      return;
    }
    let html = '<div class="compare-summary">';
    summary.forEach(store => {
      const badge = store.is_best ? ' <span class="compare-best">Best</span>' : '';
      const missing = store.missing_items > 0
        ? ` <span class="compare-missing">${store.missing_items} item(s) unavailable</span>` : '';
      html += `
        <div class="compare-row${store.is_best ? ' compare-row--best' : ''}">
          <span class="compare-store">${store.store}${badge}</span>
          <span class="compare-details">
            Rs. ${store.total.toLocaleString()} &bull; ${store.delivery_time} delivery${missing}
          </span>
        </div>`;
    });
    html += '</div>';
    comparePanel.innerHTML = html;
  }

  /** Parse raw text into [{name, qty}] */
  function parseGroceryList(raw) {
    const lines = raw.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const items = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Is this line a standalone quantity modifier for the previous item?
      // e.g. "Quantity: 2", "Qty: 3", "qty 4", "quantity 2"
      const qtyLine = line.match(/^(?:quantity|qty)\s*:?\s*(\d+)$/i);
      if (qtyLine && items.length > 0) {
        items[items.length - 1].qty = Math.max(1, parseInt(qtyLine[1], 10));
        continue;
      }

      let qty = 1;
      let name = line;

      // Strip inline "Quantity: 2" or "Qty: 2" suffix from name
      // e.g. "Olpers Milk Qty: 2" or "Olpers Milk - Quantity: 3"
      const inlineQty = name.match(/^(.+?)\s*[-–]?\s*(?:quantity|qty)\s*:?\s*(\d+)$/i);
      if (inlineQty) {
        name = inlineQty[1].trim();
        qty  = parseInt(inlineQty[2], 10);
      }
      // "3x Olpers Milk" or "3 Olpers Milk"
      else {
        const leadingNum = name.match(/^(\d+)\s*[xX×]\s+(.+)/);
        if (leadingNum) {
          qty  = parseInt(leadingNum[1], 10);
          name = leadingNum[2].trim();
        }
        // "3 Olpers Milk" (bare leading number, only if > 1 so "1" items aren't swallowed)
        else {
          const leadingBareNum = name.match(/^([2-9]|[1-9]\d+)\s+(.+)/);
          if (leadingBareNum) {
            qty  = parseInt(leadingBareNum[1], 10);
            name = leadingBareNum[2].trim();
          }
          // "Olpers Milk x3"
          else {
            const trailingX = name.match(/^(.+?)\s+[xX×](\d+)$/);
            if (trailingX) {
              name = trailingX[1].trim();
              qty  = parseInt(trailingX[2], 10);
            }
            // "Olpers Milk (3)"
            else {
              const paren = name.match(/^(.+?)\s*\((\d+)\)$/);
              if (paren) {
                name = paren[1].trim();
                qty  = parseInt(paren[2], 10);
              }
            }
          }
        }
      }

      items.push({ name, qty: Math.max(1, qty) });
    }

    return items;
  }

  /** Render the editable review list */
  function renderReviewList() {
    reviewList.innerHTML = '';
    parsedItems.forEach((item, i) => {
      const li = document.createElement('li');
      li.innerHTML = `
        <span class="item-label">${item.name}</span>
        <span class="item-qty-badge">qty: ${item.qty}</span>
        <button class="remove-btn" data-index="${i}" title="Remove">✕</button>
      `;
      reviewList.appendChild(li);
    });

    // Wire remove buttons
    reviewList.querySelectorAll('.remove-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        parsedItems.splice(idx, 1);
        if (parsedItems.length === 0) {
          showView('input');
        } else {
          renderReviewList();
        }
      });
    });
  }

  /** Render real-time progress in the running view */
  function renderProgress(items, log) {
    progressList.innerHTML = '';
    let added = 0, total = items.length;

    log.forEach((entry, i) => {
      const li = document.createElement('li');
      let icon = '⏳', color = '#9ca3af', cls = '';
      let skipBtn = '';

      if (entry.status === 'pending' || entry.status === 'searching') {
        // Pending AND searching items can be skipped
        skipBtn = `<button class="skip-btn" data-index="${i}" title="Skip this item">✕</button>`;
      }
      if (entry.status === 'searching') { icon = '🔍'; color = '#3b82f6'; cls = 'searching'; }
      else if (entry.status === 'added')  { icon = '✅'; color = '#10b981'; added++; }
      else if (entry.status === 'not_found') { icon = '❌'; color = '#ef4444'; }
      else if (entry.status === 'skipped')   { icon = '⊘'; color = '#9ca3af'; }

      li.className = cls;
      li.innerHTML = `
        <span>${icon} ${entry.name}</span>
        <span style="display:flex;align-items:center;gap:6px;">
          <span style="color:${color}; font-weight:600; font-size:11px;">${entry.status}</span>
          ${skipBtn}
        </span>
      `;
      progressList.appendChild(li);
    });

    // Wire skip buttons after DOM update
    progressList.querySelectorAll('.skip-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        chrome.storage.local.get(['progressLog', 'currentList'], (data) => {
          if (data.progressLog && data.progressLog[idx]) {
            data.progressLog[idx].status = 'skipped';
            chrome.storage.local.set({ progressLog: data.progressLog }, () => {
              renderProgress(data.currentList, data.progressLog);
            });
          }
        });
      });
    });

    const skipped = log.filter(i => i.status === 'skipped').length;
    const done = added + skipped + log.filter(i => i.status === 'not_found').length;
    const stillActive = log.some(i => i.status === 'pending' || i.status === 'searching');

    progressTitle.textContent = `Adding to cart: ${added} added, ${skipped} skipped — ${done} / ${total} done`;

    if (!stillActive && total > 0) {
      statusMsg.textContent = `🎉 All done! ${added} added to cart.`;
      statusMsg.style.color = '#10b981';
      newListBtn.style.display = 'block';
    } else {
      newListBtn.style.display = 'none';
    }
  }

  /** Switch between views */
  function showView(name) {
    viewInput.style.display   = name === 'input'   ? '' : 'none';
    viewReview.style.display  = name === 'review'  ? '' : 'none';
    viewRunning.style.display = name === 'running' ? '' : 'none';
    // Reset compare panel when leaving review view
    if (name !== 'review' && comparePanel) {
      comparePanel.style.display = 'none';
      comparePanel.innerHTML = '';
    }
  }

});
