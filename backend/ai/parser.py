import os
from openai import AsyncOpenAI
import json
from dotenv import load_dotenv

load_dotenv()

# Initialize DeepSeek client (uses OpenAI SDK, just point base_url)
client = AsyncOpenAI(
    api_key=os.getenv("DEEPSEEK_API_KEY", "your-deepseek-key-here"),
    base_url="https://api.deepseek.com/v1"
)

async def parse_grocery_text(raw_text: str):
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
            messages=[
                {"role": "user", "content": prompt}
            ],
            response_format={"type": "json_object"}
        )
        
        return json.loads(response.choices[0].message.content)
    except Exception as e:
        print(f"Error calling DeepSeek: {e}")
        return {"items": []}

async def simplify_search_query(original_query: str):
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
    except Exception as e:
        print(f"Error simplifying query with DeepSeek: {e}")
        return {"simplified": original_query}
