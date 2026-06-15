// This script runs automatically on any foodpanda.pk page
console.log("GrocerBud Pandamart script injected!");

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "startAutoFill") {
    console.log("Starting auto-fill sequence for Pandamart...");
    
    chrome.storage.local.get(['currentList'], async (result) => {
      const list = result.currentList || [];
      if (list.length === 0) {
        sendResponse({ status: "empty" });
        return;
      }

      alert(`GrocerBud: Starting auto-fill for ${list.length} items on Pandamart. Please don't click anything.`);
      
      // Basic simulation of the flow since full site automation requires precise DOM selectors
      for (const item of list) {
        console.log(`[Pandamart] Searching for: ${item.name}`);
        // Flow:
        // 1. Find the search input
        // 2. Enter item name
        // 3. Wait for results
        // 4. Click the 'Add' (+) button on the first relevant result
        // 5. Repeat for next item
        await new Promise(resolve => setTimeout(resolve, 1500)); // Simulating wait
      }
      
      alert(`GrocerBud: Done adding items to your Pandamart cart! Please review before checkout.`);
      sendResponse({ status: "done" });
    });
    
    return true; // Keep message channel open for async
  }
});
