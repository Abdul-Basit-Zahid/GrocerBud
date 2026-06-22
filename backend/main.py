from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional
from dotenv import load_dotenv
import asyncio

load_dotenv()

from ai.parser import parse_grocery_text, simplify_search_query
from scrapers import SCRAPER_REGISTRY, STORE_DELIVERY

app = FastAPI(title="GrocerBud API", version="1.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Request / Response models ─────────────────────────────────────────────

class ParseRequest(BaseModel):
    text: str


class CompareItem(BaseModel):
    name: str
    brand: Optional[str] = ""
    size: Optional[str] = ""
    qty: Optional[int] = 1


class CompareRequest(BaseModel):
    items: List[CompareItem]


# ── Routes ────────────────────────────────────────────────────────────────

@app.get("/")
def read_root():
    return {"message": "GrocerBud Backend Running", "version": "1.1.0"}


@app.post("/api/parse")
async def parse_list(request: ParseRequest):
    """
    Parse raw grocery text via DeepSeek AI.
    Returns { items: [...] } on success or { error: "DEEPSEEK_AUTH_FAILED", items: [] }
    when the API key is missing/invalid — the extension catches this sentinel
    and falls back to its built-in regex parser with a visible UI warning.
    """
    result = await parse_grocery_text(request.text)
    return result


@app.post("/api/simplify")
async def simplify_query(request: ParseRequest):
    """
    Simplify a failed grocery search query via DeepSeek AI.
    Returns { simplified: "..." } or the original text on auth/connection failure.
    """
    result = await simplify_search_query(request.text)
    return result


@app.post("/api/compare")
async def compare_prices(request: CompareRequest):
    """
    For each item, runs every scraper in SCRAPER_REGISTRY concurrently.
    Returns a per-item breakdown and a store_summary with totals.

    Adding a new worldwide store: add its scraper to scrapers/__init__.py —
    this endpoint adapts automatically.
    """

    async def scrape_item(item: CompareItem):
        query = f"{item.brand} {item.name} {item.size}".strip()

        # Fan out to every registered scraper concurrently
        store_results = await asyncio.gather(
            *[scraper(query) for scraper in SCRAPER_REGISTRY],
            return_exceptions=True,
        )

        stores = []
        for result in store_results:
            if isinstance(result, Exception):
                print(f"[GrocerBud] Scraper raised an exception: {result}")
                continue
            if result.get("price") is not None:
                result["unit_price"]  = result["price"]
                result["total_price"] = round(result["price"] * item.qty, 2)
            else:
                result["unit_price"]  = None
                result["total_price"] = None
            stores.append(result)

        return {
            "item": {"name": item.name, "brand": item.brand, "size": item.size, "qty": item.qty},
            "stores": stores,
        }

    item_results = await asyncio.gather(*[scrape_item(item) for item in request.items])

    # Aggregate totals per store — derived from registry, not hardcoded
    store_totals  = {}
    store_missing = {}

    for item_result in item_results:
        for store_data in item_result["stores"]:
            sname = store_data["store"]
            store_totals.setdefault(sname, 0.0)
            store_missing.setdefault(sname, 0)
            if store_data.get("total_price") is not None:
                store_totals[sname] += store_data["total_price"]
            else:
                store_missing[sname] += 1

    store_summary = []
    best_store    = None
    best_total    = float("inf")

    for store_name, subtotal in store_totals.items():
        delivery_info = STORE_DELIVERY.get(store_name, {"fee": 0, "time": "Unknown"})
        total = round(subtotal + delivery_info["fee"], 2) if subtotal > 0 else 0

        if total > 0 and total < best_total:
            best_total = total
            best_store = store_name

        store_summary.append({
            "store":         store_name,
            "subtotal":      round(subtotal, 2),
            "delivery_fee":  delivery_info["fee"],
            "total":         total,
            "delivery_time": delivery_info["time"],
            "missing_items": store_missing[store_name],
            "in_stock":      store_missing[store_name] == 0,
            "is_best":       False,  # patched below
        })

    # Mark the cheapest fully-stocked store as "best"
    for entry in store_summary:
        entry["is_best"] = (entry["store"] == best_store)

    assignments = [
        {"store": s["store"], "items": [r["item"]["name"] for r in item_results]}
        for s in store_summary if s["is_best"]
    ]

    return {
        "items":        list(item_results),
        "store_summary": store_summary,
        "best_store":   best_store,
        "split_order": {
            "assignments":          assignments,
            "stores_used":          [best_store] if best_store else [],
            "total":                best_total if best_total < float("inf") else 0,
            "delivery_total":       STORE_DELIVERY.get(best_store, {}).get("fee", 0) if best_store else 0,
            "savings_vs_best_single": 0,
        },
    }
