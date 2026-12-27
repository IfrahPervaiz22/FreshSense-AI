"""
Untrained ML integration points for FreshSense AI.

Each function documents the expected input/output contract and where to attach
a trained model checkpoint (Ultralytics YOLO, scikit-learn, PyTorch CNN).
No mock predictions are returned as trained model outputs.
"""
import os
from typing import Any, Dict, List


def detect_groceries_yolo(image_bytes: bytes) -> Dict[str, Any]:
    """
    Integration point for Ultralytics YOLOv8 grocery object detection.
    Attach trained weights via YOLO_MODEL_PATH.
    """
    model_path = os.getenv("YOLO_MODEL_PATH", "./models/grocery_yolov8n.pt")
    return {
        "model_status": "untrained_placeholder",
        "framework": "ultralytics-yolo",
        "expected_weights": model_path,
        "weights_found": os.path.exists(model_path),
        "detected_items": [],
        "message": "Train and place your YOLOv8 checkpoint at YOLO_MODEL_PATH to enable inference.",
    }


def predict_waste_risk_sklearn(features: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Integration point for scikit-learn waste risk classifier (e.g., GradientBoostingClassifier).
    Attach serialized pipeline via WASTE_MODEL_PATH.
    """
    model_path = os.getenv("WASTE_MODEL_PATH", "./models/waste_risk_gb.joblib")
    return {
        "model_status": "untrained_placeholder",
        "framework": "scikit-learn",
        "expected_weights": model_path,
        "weights_found": os.path.exists(model_path),
        "predictions": [],
        "message": "Attach a trained joblib pipeline to replace rule-based shelf-life risk scoring.",
    }


def estimate_calories_pytorch(image_bytes: bytes) -> Dict[str, Any]:
    """
    Integration point for PyTorch + YOLO-Seg meal portion & calorie regressor.
    """
    model_path = os.getenv("CALORIE_MODEL_PATH", "./models/calorie_regressor.pt")
    return {
        "model_status": "untrained_placeholder",
        "framework": "pytorch",
        "expected_weights": model_path,
        "weights_found": os.path.exists(model_path),
        "items": [],
        "message": "Attach trained segmentation + calorie regression weights to enable inference.",
    }


def detect_freshness_cnn(image_bytes: bytes) -> Dict[str, Any]:
    """
    Integration point for PyTorch MobileNetV3/ResNet fruit & vegetable freshness classifier.
    """
    model_path = os.getenv("FRESHNESS_MODEL_PATH", "./models/freshness_mobilenetv3.pt")
    return {
        "model_status": "untrained_placeholder",
        "framework": "pytorch-torchvision",
        "expected_weights": model_path,
        "weights_found": os.path.exists(model_path),
        "prediction": None,
        "message": "Fine-tune a torchvision classifier on labeled fresh/ripe/spoiling produce images.",
    }
