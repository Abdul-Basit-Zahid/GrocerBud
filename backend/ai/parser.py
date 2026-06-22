import os
from openai import AsyncOpenAI, AuthenticationError
import json
from dotenv import load_dotenv

load_dotenv()

_PLACEHOLDER_KEY = "your-deepseek-key-here"

# Initialize DeepSeek client (uses OpenAI SDK, just point base_url)
client = AsyncOpenAI(
    api_key=os.getenv("DEEPSEEK_API_KEY", _PLACEHOLDER_KEY),
    base_url="https://api.deepseek.com/v1"
)

def _key_is_placeholder() -> bool:
    key = os.getenv("DEEPSEEK_API_KEY", _PLACEHOLDER_KEY)
    return not key or key == _PLACEHOLDER_KEY


async def parse_grocery_text(raw_text: str):
    """
    Parse raw grocery text into structured items via DeepSeek AI.

    Returns:
        { "items": [...] }   on success
        { "error": "DEEPSEEK_AUTH_FAILED", "items": [] }  when the API key
            is missing or invalid — the Chrome extension catches this sentinel
            and displays a visible warning before falling back to regex parsing.
    """
    # Fast-fail if the key is still the placeholder — saves a network round-trip
    if _key_is_placeholder():
        print("[GrocerBud] DeepSeek API key not configured — returning AUTH_FAILED sentinel.")
        return {"error": "DEEPSEEK_AUTH_FAILED", "items": []}

    prompt = f"""
    You are a grocery parsing assistant for Pakistani stores.
    Extract the grocery items from this text into a JSON array.
    For each item, identify:
    - name (the base product name)
    - brand (if mentioned)
    - size (if mentioned, e.g., 1.5L, large, dozen)
    - qty (number of items, default to 1)

    Text: "{raw_text}"

    Respond ONLY with valid JSON in this format:
    {{
        "items": [
            {{"name": "Milk", "brand": "Olpers", "size": "1.5L", "qty": 1}}
        ]
    }}
    """

    try:
        response = await client.chat.completions.create(
            model="deepseek-chat",
            messages=[{"role": "user", "content": prompt}],
            response_format={"type": "json_object"}
        )
        return json.loads(response.choices[0].message.content)

    except AuthenticationError as e:
        # Phase 4: Catch invalid/missing key gracefully — return sentinel
        print(f"[GrocerBud] DeepSeek AuthenticationError: {e}")
        return {"error": "DEEPSEEK_AUTH_FAILED", "items": []}

    except Exception as e:
        print(f"[GrocerBud] Error calling DeepSeek (parse): {e}")
        return {"items": []}


async def simplify_search_query(original_query: str):
    """
    Ask DeepSeek to broaden a search query that returned no results.

    Returns:
        { "simplified": "..." }  on success
        { "simplified": original_query }  on any failure so callers always
            have a safe string to use without additional null checks.
    """
    if _key_is_placeholder():
        return {"simplified": original_query}

    prompt = f"""
    The search query '{original_query}' failed to find any results on a Pakistani grocery website (like Naheed/Pandamart).
    The failure is likely due to overly specific details, typos, or strict wording.
    Provide a simplified, broader search term (1-3 words max) that will likely succeed.
    Example 1: "Olpers Milk 1.5L Tetra Pak" -> "Olpers Milk"
    Example 2: "National Iodized Salt 800g" -> "National Salt"
    Example 3: "Dawn Bread Large" -> "Dawn Bread"

    Respond ONLY with a JSON object in this format:
    {{
        "simplified": "Simpler Term"
    }}
    """

    try:
        response = await client.chat.completions.create(
            model="deepseek-chat",
            messages=[{"role": "user", "content": prompt}],
            response_format={"type": "json_object"}
        )
        return json.loads(response.choices[0].message.content)

    except AuthenticationError as e:
        print(f"[GrocerBud] DeepSeek AuthenticationError (simplify): {e}")
        return {"simplified": original_query}

    except Exception as e:
        print(f"[GrocerBud] Error simplifying query with DeepSeek: {e}")
        return {"simplified": original_query}
