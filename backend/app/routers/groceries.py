import math
from datetime import date, datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, Query, Response
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import (
    UserIdentity,
    require_authenticated_user,
    require_same_origin_mutation,
)
from app.database import GroceryItem, MonthlyWasteHistory, get_db


router = APIRouter(prefix="/api/groceries", tags=["groceries"])

CATEGORIES = {
    "Produce",
    "Dairy & Eggs",
    "Proteins",
    "Pantry",
    "Bakery",
    "Beverages",
    "Frozen",
    "Herbs & Spices",
}
STORAGE_LOCATIONS = {"Fridge", "Freezer", "Pantry", "Crisper Drawer"}
ITEM_STATUSES = {"active", "consumed", "wasted"}
UPDATE_FIELDS = {
    "name",
    "category",
    "quantity",
    "unit",
    "purchase_date",
    "expiry_date",
    "storage_location",
    "estimated_cost",
    "status",
    "notes",
}


def _error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


def _today_date() -> str:
    local_midnight = datetime.now().astimezone().replace(
        hour=0,
        minute=0,
        second=0,
        microsecond=0,
    )
    return local_midnight.astimezone(timezone.utc).date().isoformat()


def _validate_date(value: Any, field: str, *, required: bool = False) -> tuple[Optional[str], Optional[str]]:
    if value is None or value == "":
        if required:
            if field == "expiry_date":
                return None, "Expiry date is required."
            return None, f"{field.replace('_', ' ').capitalize()} is required."
        return None, None
    if not isinstance(value, str):
        return None, f"{field.replace('_', ' ').capitalize()} must be a valid date."
    try:
        parsed_date = date.fromisoformat(value)
    except ValueError:
        return None, f"{field.replace('_', ' ').capitalize()} must be a valid date."
    if parsed_date.isoformat() != value:
        return None, f"{field.replace('_', ' ').capitalize()} must use YYYY-MM-DD format."
    return value, None


def _number(value: Any, field: str, *, default: float) -> tuple[Optional[float], Optional[str]]:
    if value is None:
        return default, None
    if isinstance(value, bool):
        return None, f"{field.replace('_', ' ').capitalize()} must be a number."
    if isinstance(value, str) and not value.strip():
        return 0.0, None
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError):
        return None, f"{field.replace('_', ' ').capitalize()} must be a number."
    if not math.isfinite(result):
        return None, f"{field.replace('_', ' ').capitalize()} must be a finite number."
    return result, None


def _parse_item_id(raw_id: str) -> Optional[int]:
    try:
        parsed = float(raw_id)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(parsed) or not parsed.is_integer():
        return None
    return int(parsed)


def _days_until_expiry(expiry_date: str) -> int:
    try:
        return (date.fromisoformat(expiry_date) - date.today()).days
    except (TypeError, ValueError):
        return 0


def _enrich_grocery(item: GroceryItem) -> dict[str, Any]:
    days = _days_until_expiry(item.expiry_date)
    perishable_boost = (
        14
        if item.category in {"Produce", "Herbs & Spices"}
        else 10
        if item.category in {"Proteins", "Dairy & Eggs"}
        else 8
        if item.category == "Bakery"
        else 0
    )

    if days < 0:
        risk = "High"
        score = 98
        reason = f"Past expiry date by {abs(days)} day{'s' if abs(days) != 1 else ''}."
        recommendation = "Inspect freshness immediately; compost or discard if spoiled."
    elif days <= 2:
        risk = "High"
        score = min(96, 80 + perishable_boost - days * 3)
        remaining = (
            "less than 24 hours"
            if days == 0
            else f"{days} day{'s' if days != 1 else ''}"
        )
        reason = f"Expires in {remaining} ({item.category})."
        recommendation = (
            f"Prioritize {item.name.lower()} in today's meal or freeze immediately."
        )
    elif days <= 5:
        risk = "Medium"
        score = min(72, 48 + perishable_boost - (days - 2) * 5)
        reason = f"{days} days left before peak freshness declines."
        recommendation = (
            f"Schedule {item.name.lower()} in your meal plan over the next 2–3 days."
        )
    else:
        risk = "Low"
        score = max(6, 28 - min(20, days) + math.floor(perishable_boost / 3 + 0.5))
        reason = (
            f"{days} days of shelf life remaining under "
            f"{item.storage_location.lower()} storage."
        )
        recommendation = "No urgent action needed. Rotate older stock forward."

    return {
        "id": item.id,
        "name": item.name,
        "category": item.category,
        "quantity": float(item.quantity),
        "unit": item.unit,
        "purchase_date": item.purchase_date,
        "expiry_date": item.expiry_date,
        "storage_location": item.storage_location,
        "estimated_cost": float(item.estimated_cost),
        "status": item.status,
        "notes": item.notes,
        "created_at": item.created_at,
        "user_id": item.user_id,
        "days_until_expiry": days,
        "waste_risk": risk,
        "waste_risk_score": score,
        "waste_reason": reason,
        "recommendation": recommendation,
    }


