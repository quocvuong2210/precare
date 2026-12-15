"""
Domain service for LMS Z-score / percentile calculation and growth reference lookup.

Pure-Python implementation (no SciPy/NumPy/ML dependencies inside `backend/`).
"""

import math
import threading
from statistics import NormalDist
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.models.growth_reference import GrowthReference
from app.schemas.growth_reference import BiometricMetric, GrowthReferenceItemResponse, GrowthReferenceStandard
from app.services.growth_reference_seeder import DEFAULT_VERSION
from app.services.who_growth_reference import build_who_curve, estimate_who_percentile

_SQRT_2 = math.sqrt(2.0)
_CACHE_LOCK = threading.Lock()
_CURVE_CACHE: Dict[Tuple[str, str, str], List[GrowthReferenceItemResponse]] = {}
_CURVE_BY_GA_CACHE: Dict[Tuple[str, str, str], Dict[int, GrowthReferenceItemResponse]] = {}


def clear_reference_cache() -> None:
    """Clear the in-memory LMS reference curve cache (useful after reseeding/tests)."""
    with _CACHE_LOCK:
        _CURVE_CACHE.clear()
        _CURVE_BY_GA_CACHE.clear()


def _load_cached_curve(
    db: Session,
    standard: GrowthReferenceStandard,
    metric: BiometricMetric,
    version: str,
) -> Tuple[List[GrowthReferenceItemResponse], Dict[int, GrowthReferenceItemResponse]]:
    key = (standard, metric, version)
    with _CACHE_LOCK:
        cached_list = _CURVE_CACHE.get(key)
        cached_map = _CURVE_BY_GA_CACHE.get(key)
        if cached_list is not None and cached_map is not None:
            return cached_list, cached_map

    if standard == "who_2017":
        items = build_who_curve(metric, version) if version == DEFAULT_VERSION else []
    else:
        rows = (
            db.query(GrowthReference)
            .filter(
                GrowthReference.standard == standard,
                GrowthReference.metric == metric,
                GrowthReference.version == version,
                GrowthReference.is_deleted.is_(False),
            )
            .order_by(GrowthReference.ga_days.asc())
            .all()
        )
        items = [GrowthReferenceItemResponse.model_validate(row) for row in rows]
    by_ga = {item.ga_days: item for item in items}

    if items:
        with _CACHE_LOCK:
            _CURVE_CACHE[key] = items
            _CURVE_BY_GA_CACHE[key] = by_ga

    return items, by_ga


def normal_cdf(z_score: float) -> float:
    """Standard normal cumulative distribution function Phi(z) using math.erfc."""
    return 0.5 * math.erfc(-z_score / _SQRT_2)


def calculate_zscore_from_lms(
    value: float,
    l_val: float,
    m_val: float,
    s_val: float,
) -> float:
    """
    Compute Z-score from a measured biometric value and Cole's LMS parameters.

    - When L == 0 (log-normal): Z = ln(value / M) / S
    - When L != 0 (Box-Cox):    Z = ((value / M) ** L - 1) / (L * S)
    """
    if value <= 0 or m_val <= 0 or s_val <= 0:
        raise ValueError("value, m_val, and s_val must all be strictly positive.")

    ratio = value / m_val
    if abs(l_val) < 1e-9:
        return math.log(ratio) / s_val
    return ((ratio ** l_val) - 1.0) / (l_val * s_val)


def calculate_zscore_and_percentile(
    value: float,
    l_val: float,
    m_val: float,
    s_val: float,
) -> Tuple[float, float]:
    """Return (z_score, percentile) rounded to 2 decimal places."""
    z_score = calculate_zscore_from_lms(value, l_val, m_val, s_val)
    percentile = max(0.0, min(100.0, normal_cdf(z_score) * 100.0))
    return round(z_score, 2), round(percentile, 2)


def classify_percentile(percentile: float) -> str:
    """Classify a percentile into clinical fetal growth bands."""
    if percentile < 3.0:
        return "below_p3"
    if percentile < 10.0:
        return "p3_to_p10"
    if percentile > 97.0:
        return "above_p97"
    if percentile > 90.0:
        return "above_p90"
    return "normal"


def get_reference_point(
    db: Session,
    standard: GrowthReferenceStandard,
    metric: BiometricMetric,
    ga_days: int,
    version: str = DEFAULT_VERSION,
) -> Optional[GrowthReferenceItemResponse]:
    """Fetch a single LMS reference point for (standard, metric, ga_days) via O(1) cache."""
    _, by_ga = _load_cached_curve(db, standard, metric, version)
    return by_ga.get(ga_days)


