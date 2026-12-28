import math
from typing import Any

from fastapi import APIRouter, Depends, Response
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import UserIdentity, require_authenticated_user
from app.database import (
    GroceryItem,
    MonthlyWasteHistory,
    ShoppingItem,
    get_db,
)
from app.routers.groceries import _enrich_grocery
from app.routers.shopping import _budget_data


router = APIRouter(tags=["analytics"])


def _error(message: str) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


def _round_money(value: float) -> float:
    return math.floor(value * 100 + 0.5) / 100


def _monthly_history(db: Session, user_id: int) -> list[dict[str, Any]]:
    history = db.execute(
        select(MonthlyWasteHistory)
        .where(MonthlyWasteHistory.user_id == user_id)
        .order_by(MonthlyWasteHistory.month_index.asc())
    ).scalars().all()
    return [
        {
            "id": row.id,
            "month_label": row.month_label,
            "month_index": row.month_index,
            "waste_cost": float(row.waste_cost),
            "saved_cost": float(row.saved_cost),
            "spend_cost": float(row.spend_cost),
            "items_saved": int(row.items_saved),
            "items_wasted": int(row.items_wasted),
            "user_id": row.user_id,
        }
        for row in history
    ]


def _dashboard_summary(db: Session, user_id: int) -> dict[str, Any]:
    grocery_rows = db.execute(
        select(GroceryItem)
        .where(
            GroceryItem.user_id == user_id,
            GroceryItem.status == "active",
        )
        .order_by(GroceryItem.expiry_date.asc(), GroceryItem.id.desc())
    ).scalars().all()
    active = [_enrich_grocery(item) for item in grocery_rows]
    shopping = db.execute(
        select(ShoppingItem).where(ShoppingItem.user_id == user_id)
    ).scalars().all()
    budget = _budget_data(db, user_id)
    history = _monthly_history(db, user_id)

    expiring_items = [
        item for item in active if item["days_until_expiry"] <= 4
    ]
    expired_count = sum(1 for item in active if item["days_until_expiry"] < 0)
    inventory_value = sum(item["estimated_cost"] for item in active)
    shopping_estimated_total = sum(
        float(item.estimated_cost) * float(item.quantity)
        for item in shopping
        if not item.purchased
    )

    earliest = history[0] if history else None
    latest = history[-1] if history else None
    waste_reduction_rate = (
        max(
            0,
            math.floor(
                (
                    (earliest["waste_cost"] - latest["waste_cost"])
                    / earliest["waste_cost"]
                )
                * 100
                + 0.5
            ),
        )
        if earliest and earliest["waste_cost"] > 0 and latest
        else 0
    )

    categories: dict[str, dict[str, float | int]] = {}
    risk_counts = {"Low": 0, "Medium": 0, "High": 0}
    for item in active:
        category = item["category"]
        current = categories.setdefault(category, {"count": 0, "value": 0.0})
        current["count"] += 1
        current["value"] = float(current["value"]) + item["estimated_cost"]
        risk = item["waste_risk"]
        if risk in risk_counts:
            risk_counts[risk] += 1
    category_breakdown = [
        {
            "category": category,
            "count": values["count"],
            "value": _round_money(float(values["value"])),
        }
        for category, values in categories.items()
    ]
    category_breakdown.sort(key=lambda item: item["value"], reverse=True)

    return {
        "total_active_items": len(active),
        "expiring_soon_count": len(expiring_items),
        "expired_count": expired_count,
        "estimated_inventory_value": _round_money(inventory_value),
        "monthly_saved": _round_money(latest["saved_cost"] if latest else 0),
        "monthly_waste": _round_money(latest["waste_cost"] if latest else 0),
        "monthly_budget": _round_money(float(budget["monthly_budget"])),
        "shopping_estimated_total": _round_money(shopping_estimated_total),
        "waste_reduction_rate": waste_reduction_rate,
        "expiring_items": expiring_items[:6],
        "monthly_history": history,
        "category_breakdown": category_breakdown,
        "risk_counts": risk_counts,
    }


@router.get("/api/dashboard")
def get_dashboard(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        response.headers["Cache-Control"] = "no-store"
        return _dashboard_summary(db, user.id)
    except SQLAlchemyError:
        db.rollback()
        return _error("Failed to load dashboard.")


@router.get("/api/savings")
def get_savings(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        history = _monthly_history(db, user.id)
        budget = _budget_data(db, user.id)
        summary = _dashboard_summary(db, user.id)
        cumulative_saved = sum(row["saved_cost"] for row in history)
        cumulative_waste = sum(row["waste_cost"] for row in history)
        total_items_saved = sum(row["items_saved"] for row in history)
        total_items_wasted = sum(row["items_wasted"] for row in history)
        response.headers["Cache-Control"] = "no-store"
        return {
            "history": history,
            "budget": budget,
            "cumulative_saved": _round_money(cumulative_saved),
            "cumulative_waste": _round_money(cumulative_waste),
            "total_items_saved": total_items_saved,
            "total_items_wasted": total_items_wasted,
            "waste_reduction_rate": summary["waste_reduction_rate"],
            "category_breakdown": summary["category_breakdown"],
        }
    except SQLAlchemyError:
        db.rollback()
        return _error("Failed to load savings analytics.")
