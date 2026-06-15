from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional
from dotenv import load_dotenv
import asyncio

load_dotenv()

from ai.parser import parse_grocery_text, simplify_search_query
from scrapers.pandamart import scrape_pandamart

app = FastAPI(title="GrocerBud API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ParseRequest(BaseModel):
    text: str


class CompareItem(BaseModel):
    name: str
    brand: Optional[str] = ""
    size: Optional[str] = ""
    qty: Optional[int] = 1


class CompareRequest(BaseModel):
    items: List[CompareItem]


@app.get("/")
def read_root():
    return {"message": "GrocerBud Backend Running"}


@app.post("/api/parse")
async def parse_list(request: ParseRequest):
    result = await parse_grocery_text(request.text)
    return result

@app.post("/api/simplify")
async def simplify_query(request: ParseRequest):
    result = await simplify_search_query(request.text)
    return result


@app.post("/api/compare")
async def compare_prices(request: CompareRequest):
    """
    For each item in the list, runs the Pandamart scraper.
    Returns a per-item breakdown of prices plus a total basket cost.
    """
    STORE_DELIVERY = {
        "Pandamart": {"fee": 60, "time": "30 Mins"},
    }

    async def scrape_item(item: CompareItem):
        query = f"{item.brand} {item.name} {item.size}".strip()
        pandamart = await scrape_pandamart(query)

        stores = [pandamart]

        for store_result in stores:
            if store_result.get("price") is not None:
                store_result["unit_price"] = store_result["price"]
                store_result["total_price"] = round(store_result["price"] * item.qty, 2)
            else:
                store_result["unit_price"] = None
                store_result["total_price"] = None

        return {
            "item": {"name": item.name, "brand": item.brand, "size": item.size, "qty": item.qty},
            "stores": stores,
        }

    item_results = await asyncio.gather(*[scrape_item(item) for item in request.items])

    store_totals = {"Pandamart": 0.0}
    store_missing = {"Pandamart": 0}

    for item_result in item_results:
        for store_data in item_result["stores"]:
            sname = store_data["store"]
            if store_data.get("total_price") is not None:
                store_totals[sname] += store_data["total_price"]
            else:
                store_missing[sname] += 1

    store_summary = []
    for store_name, subtotal in store_totals.items():
        delivery_info = STORE_DELIVERY.get(store_name, {"fee": 0, "time": "Unknown"})
        total = subtotal + delivery_info["fee"] if subtotal > 0 else 0
        store_summary.append({
            "store": store_name,
            "subtotal": round(subtotal, 2),
            "delivery_fee": delivery_info["fee"],
            "total": round(total, 2),
            "delivery_time": delivery_info["time"],
            "missing_items": store_missing[store_name],
            "in_stock": store_missing[store_name] == 0,
            "is_best": True,  # Only one store
        })

    return {
        "items": list(item_results),
        "store_summary": store_summary,
        "best_store": "Pandamart",
        "split_order": {
            "assignments": [],
            "stores_used": ["Pandamart"],
            "total": store_summary[0]["total"] if store_summary else 0,
            "delivery_total": 60,
            "savings_vs_best_single": 0,
        },
    }
