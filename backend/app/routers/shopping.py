import math
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, Response
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import UserIdentity, require_authenticated_user, require_same_origin_mutation
from app.database import (
    GroceryItem,
    ShoppingItem,
    UserBudgetSettings,
    get_db,
)
from app.routers.groceries import (
    CATEGORIES,
    _days_until_expiry,
    _enrich_grocery,
)


router = APIRouter(tags=["shopping"])
SOURCES = {"manual", "recipe", "restock", "assistant"}
STAPLES = (
    ("Baby Spinach", "Produce", "clamshell", 4.49, 1),
    ("Farm Eggs", "Dairy & Eggs", "pcs", 5.99, 12),
    ("Oat Milk", "Beverages", "carton", 4.79, 1),
    ("Avocado", "Produce", "pcs", 3.98, 1),
    ("Greek Yogurt", "Dairy & Eggs", "tub", 5.49, 1),
)


def _error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


def _finite_number(value: Any, field: str) -> tuple[Optional[float], Optional[str]]:
    if isinstance(value, bool):
        return None, f"{field} must be a number."
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None, f"{field} must be a number."
    if not math.isfinite(number):
        return None, f"{field} must be a finite number."
    return number, None


def _item_data(item: ShoppingItem) -> dict[str, Any]:
    return {
        "id": item.id,
        "name": item.name,
        "category": item.category,
        "quantity": float(item.quantity),
        "unit": item.unit,
        "estimated_cost": float(item.estimated_cost),
        "purchased": bool(item.purchased),
        "source": item.source,
        "created_at": item.created_at,
    }


def _round_money(value: float) -> float:
    return math.floor(value * 100 + 0.5) / 100


def _budget_data(db: Session, user_id: int) -> dict[str, Any]:
    settings = db.get(UserBudgetSettings, user_id)
    if settings is None:
        return {
            "monthly_budget": 420,
            "household_size": 2,
            "updated_at": datetime.now(timezone.utc).isoformat(
                timespec="milliseconds"
            ).replace("+00:00", "Z"),
        }
    return {
        "monthly_budget": float(settings.monthly_budget),
        "household_size": int(settings.household_size),
        "updated_at": settings.updated_at,
    }


def _date_offset(days_offset: int) -> str:
    local_today = datetime.now().astimezone().date()
    return (local_today + timedelta(days=days_offset)).isoformat()


def _grocery_for_shopping_item(
    shopping_item: ShoppingItem,
    user_id: int,
    days_until_expiry: int,
) -> GroceryItem:
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
        "+00:00",
        "Z",
    )
    return GroceryItem(
        name=shopping_item.name,
        category=shopping_item.category,
        quantity=float(shopping_item.quantity),
        unit=shopping_item.unit,
        purchase_date=_date_offset(0),
        expiry_date=_date_offset(days_until_expiry),
        storage_location=(
            "Pantry" if shopping_item.category == "Pantry" else "Fridge"
        ),
        estimated_cost=float(shopping_item.estimated_cost),
        status="active",
        notes="Moved from shopping list",
        created_at=now,
        user_id=user_id,
    )


def _validate_shopping_item(payload: Any) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    body = payload if isinstance(payload, dict) else {}
    name = body.get("name")
    if not isinstance(name, str) or not name.strip():
        return None, "Shopping item name is required."
    category = body.get("category") or "Produce"
    if not isinstance(category, str) or category not in CATEGORIES:
        return None, "Shopping item category is invalid."
    quantity, error = _finite_number(body.get("quantity", 1), "Quantity")
    if error or quantity is None:
        return None, error or "Quantity must be a finite number."
    estimated_cost, error = _finite_number(
        body.get("estimated_cost", 4.25),
        "Estimated cost",
    )
    if error or estimated_cost is None:
        return None, error or "Estimated cost must be a finite number."
    unit = body.get("unit") or "pcs"
    if not isinstance(unit, str):
        return None, "Shopping item unit must be text."
    source = body.get("source") or "manual"
    if not isinstance(source, str) or source not in SOURCES:
        return None, "Shopping item source is invalid."

    return {
        "name": name.strip(),
        "category": category,
        "quantity": max(0.1, quantity),
        "unit": unit.strip(),
        "estimated_cost": max(0, estimated_cost),
        "source": source,
    }, None


