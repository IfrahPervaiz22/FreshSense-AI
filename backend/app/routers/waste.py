import math
from typing import Any

from fastapi import APIRouter, Depends, Response
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import (
    UserIdentity,
    require_authenticated_user,
    require_same_origin_mutation,
)
from app.database import GroceryItem, get_db
from app.ml.placeholders import predict_waste_risk_sklearn
from app.routers.groceries import _enrich_grocery


router = APIRouter(
    tags=["waste"],
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
WASTE_MODEL_INFO = {
    "model_name": "Waste Risk Classifier (Gradient Boosting)",
    "framework": "scikit-learn",
    "status": "untrained_placeholder",
    "endpoint": "/api/ml/predict-waste-risk",
    "python_module": "backend/app/ml/waste_predictor.py",
    "message": (
        "No trained scikit-learn model file (.joblib) is loaded. Current risk tiers "
        "(Low / Medium / High) use transparent shelf-life rules over your SQLite "
        "inventory until historical consumption data is trained."
    ),
    "expected_inputs": (
        "{ category, days_until_expiry, storage_location, quantity, "
        "historical_waste_rate }"
    ),
    "expected_outputs": (
        '{ risk_label: "Low" | "Medium" | "High", probability, top_factors }'
    ),
}


def _error(message: str) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"error": message},
        headers={"Cache-Control": "no-store"},
    )


@router.get("/api/waste/predictions")
def get_waste_predictions(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        groceries = db.execute(
            select(GroceryItem)
            .where(
                GroceryItem.user_id == user.id,
                GroceryItem.status == "active",
            )
            .order_by(GroceryItem.expiry_date.asc(), GroceryItem.id.desc())
        ).scalars().all()
        items = [_enrich_grocery(item) for item in groceries]
        items.sort(
            key=lambda item: item.get("waste_risk_score", 0),
            reverse=True,
        )
        counts = {"Low": 0, "Medium": 0, "High": 0}
        value_at_risk = 0.0
        for item in items:
            risk = item["waste_risk"]
            if risk in counts:
                counts[risk] += 1
            if risk in {"High", "Medium"}:
                value_at_risk += item["estimated_cost"]
        response.headers["Cache-Control"] = "no-store"
        return {
            "model_info": WASTE_MODEL_INFO,
            "counts": counts,
            "value_at_risk": math.floor(value_at_risk * 100 + 0.5) / 100,
            "items": items,
        }
    except SQLAlchemyError:
        db.rollback()
        return _error("Failed to calculate waste predictions.")


@router.post(
    "/api/ml/predict-waste-risk",
    dependencies=[Depends(require_same_origin_mutation)],
)
def predict_user_waste_risk(
    response: Response,
    user: UserIdentity = Depends(require_authenticated_user),
    db: Session = Depends(get_db),
) -> Any:
    try:
        groceries = db.execute(
            select(GroceryItem).where(
                GroceryItem.user_id == user.id,
                GroceryItem.status == "active",
            )
        ).scalars().all()
        features = [
            {
                "id": item.id,
                "category": item.category,
                "expiry_date": item.expiry_date,
                "storage": item.storage_location,
            }
            for item in groceries
        ]
        result = predict_waste_risk_sklearn(features)
        response.headers["Cache-Control"] = "no-store"
        return result
    except SQLAlchemyError:
        db.rollback()
        return _error("Failed to predict waste risk.")
