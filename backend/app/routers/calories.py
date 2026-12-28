import json
import math
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, Response
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import (
    UserIdentity,
    require_authenticated_user,
    require_same_origin_mutation,
)
from app.database import CalorieLog, get_db


router = APIRouter(prefix="/api/calories/logs", tags=["calories"])
LOG_SOURCES = {"manual", "gemini_vision", "yolo_placeholder"}
MAX_ITEMS_PER_LOG = 50
MAX_ITEM_CALORIES = 1_000_000
MAX_MEAL_NAME_LENGTH = 120


def _error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


def _is_finite_number(value: Any) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError, OverflowError):
        return False


def _validate_payload(payload: Any) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    body = payload if isinstance(payload, dict) else {}
    meal_name = body.get("meal_name", "Logged Meal")
    if meal_name is None or meal_name == "":
        meal_name = "Logged Meal"
    if not isinstance(meal_name, str):
        return None, "Meal name must be text."
    meal_name = meal_name.strip() or "Logged Meal"
    if len(meal_name) > MAX_MEAL_NAME_LENGTH:
        return None, "Meal name must be 120 characters or fewer."

    raw_items = body.get("detected_items")
    if not isinstance(raw_items, list) or not raw_items:
        return None, "At least one food item is required."
    if len(raw_items) > MAX_ITEMS_PER_LOG:
        return None, "A meal log can contain no more than 50 food items."

    items: list[dict[str, Any]] = []
    for index, raw_item in enumerate(raw_items, start=1):
        if not isinstance(raw_item, dict):
            return None, f"Food item {index} must be an object."
        name = raw_item.get("name")
        portion = raw_item.get("portion")
        calories = raw_item.get("calories")
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 120:
            return None, f"Food item {index} needs a name of 1 to 120 characters."
        if not isinstance(portion, str) or not portion.strip() or len(portion.strip()) > 80:
            return None, f"Food item {index} needs a portion description of 1 to 80 characters."
        if (
            not _is_finite_number(calories)
            or calories < 0
            or calories > MAX_ITEM_CALORIES
        ):
            return None, f"Food item {index} calories must be between 0 and 1,000,000."

        item: dict[str, Any] = {
            "name": name.strip(),
            "portion": portion.strip(),
            "calories": calories,
        }
        for field in ("protein_g", "carbs_g", "fat_g"):
            if field not in raw_item:
                continue
            value = raw_item[field]
            if (
                not _is_finite_number(value)
                or value < 0
                or value > MAX_ITEM_CALORIES
            ):
                return None, f"Food item {index} {field} must be a non-negative finite number."
            item[field] = value
        items.append(item)

    source = body.get("source") or "manual"
    if not isinstance(source, str) or source not in LOG_SOURCES:
        return None, "Calorie log source is invalid."

    total_calories = sum(
        math.floor(max(0, float(item["calories"])) + 0.5)
        for item in items
    )
    return {
        "meal_name": meal_name,
        "detected_items": items,
        "total_calories": total_calories,
        "source": source,
    }, None


def _log_data(log: CalorieLog) -> dict[str, Any]:
    try:
        detected_items = json.loads(log.detected_items_json)
    except (json.JSONDecodeError, TypeError):
        detected_items = []
    if not isinstance(detected_items, list):
        detected_items = []
    return {
        "id": log.id,
        "meal_name": log.meal_name,
        "detected_items": detected_items,
        "total_calories": int(log.total_calories),
        "source": log.source,
        "logged_at": log.logged_at,
    }


def _parse_log_id(raw_id: str) -> Optional[int]:
    try:
        numeric_id = float(raw_id)
    except (TypeError, ValueError, OverflowError):
        return None
    if (
        not math.isfinite(numeric_id)
        or not numeric_id.is_integer()
        or numeric_id < 1
        or numeric_id > 9_223_372_036_854_775_807
    ):
        return None
    return int(numeric_id)


@router.get("")
def list_calorie_logs(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        logs = db.execute(
            select(CalorieLog)
            .where(CalorieLog.user_id == user.id)
            .order_by(CalorieLog.id.desc())
            .limit(25)
        ).scalars().all()
        response.headers["Cache-Control"] = "no-store"
        return [_log_data(log) for log in logs]
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to load calorie logs.")


@router.post(
    "",
    status_code=201,
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
def create_calorie_log(
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    data, error = _validate_payload(payload)
    if error or data is None:
        return _error(400, error or "Invalid calorie log data.")
    logged_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
        "+00:00",
        "Z",
    )
    log = CalorieLog(
        user_id=user.id,
        meal_name=data["meal_name"],
        detected_items_json=json.dumps(
            data["detected_items"],
            separators=(",", ":"),
        ),
        total_calories=data["total_calories"],
        source=data["source"],
        logged_at=logged_at,
    )
    try:
        db.add(log)
        db.commit()
        db.refresh(log)
        response.headers["Cache-Control"] = "no-store"
        return _log_data(log)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to save calorie log.")


@router.delete(
    "/{raw_id}",
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
def delete_calorie_log(
    raw_id: str,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    log_id = _parse_log_id(raw_id)
    if log_id is None:
        return _error(404, "Calorie log not found.")
    try:
        log = db.execute(
            select(CalorieLog).where(
                CalorieLog.id == log_id,
                CalorieLog.user_id == user.id,
            )
        ).scalar_one_or_none()
        if log is None:
            return _error(404, "Calorie log not found.")
        db.delete(log)
        db.commit()
        return JSONResponse(
            content={"deleted": True},
            headers={"Cache-Control": "no-store"},
        )
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to delete calorie log.")