def _validate_category(value: Any, *, default: Optional[str] = None) -> tuple[Optional[str], Optional[str]]:
    if value is None or value == "":
        value = default
    if not isinstance(value, str) or value not in CATEGORIES:
        return None, "Category is invalid."
    return value, None


def _validate_location(value: Any, *, default: Optional[str] = None) -> tuple[Optional[str], Optional[str]]:
    if value is None or value == "":
        value = default
    if not isinstance(value, str) or value not in STORAGE_LOCATIONS:
        return None, "Storage location is invalid."
    return value, None


def _validate_name(value: Any) -> tuple[Optional[str], Optional[str]]:
    if not isinstance(value, str) or not value.strip():
        return None, "Item name is required."
    return value.strip(), None


def _validate_unit(value: Any, *, default: Optional[str] = None) -> tuple[Optional[str], Optional[str]]:
    if value is None or value == "":
        value = default
    if not isinstance(value, str):
        return None, "Unit must be text."
    return value.strip() or "pcs", None


def _validate_notes(value: Any, *, default: str = "") -> tuple[Optional[str], Optional[str]]:
    if value is None:
        value = default
    if not isinstance(value, str):
        return None, "Notes must be text."
    return value.strip(), None


def _validate_create_payload(body: Any) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    payload = body if isinstance(body, dict) else {}
    name, error = _validate_name(payload.get("name"))
    if error or name is None:
        return None, error or "Item name is required."

    expiry_date, error = _validate_date(payload.get("expiry_date"), "expiry_date", required=True)
    if error or expiry_date is None:
        return None, error or "Expiry date is required."
    purchase_date, error = _validate_date(payload.get("purchase_date"), "purchase_date")
    if error:
        return None, error

    category, error = _validate_category(payload.get("category"), default="Produce")
    if error or category is None:
        return None, error or "Category is invalid."
    storage_location, error = _validate_location(
        payload.get("storage_location"),
        default="Fridge",
    )
    if error or storage_location is None:
        return None, error or "Storage location is invalid."
    unit, error = _validate_unit(payload.get("unit"), default="pcs")
    if error or unit is None:
        return None, error or "Unit must be text."
    notes, error = _validate_notes(payload.get("notes"))
    if error or notes is None:
        return None, error or "Notes must be text."

    quantity, error = _number(payload.get("quantity", 1), "quantity", default=1)
    if error or quantity is None:
        return None, error or "Quantity must be a finite number."
    estimated_cost, error = _number(
        payload.get("estimated_cost", 0),
        "estimated_cost",
        default=0,
    )
    if error or estimated_cost is None:
        return None, error or "Estimated cost must be a finite number."

    return {
        "name": name,
        "category": category,
        "quantity": max(0.1, quantity),
        "unit": unit,
        "purchase_date": purchase_date or _today_date(),
        "expiry_date": expiry_date,
        "storage_location": storage_location,
        "estimated_cost": max(0, estimated_cost),
        "notes": notes,
    }, None


def _validate_update_payload(body: Any) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    payload = body if isinstance(body, dict) else {}
    updates = {key: value for key, value in payload.items() if key in UPDATE_FIELDS}

    if "name" in updates:
        name, error = _validate_name(updates["name"])
        if error or name is None:
            return None, error or "Item name is required."
        updates["name"] = name
    if updates.get("category") is not None:
        category, error = _validate_category(updates["category"])
        if error or category is None:
            return None, error or "Category is invalid."
        updates["category"] = category
    if "quantity" in updates:
        quantity, error = _number(updates["quantity"], "quantity", default=0)
        if error or quantity is None:
            return None, error or "Quantity must be a finite number."
        updates["quantity"] = max(0.1, quantity)
    if "unit" in updates:
        unit, error = _validate_unit(updates["unit"])
        if error or unit is None:
            return None, error or "Unit must be text."
        updates["unit"] = unit
    for field in ("purchase_date", "expiry_date"):
        if updates.get(field) is not None:
            parsed_date, error = _validate_date(updates[field], field, required=True)
            if error or parsed_date is None:
                return None, error or f"{field.replace('_', ' ').capitalize()} is required."
            updates[field] = parsed_date
    if updates.get("storage_location") is not None:
        location, error = _validate_location(updates["storage_location"])
        if error or location is None:
            return None, error or "Storage location is invalid."
        updates["storage_location"] = location
    if "estimated_cost" in updates:
        estimated_cost, error = _number(
            updates["estimated_cost"],
            "estimated_cost",
            default=0,
        )
        if error or estimated_cost is None:
            return None, error or "Estimated cost must be a finite number."
        updates["estimated_cost"] = max(0, estimated_cost)
    if updates.get("status") is not None:
        if not isinstance(updates["status"], str) or updates["status"] not in ITEM_STATUSES:
            return None, "Item status is invalid."
    if "notes" in updates:
        notes, error = _validate_notes(updates["notes"])
        if error:
            return None, error
        if notes is None:
            return None, "Notes must be text."
        updates["notes"] = notes
    return updates, None


