import os
from typing import Optional
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import Base, GroceryItem, ShoppingItem, engine, get_db
from app.ml.placeholders import (
    detect_freshness_cnn,
    detect_groceries_yolo,
    estimate_calories_pytorch,
    predict_waste_risk_sklearn,
)

load_dotenv()
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="FreshSense AI Backend",
    description="Python FastAPI + SQLite REST API with clearly labeled ML integration stubs.",
    version="0.1.0",
)

origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in origins],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class GroceryCreate(BaseModel):
    name: str
    category: str = "Produce"
    quantity: float = Field(gt=0, default=1.0)
    unit: str = "pcs"
    purchase_date: str
    expiry_date: str
    storage_location: str = "Fridge"
    estimated_cost: float = Field(ge=0, default=0.0)
    notes: Optional[str] = ""


@app.get("/api/health")
def health():
    return {"status": "ok", "backend": "fastapi", "database": "sqlite"}


@app.get("/api/groceries")
def list_groceries(status: str = "active", db: Session = Depends(get_db)):
    q = db.query(GroceryItem)
    if status != "all":
        q = q.filter(GroceryItem.status == status)
    return q.order_by(GroceryItem.expiry_date.asc()).all()


@app.post("/api/groceries", status_code=201)
def create_grocery(payload: GroceryCreate, db: Session = Depends(get_db)):
    item = GroceryItem(**payload.model_dump(), status="active")
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/groceries/{item_id}")
def delete_grocery(item_id: int, db: Session = Depends(get_db)):
    item = db.query(GroceryItem).filter(GroceryItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Grocery item not found")
    db.delete(item)
    db.commit()
    return {"deleted": True, "id": item_id}


@app.get("/api/shopping")
def list_shopping(db: Session = Depends(get_db)):
    return db.query(ShoppingItem).all()


@app.post("/api/ml/detect-groceries")
async def ml_detect_groceries(file: UploadFile = File(...)):
    return detect_groceries_yolo(await file.read())


@app.post("/api/ml/predict-waste-risk")
def ml_predict_waste(db: Session = Depends(get_db)):
    items = db.query(GroceryItem).filter(GroceryItem.status == "active").all()
    features = [
        {"id": i.id, "category": i.category, "expiry_date": i.expiry_date, "storage": i.storage_location}
        for i in items
    ]
    return predict_waste_risk_sklearn(features)


@app.post("/api/ml/estimate-calories")
async def ml_estimate_calories(file: UploadFile = File(...)):
    return estimate_calories_pytorch(await file.read())


@app.post("/api/ml/detect-freshness")
async def ml_detect_freshness(file: UploadFile = File(...)):
    return detect_freshness_cnn(await file.read())
