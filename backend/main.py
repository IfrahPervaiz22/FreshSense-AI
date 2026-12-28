import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler as default_http_exception_handler
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.auth import (
    AuthenticationRequiredError,
    SameOriginMutationError,
    clear_session_cookie,
)
from app.routers.analytics import router as analytics_router
from app.routers.assistant import router as assistant_router
from app.routers.auth import router as auth_router
from app.routers.calories import router as calories_router
from app.routers.groceries import router as groceries_router
from app.routers.meals import router as meals_router
from app.routers.ml import router as ml_router
from app.routers.recipes import router as recipes_router
from app.routers.shopping import router as shopping_router
from app.routers.vision import router as vision_router
from app.routers.waste import router as waste_router

app = FastAPI(
    title="FreshSense AI Backend",
    description="Python FastAPI + SQLite REST API with clearly labeled ML integration stubs.",
    version="0.1.0",
)

FRONTEND_DIST_DIR = Path(__file__).resolve().parent.parent / "dist"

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


@app.exception_handler(StarletteHTTPException)
async def api_not_found_handler(
    request: Request,
    exception: StarletteHTTPException,
) -> JSONResponse:
    if exception.status_code == 404 and (
        request.url.path == "/api" or request.url.path.startswith("/api/")
    ):
        return JSONResponse(
            status_code=404,
            content={"error": "API endpoint not found."},
            headers={"Cache-Control": "no-store"},
        )
    return await default_http_exception_handler(request, exception)


app.include_router(auth_router)
app.include_router(groceries_router)
app.include_router(recipes_router)
app.include_router(shopping_router)
app.include_router(meals_router)
app.include_router(analytics_router)
app.include_router(waste_router)
app.include_router(calories_router)
app.include_router(assistant_router)
app.include_router(ml_router)
app.include_router(vision_router)


@app.get("/api/health")
def health():
    return {"status": "ok", "backend": "fastapi", "database": "sqlite"}


@app.get("/{frontend_path:path}", include_in_schema=False)
def serve_frontend(frontend_path: str):
    if frontend_path == "api" or frontend_path.startswith(("api/", "api\\")):
        return JSONResponse(
            status_code=404,
            content={"error": "API endpoint not found."},
            headers={"Cache-Control": "no-store"},
        )

    frontend_root = FRONTEND_DIST_DIR.resolve()
    if frontend_root != FRONTEND_DIST_DIR.absolute():
        return JSONResponse(
            status_code=404,
            content={"error": "Frontend build not found."},
            headers={"Cache-Control": "no-store"},
        )

    index_file = frontend_root / "index.html"
    if not index_file.is_file():
        return JSONResponse(
            status_code=404,
            content={"error": "Frontend build not found."},
            headers={"Cache-Control": "no-store"},
        )

    requested_path = Path(frontend_path)
    if requested_path.is_absolute() or any(
        part == ".." or part.startswith(".") for part in requested_path.parts
    ):
        return JSONResponse(
            status_code=404,
            content={"error": "Not found."},
            headers={"Cache-Control": "no-store"},
        )

    requested_file = (frontend_root / requested_path).resolve()
    try:
        requested_file.relative_to(frontend_root)
    except ValueError:
        return JSONResponse(
            status_code=404,
            content={"error": "Not found."},
            headers={"Cache-Control": "no-store"},
        )

    if requested_file.is_file():
        protected_suffixes = (
            ".sqlite",
            ".sqlite3",
            ".sqlite-wal",
            ".sqlite-shm",
            ".db",
            ".db-wal",
            ".db-shm",
            ".pem",
            ".key",
            ".p12",
            ".pfx",
        )
        if requested_file.name.lower().endswith(protected_suffixes):
            return JSONResponse(
                status_code=404,
                content={"error": "Not found."},
                headers={"Cache-Control": "no-store"},
            )
        return FileResponse(requested_file)

    return FileResponse(index_file)
