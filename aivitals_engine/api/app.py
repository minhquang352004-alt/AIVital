import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from aivitals_engine.api.container import ServiceContainer, build_default_container
from aivitals_engine.api.errors import register_exception_handlers
from aivitals_engine.api.routes import router
from aivitals_engine.version import ENGINE_VERSION

API_PREFIX = "/api/v1"


DEFAULT_CORS_ORIGINS = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
)


def _cors_origins() -> list[str]:
    raw = os.environ.get("AIVITALS_CORS_ORIGINS", "")
    extra = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return list(dict.fromkeys([*DEFAULT_CORS_ORIGINS, *extra]))


def create_app(container: ServiceContainer | None = None) -> FastAPI:
    app = FastAPI(
        title="AIVitals Engine API",
        version=ENGINE_VERSION,
        description="API của khối Vitals, Validation, Model Registry, Health Assessment và Explanation",
    )
    app.state.container = container or build_default_container()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins(),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )
    register_exception_handlers(app)
    app.include_router(router, prefix=API_PREFIX)
    return app
