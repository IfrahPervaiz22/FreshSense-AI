import os
from fastapi import Depends, FastAPI, File, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.auth import (
    AuthenticationRequiredError,
    SameOriginMutationError,
    clear_session_cookie,
)
from app.database import GroceryItem, get_db
from app.ml.placeholders import (
    detect_freshness_cnn,
    detect_groceries_yolo,
    estimate_calories_pytorch,
    predict_waste_risk_sklearn,
)
from app.routers.auth import router as auth_router
from app.routers.groceries import router as groceries_router
from app.routers.recipes import router as recipes_router
from app.routers.shopping import router as shopping_router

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


@app.exception_handler(AuthenticationRequiredError)
async def authentication_required_handler(
    request: Request,
    _exception: AuthenticationRequiredError,
) -> JSONResponse:
    response = JSONResponse(
        status_code=401,
        content={"error": "Authentication required."},
        headers={"Cache-Control": "no-store"},
    )
    if getattr(request.state, "clear_session_cookie", False):
        clear_session_cookie(response)
    return response


@app.exception_handler(SameOriginMutationError)
async def same_origin_required_handler(
    _request: Request,
    _exception: SameOriginMutationError,
) -> JSONResponse:
    return JSONResponse(
        status_code=403,
        content={"error": "This request origin is not allowed."},
        headers={"Cache-Control": "no-store"},
    )


app.include_router(auth_router)
app.include_router(groceries_router)
app.include_router(recipes_router)
app.include_router(shopping_router)


@app.get("/api/health")
def health():
    return {"status": "ok", "backend": "fastapi", "database": "sqlite"}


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
