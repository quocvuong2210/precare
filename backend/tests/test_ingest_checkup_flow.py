import json
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import Mock
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.dialects.sqlite.base import SQLiteTypeCompiler
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.checkup import create_checkup
from app.api.deps import get_current_user, get_db
from app.core.exceptions import RecordAccessError, handle_record_access_error
from app.models.audit_log import AuditLog
from app.models.biometric_data import BiometricData
from app.models.checkup import Checkup
from app.models.deletion_request import DeletionRequest
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile
from app.models.user import User
from app.schemas.checkup import CreateCheckupRequest


@pytest.fixture
def ingest_api(monkeypatch):
    from minio import Minio

    monkeypatch.setattr(Minio, "bucket_exists", lambda self, bucket_name: True)
    from app.api import ingest

    return ingest


@pytest.fixture
def records(monkeypatch):
    monkeypatch.setattr(SQLiteTypeCompiler, "visit_JSONB", lambda *args, **kwargs: "JSON", raising=False)
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    User.metadata.create_all(engine, tables=[
        User.__table__, PregnancyProfile.__table__, Checkup.__table__, UploadedFile.__table__,
        BiometricData.__table__, DeletionRequest.__table__, AuditLog.__table__,
    ])
    with Session(engine, autoflush=False) as db:
        owner, other_patient, doctor = [
            User(
                email=f"{name.lower().replace(' ', '.')}@example.test",
                full_name=name,
                password_hash="unused",
                role=role,
            )
            for name, role in (
                ("Patient A", "pregnant_woman"), ("Patient B", "pregnant_woman"), ("Reviewer", "doctor")
            )
        ]
        db.add_all([owner, other_patient, doctor])
        db.flush()
        due_date = date.today() + timedelta(days=90)
        profile = PregnancyProfile(patient_id=owner.id, primary_doctor_id=doctor.id, edd=due_date)
        other_profile = PregnancyProfile(patient_id=other_patient.id, edd=due_date)
        db.add_all([profile, other_profile])
        db.flush()
        uploaded_file = UploadedFile(
            pregnancy_profile_id=profile.id,
            uploaded_by=owner.id,
            file_name="sample.pdf",
            file_url="sample.pdf",
            file_type="application/pdf",
            status="extracted",
            celery_task_id=str(uuid4()),
        )
        db.add(uploaded_file)
        db.commit()
        yield SimpleNamespace(
            db=db, owner=owner, other_patient=other_patient, doctor=doctor, profile=profile,
            other_profile=other_profile, uploaded_file=uploaded_file,
        )
    engine.dispose()


def test_mobile_submission_persists_source_and_stays_pending(records, ingest_api):
    db, uploaded_file = records.db, records.uploaded_file
    submission = CreateCheckupRequest(
        pregnancy_profile_id=records.profile.id,
        uploaded_file_id=uploaded_file.id,
        checkup_date=date.today(),
        notes="Patient reviewed the document",
        biometrics={"hc": 180, "ac": 160},
    )
    saved = create_checkup(submission, None, db, records.owner).data
    assert uploaded_file.checkup_id == saved.id
    assert uploaded_file.status == "extracted"
    assert saved.biometric_data.status == "pending_verification"
    assert db.get(BiometricData, saved.biometric_data.id).uploaded_file_id == uploaded_file.id

    listed = ingest_api.list_profile_files(records.profile.id, None, None, 1, 20, db, records.owner)
    assert listed["data"].items[0].checkup_id == saved.id
    with pytest.raises(RecordAccessError) as duplicate:
        create_checkup(submission, None, db, records.owner)
    assert duplicate.value.status_code == 409
    db.rollback()

    assert db.query(Checkup).count() == 1
    assert uploaded_file.checkup.biometrics.status == "pending_verification"
    assert uploaded_file.checkup.biometrics.hc == 180


def test_mobile_submission_with_notes_only_still_links_source(records):
    payload = CreateCheckupRequest(
        pregnancy_profile_id=records.profile.id,
        uploaded_file_id=records.uploaded_file.id,
        checkup_date=date.today(),
        notes="AFI: 12 cm",
    )
    saved = create_checkup(payload, None, records.db, records.owner).data
    assert records.uploaded_file.checkup_id == saved.id
    assert saved.notes == payload.notes
    assert saved.biometric_data is None


