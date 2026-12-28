import base64
import json
import math
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, Response
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import (
    UserIdentity,
    require_authenticated_user,
    require_same_origin_mutation,
)
from app.database import GroceryItem, MealPlan, Recipe, get_db
from app.routers.groceries import _days_until_expiry


router = APIRouter(prefix="/api/recipes", tags=["recipes"])
DATA_IMAGE_PATTERN = re.compile(
    r"^data:image/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$"
)


def _error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


def _decode_json_array(value: str, recipe_id: str, field: str) -> list[Any]:
    try:
        decoded = json.loads(value)
    except (json.JSONDecodeError, TypeError) as error:
        raise ValueError(f"Recipe {recipe_id} has invalid stored {field}.") from error
    if not isinstance(decoded, list):
        raise ValueError(f"Recipe {recipe_id} has invalid stored {field}.")
    return decoded


def _recipe_record(recipe: Recipe) -> dict[str, Any]:
    ingredients = _decode_json_array(
        recipe.ingredients_json,
        recipe.id,
        "ingredients",
    )
    steps = _decode_json_array(recipe.steps_json, recipe.id, "steps")
    dietary_tags = _decode_json_array(
        recipe.dietary_tags_json,
        recipe.id,
        "dietary tags",
    )
    if any(
        not isinstance(ingredient, dict)
        or not isinstance(ingredient.get("name"), str)
        or not isinstance(ingredient.get("quantity"), (int, float))
        or not isinstance(ingredient.get("unit"), str)
        for ingredient in ingredients
    ) or any(not isinstance(step, str) for step in steps) or any(
        not isinstance(tag, str) for tag in dietary_tags
    ):
        raise ValueError(f"Recipe {recipe.id} has invalid stored data.")

    record = {
        "id": recipe.id,
        "title": recipe.title,
        "description": recipe.description,
        "original_servings": int(recipe.original_servings),
        "ingredients": ingredients,
        "steps": steps,
        "prep_minutes": int(recipe.prep_minutes),
        "calories_per_serving": float(recipe.calories_per_serving),
        "dietary_tags": dietary_tags,
        "accent_label": recipe.accent_label,
        "owner_user_id": recipe.owner_user_id,
        "is_system": bool(recipe.is_system),
    }
    if recipe.image is not None:
        record["image"] = recipe.image
    return record