def _validate_shopping_update(payload: Any) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    body = payload if isinstance(payload, dict) else {}
    updates = {}
    if "name" in body:
        name = body["name"]
        if not isinstance(name, str) or not name.strip():
            return None, "Shopping item name is required."
        updates["name"] = name.strip()
    if "category" in body and body["category"] is not None:
        category = body["category"]
        if not isinstance(category, str) or category not in CATEGORIES:
            return None, "Shopping item category is invalid."
        updates["category"] = category
    if "quantity" in body:
        quantity, error = _finite_number(body["quantity"], "Quantity")
        if error or quantity is None:
            return None, error or "Quantity must be a finite number."
        updates["quantity"] = max(0.1, quantity)
    if "unit" in body:
        unit = body["unit"]
        if not isinstance(unit, str):
            return None, "Shopping item unit must be text."
        updates["unit"] = unit.strip()
    if "estimated_cost" in body:
        estimated_cost, error = _finite_number(body["estimated_cost"], "Estimated cost")
        if error or estimated_cost is None:
            return None, error or "Estimated cost must be a finite number."
        updates["estimated_cost"] = max(0, estimated_cost)
    if "purchased" in body:
        if not isinstance(body["purchased"], bool):
            return None, "Purchased must be a boolean."
        updates["purchased"] = int(body["purchased"])
    return updates, None


def _item_id(raw_id: str) -> Optional[int]:
    try:
        value = float(raw_id)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(value) or not value.is_integer():
        return None
    return int(value)


