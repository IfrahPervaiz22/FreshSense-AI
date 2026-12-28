from typing import Any

from fastapi import APIRouter, Depends, Response

from app.auth import require_authenticated_user, require_same_origin_mutation


router = APIRouter(tags=["ml"])
ML_PLACEHOLDERS = {
    "grocery_detection": {
        "model_name": "YOLOv8 Custom Grocery Detector",
        "framework": "Ultralytics YOLO / PyTorch",
        "status": "untrained_placeholder",
        "endpoint": "/api/ml/detect-groceries",
        "python_module": "backend/app/ml/yolo_detector.py",
        "message": (
            "Integration placeholder active. No custom YOLO weights (.pt) are trained or "
            "loaded yet. Connect your trained Ultralytics checkpoint in "
            "backend/app/ml/yolo_detector.py or use the optional Gemini visual inspection mode."
        ),
        "expected_inputs": (
            "multipart/form-data or base64 image (RGB JPEG/PNG, 640×640 recommended)"
        ),
        "expected_outputs": (
            "[{ label, confidence, bbox_xyxy, suggested_category, default_shelf_life_days }]"
        ),
    },
    "waste_prediction": {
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
            "{ category, days_until_expiry, storage_location, quantity, historical_waste_rate }"
        ),
        "expected_outputs": (
            '{ risk_label: "Low" | "Medium" | "High", probability, top_factors }'
        ),
    },
    "calorie_estimation": {
        "model_name": "Meal Segmentation & Calorie Regressor",
        "framework": "PyTorch + Ultralytics YOLO-Seg",
        "status": "untrained_placeholder",
        "endpoint": "/api/ml/estimate-calories",
        "python_module": "backend/app/ml/calorie_estimator.py",
        "message": (
            "Custom PyTorch portion/calorie model is not yet trained. Use manual entry or "
            "the optional Gemini visual estimate, and edit every item freely before logging to SQLite."
        ),
        "expected_inputs": "base64 meal photo + optional reference plate diameter (cm)",
        "expected_outputs": (
            "[{ food_class, mask_area_ratio, estimated_grams, estimated_kcal }]"
        ),
    },
    "freshness_detection": {
        "model_name": "Produce Freshness Classifier (MobileNetV3)",
        "framework": "PyTorch / torchvision",
        "status": "untrained_placeholder",
        "endpoint": "/api/ml/detect-freshness",
        "python_module": "backend/app/ml/freshness_cnn.py",
        "message": (
            "No fine-tuned PyTorch freshness CNN weights are loaded. Attach your trained "
            "model checkpoint in backend/app/ml/freshness_cnn.py or test visual cues using Gemini inspection."
        ),
        "expected_inputs": "base64 close-up produce photo (224×224 normalized RGB tensor)",
        "expected_outputs": (
            "{ label, freshness_class, probabilities: { fresh, ripe, spoiling }, notes }"
        ),
    },
}


@router.get("/api/ml/status")
def get_ml_status(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return ML_PLACEHOLDERS


@router.post(
    "/api/ml/detect-groceries",
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
def detect_groceries_placeholder(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return {
        "model_status": ML_PLACEHOLDERS["grocery_detection"],
        "detected_items": [],
        "note": (
            'Custom YOLOv8 weights are not loaded. Switch to "Gemini Visual Inspection" '
            "or add items manually."
        ),
    }


@router.post(
    "/api/ml/estimate-calories",
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
def estimate_calories_placeholder(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return {
        "model_status": ML_PLACEHOLDERS["calorie_estimation"],
        "items": [],
        "note": (
            'Custom PyTorch calorie regressor is not trained. Switch to "Gemini Visual '
            'Estimate" or add items manually.'
        ),
    }


@router.post(
    "/api/ml/detect-freshness",
    dependencies=[
        Depends(require_authenticated_user),
        Depends(require_same_origin_mutation),
    ],
)
def detect_freshness_placeholder(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return {
        "model_status": ML_PLACEHOLDERS["freshness_detection"],
        "prediction": None,
        "note": (
            'Custom PyTorch CNN freshness classifier is not loaded. Switch to "Gemini '
            'Visual Inspection" to inspect visible produce cues.'
        ),
    }
