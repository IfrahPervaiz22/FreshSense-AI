import base64
import binascii
import json
import math
import re
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from app.auth import require_authenticated_user, require_same_origin_mutation
from app.gemini import GeminiIntegrationError, analyze_food_image


router = APIRouter(tags=["vision"])
MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024
MAX_IMAGE_BYTES = 7 * 1024 * 1024
DATA_URL_PATTERN = re.compile(
    r"^data:(image/jpeg|image/png|image/webp);base64,([A-Za-z0-9+/]+={0,2})$"
)
IMAGE_SIGNATURES = {
    "image/jpeg": lambda image: image.startswith(b"\xff\xd8\xff"),
    "image/png": lambda image: image.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/webp": lambda image: (
        len(image) >= 12 and image.startswith(b"RIFF") and image[8:12] == b"WEBP"
    ),
}


class RequestBodyTooLarge(ValueError):
    pass


def _error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


async def _read_json_limited(request: Request) -> Any:
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            declared_size = int(content_length)
        except ValueError:
            raise ValueError("Content-Length header is invalid.")
        if declared_size > MAX_REQUEST_BODY_BYTES:
            raise RequestBodyTooLarge

    chunks = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > MAX_REQUEST_BODY_BYTES:
            raise RequestBodyTooLarge
        chunks.append(chunk)
    try:
        return json.loads(b"".join(chunks))
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise ValueError("Request body must be valid JSON.") from error


def _parse_image_data_url(value: Any) -> tuple[str, str] | None:
    if not isinstance(value, str):
        return None
    match = DATA_URL_PATTERN.fullmatch(value)
    if match is None:
        return None
    mime_type, encoded = match.groups()
    try:
        image_bytes = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        return None
    if (
        not image_bytes
        or len(image_bytes) > MAX_IMAGE_BYTES
        or base64.b64encode(image_bytes).decode("ascii") != encoded
        or not IMAGE_SIGNATURES[mime_type](image_bytes)
    ):
        return None
    return mime_type, encoded


def _is_finite_number(value: Any) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError, OverflowError):
        return False


def _valid_vision_result(mode: str, result: dict[str, Any]) -> bool:
    if mode == "groceries":
        items = result.get("items")
        return (
            isinstance(items, list)
            and isinstance(result.get("summary"), str)
            and all(isinstance(item, dict) for item in items)
        )
    if mode == "calories":
        items = result.get("items")
        return (
            isinstance(result.get("meal_name"), str)
            and isinstance(items, list)
            and isinstance(result.get("notes"), str)
            and all(
                isinstance(item, dict)
                and isinstance(item.get("name"), str)
                and isinstance(item.get("portion"), str)
                and _is_finite_number(item.get("calories"))
                and item["calories"] >= 0
                for item in items
            )
        )
    assessment = result.get("visual_assessment")
    return (
        isinstance(result.get("produce_detected"), str)
        and isinstance(assessment, str)
        and assessment in {"Fresh", "Use Soon", "Check Closely", "Unclear"}
        and isinstance(result.get("confidence_note"), str)
        and _is_finite_number(result.get("estimated_days_remaining"))
        and isinstance(result.get("observations"), list)
        and all(isinstance(observation, str) for observation in result["observations"])
        and isinstance(result.get("storage_tip"), str)
    )


@router.post(
    "/api/vision/analyze",
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
async def analyze_vision(request: Request) -> Any:
    try:
        payload = await _read_json_limited(request)
    except RequestBodyTooLarge:
        return _error(413, "Image request is too large.")
    except ValueError as error:
        return _error(400, str(error))

    body = payload if isinstance(payload, dict) else {}
    image_data_url = body.get("imageDataUrl")
    mode = body.get("mode")
    if not image_data_url or not isinstance(image_data_url, str):
        return _error(400, "Please upload an image first.")
    if not isinstance(mode, str) or mode not in {"groceries", "calories", "freshness"}:
        return _error(400, "Invalid analysis mode.")
    parsed = _parse_image_data_url(image_data_url)
    if parsed is None:
        return _error(
            400,
            "Image must be a valid base64 data URL (JPEG, PNG, or WebP) smaller than 7 MB.",
        )

    try:
        result = analyze_food_image(parsed[1], parsed[0], mode)
    except GeminiIntegrationError as error:
        return _error(502, str(error))
    if not isinstance(result, dict):
        return _error(502, "Gemini returned an invalid analysis response.")
    if not _valid_vision_result(mode, result):
        return _error(502, "Gemini returned an invalid analysis response.")
    return JSONResponse(
        content={"provider": "gemini_vision", "mode": mode, "result": result},
        headers={"Cache-Control": "no-store"},
    )