@router.get("/api/shopping")
def get_shopping(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        items = db.execute(
            select(ShoppingItem)
            .where(ShoppingItem.user_id == user.id)
            .order_by(ShoppingItem.purchased.asc(), ShoppingItem.id.desc())
        ).scalars().all()
        item_data = [_item_data(item) for item in items]
        estimated_total = sum(
            item["estimated_cost"] * item["quantity"] for item in item_data
        )
        remaining_total = sum(
            item["estimated_cost"] * item["quantity"]
            for item in item_data
            if not item["purchased"]
        )
        response.headers["Cache-Control"] = "no-store"
        return {
            "items": item_data,
            "budget": _budget_data(db, user.id),
            "estimated_total": _round_money(estimated_total),
            "remaining_total": _round_money(remaining_total),
        }
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to load shopping list.")


@router.post("/api/shopping", dependencies=[Depends(require_same_origin_mutation)])
def add_shopping_item(
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    item_data, error = _validate_shopping_item(payload)
    if error or item_data is None:
        return _error(400, error or "Invalid shopping item data.")

    item = ShoppingItem(
        **item_data,
        purchased=0,
        created_at=datetime.now(timezone.utc).isoformat(
            timespec="milliseconds"
        ).replace("+00:00", "Z"),
        user_id=user.id,
    )
    try:
        db.add(item)
        db.commit()
        db.refresh(item)
        return JSONResponse(
            status_code=201,
            content=_item_data(item),
            headers={"Cache-Control": "no-store"},
        )
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to add shopping item.")


@router.post(
    "/api/shopping/generate",
    dependencies=[Depends(require_same_origin_mutation)],
)
def generate_shopping_list(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        active = db.execute(
            select(GroceryItem).where(
                GroceryItem.user_id == user.id,
                GroceryItem.status == "active",
            )
        ).scalars().all()
        existing = db.execute(
            select(ShoppingItem).where(ShoppingItem.user_id == user.id)
        ).scalars().all()
        existing_names = {item.name.lower() for item in existing}
        candidates = []

        for item in active:
            if (
                _days_until_expiry(item.expiry_date) <= 2
                and item.name.lower() not in existing_names
            ):
                candidates.append(
                    {
                        "name": item.name,
                        "category": item.category,
                        "quantity": 1,
                        "unit": item.unit,
                        "estimated_cost": (
                            float(item.estimated_cost)
                            if float(item.estimated_cost) > 0
                            else 4.25
                        ),
                        "source": "restock",
                    }
                )
                existing_names.add(item.name.lower())

        for name, category, unit, cost, quantity in STAPLES:
            in_inventory = any(
                item.name.lower().find(name.lower()) != -1 for item in active
            )
            if not in_inventory and name.lower() not in existing_names:
                candidates.append(
                    {
                        "name": name,
                        "category": category,
                        "quantity": quantity,
                        "unit": unit,
                        "estimated_cost": cost,
                        "source": "restock",
                    }
                )
                existing_names.add(name.lower())

        created = []
        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
            "+00:00",
            "Z",
        )
        for candidate in candidates[:6]:
            item = ShoppingItem(
                **candidate,
                purchased=0,
                created_at=now,
                user_id=user.id,
            )
            db.add(item)
            created.append(item)
        db.commit()
        for item in created:
            db.refresh(item)
        response.headers["Cache-Control"] = "no-store"
        return {
            "added_count": len(created),
            "items": [_item_data(item) for item in created],
        }
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to generate shopping list.")


@router.patch(
    "/api/shopping/{raw_id}",
    dependencies=[Depends(require_same_origin_mutation)],
)
def update_shopping_item(
    raw_id: str,
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    item_id = _item_id(raw_id)
    if item_id is None:
        return _error(404, "Shopping item not found.")
    updates, error = _validate_shopping_update(payload)
    if error or updates is None:
        return _error(400, error or "Invalid shopping item data.")
    try:
        item = db.execute(
            select(ShoppingItem).where(
                ShoppingItem.id == item_id,
                ShoppingItem.user_id == user.id,
            )
        ).scalar_one_or_none()
        if item is None:
            return _error(404, "Shopping item not found.")
        for key, value in updates.items():
            setattr(item, key, value)
        db.commit()
        db.refresh(item)
        response.headers["Cache-Control"] = "no-store"
        return _item_data(item)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to update shopping item.")


@router.post(
    "/api/shopping/{raw_id}/move-to-fridge",
    dependencies=[Depends(require_same_origin_mutation)],
)
def move_shopping_item_to_fridge(
    raw_id: str,
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    item_id = _item_id(raw_id)
    if item_id is None:
        return _error(404, "Shopping item not found.")
    body = payload if isinstance(payload, dict) else {}
    raw_days = body.get("days_until_expiry", 7)
    days, error = _finite_number(raw_days, "Days until expiry")
    if error or days is None:
        days = 7
    days_offset = math.trunc(days)

    try:
        item = db.execute(
            select(ShoppingItem).where(
                ShoppingItem.id == item_id,
                ShoppingItem.user_id == user.id,
            )
        ).scalar_one_or_none()
        if item is None:
            return _error(404, "Shopping item not found.")
        grocery = _grocery_for_shopping_item(item, user.id, days_offset)
        db.add(grocery)
        db.delete(item)
        db.commit()
        db.refresh(grocery)
        response.headers["Cache-Control"] = "no-store"
        return _enrich_grocery(grocery)
    except (SQLAlchemyError, OverflowError):
        db.rollback()
        return _error(500, "Failed to move item to fridge.")


@router.delete(
    "/api/shopping/{raw_id}",
    dependencies=[Depends(require_same_origin_mutation)],
)
def delete_shopping_item(
    raw_id: str,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    item_id = _item_id(raw_id)
    if item_id is None:
        return _error(404, "Shopping item not found.")
    try:
        item = db.execute(
            select(ShoppingItem).where(
                ShoppingItem.id == item_id,
                ShoppingItem.user_id == user.id,
            )
        ).scalar_one_or_none()
        if item is None:
            return _error(404, "Shopping item not found.")
        db.delete(item)
        db.commit()
        return JSONResponse(
            content={"deleted": True, "id": item_id},
            headers={"Cache-Control": "no-store"},
        )
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to delete shopping item.")


@router.put("/api/budget", dependencies=[Depends(require_same_origin_mutation)])
def update_budget(
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    body = payload if isinstance(payload, dict) else {}
    monthly_budget, error = _finite_number(body.get("monthly_budget"), "Monthly budget")
    if error:
        return _error(400, error)
    household_size, error = _finite_number(body.get("household_size"), "Household size")
    if error:
        return _error(400, error)
    if monthly_budget is None or household_size is None:
        return _error(400, "Budget settings must be valid numbers.")

    safe_budget = max(50, min(20000, monthly_budget or 420))
    safe_size = max(1, min(16, math.floor((household_size or 2) + 0.5)))
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
        "+00:00",
        "Z",
    )
    try:
        settings = db.get(UserBudgetSettings, user.id)
        if settings is None:
            settings = UserBudgetSettings(
                user_id=user.id,
                monthly_budget=safe_budget,
                household_size=safe_size,
                updated_at=now,
            )
            db.add(settings)
        else:
            settings.monthly_budget = safe_budget
            settings.household_size = safe_size
            settings.updated_at = now
        db.commit()
        response.headers["Cache-Control"] = "no-store"
        return {
            "monthly_budget": safe_budget,
            "household_size": safe_size,
            "updated_at": now,
        }
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to save budget settings.")
