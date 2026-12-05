"""CLI script to run PII anonymization and zero-PII research dataset export.

Usage:
    python -m scripts.anonymize_pii --dry-run
    python -m scripts.anonymize_pii --apply --export-json ./tmp/research_export.json
    python -m scripts.anonymize_pii --scope all_patients --apply
"""

import argparse
import json
from pathlib import Path
import sys

from app.core.database import SessionLocal
from app.services.pii_anonymizer import anonymize_pii


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="PreCare PII Anonymization & Research Export CLI")
    parser.add_argument(
        "--scope",
        choices=("deleted_or_terminated", "all_patients"),
        default="deleted_or_terminated",
        help="Target scope (default: deleted_or_terminated, preserves active demo accounts)",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Persist changes to database (without this flag, runs in safe --dry-run mode)",
    )
    parser.add_argument(
        "--export-json",
        type=Path,
        default=None,
        help="Optional path to write zero-PII research JSON dataset (only written when --apply is set)",
    )
    args = parser.parse_args(argv)

    db = SessionLocal()
    try:
        report = anonymize_pii(
            db=db,
            scope=args.scope,
            dry_run=not args.apply,
            export_path=args.export_json,
        )
        print(
            json.dumps(
                {
                    "scope": report.scope,
                    "dry_run": report.dry_run,
                    "profiles_targeted": report.profiles_targeted,
                    "profiles_anonymized": report.profiles_anonymized,
                    "users_anonymized": report.users_anonymized,
                    "checkups_scrubbed": report.checkups_scrubbed,
                    "files_scrubbed": report.files_scrubbed,
                    "export_path": report.export_path,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())
