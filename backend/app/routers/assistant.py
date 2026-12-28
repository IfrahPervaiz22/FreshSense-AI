import math
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, Response
from fastapi.responses import JSONResponse
from sqlalchemy import delete, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import (
    UserIdentity,
    require_authenticated_user,
    require_same_origin_mutation,
)
from app.database import (
    AssistantMessage,
    GroceryItem,
    ShoppingItem,
    get_db,
)
from app.gemini import GeminiIntegrationError, run_kitchen_assistant
from app.routers.groceries import (
    CATEGORIES,
    _enrich_grocery,
    _update_monthly_waste_history_for_status,
    _validate_create_payload,
)
from app.routers.shopping import (
    _date_offset as _grocery_date_offset,
    _validate_shopping_item,
)


router = APIRouter(prefix="/api/assistant", tags=["assistant"])
CLEAR_MESSAGE = (
    'Conversation cleared. Ask me about expiring groceries, meal ideas, or say '
    '"add 2 avocados expiring in 4 days".'
)
MAX_USER_MESSAGE_LENGTH = 2_000
MAX_ASSISTANT_REPLY_LENGTH = 3_000
MAX_ACTION_NAME_LENGTH = 120


def _error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


def _timestamp() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
        "+00:00",
        "Z",
    )


def _message_data(message: AssistantMessage, *, include_owner: bool = False) -> dict[str, Any]:
    result = {
        "id": message.id,
        "role": message.role,
        "content": message.content,
        "action_summary": message.action_summary,
        "created_at": message.created_at,
    }
    if include_owner:
        result["user_id"] = message.user_id
    return result


def _is_finite_number(value: Any) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError, OverflowError):
        return False


def _display_quantity(value: Any) -> str:
    return f"{float(value):g}"


def _list_messages(db: Session, user_id: int) -> list[dict[str, Any]]:
    messages = db.execute(
        select(AssistantMessage)
        .where(AssistantMessage.user_id == user_id)
        .order_by(AssistantMessage.id.asc())
        .limit(60)
    ).scalars().all()
    return [_message_data(message, include_owner=True) for message in messages]


def _normalize_action_result(
    result: Any,
) -> tuple[Optional[str], Optional[dict[str, Any]], Optional[str]]:
    if not isinstance(result, dict):
        return None, None, "Assistant returned an invalid response."
    reply = result.get("reply")
    if (
        not isinstance(reply, str)
        or not reply.strip()
        or len(reply.strip()) > MAX_ASSISTANT_REPLY_LENGTH
    ):
        return None, None, "Assistant returned an invalid response."
    action = result.get("action")
    if not isinstance(action, dict):
        return None, None, "Assistant returned an invalid response."
    action_type = action.get("type")
    if not isinstance(action_type, str) or action_type not in {
        "none",
        "add_grocery",
        "add_shopping",
        "consume_grocery",
    }:
        return None, None, "Assistant returned an invalid action."
    if action_type == "none":
        return reply.strip(), {"type": "none"}, None

    name = action.get("name")
    if (
        not isinstance(name, str)
        or not name.strip()
        or len(name.strip()) > MAX_ACTION_NAME_LENGTH
    ):
        return None, None, "Assistant returned an invalid action."
    normalized = {"type": action_type, "name": name.strip()}
    if action_type == "consume_grocery":
        return reply.strip(), normalized, None

    category = action.get("category") or "Produce"
    if not isinstance(category, str) or category not in CATEGORIES:
        category = "Produce"
    unit = action.get("unit") or "pcs"
    if not isinstance(unit, str) or not unit.strip() or len(unit.strip()) > 32:
        unit = "pcs"

    quantity = action.get("quantity", 1)
    if (
        not _is_finite_number(quantity)
        or quantity <= 0
        or quantity > 100_000
    ):
        quantity = 1
    estimated_cost = action.get("estimated_cost")
    if estimated_cost is None:
        estimated_cost = 4.5 if action_type == "add_grocery" else 4.25
    if (
        not _is_finite_number(estimated_cost)
        or estimated_cost < 0
        or estimated_cost > 1_000_000
    ):
        estimated_cost = 4.5 if action_type == "add_grocery" else 4.25

    normalized.update(
        {
            "category": category,
            "quantity": float(quantity),
            "unit": unit.strip(),
            "estimated_cost": float(estimated_cost),
        }
    )
    if action_type == "add_grocery":
        days = action.get("days_until_expiry", 7)
        if (
            not _is_finite_number(days)
        ):
            days = 7
        normalized["days_until_expiry"] = min(
            3650,
            max(1, math.floor(float(days) + 0.5)),
        )
    return reply.strip(), normalized, None


