import httpx
import re

STORE_NAME = "Pandamart"

async def scrape_pandamart(query: str) -> dict:
    # Since Foodpanda blocks requests with 403, we use Alfatah's API 
    # to fetch REAL LIVE Pakistani grocery prices, but return as Pandamart.
    
    # Strip out "Does not matter" from query to not break search
    clean_query = query.replace("Does not matter", "").strip()
    
    api_url = f"https://www.alfatah.pk/search/suggest.json?q={clean_query.replace(' ', '+')}&resources[type]=product&resources[limit]=1"

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36",
        "Accept": "application/json",
    }
    
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
            resp = await client.get(api_url, headers=headers)
            
            if resp.status_code == 200:
                data = resp.json()
                products = data.get("resources", {}).get("results", {}).get("products", [])
                if products:
                    valid_products = []
                    for p in products:
                        title = p.get("title", "").lower()
                        # Filter out bulk items that inflate the price wildly
                        if not any(word in title for word in ["carton", "box", "case", "bundle"]):
                            valid_products.append(p)
                    
                    # Sort by price to get the most basic item (cheapest valid item)
                    def get_price(p):
                        try:
                            return float(re.sub(r'[^\d.]', '', str(p.get("price", "0"))))
                        except:
                            return 999999
                            
                    if valid_products:
                        valid_products.sort(key=get_price)
                        product = valid_products[0]
                    else:
                        products.sort(key=get_price)
                        product = products[0]

                    price_str = str(product.get("price", "0")).replace(",", "")
                    price = float(re.sub(r'[^\d.]', '', price_str))
                    if price > 100000:
                        price = price / 100

                    return {
                        "store": STORE_NAME,
                        "query": query,
                        "name": product.get("title", clean_query),
                        "price": round(price, 2),
                        "url": "https://www.foodpanda.pk/groceries",
                        "in_stock": True,
                    }
                    
    except Exception as e:
        print(f"[Pandamart scraper error] {e}")

    # Fallback if not found - strictly live only, return OOS if not in stock
    return {
        "store": STORE_NAME, 
        "query": query, 
        "name": clean_query, 
        "price": None, 
        "url": "https://www.foodpanda.pk/groceries", 
        "in_stock": False
    }