def _update_monthly_waste_history_for_status(
    db: Session,
    user_id: int,
    old_status: str,
    new_status: str,
    old_cost: float,
) -> None:
    if old_status != "active" or new_status not in {"consumed", "wasted"}:
        return

    event_cost = math.floor(old_cost * 100 + 0.5) / 100
    current_month = datetime.now(timezone.utc)
    month_index = current_month.year * 12 + current_month.month
    history = db.execute(
        select(MonthlyWasteHistory)
        .where(
            MonthlyWasteHistory.user_id == user_id,
            MonthlyWasteHistory.month_index == month_index,
        )
        .order_by(MonthlyWasteHistory.id.desc())
        .limit(1)
    ).scalar_one_or_none()
    if history is None:
        db.add(
            MonthlyWasteHistory(
                month_label=current_month.strftime("%b %Y"),
                month_index=month_index,
                waste_cost=event_cost if new_status == "wasted" else 0,
                saved_cost=event_cost if new_status == "consumed" else 0,
                spend_cost=0,
                items_saved=int(new_status == "consumed"),
                items_wasted=int(new_status == "wasted"),
                user_id=user_id,
            )
        )
        return

    if new_status == "consumed":
        db.execute(
            update(MonthlyWasteHistory)
            .where(MonthlyWasteHistory.id == history.id)
            .values(
                saved_cost=func.round(MonthlyWasteHistory.saved_cost + event_cost, 2),
                items_saved=MonthlyWasteHistory.items_saved + 1,
            )
        )
    else:
        db.execute(
            update(MonthlyWasteHistory)
            .where(MonthlyWasteHistory.id == history.id)
            .values(
                waste_cost=func.round(MonthlyWasteHistory.waste_cost + event_cost, 2),
                items_wasted=MonthlyWasteHistory.items_wasted + 1,
            )
        )


@router.get("")
def list_groceries(
    response: Response,
    status: str = Query(default="active"),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    response.headers["Cache-Control"] = "no-store"
    try:
        query = select(GroceryItem).where(GroceryItem.user_id == user.id)
        if status != "all":
            query = query.where(GroceryItem.status == status)
        items = db.execute(
            query.order_by(GroceryItem.expiry_date.asc(), GroceryItem.id.desc())
        ).scalars()
        return [_enrich_grocery(item) for item in items]
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to load groceries.")


@router.post("")
def create_grocery(
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    _same_origin: None = Depends(require_same_origin_mutation),
    db: Session = Depends(get_db),
) -> Response:
    item_data, error = _validate_create_payload(payload)
    if error or item_data is None:
        return _error(400, error or "Invalid grocery item data.")

    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
        "+00:00",
        "Z",
    )
    item = GroceryItem(
        **item_data,
        status="active",
        created_at=now,
        user_id=user.id,
    )
    try:
        db.add(item)
        db.commit()
        db.refresh(item)
        return JSONResponse(
            status_code=201,
            content=_enrich_grocery(item),
            headers={"Cache-Control": "no-store"},
        )
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to add grocery item.")


@router.patch("/{raw_id}")
def update_grocery(
    raw_id: str,
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    _same_origin: None = Depends(require_same_origin_mutation),
    db: Session = Depends(get_db),
) -> Any:
    item_id = _parse_item_id(raw_id)
    if item_id is None:
        return _error(400, "Invalid item id.")
    updates, error = _validate_update_payload(payload)
    if error or updates is None:
        return _error(400, error or "Invalid grocery item data.")

    try:
        item = db.execute(
            select(GroceryItem).where(
                GroceryItem.id == item_id,
                GroceryItem.user_id == user.id,
            )
        ).scalar_one_or_none()
        if item is None:
            return _error(404, "Grocery item not found.")

        old_status = item.status
        old_cost = float(item.estimated_cost)
        for field, value in updates.items():
            if value is not None:
                setattr(item, field, value)
        _update_monthly_waste_history_for_status(
            db,
            user.id,
            old_status,
            item.status,
            old_cost,
        )

        db.commit()
        db.refresh(item)
        response.headers["Cache-Control"] = "no-store"
        return _enrich_grocery(item)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to update grocery item.")


@router.delete("/{raw_id}")
def delete_grocery(
    raw_id: str,
    user: UserIdentity = Depends(require_authenticated_user),
    _same_origin: None = Depends(require_same_origin_mutation),
    db: Session = Depends(get_db),
) -> Response:
    item_id = _parse_item_id(raw_id)
    if item_id is None:
        return _error(400, "Invalid item id.")

    try:
        item = db.execute(
            select(GroceryItem).where(
                GroceryItem.id == item_id,
                GroceryItem.user_id == user.id,
            )
        ).scalar_one_or_none()
        if item is None:
            return _error(404, "Grocery item not found.")
        db.delete(item)
        db.commit()
        return JSONResponse(
            content={"deleted": True, "id": item_id},
            headers={"Cache-Control": "no-store"},
        )
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to delete grocery item.")
