"""PII Anonymization & Zero-PII Research Export Service (Story 9-2 / PRC-97)."""

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
import logging
from pathlib import Path
import re
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.biometric_data import BiometricData
from app.models.checkup import Checkup
from app.models.pregnancy_profile import PregnancyProfile
from app.models.uploaded_file import UploadedFile
from app.models.user import User

logger = logging.getLogger(__name__)

AnonymizationScope = Literal["deleted_or_terminated", "all_patients"]

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_PHONE_RE = re.compile(r"(?<!\d)(?:\+?84|0)\d{8,10}(?!\d)")
_NATIONAL_ID_RE = re.compile(r"(?<!\d)\d{9,12}(?!\d)")


@dataclass(frozen=True)
class AnonymizationReport:
    scope: AnonymizationScope
    dry_run: bool
    profiles_targeted: int
    profiles_anonymized: int
    users_anonymized: int
    checkups_scrubbed: int
    files_scrubbed: int
    export_path: Optional[str] = None


def _pseudo_id(raw_uuid: UUID) -> str:
    digest = hashlib.sha256(str(raw_uuid).encode("utf-8")).hexdigest()[:8]
    return f"anon-{digest}"


def scrub_pii_text(text: Optional[str]) -> str:
    """Mask emails, phone numbers, and 9-12 digit national IDs in free text."""
    if not text:
        return ""
    cleaned = _EMAIL_RE.sub("[EMAIL_REDACTED]", text)
    cleaned = _PHONE_RE.sub("[PHONE_REDACTED]", cleaned)
    cleaned = _NATIONAL_ID_RE.sub("[ID_REDACTED]", cleaned)
    return cleaned


def _scrub_ocr_payload(payload: Optional[Dict[str, Any]], patient_name: Optional[str]) -> Optional[Dict[str, Any]]:
    if not isinstance(payload, dict):
        return payload
    updated = dict(payload)
    if isinstance(updated.get("raw_text"), str):
        raw = scrub_pii_text(updated["raw_text"])
        if patient_name and len(patient_name.strip()) >= 3:
            raw = re.sub(re.escape(patient_name.strip()), "[PATIENT_REDACTED]", raw, flags=re.IGNORECASE)
        updated["raw_text"] = raw
    return updated


