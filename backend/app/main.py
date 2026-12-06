from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.exceptions import RecordAccessError, handle_record_access_error
from app.core.security_headers import add_security_headers
from app.api.auth import router as auth_router
from app.core.database import Base, SessionLocal, engine
from app.services.growth_reference_seeder import seed_growth_references

from app.models.pregnancy_profile import PregnancyProfile
from app.api.pregnancy import router as pregnancy_router

from app.api.checkup import router as checkup_router
from app.api.deletion_request import router as deletion_request_router

from app.models.uploaded_file import UploadedFile
from app.models.growth_reference import GrowthReference
from app.models.analysis_result import AnalysisResult
from app.api.ingest import router as ingest_router
from app.api.growth_reference import router as growth_reference_router
from app.api.clinical_rule import router as clinical_rule_router
from app.api.internal_analysis import router as internal_analysis_router
from app.api.records import router as records_router
from app.models.notification import Notification
from app.models.consultation import ConsultationThread, ConsultationMessage
from app.api.notifications import router as notifications_router
from app.models.user_preference import UserPreference
from app.api.preferences import router as preferences_router
from app.api.admin import router as admin_router
from app.api.dashboard import router as dashboard_router
from app.api.consultations import router as consultations_router
from app.services.ws_manager import ws_manager
  

# Initialize database tables
Base.metadata.create_all(bind=engine)


def _ensure_growth_references_seeded() -> None:
    db = SessionLocal()
    try:
        seed_growth_references(db)
    except Exception:
        db.rollback()
    finally:
        db.close()


_ensure_growth_references_seeded()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await ws_manager.start_listener()
    try:
        yield
    finally:
        await ws_manager.stop_listener()


app = FastAPI(
    title="PreCare Backend Gateway",
    description="Hệ thống số hóa hồ sơ cận lâm sàng và theo dõi thai kỳ (FastAPI Monorepo Gateway)",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)
app.add_exception_handler(RecordAccessError, handle_record_access_error)

# CORS Configuration
cors_origins = settings.get_cors_origins()
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=(cors_origins != ["*"]),
    allow_methods=["*"],
    allow_headers=["*"],
)


app.middleware("http")(add_security_headers)

# Authentication & RBAC Routes
app.include_router(auth_router, prefix="/api/v1/auth", tags=["Authentication & RBAC"])

# Pregnancy Profile Routes
app.include_router(pregnancy_router, prefix="/api/v1/pregnancy-profiles", tags=["Pregnancy Profile"])

# Checkup & Biometrics Routes
app.include_router(checkup_router, prefix="/api/v1/checkups", tags=["Checkups & Biometrics"])

# Deletion Request Routes
app.include_router(deletion_request_router, prefix="/api/v1/deletion-requests", tags=["Medical Deletion Requests"])

# Paraclinical Ingest & Queue Routes
app.include_router(ingest_router, prefix="/api/v1/ingest", tags=["Paraclinical Ingest & Queue"])

# Growth Reference LMS & Z-score Routes
app.include_router(growth_reference_router, prefix="/api/v1/growth-references", tags=["Growth References & LMS"])

# Clinical Rule Engine Routes
app.include_router(clinical_rule_router, prefix="/api/v1/clinical-rules", tags=["Clinical Rule Engine"])

# Internal Analysis Service Integration Routes
app.include_router(internal_analysis_router, prefix="/api/v1/internal/analysis", tags=["Internal Analysis Service"])

# Pregnancy Growth Trajectory Routes (PRC-74)
app.include_router(records_router, prefix="/api/records", tags=["Records Trajectory"])
app.include_router(records_router, prefix="/api/v1/records", tags=["Records Trajectory"])

# Notifications Routes
app.include_router(notifications_router, prefix="/api/v1/notifications", tags=["Notifications"])

# User Preferences Routes
app.include_router(preferences_router, prefix="/api/v1/preferences", tags=["User Preferences"])

# Admin Portal Routes
app.include_router(admin_router, prefix="/api/v1/admin", tags=["Admin Portal"])

# Doctor Dashboard Summary Routes
app.include_router(dashboard_router, prefix="/api/v1/dashboard", tags=["Doctor Dashboard"])

# Realtime Consultation REST & WebSocket Routes
app.include_router(consultations_router, prefix="/api/v1", tags=["Consultations"])


@app.get("/", tags=["System"])
def root_status():
    return {
        "system": "PreCare API Gateway",
        "status": "online",
        "docs_url": "/docs"
    }

@app.get("/health", tags=["System"])
def health_check():
    return {
        "status": "healthy"
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