def _validate_recipe(payload: Any) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    body = payload if isinstance(payload, dict) else {}
    title = body.get("title")
    title = title.strip() if isinstance(title, str) else ""
    if not title or len(title) > 120:
        return None, "Recipe name must be between 1 and 120 characters."

    description = body.get("description", "")
    if not isinstance(description, str):
        return None, "Recipe description must be text."
    description = description.strip()
    if len(description) > 2000:
        return None, "Recipe description must be 2,000 characters or fewer."

    servings = body.get("original_servings")
    if (
        isinstance(servings, bool)
        or not isinstance(servings, int)
        or not 1 <= servings <= 20
    ):
        return None, "Original servings must be a whole number between 1 and 20."

    prep_minutes = body.get("prep_minutes")
    if (
        isinstance(prep_minutes, bool)
        or not isinstance(prep_minutes, int)
        or not 1 <= prep_minutes <= 600
    ):
        return None, "Preparation time must be a whole number between 1 and 600 minutes."

    calories = body.get("calories_per_serving")
    if (
        isinstance(calories, bool)
        or not isinstance(calories, (int, float))
        or not math.isfinite(calories)
        or not 0 <= calories <= 10000
    ):
        return None, "Calories per serving must be between 0 and 10,000."

    raw_ingredients = body.get("ingredients")
    if not isinstance(raw_ingredients, list) or not 1 <= len(raw_ingredients) <= 50:
        return None, "Add between 1 and 50 ingredients."
    ingredients = []
    for ingredient in raw_ingredients:
        ingredient = ingredient if isinstance(ingredient, dict) else {}
        name = ingredient.get("name")
        unit = ingredient.get("unit")
        quantity = ingredient.get("quantity")
        name = name.strip() if isinstance(name, str) else ""
        unit = unit.strip() if isinstance(unit, str) else ""
        if not name or len(name) > 100 or not unit or len(unit) > 32:
            return None, "Each ingredient needs a name and unit within the allowed length."
        if (
            isinstance(quantity, bool)
            or not isinstance(quantity, (int, float))
            or not math.isfinite(quantity)
            or not 0 < quantity <= 100000
        ):
            return None, f"Enter a valid positive quantity for {name}."
        ingredients.append({"name": name, "quantity": quantity, "unit": unit})

    raw_steps = body.get("steps")
    if not isinstance(raw_steps, list) or not 1 <= len(raw_steps) <= 40:
        return None, "Add between 1 and 40 cooking instructions."
    steps = []
    for step in raw_steps:
        if not isinstance(step, str) or not step.strip() or len(step.strip()) > 1000:
            return None, "Each cooking instruction must be between 1 and 1,000 characters."
        steps.append(step.strip())

    raw_tags = body.get("dietary_tags")
    if (
        not isinstance(raw_tags, list)
        or len(raw_tags) > 12
        or any(
            not isinstance(tag, str) or not tag.strip() or len(tag.strip()) > 40
            for tag in raw_tags
        )
    ):
        return None, "Dietary tags must be up to 12 labels of 1 to 40 characters each."
    tags_by_key = {}
    for tag in raw_tags:
        normalized = tag.strip()
        tags_by_key.setdefault(normalized.lower(), normalized)

    image = body.get("image")
    if image in ("", None):
        image = None
    elif (
        not isinstance(image, str)
        or len(image) > 3 * 1024 * 1024
        or not DATA_IMAGE_PATTERN.fullmatch(image)
    ):
        return None, "Recipe images must be JPEG, PNG, or WebP files up to 2 MB."
    else:
        encoded = image.split(",", 1)[1]
        try:
            decoded_image = base64.b64decode(encoded, validate=True)
        except (ValueError, base64.binascii.Error):
            return None, "Recipe images must be valid JPEG, PNG, or WebP files up to 2 MB."
        if (
            not decoded_image
            or len(decoded_image) > 2 * 1024 * 1024
            or base64.b64encode(decoded_image).decode("ascii") != encoded
        ):
            return None, "Recipe images must be valid JPEG, PNG, or WebP files up to 2 MB."

    return {
        "title": title,
        "description": description,
        "image": image,
        "original_servings": servings,
        "ingredients_json": json.dumps(ingredients, separators=(",", ":")),
        "steps_json": json.dumps(steps, separators=(",", ":")),
        "prep_minutes": prep_minutes,
        "calories_per_serving": float(calories),
        "dietary_tags_json": json.dumps(list(tags_by_key.values()), separators=(",", ":")),
    }, None


def _inventory_matches(
    ingredient_name: str,
    inventory: list[tuple[str, int]],
) -> Optional[tuple[str, int]]:
    ingredient_lower = ingredient_name.lower()
    for item_name, days in inventory:
        item_lower = item_name.lower()
        if (
            item_lower in ingredient_lower
            or ingredient_lower in item_lower
            or any(
                len(token) > 3 and token in item_lower
                for token in ingredient_lower.split(" ")
            )
        ):
            return item_name, days
    return None


def _recommendations(db: Session, user_id: int) -> list[dict[str, Any]]:
    recipes = db.execute(
        select(Recipe)
        .where((Recipe.is_system == 1) | (Recipe.owner_user_id == user_id))
        .order_by(Recipe.is_system.desc(), Recipe.title.collate("NOCASE").asc())
    ).scalars().all()
    groceries = db.execute(
        select(GroceryItem).where(
            GroceryItem.user_id == user_id,
            GroceryItem.status == "active",
        )
    ).scalars().all()
    inventory = [
        (item.name.lower(), _days_until_expiry(item.expiry_date))
        for item in groceries
    ]

    results = []
    for stored_recipe in recipes:
        recipe = _recipe_record(stored_recipe)
        ingredients = recipe["ingredients"]
        matched = []
        expiring_matched = []
        missing = []

        for ingredient in ingredients:
            match = _inventory_matches(ingredient["name"], inventory)
            if match is None:
                missing.append(ingredient["name"])
            else:
                matched.append(ingredient["name"])
                if match[1] <= 4:
                    expiring_matched.append(ingredient["name"])

        match_percentage = (
            math.floor(len(matched) / len(ingredients) * 100 + 0.5)
            if ingredients
            else 0
        )
        priority_score = match_percentage + len(expiring_matched) * 18
        results.append(
            {
                **recipe,
                "matched_ingredients": matched,
                "expiring_matched_ingredients": expiring_matched,
                "missing_ingredients": missing,
                "match_percentage": match_percentage,
                "priority_score": priority_score,
                "is_user_created": (
                    not recipe["is_system"]
                    and recipe["owner_user_id"] == user_id
                ),
            }
        )
    return sorted(results, key=lambda recipe: recipe["priority_score"], reverse=True)


