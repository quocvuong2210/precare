"""Clinical Safety Text Filter & Mandatory Disclaimer Enforcement.

Blocks medication/drug names, prescription dosages, and definitive medical
diagnoses from AI/rule-generated narrative outputs while preserving safe
biometric/monitoring guidance.
"""

from dataclasses import dataclass, field
import logging
import re
from typing import List, Literal, Optional, Tuple

logger = logging.getLogger(__name__)

MANDATORY_DISCLAIMER = (
    "Kết quả phân tích từ hệ thống hỗ trợ ra quyết định lâm sàng PreCare. "
    "Bác sĩ chuyên khoa giữ quyền chẩn đoán cuối cùng."
)

AudienceType = Literal["doctor", "patient"]

# Obstetric & common medication lexicon (generic & brand names)
_DRUG_NAMES = (
    "aspirin",
    "lovenox",
    "enoxaparin",
    "heparin",
    "progesterone",
    "duphaston",
    "utrogestan",
    "dydrogesterone",
    "oxytocin",
    "misoprostol",
    "nifedipine",
    "adalat",
    "methyldopa",
    "aldomet",
    "labetalol",
    "hydralazine",
    "magnesium sulfate",
    "magie sulfat",
    "betamethasone",
    "dexamethasone",
    "paracetamol",
    "acetaminophen",
    "ibuprofen",
    "insulin",
    "metformin",
    "amoxicillin",
    "ampicillin",
    "ceftriaxone",
    "cefazolin",
    "azithromycin",
    "erythromycin",
    "clindamycin",
    "metronidazole",
    "atosiban",
    "ritodrine",
    "terbutaline",
    "salbutamol",
    "thuốc giảm co",
    "thuốc nội tiết",
    "kháng sinh",
)

_DRUG_PATTERN = re.compile(
    r"(?<!\w)(?:" + "|".join(re.escape(name) for name in _DRUG_NAMES) + r")(?!\w)",
    re.IGNORECASE,
)

# Prescription dosage, administration route, and prescribing verbs (excludes biometric mm/g)
_DOSAGE_PATTERN = re.compile(
    r"(?:"
    r"\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|iu|ui|ml)(?:/ngày|/lần|\b)"
    r"|\b\d+\s*viên\s*(?:/\s*(?:ngày|lần))?"
    r"|\b(?:uống|tiêm\s+(?:bắp|tĩnh\s+mạch|dưới\s+da)|truyền\s+tĩnh\s+mạch|đặt\s+âm\s+đạo)\b"
    r"|\b(?:kê\s+đơn|chỉ\s+định\s+dùng\s+thuốc|prescribe|prescription|dosage)\b"
    r")",
    re.IGNORECASE,
)

# Definitive diagnosis statements replacing physician judgment
_DIAGNOSIS_PATTERN = re.compile(
    r"(?:"
    r"\bchẩn\s+đoán\s+xác\s+định\b"
    r"|\bkết\s+luận\s+(?:thai\s+phụ\s+)?(?:bị|mắc)\b"
    r"|\bthai\s+phụ\s+(?:đã\s+)?(?:bị|mắc)\s+(?:bệnh|hội\s+chứng|tiền\s+sản\s+giật|suy\s+dinh\s+dưỡng)\b"
    r"|\bkhẳng\s+định\s+(?:thai\s+phụ\s+)?(?:bị|mắc)\b"
    r"|\b(?:confirmed\s+diagnosis|diagnosed\s+with|definitive\s+diagnosis)\b"
    r")",
    re.IGNORECASE,
)

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?;\n])\s+")


@dataclass(frozen=True)
class FilterResult:
    sanitized_text: str
    was_filtered: bool
    blocked_categories: Tuple[str, ...] = field(default_factory=tuple)


def _classify_sentence_violations(sentence: str) -> List[str]:
    reasons: List[str] = []
    if _DRUG_PATTERN.search(sentence):
        reasons.append("drug_name")
    if _DOSAGE_PATTERN.search(sentence):
        reasons.append("dosage_or_prescription")
    if _DIAGNOSIS_PATTERN.search(sentence):
        reasons.append("definitive_diagnosis")
    return reasons


def sanitize_clinical_text(
    text: Optional[str],
    *,
    audience: AudienceType,
    fallback_text: str,
) -> FilterResult:
    """
    Filter out sentences containing medication names, prescription dosages, or
    definitive diagnoses. Preserves safe sentences; falls back to `fallback_text`
    if no safe sentences remain.
    """
    if not text or not text.strip():
        return FilterResult(sanitized_text=fallback_text, was_filtered=False)

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(text.strip()) if s.strip()]
    safe_sentences: List[str] = []
    blocked_reasons: List[str] = []

    for sentence in sentences:
        violations = _classify_sentence_violations(sentence)
        if violations:
            blocked_reasons.extend(violations)
        else:
            safe_sentences.append(sentence)

    if not blocked_reasons:
        return FilterResult(sanitized_text=text.strip(), was_filtered=False)

    unique_reasons = tuple(dict.fromkeys(blocked_reasons))
    logger.warning(
        "Safety text filter blocked prohibited clinical content",
        extra={"audience": audience, "blocked_categories": list(unique_reasons)},
    )

    if safe_sentences:
        cleaned = " ".join(safe_sentences)
    else:
        cleaned = fallback_text

    return FilterResult(
        sanitized_text=cleaned,
        was_filtered=True,
        blocked_categories=unique_reasons,
    )


def enforce_mandatory_disclaimer(disclaimer: Optional[str] = None) -> str:
    """Always return the canonical fixed medical disclaimer."""
    return MANDATORY_DISCLAIMER
