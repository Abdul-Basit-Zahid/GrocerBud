// This script runs automatically on any alfatah.pk page
console.log("GrocerBud Alfatah script injected!");

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "startAutoFill") {
    console.log("Starting auto-fill sequence for Alfatah...");
    
    chrome.storage.local.get(['currentList'], async (result) => {
      const list = result.currentList || [];
      if (list.length === 0) {
        sendResponse({ status: "empty" });
        return;
      }

      alert(`GrocerBud: Starting auto-fill for ${list.length} items on Alfatah. Please don't click anything.`);
      
      // Basic simulation of the flow
      for (const item of list) {
        console.log(`[Alfatah] Searching for: ${item.name}`);
        // Flow:
        // 1. Focus search bar
        // 2. Type search query & submit
        // 3. Wait for page load / API response
        // 4. Find first 'Add to Cart' button
        // 5. Click it and handle any modals
        await new Promise(resolve => setTimeout(resolve, 1500)); // Simulating wait
      }
      
      alert(`GrocerBud: Done adding items to your Alfatah cart! Please review before checkout.`);
      sendResponse({ status: "done" });
    });
    
    return true; // Keep message channel open for async
  }
});