def test_ingest_checks_profile_permissions_before_polling(records, ingest_api, monkeypatch):
    db, uploaded_file = records.db, records.uploaded_file
    file_task_pairs = [{"file_id": str(uploaded_file.id), "task_id": uploaded_file.celery_task_id}]
    batch = {"profile_id": str(records.profile.id), "items": file_task_pairs}
    monkeypatch.setattr(ingest_api.redis_client, "get", lambda key: json.dumps(batch))
    celery_calls = []

    def get_celery_result(task_id, app):
        celery_calls.append(task_id)
        return SimpleNamespace(state="SUCCESS", info={})

    monkeypatch.setattr(ingest_api, "AsyncResult", get_celery_result)
    with pytest.raises(RecordAccessError) as file_list:
        ingest_api.list_profile_files(records.profile.id, None, None, 1, 20, db, records.other_patient)
    with pytest.raises(RecordAccessError) as task:
        ingest_api.get_task_status(uploaded_file.celery_task_id, db, records.other_patient)
    with pytest.raises(RecordAccessError) as batch_status:
        ingest_api.get_batch_status(uuid4(), db, records.other_patient)
    assert [file_list.value.status_code, task.value.status_code, batch_status.value.status_code] == [403, 403, 403]
    assert not celery_calls
    assert ingest_api.get_task_status(uploaded_file.celery_task_id, db, records.owner)["data"].state == "SUCCESS"
    assert ingest_api.get_batch_status(uuid4(), db, records.owner)["data"].completed_files == 1
    batch = file_task_pairs
    with pytest.raises(RecordAccessError) as legacy_batch:
        ingest_api.get_batch_status(uuid4(), db, records.other_patient)
    assert legacy_batch.value.status_code == 403


def test_cannot_submit_file_from_a_different_profile(records):
    payload = CreateCheckupRequest(
        pregnancy_profile_id=records.other_profile.id,
        uploaded_file_id=records.uploaded_file.id,
        checkup_date=date.today(),
    )
    with pytest.raises(RecordAccessError) as mismatch:
        create_checkup(payload, None, records.db, records.other_patient)
    assert mismatch.value.status_code == 404
    assert records.db.query(Checkup).count() == 0


def test_doctor_worklist_and_document_access_follow_assignment(records, ingest_api, monkeypatch):
    other_doctor = User(
        email="reviewer.b@example.test", full_name="Reviewer B", password_hash="unused", role="doctor",
    )
    records.db.add(other_doctor)
    records.db.flush()
    records.other_profile.primary_doctor_id = other_doctor.id
    other_file = UploadedFile(
        pregnancy_profile_id=records.other_profile.id,
        uploaded_by=records.other_patient.id,
        file_name="sample-b.pdf",
        file_url="sample-b.pdf",
        file_type="application/pdf",
        status="extracted",
    )
    records.db.add(other_file)
    records.db.commit()

    presign = Mock(return_value="https://storage.example.test/sample.pdf")
    monkeypatch.setattr(ingest_api.storage_service, "generate_presigned_view_url", presign)
    app = FastAPI()
    app.add_exception_handler(RecordAccessError, handle_record_access_error)
    app.include_router(ingest_api.router, prefix="/ingest")
    app.dependency_overrides[get_db] = lambda: records.db
    app.dependency_overrides[get_current_user] = lambda: records.doctor

    with TestClient(app) as client:
        queue = client.get("/ingest/queue").json()["data"]
        assert queue["pagination"]["total_items"] == 1
        assert [item["id"] for item in queue["items"]] == [str(records.uploaded_file.id)]

        assert client.get(f"/ingest/files/{other_file.id}").status_code == 403
        presign.assert_not_called()
        assert client.get(f"/ingest/files/{records.uploaded_file.id}").status_code == 200
        presign.assert_called_once()

        records.profile.primary_doctor_id = other_doctor.id
        records.db.commit()
        queue = client.get("/ingest/queue").json()["data"]
        assert queue["pagination"]["total_items"] == 0
        assert client.get(f"/ingest/files/{records.uploaded_file.id}").status_code == 403


@pytest.mark.parametrize(
    ("enabled", "endpoint", "expected_host"),
    [
        (False, "localhost:9000", "localhost:9000"),
        (True, "localhost:9000", "10.0.2.2:9000"),
        (True, "127.0.0.1:9100", "10.0.2.2:9100"),
        (True, "storage.example.test:9000", "storage.example.test:9000"),
    ],
)
def test_emulator_preview_respects_dev_configuration(ingest_api, monkeypatch, enabled, endpoint, expected_host):
    from app.core.config import settings
    from app.services.storage_service import MinioStorageService

    monkeypatch.setattr(settings, "MINIO_PUBLIC_ENDPOINT", endpoint)
    monkeypatch.setattr(settings, "MINIO_ALLOW_ANDROID_EMULATOR_PREVIEW", enabled)
    storage = MinioStorageService()
    assert urlsplit(storage.generate_presigned_view_url("sample.pdf")).netloc == endpoint
    preview = storage.generate_presigned_view_url("sample.pdf", android_emulator=True)
    assert urlsplit(preview).netloc == expected_host
