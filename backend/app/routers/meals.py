import math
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
from app.database import MealPlan, Recipe, get_db


router = APIRouter(prefix="/api/meals", tags=["meals"])
DAYS_OF_WEEK = (
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
)
MEAL_TYPES = {"Breakfast", "Lunch", "Dinner"}


def _error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


def _meal_data(meal: MealPlan) -> dict[str, Any]:
    return {
        "id": meal.id,
        "day_of_week": meal.day_of_week,
        "meal_type": meal.meal_type,
        "title": meal.title,
        "recipe_id": meal.recipe_id,
        "servings": int(meal.servings or 1),
        "calories": int(meal.calories or 0),
        "notes": meal.notes or "",
        "user_id": meal.user_id,
    }


def _validate_meal(
    payload: Any,
    user_id: int,
    db: Session,
) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    body = payload if isinstance(payload, dict) else {}
    day = body.get("day_of_week")
    meal_type = body.get("meal_type")
    if (
        not isinstance(day, str)
        or day not in DAYS_OF_WEEK
        or not isinstance(meal_type, str)
        or meal_type not in MEAL_TYPES
    ):
        return None, "Choose a valid day and meal type."

    servings = body.get("servings", 1)
    if (
        isinstance(servings, bool)
        or not isinstance(servings, (int, float))
        or (
            isinstance(servings, float)
            and (not math.isfinite(servings) or not servings.is_integer())
        )
    ):
        return None, "Servings must be a whole number between 1 and 20."
    servings = int(servings)
    if not 1 <= servings <= 20:
        return None, "Servings must be a whole number between 1 and 20."

    recipe_id: Optional[str] = None
    recipe: Optional[Recipe] = None
    raw_recipe_id = body.get("recipe_id")
    if raw_recipe_id not in (None, ""):
        if not isinstance(raw_recipe_id, str):
            return None, "Choose a recipe from the existing collection."
        recipe = db.execute(
            select(Recipe).where(
                Recipe.id == raw_recipe_id,
                (Recipe.is_system == 1) | (Recipe.owner_user_id == user_id),
            )
        ).scalar_one_or_none()
        if recipe is None:
            return None, "Choose a recipe from the existing collection."
        recipe_id = recipe.id

    title = recipe.title if recipe is not None else body.get("title")
    if not isinstance(title, str) or not title.strip() or len(title.strip()) > 150:
        return None, "Enter a meal title of 1 to 150 characters."

    if recipe is not None:
        calories = float(recipe.calories_per_serving) * servings
    else:
        calories = body.get("calories", 0)
        if isinstance(calories, bool) or not isinstance(calories, (int, float)):
            return None, "Estimated calories must be a non-negative number."
        try:
            calories = float(calories)
        except (TypeError, ValueError, OverflowError):
            return None, "Estimated calories must be a non-negative number."
        if not math.isfinite(calories) or calories < 0:
            return None, "Estimated calories must be a non-negative number."

    notes = body.get("notes", "")
    if not isinstance(notes, str) or len(notes.strip()) > 500:
        return None, "Notes must be 500 characters or fewer."

    return {
        "day_of_week": day,
        "meal_type": meal_type,
        "title": title.strip(),
        "recipe_id": recipe_id,
        "servings": servings,
        "calories": math.floor(calories + 0.5),
        "notes": notes.strip(),
    }, None


def _parse_meal_id(raw_id: str) -> Optional[int]:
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
def list_meals(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        meals = db.execute(
            select(MealPlan)
            .where(MealPlan.user_id == user.id)
            .order_by(MealPlan.id.asc())
        ).scalars().all()
        response.headers["Cache-Control"] = "no-store"
        return [_meal_data(meal) for meal in meals]
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to load meal plan.")


@router.post(
    "",
    status_code=201,
    dependencies=[Depends(require_same_origin_mutation)],
)
def create_meal(
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    meal_data, error = _validate_meal(payload, user.id, db)
    if error or meal_data is None:
        return _error(400, error or "Invalid meal data.")

    meal = MealPlan(user_id=user.id, **meal_data)
    try:
        db.add(meal)
        db.commit()
        db.refresh(meal)
        response.headers["Cache-Control"] = "no-store"
        return _meal_data(meal)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to save meal plan entry.")


@router.patch(
    "/{meal_id}",
    dependencies=[Depends(require_same_origin_mutation)],
)
def update_meal(
    meal_id: str,
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    meal_data, error = _validate_meal(payload, user.id, db)
    if error or meal_data is None:
        return _error(400, error or "Invalid meal data.")
    parsed_id = _parse_meal_id(meal_id)
    if parsed_id is None:
        return _error(404, "Meal entry not found.")

    try:
        meal = db.execute(
            select(MealPlan).where(
                MealPlan.id == parsed_id,
                MealPlan.user_id == user.id,
            )
        ).scalar_one_or_none()
        if meal is None:
            return _error(404, "Meal entry not found.")
        for field, value in meal_data.items():
            setattr(meal, field, value)
        db.commit()
        db.refresh(meal)
        response.headers["Cache-Control"] = "no-store"
        return _meal_data(meal)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to update meal plan entry.")


@router.delete(
    "/{meal_id}",
    dependencies=[Depends(require_same_origin_mutation)],
)
def delete_meal(
    meal_id: str,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    parsed_id = _parse_meal_id(meal_id)
    if parsed_id is None:
        return _error(404, "Meal entry not found.")
    try:
        meal = db.execute(
            select(MealPlan).where(
                MealPlan.id == parsed_id,
                MealPlan.user_id == user.id,
            )
        ).scalar_one_or_none()
        if meal is None:
            return _error(404, "Meal entry not found.")
        db.delete(meal)
        db.commit()
        return JSONResponse(
            content={"deleted": True},
            headers={"Cache-Control": "no-store"},
        )
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Failed to remove meal entry.")