def list_reference_curve(
    db: Session,
    standard: GrowthReferenceStandard,
    metric: BiometricMetric,
    min_ga_days: Optional[int] = None,
    max_ga_days: Optional[int] = None,
    version: str = DEFAULT_VERSION,
) -> List[GrowthReferenceItemResponse]:
    """Fetch ordered LMS reference curve points for (standard, metric) via cache."""
    items, _ = _load_cached_curve(db, standard, metric, version)
    if min_ga_days is None and max_ga_days is None:
        return items
    return [
        item
        for item in items
        if (min_ga_days is None or item.ga_days >= min_ga_days)
        and (max_ga_days is None or item.ga_days <= max_ga_days)
    ]


def evaluate_biometric_zscore(
    db: Session,
    standard: GrowthReferenceStandard,
    metric: BiometricMetric,
    ga_days: int,
    value: float,
    version: str = DEFAULT_VERSION,
) -> Optional[Dict[str, object]]:
    """
    Evaluate a measured biometric value against the stored LMS reference table.

    Returns None if no reference row exists for the requested (standard, metric, ga_days).
    """
    ref = get_reference_point(
        db=db,
        standard=standard,
        metric=metric,
        ga_days=ga_days,
        version=version,
    )
    if ref is None:
        return None

    if standard == "who_2017":
        percentile = estimate_who_percentile(metric, ga_days, value)
        z_score = None if percentile is None else round(NormalDist().inv_cdf(percentile / 100), 2)
        if percentile is None:
            classification = "below_p3" if value < ref.p3 else "above_p97"
        else:
            classification = classify_percentile(percentile)
            percentile = round(percentile, 2)
    else:
        if ref.l_value is None or ref.m_value is None or ref.s_value is None:
            return None
        z_score, percentile = calculate_zscore_and_percentile(value, ref.l_value, ref.m_value, ref.s_value)
        classification = classify_percentile(percentile)
    return {
        "standard": ref.standard,
        "metric": ref.metric,
        "ga_days": ref.ga_days,
        "unit": ref.unit,
        "value": round(float(value), 4),
        "z_score": z_score,
        "percentile": percentile,
        "classification": classification,
        "reference": ref,
    }


_BATCH_METRICS = ("crl", "bpd", "hc", "ac", "fl", "efw")


def evaluate_biometrics_batch(
    db: Session,
    standard: str,
    ga_days: int,
    metrics: Dict[str, Optional[float]],
    version: str = DEFAULT_VERSION,
) -> Dict[str, dict]:
    """
    Evaluate all standard LMS biometric metrics in one batch for a given gestational age.

    Returns a dictionary keyed by metric name; out-of-window metrics yield `{"available": False}`
    instead of raising an error.
    """
    results: Dict[str, dict] = {}
    for metric in _BATCH_METRICS:
        effective_standard = standard
        ref = get_reference_point(
            db=db,
            standard=effective_standard,
            metric=metric,
            ga_days=ga_days,
            version=version,
        )
        # INTERGROWTH-21st EFW starts at 22w (154d); fall back to Hadlock (14w-41w) for 14w-21w6d.
        if ref is None and standard == "intergrowth_21st" and metric == "efw":
            effective_standard = "hadlock"
            ref = get_reference_point(
                db=db,
                standard=effective_standard,
                metric=metric,
                ga_days=ga_days,
                version=version,
            )
        if ref is None:
            results[metric] = {"available": False}
            continue

        entry: Dict[str, object] = {
            "available": True,
            "unit": ref.unit,
            "p3": float(ref.p3),
            "p10": float(ref.p10),
            "p50": float(ref.p50),
            "p90": float(ref.p90),
            "p97": float(ref.p97),
            "z_score": None,
            "percentile": None,
            "classification": None,
        }

        value = metrics.get(metric)
        if value is not None and value > 0:
            eval_res = evaluate_biometric_zscore(
                db=db,
                standard=effective_standard,
                metric=metric,
                ga_days=ga_days,
                value=value,
                version=version,
            )
            if eval_res is not None:
                entry["z_score"] = eval_res["z_score"]
                entry["percentile"] = eval_res["percentile"]
                entry["classification"] = eval_res["classification"]

        results[metric] = entry

    return results
