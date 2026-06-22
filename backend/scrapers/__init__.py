"""
GrocerBud Scraper Registry — scrapers/__init__.py

SINGLE SOURCE OF TRUTH for all backend price-comparison scrapers.

Adding a new worldwide store requires ONLY:
  1. Creating backend/scrapers/<store_id>.py with an async scrape_<store_id>(query) function.
  2. Importing it and appending one entry to SCRAPER_REGISTRY below.
  3. Adding the store's delivery info to STORE_DELIVERY.

main.py's /api/compare endpoint reads SCRAPER_REGISTRY dynamically — no
other backend file needs modification.
"""

from scrapers.pandamart import scrape_pandamart

# ── Delivery metadata (fee in Rs., estimated time string) ────────────────
STORE_DELIVERY = {
    "Pandamart": {"fee": 60,  "time": "30 Mins"},
    # Add new stores here:
    # "Naheed":    {"fee": 0,   "time": "Same Day"},
    # "Alfatah":   {"fee": 100, "time": "2-4 Hours"},
    # "Walmart":   {"fee": 499, "time": "Next Day"},
}

# ── Scraper registry ─────────────────────────────────────────────────────
# Each entry is a coroutine: async (query: str) -> dict with keys:
#   store, query, name, price (float|None), url, in_stock (bool)
SCRAPER_REGISTRY = [
    scrape_pandamart,
    # scrape_alfatah,   # uncomment when backend/scrapers/alfatah.py is ready
    # scrape_walmart,
    # scrape_tesco,
]