@router.get("/recommendations")
def get_recommendations(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        response.headers["Cache-Control"] = "no-store"
        return _recommendations(db, user.id)
    except (SQLAlchemyError, ValueError):
        db.rollback()
        return _error(500, "Failed to recommend recipes.")


@router.post(
    "",
    status_code=201,
    dependencies=[Depends(require_same_origin_mutation)],
)
def create_recipe(
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    recipe_data, error = _validate_recipe(payload)
    if error or recipe_data is None:
        return _error(400, error or "Invalid recipe data.")

    timestamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
        "+00:00",
        "Z",
    )
    recipe_id = f"user-{user.id}-{uuid.uuid4()}"
    recipe = Recipe(
        id=recipe_id,
        owner_user_id=user.id,
        is_system=0,
        **recipe_data,
        accent_label="Your recipe",
        created_at=timestamp,
        updated_at=timestamp,
    )
    try:
        db.add(recipe)
        db.commit()
        db.refresh(recipe)
        response.headers["Cache-Control"] = "no-store"
        return _recipe_record(recipe)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Could not save the recipe. Please try again.")


@router.patch(
    "/{recipe_id}",
    dependencies=[Depends(require_same_origin_mutation)],
)
def update_recipe(
    recipe_id: str,
    response: Response,
    payload: Any = Body(default=None),
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    recipe_data, error = _validate_recipe(payload)
    if error or recipe_data is None:
        return _error(400, error or "Invalid recipe data.")
    try:
        recipe = db.execute(
            select(Recipe).where(
                Recipe.id == recipe_id,
                Recipe.owner_user_id == user.id,
                Recipe.is_system == 0,
            )
        ).scalar_one_or_none()
        if recipe is None:
            return _error(404, "Recipe not found or cannot be edited.")

        timestamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
            "+00:00",
            "Z",
        )
        for field, value in recipe_data.items():
            setattr(recipe, field, value)
        recipe.updated_at = timestamp
        db.execute(
            update(MealPlan)
            .where(
                MealPlan.user_id == user.id,
                MealPlan.recipe_id == recipe_id,
            )
            .values(
                title=recipe_data["title"],
                calories=func.round(
                    recipe_data["calories_per_serving"] * MealPlan.servings,
                ),
            )
        )
        db.commit()
        db.refresh(recipe)
        response.headers["Cache-Control"] = "no-store"
        return _recipe_record(recipe)
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Could not update the recipe. Please try again.")


@router.delete(
    "/{recipe_id}",
    dependencies=[Depends(require_same_origin_mutation)],
)
def delete_recipe(
    recipe_id: str,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        recipe = db.execute(
            select(Recipe).where(
                Recipe.id == recipe_id,
                Recipe.owner_user_id == user.id,
                Recipe.is_system == 0,
            )
        ).scalar_one_or_none()
        if recipe is None:
            return _error(404, "Recipe not found or cannot be deleted.")

        db.execute(
            update(MealPlan)
            .where(
                MealPlan.user_id == user.id,
                MealPlan.recipe_id == recipe_id,
            )
            .values(recipe_id=None)
        )
        db.delete(recipe)
        db.commit()
        return JSONResponse(
            content={"deleted": True},
            headers={"Cache-Control": "no-store"},
        )
    except SQLAlchemyError:
        db.rollback()
        return _error(500, "Could not delete the recipe. Please try again.")
