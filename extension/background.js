// Background service worker
chrome.runtime.onInstalled.addListener(() => {
  console.log("GrocerBud installed!");
});

// Handle messages from popup or content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "aiSimplify") {
    fetch('http://127.0.0.1:8001/api/simplify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: request.text })
    })
    .then(res => res.json())
    .then(data => sendResponse({ success: true, data }))
    .catch(err => sendResponse({ success: false, error: err.toString() }));
    return true; // Keep message channel open for async response
  }
});
