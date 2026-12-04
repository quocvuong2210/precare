import uuid
from datetime import date

import fitz
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.graphics import renderPDF

from app.schemas.growth_reference import GrowthReferenceItemResponse
from app.schemas.trajectory import TrajectoryPoint, TrajectoryResponse, TrajectorySummary
from app.services.pdf_chart_builder import (
    _point_severity_color,
    _resolve_label_positions,
    build_growth_chart_drawing,
)


def _make_lms_curve(ga_start: int = 98, ga_end: int = 280, step: int = 14) -> list[GrowthReferenceItemResponse]:
    points = []
    for ga in range(ga_start, ga_end + 1, step):
        base = (ga - 80) * 15.0
        points.append(
            GrowthReferenceItemResponse(
                standard="intergrowth_21st",
                metric="efw",
                ga_days=ga,
                unit="g",
                l_value=1.0,
                m_value=max(50.0, base),
                s_value=0.12,
                p3=max(40.0, base * 0.78),
                p10=max(45.0, base * 0.85),
                p50=max(50.0, base),
                p90=max(55.0, base * 1.15),
                p97=max(60.0, base * 1.22),
                version="v1.0",
            )
        )
    return points


def _make_point(
    ga_days: int,
    value: float,
    classification: str | None = "normal",
    warning_level: str | None = "green",
    is_drop: bool = False,
) -> TrajectoryPoint:
    return TrajectoryPoint(
        biometric_data_id=uuid.uuid4(),
        checkup_id=uuid.uuid4(),
        checkup_date=date(2026, 6, 1),
        ga_days=ga_days,
        ga_formatted=f"{ga_days // 7}w {ga_days % 7}d",
        value=value,
        z_score=0.0,
        percentile=50.0,
        classification=classification,
        warning_level=warning_level,
        is_trajectory_drop_alert=is_drop,
    )


def test_resolve_label_positions_prevents_overlap():
    targets = [
        ("P3", 50.0),
        ("P10", 51.0),
        ("P50", 52.0),
        ("P90", 53.0),
        ("P97", 54.0),
    ]
    resolved = _resolve_label_positions(targets, min_y=20.0, max_y=120.0, min_gap=8.0)
    assert set(resolved.keys()) == {"P3", "P10", "P50", "P90", "P97"}
    ordered_vals = [resolved[k] for k in ("P3", "P10", "P50", "P90", "P97")]
    for val in ordered_vals:
        assert 20.0 <= val <= 120.0
    for i in range(1, len(ordered_vals)):
        assert ordered_vals[i] - ordered_vals[i - 1] >= 8.0 - 1e-6


def test_point_severity_color_uses_per_metric_classification():
    # Normal classification stays green even when global warning_level is red
    pt_normal_global_red = _make_point(140, 350.0, classification="normal", warning_level="red")
    assert _point_severity_color(pt_normal_global_red) == colors.HexColor("#16A34A")

    # Drop alert overrides to red
    pt_drop = _make_point(168, 600.0, classification="normal", warning_level="green", is_drop=True)
    assert _point_severity_color(pt_drop) == colors.HexColor("#DC2626")

    # Extreme percentile -> red
    pt_below_p3 = _make_point(168, 400.0, classification="below_p3", warning_level=None)
    assert _point_severity_color(pt_below_p3) == colors.HexColor("#DC2626")

    # Borderline percentile -> yellow
    pt_p3_p10 = _make_point(196, 950.0, classification="p3_to_p10", warning_level=None)
    assert _point_severity_color(pt_p3_p10) == colors.HexColor("#D97706")

    # None classification -> green fallback
    pt_none = _make_point(196, 1000.0, classification=None, warning_level=None)
    assert _point_severity_color(pt_none) == colors.HexColor("#16A34A")


def test_build_growth_chart_drawing_renders_curves_labels_and_points():
    trajectory = TrajectoryResponse(
        pregnancy_profile_id=uuid.uuid4(),
        patient_id=uuid.uuid4(),
        metric="efw",
        standard="intergrowth_21st",
        unit="g",
        lms_version="v1.0",
        measurements=[
            _make_point(140, 900.0, classification="normal"),
            _make_point(182, 1300.0, classification="p3_to_p10"),
            _make_point(224, 1700.0, classification="below_p3", is_drop=True),
        ],
        summary=TrajectorySummary(total_points=3),
        lms_curve=_make_lms_curve(),
    )

    drawing = build_growth_chart_drawing(
        trajectory=trajectory,
        width=184 * mm,
        height=78 * mm,
        font_reg="Helvetica",
        font_bold="Helvetica-Bold",
        title="EFW (g)",
        compact=False,
        use_unicode=False,
    )
    pdf_bytes = renderPDF.drawToString(drawing)
    assert pdf_bytes.startswith(b"%PDF")

    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    text = doc[0].get_text("text")
    doc.close()

    assert "EFW (g)" in text
    for label in ("P97", "P90", "P50", "P10", "P3"):
        assert label in text


def test_build_growth_chart_drawing_handles_empty_measurements_and_empty_lms():
    empty_meas_traj = TrajectoryResponse(
        pregnancy_profile_id=uuid.uuid4(),
        patient_id=uuid.uuid4(),
        metric="bpd",
        standard="intergrowth_21st",
        unit="mm",
        lms_version="v1.0",
        measurements=[],
        summary=TrajectorySummary(total_points=0),
        lms_curve=_make_lms_curve(),
    )
    d1 = build_growth_chart_drawing(
        trajectory=empty_meas_traj,
        width=90 * mm,
        height=76 * mm,
        font_reg="Helvetica",
        font_bold="Helvetica-Bold",
        title="BPD (mm)",
        compact=True,
        use_unicode=False,
    )
    pdf1 = renderPDF.drawToString(d1)
    assert pdf1.startswith(b"%PDF")
    doc1 = fitz.open(stream=pdf1, filetype="pdf")
    assert "BPD (mm)" in doc1[0].get_text("text")
    doc1.close()

    empty_lms_traj = TrajectoryResponse(
        pregnancy_profile_id=uuid.uuid4(),
        patient_id=uuid.uuid4(),
        metric="fl",
        standard="intergrowth_21st",
        unit="mm",
        lms_version="v1.0",
        measurements=[],
        summary=TrajectorySummary(total_points=0),
        lms_curve=[],
    )
    d2 = build_growth_chart_drawing(
        trajectory=empty_lms_traj,
        width=90 * mm,
        height=76 * mm,
        font_reg="Helvetica",
        font_bold="Helvetica-Bold",
        title="FL (mm)",
        compact=True,
        use_unicode=False,
    )
    pdf2 = renderPDF.drawToString(d2)
    assert pdf2.startswith(b"%PDF")