def anonymize_pii(
    db: Session,
    *,
    scope: AnonymizationScope = "deleted_or_terminated",
    dry_run: bool = True,
    export_path: Optional[Path] = None,
) -> AnonymizationReport:
    """
    Anonymize PII for targeted pregnancy profiles and optionally export a zero-PII
    research dataset JSON file.

    - `deleted_or_terminated` (default): Targets `is_deleted=True` or `status='terminated'`
      with `is_anonymized=False`. Keeps active Demo accounts untouched.
    - `all_patients`: Targets all non-anonymized pregnancy profiles.
    """
    query = db.query(PregnancyProfile).filter(PregnancyProfile.is_anonymized.is_(False))
    if scope == "deleted_or_terminated":
        query = query.filter(
            or_(
                PregnancyProfile.is_deleted.is_(True),
                PregnancyProfile.status == "terminated",
            )
        )

    target_profiles: List[PregnancyProfile] = query.all()
    profiles_targeted = len(target_profiles)

    if dry_run:
        logger.info(
            "PII anonymization dry-run completed",
            extra={"scope": scope, "profiles_targeted": profiles_targeted},
        )
        return AnonymizationReport(
            scope=scope,
            dry_run=True,
            profiles_targeted=profiles_targeted,
            profiles_anonymized=0,
            users_anonymized=0,
            checkups_scrubbed=0,
            files_scrubbed=0,
            export_path=str(export_path) if export_path else None,
        )

    users_anonymized = 0
    checkups_scrubbed = 0
    files_scrubbed = 0
    exported_records: List[Dict[str, Any]] = []
    target_profile_ids = [p.id for p in target_profiles]

    for profile in target_profiles:
        patient: Optional[User] = db.query(User).filter(User.id == profile.patient_id).first()
        original_name = patient.full_name if patient else None
        pseudo = _pseudo_id(profile.patient_id)

        # Scrub checkup notes
        checkups = (
            db.query(Checkup)
            .filter(Checkup.pregnancy_profile_id == profile.id)
            .order_by(Checkup.gestational_age_days.asc())
            .all()
        )
        for chk in checkups:
            if chk.notes:
                scrubbed = scrub_pii_text(chk.notes)
                if original_name and len(original_name.strip()) >= 3:
                    scrubbed = re.sub(
                        re.escape(original_name.strip()),
                        "[PATIENT_REDACTED]",
                        scrubbed,
                        flags=re.IGNORECASE,
                    )
                if scrubbed != chk.notes:
                    chk.notes = scrubbed
                    checkups_scrubbed += 1

        # Scrub uploaded OCR payloads
        files = (
            db.query(UploadedFile)
            .filter(UploadedFile.pregnancy_profile_id == profile.id)
            .all()
        )
        for uf in files:
            if uf.ocr_raw_payload:
                new_payload = _scrub_ocr_payload(uf.ocr_raw_payload, original_name)
                if new_payload != uf.ocr_raw_payload:
                    uf.ocr_raw_payload = new_payload
                    files_scrubbed += 1

        # Collect zero-PII biometric trajectory for optional research export
        bios = (
            db.query(BiometricData)
            .filter(
                BiometricData.pregnancy_profile_id == profile.id,
                BiometricData.is_deleted.is_(False),
            )
            .order_by(BiometricData.gestational_age_days.asc())
            .all()
        )
        exported_records.append(
            {
                "patient_pseudo_id": pseudo,
                "pregnancy_profile_id": str(profile.id),
                "status": profile.status,
                "biometrics": [
                    {
                        "ga_days": b.gestational_age_days,
                        "bpd": float(b.bpd) if b.bpd is not None else None,
                        "hc": float(b.hc) if b.hc is not None else None,
                        "ac": float(b.ac) if b.ac is not None else None,
                        "fl": float(b.fl) if b.fl is not None else None,
                        "efw": float(b.efw) if b.efw is not None else None,
                    }
                    for b in bios
                ],
            }
        )

        profile.is_anonymized = True

        # Anonymize user PII only if they have no other non-anonymized active profile
        if patient is not None and patient.role == "pregnant_woman":
            remaining_active = (
                db.query(PregnancyProfile)
                .filter(
                    PregnancyProfile.patient_id == patient.id,
                    PregnancyProfile.id.notin_(target_profile_ids),
                    PregnancyProfile.is_anonymized.is_(False),
                    PregnancyProfile.is_deleted.is_(False),
                )
                .count()
            )
            if remaining_active == 0 and not patient.email.endswith("@anonymized.precare.local"):
                patient.email = f"{pseudo}@anonymized.precare.local"
                patient.full_name = f"Thai phụ ẩn danh #{pseudo}"
                patient.phone_number = None
                users_anonymized += 1

    db.commit()

    if export_path is not None:
        export_path.parent.mkdir(parents=True, exist_ok=True)
        export_payload = {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "scope": scope,
            "total_records": len(exported_records),
            "records": exported_records,
        }
        export_path.write_text(
            json.dumps(export_payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    logger.info(
        "PII anonymization completed",
        extra={
            "scope": scope,
            "profiles_anonymized": profiles_targeted,
            "users_anonymized": users_anonymized,
        },
    )
    return AnonymizationReport(
        scope=scope,
        dry_run=False,
        profiles_targeted=profiles_targeted,
        profiles_anonymized=profiles_targeted,
        users_anonymized=users_anonymized,
        checkups_scrubbed=checkups_scrubbed,
        files_scrubbed=files_scrubbed,
        export_path=str(export_path) if export_path else None,
    )