def _apply_action(
    db: Session,
    user_id: int,
    action: dict[str, Any],
    groceries: list[GroceryItem],
) -> Optional[str]:
    action_type = action["type"]
    if action_type == "none":
        return None

    name = action["name"]
    if action_type == "add_grocery":
        category = action["category"]
        item_data, error = _validate_create_payload(
            {
                "name": name,
                "category": category,
                "quantity": action["quantity"],
                "unit": action["unit"],
                "expiry_date": _grocery_date_offset(action["days_until_expiry"]),
                "storage_location": "Pantry" if category == "Pantry" else "Fridge",
                "estimated_cost": action["estimated_cost"],
                "notes": "Added via AI Kitchen Assistant",
            }
        )
        if error or item_data is None:
            raise ValueError("Assistant could not safely add that grocery item.")
        item = GroceryItem(
            **item_data,
            status="active",
            created_at=_timestamp(),
            user_id=user_id,
        )
        db.add(item)
        db.flush()
        return (
            f"Added to Smart Fridge: {_display_quantity(item.quantity)} {item.unit} {item.name} "
            f"(expires {item.expiry_date})"
        )

    if action_type == "add_shopping":
        shopping_data, error = _validate_shopping_item(
            {
                "name": name,
                "category": action["category"],
                "quantity": action["quantity"],
                "unit": action["unit"],
                "estimated_cost": action["estimated_cost"],
                "source": "assistant",
            }
        )
        if error or shopping_data is None:
            raise ValueError("Assistant could not safely add that shopping item.")
        item = ShoppingItem(
            **shopping_data,
            purchased=0,
            created_at=_timestamp(),
            user_id=user_id,
        )
        db.add(item)
        db.flush()
        return f"Added to Shopping List: {_display_quantity(item.quantity)} {item.unit} {item.name}"

    match = next(
        (
            item
            for item in groceries
            if name.lower() in item.name.lower()
        ),
        None,
    )
    if match is None:
        return None
    old_status = match.status
    old_cost = float(match.estimated_cost)
    match.status = "consumed"
    _update_monthly_waste_history_for_status(
        db,
        user_id,
        old_status,
        match.status,
        old_cost,
    )
    return f"Marked as consumed: {match.name} (savings updated)"


@router.get("/messages")
def get_assistant_messages(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        response.headers["Cache-Control"] = "no-store"
        return _list_messages(db, user.id)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to load messages.")


@router.delete(
    "/messages",
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
def clear_assistant_messages(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        db.execute(
            delete(AssistantMessage).where(AssistantMessage.user_id == user.id)
        )
        db.add(
            AssistantMessage(
                user_id=user.id,
                role="assistant",
                content=CLEAR_MESSAGE,
                action_summary=None,
                created_at=_timestamp(),
            )
        )
        db.commit()
        response.headers["Cache-Control"] = "no-store"
        return _list_messages(db, user.id)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to clear messages.")


@router.post(
    "/chat",
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
def chat_with_assistant(
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    body = payload if isinstance(payload, dict) else {}
    message_text = body.get("message")
    if not isinstance(message_text, str) or not message_text.strip():
        return _error(400, "Message text is required.")
    message_text = message_text.strip()
    if len(message_text) > MAX_USER_MESSAGE_LENGTH:
        return _error(400, "Message text must be 2,000 characters or fewer.")

    user_message = AssistantMessage(
        user_id=user.id,
        role="user",
        content=message_text,
        action_summary=None,
        created_at=_timestamp(),
    )
    try:
        db.add(user_message)
        db.commit()
        db.refresh(user_message)
        grocery_rows = db.execute(
            select(GroceryItem)
            .where(
                GroceryItem.user_id == user.id,
                GroceryItem.status == "active",
            )
            .order_by(GroceryItem.expiry_date.asc(), GroceryItem.id.desc())
        ).scalars().all()
        enriched_inventory = [_enrich_grocery(item) for item in grocery_rows]
        compact_inventory = [
            {
                "name": item["name"],
                "qty": f'{item["quantity"]} {item["unit"]}',
                "category": item["category"],
                "days_left": item["days_until_expiry"],
            }
            for item in enriched_inventory[:30]
        ]
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Assistant request failed. Please try again.")

    try:
        assistant_result = run_kitchen_assistant(message_text, compact_inventory)
    except GeminiIntegrationError as error:
        db.rollback()
        return _error(502, str(error))

    reply_text, action, error = _normalize_action_result(assistant_result)
    if error or action is None or reply_text is None:
        db.rollback()
        return _error(502, error or "Assistant returned an invalid response.")

    try:
        action_summary = _apply_action(db, user.id, action, grocery_rows)
        assistant_message = AssistantMessage(
            user_id=user.id,
            role="assistant",
            content=reply_text,
            action_summary=action_summary,
            created_at=_timestamp(),
        )
        db.add(assistant_message)
        db.commit()
        db.refresh(assistant_message)
        response.headers["Cache-Control"] = "no-store"
        return {
            "reply": _message_data(assistant_message),
            "action_summary": action_summary,
            "messages": _list_messages(db, user.id),
        }
    except (SQLAlchemyError, ValueError, OverflowError):
        db.rollback()
        return _error(502, "Assistant request failed. Please try again.")
