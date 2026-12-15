"""WHO 2017 fetal growth quantiles from Kiserud et al., Tables 6–9 and 11.

Source: https://doi.org/10.1371/journal.pmed.1002220 (CC BY).
The combined-sex EFW table and outer–inner BPD table are used.
"""

import csv
from bisect import bisect_left, bisect_right
from functools import lru_cache
from pathlib import Path

from app.schemas.growth_reference import BiometricMetric, GrowthReferenceItemResponse

_FIRST_WEEK = 14
_LAST_WEEK = 40
_DAYS_PER_WEEK = 7
_FIRST_DAY = _FIRST_WEEK * _DAYS_PER_WEEK
_LAST_DAY = _LAST_WEEK * _DAYS_PER_WEEK
_CENTILES = (2.5, 5.0, 10.0, 25.0, 50.0, 75.0, 90.0, 95.0, 97.5)
_COLUMNS = ("p2_5", "p5", "p10", "p25", "p50", "p75", "p90", "p95", "p97_5")
_TABLE_FILE = Path(__file__).with_name("data") / "who_fetal_growth_2017.csv"


@lru_cache(maxsize=1)
def _weekly_tables() -> dict[str, dict[int, tuple[float, ...]]]:
    tables: dict[str, dict[int, tuple[float, ...]]] = {}
    with _TABLE_FILE.open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            tables.setdefault(row["metric"], {})[int(row["week"])] = tuple(
                float(row[column]) for column in _COLUMNS
            )
    return tables


def _quantiles_at_day(metric: str, ga_days: int) -> tuple[float, ...] | None:
    table = _weekly_tables().get(metric)
    if table is None or not _FIRST_DAY <= ga_days <= _LAST_DAY:
        return None
    weeks, days = divmod(ga_days, _DAYS_PER_WEEK)
    first = table[weeks]
    if days == 0:
        return first
    return tuple(
        low + (high - low) * days / _DAYS_PER_WEEK
        for low, high in zip(first, table[weeks + 1], strict=True)
    )


def build_who_curve(metric: BiometricMetric, version: str) -> list[GrowthReferenceItemResponse]:
    if metric not in _weekly_tables():
        return []
    curve = []
    for ga_days in range(_FIRST_DAY, _LAST_DAY + 1):
        values = _quantiles_at_day(metric, ga_days)
        assert values is not None
        p2_5, p5, p10, _, p50, _, p90, p95, p97_5 = values
        curve.append(GrowthReferenceItemResponse(
            standard="who_2017",
            metric=metric,
            ga_days=ga_days,
            unit="g" if metric == "efw" else "mm",
            p3=round(p2_5 + (p5 - p2_5) / 5, 4),
            p10=round(p10, 4),
            p50=round(p50, 4),
            p90=round(p90, 4),
            p97=round(p95 + (p97_5 - p95) * 4 / 5, 4),
            version=version,
        ))
    return curve


def estimate_who_percentile(metric: str, ga_days: int, value: float) -> float | None:
    """Interpolate between published quantiles and leave tails unestimated."""
    values = _quantiles_at_day(metric, ga_days)
    if values is None or value < values[0] or value > values[-1]:
        return None

    left = bisect_left(values, value)
    if values[left] == value:
        right = bisect_right(values, value) - 1
        low_p, high_p = _CENTILES[left], _CENTILES[right]
        # Published whole-millimeter quantiles can tie at a band boundary.
        if low_p < 10 <= high_p:
            return 10.0
        if low_p <= 90 < high_p:
            return 90.0
        return (low_p + high_p) / 2

    low_value, high_value = values[left - 1], values[left]
    low_p, high_p = _CENTILES[left - 1], _CENTILES[left]
    return low_p + (high_p - low_p) * (value - low_value) / (high_value - low_value)
