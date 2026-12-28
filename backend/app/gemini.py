import json
import os
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


MODEL = "gemini-helium"
INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
GEMINI_TIMEOUT_SECONDS = 60


class GeminiIntegrationError(RuntimeError):
    pass


def has_gemini_key() -> bool:
    return bool(os.getenv("GEMINI_API_KEY", "").strip())


def _create_interaction(payload: dict[str, Any]) -> dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise GeminiIntegrationError(
            "GEMINI_API_KEY is not configured in the server environment."
        )

    request = Request(
        INTERACTIONS_URL,
        data=json.dumps(payload, separators=(",", ":")).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "User-Agent": "aistudio-build",
            "x-goog-api-key": api_key,
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=GEMINI_TIMEOUT_SECONDS) as response:
            result = json.loads(response.read())
    except HTTPError as error:
        raise GeminiIntegrationError(
            f"Gemini request failed with HTTP {error.code}."
        ) from error
    except (TimeoutError, URLError, OSError) as error:
        raise GeminiIntegrationError(
            "Gemini could not be reached. Check the server connection and try again."
        ) from error
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise GeminiIntegrationError(
            "Gemini returned an invalid response."
        ) from error

    if not isinstance(result, dict):
        raise GeminiIntegrationError("Gemini returned an invalid response.")
    return result


def _output_json(payload: dict[str, Any]) -> dict[str, Any]:
    output_text = payload.get("output_text")
    if not isinstance(output_text, str) or not output_text.strip():
        raise GeminiIntegrationError("Empty response received from Gemini.")
    try:
        result = json.loads(output_text)
    except json.JSONDecodeError as error:
        raise GeminiIntegrationError("Gemini returned an invalid structured response.") from error
    if not isinstance(result, dict):
        raise GeminiIntegrationError("Gemini returned an invalid structured response.")
    return result


ASSISTANT_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "reply": {"type": "string"},
        "action": {
            "type": "object",
            "properties": {
                "type": {
                    "type": "string",
                    "enum": ["none", "add_grocery", "add_shopping", "consume_grocery"],
                },
                "name": {"type": "string"},
                "category": {
                    "type": "string",
                    "enum": [
                        "Produce",
                        "Dairy & Eggs",
                        "Proteins",
                        "Pantry",
                        "Bakery",
                        "Beverages",
                        "Frozen",
                        "Herbs & Spices",
                    ],
                },
                "quantity": {"type": "number"},
                "unit": {"type": "string"},
                "days_until_expiry": {"type": "number"},
                "estimated_cost": {"type": "number"},
            },
            "required": ["type"],
        },
    },
    "required": ["reply", "action"],
}


def run_kitchen_assistant(
    user_message: str,
    inventory: list[dict[str, Any]],
) -> dict[str, Any]:
    compact_inventory = inventory[:30]
    interaction = _create_interaction(
        {
            "model": MODEL,
            "system_instruction": """You are FreshSense AI, a concise, practical smart kitchen assistant.
You have the user's live grocery inventory below.
When the user asks to add a grocery item to the fridge/pantry (e.g. "add milk", "bought 2 avocados"), return action.type = "add_grocery" with sensible defaults (e.g. milk -> Dairy & Eggs, 1 carton, 7 days_until_expiry, $4.79).
When they ask to add something to the shopping list, return action.type = "add_shopping".
When they say they finished or used up an item, return action.type = "consume_grocery" with the closest matching name.
Otherwise return action.type = "none" and give a crisp, helpful response grounded in their real inventory (prioritizing items with lowest days_left).
Keep replies friendly, clear, and concise (2-4 sentences). Do not use markdown code blocks.""",
            "input": (
                f"Current inventory (JSON): {json.dumps(compact_inventory, separators=(',', ':'))}"
                f"\n\nUser message: {user_message}"
            ),
            "store": False,
            "response_format": {
                "type": "text",
                "mime_type": "application/json",
                "schema": ASSISTANT_RESPONSE_SCHEMA,
            },
        }
    )
    return _output_json(interaction)


VISION_SCHEMAS = {
    "groceries": {
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "category": {
                            "type": "string",
                            "enum": [
                                "Produce",
                                "Dairy & Eggs",
                                "Proteins",
                                "Pantry",
                                "Bakery",
                                "Beverages",
                                "Frozen",
                                "Herbs & Spices",
                            ],
                        },
                        "quantity": {"type": "number"},
                        "unit": {"type": "string"},
                        "estimated_days_fresh": {"type": "number"},
                        "estimated_cost": {"type": "number"},
                    },
                    "required": [
                        "name",
                        "category",
                        "quantity",
                        "unit",
                        "estimated_days_fresh",
                        "estimated_cost",
                    ],
                },
            },
            "summary": {"type": "string"},
        },
        "required": ["items", "summary"],
    },
    "calories": {
        "type": "object",
        "properties": {
            "meal_name": {"type": "string"},
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "portion": {"type": "string"},
                        "calories": {"type": "number"},
                        "protein_g": {"type": "number"},
                        "carbs_g": {"type": "number"},
                        "fat_g": {"type": "number"},
                    },
                    "required": ["name", "portion", "calories"],
                },
            },
            "notes": {"type": "string"},
        },
        "required": ["meal_name", "items", "notes"],
    },
    "freshness": {
        "type": "object",
        "properties": {
            "produce_detected": {"type": "string"},
            "visual_assessment": {
                "type": "string",
                "enum": ["Fresh", "Use Soon", "Check Closely", "Unclear"],
            },
            "confidence_note": {"type": "string"},
            "estimated_days_remaining": {"type": "number"},
            "observations": {"type": "array", "items": {"type": "string"}},
            "storage_tip": {"type": "string"},
        },
        "required": [
            "produce_detected",
            "visual_assessment",
            "confidence_note",
            "estimated_days_remaining",
            "observations",
            "storage_tip",
        ],
    },
}

VISION_PROMPTS = {
    "groceries": (
        "List the visible grocery or produce items in this photo. Estimate typical shelf life "
        "days in a home refrigerator and a realistic US grocery price."
    ),
    "calories": (
        "Identify each visible food component in this meal photo and estimate its portion size, "
        "calories, protein_g, carbs_g, and fat_g. Remind that values are visual estimates."
    ),
    "freshness": (
        "Inspect the visible fruits or vegetables for visual freshness cues (color, firmness "
        "signs, bruising, wilting, spots). Note clearly that visual inspection cannot replace "
        "food safety checks."
    ),
}


def analyze_food_image(
    base64_data: str,
    mime_type: str,
    mode: str,
) -> dict[str, Any]:
    if mode not in VISION_SCHEMAS:
        raise GeminiIntegrationError("Invalid analysis mode.")
    interaction = _create_interaction(
        {
            "model": MODEL,
            "input": [
                {"type": "image", "mime_type": mime_type, "data": base64_data},
                {"type": "text", "text": VISION_PROMPTS[mode]},
            ],
            "store": False,
            "response_format": {
                "type": "text",
                "mime_type": "application/json",
                "schema": VISION_SCHEMAS[mode],
            },
        }
    )
    return _output_json(interaction)
