from datetime import date, datetime, timedelta, timezone
import io
import math
import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from uuid import UUID
from xml.sax.saxutils import escape as xml_escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.models.analysis_result import AnalysisResult
from app.models.biometric_data import BiometricData
from app.models.checkup import Checkup
from app.models.user import User
from app.schemas.growth_reference import BiometricMetric, GrowthStandard
from app.schemas.report import ReportType
from app.schemas.trajectory import TrajectoryPoint, TrajectoryResponse
from app.services.growth_reference_seeder import (
    DEFAULT_VERSION,
    LMSPoint,
    compute_value_from_lms,
    generate_reference_points,
)
from app.services.pdf_chart_builder import build_growth_chart_drawing
from app.services.pregnancy_calculator import format_gestational_age
from app.services.trajectory_service import get_pregnancy_trajectory


_BUNDLED_FONTS_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"
_FONT_CANDIDATES: List[Tuple[str, str]] = [
    (
        str(_BUNDLED_FONTS_DIR / "DejaVuSans.ttf"),
        str(_BUNDLED_FONTS_DIR / "DejaVuSans-Bold.ttf"),
    ),
    (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ),
    ("C:\\Windows\\Fonts\\arial.ttf", "C:\\Windows\\Fonts\\arialbd.ttf"),
]

_REGISTERED_FONT_PAIR: Optional[Tuple[str, str]] = None
_LMS_FALLBACK_INDEX: Optional[Dict[Tuple[str, str, int], LMSPoint]] = None


def _get_lms_fallback_index() -> Dict[Tuple[str, str, int], LMSPoint]:
    global _LMS_FALLBACK_INDEX
    if _LMS_FALLBACK_INDEX is None:
        _LMS_FALLBACK_INDEX = {
            (pt.standard, pt.metric, pt.ga_days): pt
            for pt in generate_reference_points()
        }
    return _LMS_FALLBACK_INDEX


def _norm_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def _compute_fallback_efw_stats(
    value: float,
    ga_days: int,
    standard: GrowthStandard,
) -> Tuple[Optional[float], Optional[float], Optional[float], Optional[float]]:
    """Compute (z_score, percentile, delta_p50, delta_p50_pct) using in-memory LMS tables."""
    idx = _get_lms_fallback_index()
    lms = idx.get((standard, "efw", ga_days))
    if lms is None:
        fallback_std = "hadlock" if standard == "intergrowth_21st" else "intergrowth_21st"
        lms = idx.get((fallback_std, "efw", ga_days))
    if lms is None or lms.m_value <= 0 or lms.s_value <= 0:
        return None, None, None, None

    if abs(lms.l_value) < 1e-6:
        z = math.log(max(value, 1e-6) / lms.m_value) / lms.s_value
    else:
        z = (((max(value, 1e-6) / lms.m_value) ** lms.l_value) - 1.0) / (
            lms.l_value * lms.s_value
        )
    pct = max(0.01, min(99.99, _norm_cdf(z) * 100.0))
    p50 = compute_value_from_lms(lms.l_value, lms.m_value, lms.s_value, 0.0)
    delta = value - p50
    delta_pct = (delta / p50 * 100.0) if p50 > 0 else None
    return round(z, 2), round(pct, 1), round(delta, 1), (round(delta_pct, 1) if delta_pct is not None else None)


def _get_pdf_fonts() -> Tuple[str, str]:
    """Register bundled DejaVuSans Unicode TTF font pair; fallback to OS/Helvetica."""
    global _REGISTERED_FONT_PAIR
    if _REGISTERED_FONT_PAIR is not None:
        return _REGISTERED_FONT_PAIR

    for regular_path, bold_path in _FONT_CANDIDATES:
        if os.path.exists(regular_path) and os.path.exists(bold_path):
            try:
                pdfmetrics.registerFont(TTFont("PreCareSans", regular_path))
                pdfmetrics.registerFont(TTFont("PreCareSans-Bold", bold_path))
                _REGISTERED_FONT_PAIR = ("PreCareSans", "PreCareSans-Bold")
                return _REGISTERED_FONT_PAIR
            except Exception:
                continue

    _REGISTERED_FONT_PAIR = ("Helvetica", "Helvetica-Bold")
    return _REGISTERED_FONT_PAIR


def _safe_text(value: Optional[str], use_unicode: bool) -> str:
    if not value:
        return "—" if use_unicode else "-"
    if use_unicode:
        return value
    return value.encode("ascii", "ignore").decode("ascii") or "-"


def _safe_para_text(value: Optional[str], use_unicode: bool) -> str:
    return xml_escape(_safe_text(value, use_unicode))


def _fmt_num(val: Optional[float], decimals: int = 1) -> str:
    if val is None:
        return "-"
    return f"{val:.{decimals}f}"


def generate_pregnancy_report_pdf(
    db: Session,
    pregnancy_profile_id: UUID,
    report_id: UUID,
    standard: GrowthStandard = "intergrowth_21st",
    version: str = DEFAULT_VERSION,
    report_type: ReportType = "doctor",
) -> Tuple[bytes, TrajectoryResponse]:
    """
    Build an obstetric PDF report (A4) for a pregnancy profile.
    Dispatches between the comprehensive doctor template ('doctor') and
    the simplified patient-friendly template ('patient').
    """
    if report_type == "patient":
        return generate_patient_report_pdf(
            db=db,
            pregnancy_profile_id=pregnancy_profile_id,
            report_id=report_id,
            standard=standard,
            version=version,
        )
    profile, trajectory = get_pregnancy_trajectory(
        db=db,
        pregnancy_profile_id=pregnancy_profile_id,
        metric="efw",
        standard=standard,
        version=version,
    )
    metric_trajectories: Dict[BiometricMetric, TrajectoryResponse] = {"efw": trajectory}
    for sub_metric in ("bpd", "hc", "ac", "fl"):
        _, sub_traj = get_pregnancy_trajectory(
            db=db,
            pregnancy_profile_id=pregnancy_profile_id,
            metric=sub_metric,
            standard=standard,
            version=version,
        )
        metric_trajectories[sub_metric] = sub_traj

    patient: Optional[User] = db.query(User).filter(User.id == profile.patient_id).first()
    doctor: Optional[User] = (
        db.query(User).filter(User.id == profile.primary_doctor_id).first()
        if profile.primary_doctor_id
        else None
    )

    checkups: List[Checkup] = (
        db.query(Checkup)
        .filter(
            Checkup.pregnancy_profile_id == profile.id,
            Checkup.is_deleted.is_(False),
        )
        .order_by(Checkup.gestational_age_days.asc(), Checkup.checkup_date.asc())
        .all()
    )
    checkup_ids = [c.id for c in checkups]
    bios_by_checkup: Dict[UUID, BiometricData] = {}
    if checkup_ids:
        bios = (
            db.query(BiometricData)
            .filter(
                BiometricData.checkup_id.in_(checkup_ids),
                BiometricData.is_deleted.is_(False),
            )
            .all()
        )
        for bio in bios:
            bios_by_checkup[bio.checkup_id] = bio

    latest_analysis: Optional[AnalysisResult] = (
        db.query(AnalysisResult)
        .filter(AnalysisResult.pregnancy_profile_id == profile.id)
        .order_by(AnalysisResult.analyzed_at.desc())
        .first()
    )

    traj_by_checkup: Dict[UUID, TrajectoryPoint] = {
        pt.checkup_id: pt for pt in trajectory.measurements
    }

    font_reg, font_bold = _get_pdf_fonts()
    use_unicode = font_reg != "Helvetica"

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=13 * mm,
        rightMargin=13 * mm,
        topMargin=13 * mm,
        bottomMargin=13 * mm,
        title=f"PreCare Clinical Report - {profile.id}",
    )

    base_styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "PreCareTitle",
        parent=base_styles["Heading1"],
        fontName=font_bold,
        fontSize=14,
        textColor=colors.HexColor("#1E3A34"),
        spaceAfter=3,
    )
    subtitle_style = ParagraphStyle(
        "PreCareSubtitle",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=8.5,
        textColor=colors.HexColor("#475569"),
        spaceAfter=8,
    )
    section_style = ParagraphStyle(
        "PreCareSection",
        parent=base_styles["Heading2"],
        fontName=font_bold,
        fontSize=10.5,
        textColor=colors.HexColor("#275248"),
        spaceBefore=8,
        spaceAfter=5,
    )
    body_style = ParagraphStyle(
        "PreCareBody",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=8.5,
        leading=12.5,
        textColor=colors.HexColor("#1E293B"),
    )
    small_cell_style = ParagraphStyle(
        "PreCareSmallCell",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=7.5,
        leading=10,
        textColor=colors.HexColor("#1E293B"),
    )
    disclaimer_style = ParagraphStyle(
        "PreCareDisclaimer",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#64748B"),
    )

    elements: List[object] = []

    # 1. Header (GMT+7)
    vn_tz = timezone(timedelta(hours=7))
    generated_at_vn = datetime.now(vn_tz)
    elements.append(
        Paragraph(
            _safe_text("BÁO CÁO LÂM SÀNG THEO DÕI TĂNG TRƯỞNG THAI NHI — PRECARE", use_unicode),
            title_style,
        )
    )
    std_label = "INTERGROWTH-21st" if standard == "intergrowth_21st" else "Hadlock"
    elements.append(
        Paragraph(
            _safe_text(
                f"Mã báo cáo: {report_id}  |  Ngày xuất: {generated_at_vn.strftime('%d/%m/%Y %H:%M (GMT+7)')}  |  Chuẩn: {std_label} ({version})",
                use_unicode,
            ),
            subtitle_style,
        )
    )

    # 2. Pregnancy Profile Summary
    today = date.today()
    gt_days = 280 - (profile.edd - today).days
    ga_detail = format_gestational_age(gt_days, today, profile.edd)
    ga_display = ga_detail.formatted

    elements.append(Paragraph(_safe_text("1. THÔNG TIN HỒ SƠ THAI KỲ", use_unicode), section_style))
    profile_rows = [
        [
            _safe_text("Thai phụ:", use_unicode),
            Paragraph(_safe_para_text(patient.full_name if patient else str(profile.patient_id), use_unicode), body_style),
            _safe_text("Mã hồ sơ:", use_unicode),
            Paragraph(str(profile.id), small_cell_style),
        ],
        [
            _safe_text("Ngày dự sinh (EDD):", use_unicode),
            profile.edd.strftime("%d/%m/%Y"),
            _safe_text("Tuổi thai hiện tại:", use_unicode),
            _safe_text(str(ga_display), use_unicode),
        ],
        [
            _safe_text("Bác sĩ phụ trách:", use_unicode),
            Paragraph(_safe_para_text(doctor.full_name if doctor else "Chưa phân công", use_unicode), body_style),
            _safe_text("Trạng thái:", use_unicode),
            profile.status.upper(),
        ],
    ]
    profile_table = Table(profile_rows, colWidths=[35 * mm, 55 * mm, 35 * mm, 59 * mm])
    profile_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), font_reg),
                ("FONTNAME", (0, 0), (0, -1), font_bold),
                ("FONTNAME", (2, 0), (2, -1), font_bold),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    elements.append(profile_table)
    elements.append(Spacer(1, 6))

    # 3. Latest Clinical & L5 Analysis Summary
    elements.append(
        Paragraph(_safe_text("2. ĐÁNH GIÁ LÂM SÀNG & CẢNH BÁO TẦNG L5", use_unicode), section_style)
    )
    if latest_analysis is not None:
        lvl = latest_analysis.warning_level.upper()
        badge_bg = (
            "#FEE2E2"
            if lvl == "RED"
            else "#FEF3C7"
            if lvl == "YELLOW"
            else "#DCFCE7"
        )
        prob_text = _safe_text(
            f"{lvl} (Xác suất bất thường: {float(latest_analysis.anomaly_probability) * 100:.1f}%)",
            use_unicode,
        )
        analysis_rows = [
            [
                _safe_text("Mức cảnh báo cuối:", use_unicode),
                Paragraph(prob_text, ParagraphStyle("LvlCell", parent=body_style, fontName=font_bold)),
            ],
            [
                _safe_text("Truy vết phiên bản:", use_unicode),
                f"Rules: {latest_analysis.rules_version}  |  Model: {latest_analysis.model_version}",
            ],
            [
                _safe_text("Nhận định chuyên môn:", use_unicode),
                Paragraph(_safe_para_text(latest_analysis.explanation_doctor, use_unicode), body_style),
            ],
        ]
        analysis_table = Table(analysis_rows, colWidths=[42 * mm, 142 * mm])
        analysis_table.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, -1), font_reg),
                    ("FONTNAME", (0, 0), (0, -1), font_bold),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                    ("BACKGROUND", (1, 0), (1, 0), colors.HexColor(badge_bg)),
                    ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.append(analysis_table)
    else:
        elements.append(
            Paragraph(
                _safe_text(
                    "Chưa có kết quả phân tích tầng L5 cho hồ sơ này. Vui lòng xem bảng chỉ số sinh trắc bên dưới.",
                    use_unicode,
                ),
                body_style,
            )
        )
    elements.append(Spacer(1, 6))

    # 3. Main EFW Growth Chart (Page 1)
    elements.append(
        Paragraph(
            _safe_text("3. BIỂU ĐỒ QUỸ ĐẠO TĂNG TRƯỞNG CHÍNH (EFW)", use_unicode),
            section_style,
        )
    )
    efw_chart = build_growth_chart_drawing(
        trajectory=metric_trajectories["efw"],
        width=184 * mm,
        height=78 * mm,
        font_reg=font_reg,
        font_bold=font_bold,
        title="Ước tính cân nặng thai nhi — EFW (g)" if use_unicode else "Estimated Fetal Weight - EFW (g)",
        compact=False,
        use_unicode=use_unicode,
    )
    elements.append(efw_chart)
    elements.append(PageBreak())

    # 4. Detailed 4-Metric Charts Grid (Page 2)
    elements.append(
        Paragraph(
            _safe_text("4. BIỂU ĐỒ CHI TIẾT 4 CHỈ SỐ SINH TRẮC VÀNG (BPD, HC, AC, FL)", use_unicode),
            section_style,
        )
    )
    sub_chart_specs = [
        ("bpd", "Đường kính lưỡng đỉnh — BPD (mm)" if use_unicode else "Biparietal Diameter - BPD (mm)"),
        ("hc", "Chu vi vòng đầu — HC (mm)" if use_unicode else "Head Circumference - HC (mm)"),
        ("ac", "Chu vi vòng bụng — AC (mm)" if use_unicode else "Abdominal Circumference - AC (mm)"),
        ("fl", "Chiều dài xương đùi — FL (mm)" if use_unicode else "Femur Length - FL (mm)"),
    ]
    sub_charts = [
        build_growth_chart_drawing(
            trajectory=metric_trajectories[m_key],
            width=90 * mm,
            height=76 * mm,
            font_reg=font_reg,
            font_bold=font_bold,
            title=m_title,
            compact=True,
            use_unicode=use_unicode,
        )
        for m_key, m_title in sub_chart_specs
    ]
    charts_grid = Table(
        [
            [sub_charts[0], sub_charts[1]],
            [sub_charts[2], sub_charts[3]],
        ],
        colWidths=[92 * mm, 92 * mm],
    )
    charts_grid.setStyle(
        TableStyle(
            [
                ("LEFTPADDING", (0, 0), (-1, -1), 1),
                ("RIGHTPADDING", (0, 0), (-1, -1), 1),
                ("TOPPADDING", (0, 0), (-1, -1), 2),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    elements.append(charts_grid)
    elements.append(PageBreak())

    # 5. Biometric Trajectory & Delta Table (Page 3+)
    elements.append(
        Paragraph(
            _safe_text("5. BẢNG THEO DÕI SINH TRẮC & DELTA QUỸ ĐẠO TĂNG TRƯỞNG", use_unicode),
            section_style,
        )
    )
    table_header = [
        _safe_text("Lần", use_unicode),
        _safe_text("Ngày khám", use_unicode),
        _safe_text("Tuổi thai", use_unicode),
        "BPD",
        "HC",
        "AC",
        "FL",
        "EFW (g)",
        "EFW %ile (Z)",
        "Delta vs P50",
        _safe_text("Cờ", use_unicode),
    ]
    bio_rows: List[List[object]] = [table_header]
    row_highlights: List[Tuple[int, str]] = []

    for idx, chk in enumerate(checkups, start=1):
        bio = bios_by_checkup.get(chk.id)
        if not bio:
            continue
        t_pt = traj_by_checkup.get(chk.id)
        efw_val = float(bio.efw) if bio.efw is not None else None

        z_val = t_pt.z_score if t_pt else None
        pct_val = t_pt.percentile if t_pt else None
        delta_p50 = t_pt.delta_from_median if t_pt else None
        delta_p50_pct = t_pt.delta_from_median_pct if t_pt else None

        if pct_val is None and efw_val is not None:
            z_val, pct_val, delta_p50, delta_p50_pct = _compute_fallback_efw_stats(
                efw_val, chk.gestational_age_days, standard
            )

        pct_str = (
            f"P{pct_val:.1f} ({_fmt_num(z_val, 2)})"
            if pct_val is not None
            else "-"
        )
        delta_str = (
            f"{delta_p50:+.0f}g ({delta_p50_pct:+.1f}%)"
            if delta_p50 is not None and delta_p50_pct is not None
            else "-"
        )

        flag_str = "GREEN"
        if t_pt and t_pt.is_trajectory_drop_alert:
            flag_str = "RED (Drop)"
            row_highlights.append((len(bio_rows), "#FEE2E2"))
        elif t_pt and t_pt.warning_level == "red":
            flag_str = "RED"
            row_highlights.append((len(bio_rows), "#FEE2E2"))
        elif t_pt and t_pt.warning_level == "yellow":
            flag_str = "YELLOW"
            row_highlights.append((len(bio_rows), "#FEF3C7"))
        elif pct_val is not None and (pct_val < 3.0 or pct_val > 97.0):
            flag_str = "RED"
            row_highlights.append((len(bio_rows), "#FEE2E2"))
        elif pct_val is not None and (pct_val < 10.0 or pct_val > 90.0):
            flag_str = "YELLOW"
            row_highlights.append((len(bio_rows), "#FEF3C7"))

        bio_rows.append(
            [
                f"#{idx}",
                chk.checkup_date.strftime("%d/%m/%Y"),
                f"{chk.gestational_age_days // 7}w {chk.gestational_age_days % 7}d",
                _fmt_num(float(bio.bpd) if bio.bpd is not None else None),
                _fmt_num(float(bio.hc) if bio.hc is not None else None),
                _fmt_num(float(bio.ac) if bio.ac is not None else None),
                _fmt_num(float(bio.fl) if bio.fl is not None else None),
                _fmt_num(efw_val, 0),
                pct_str,
                delta_str,
                flag_str,
            ]
        )

    if len(bio_rows) == 1:
        bio_rows.append(
            [
                "-",
                "-",
                "-",
                "-",
                "-",
                "-",
                "-",
                "-",
                "-",
                "-",
                _safe_text("Chưa có dữ liệu", use_unicode),
            ]
        )

    bio_table = Table(
        bio_rows,
        colWidths=[
            9 * mm,
            19 * mm,
            15 * mm,
            13 * mm,
            13 * mm,
            13 * mm,
            12 * mm,
            15 * mm,
            24 * mm,
            29 * mm,
            22 * mm,
        ],
        repeatRows=1,
    )
    table_style_cmds = [
        ("FONTNAME", (0, 0), (-1, 0), font_bold),
        ("FONTNAME", (0, 1), (-1, -1), font_reg),
        ("FONTSIZE", (0, 0), (-1, -1), 7.2),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#275248")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
        ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]
    for row_idx, bg_hex in row_highlights:
        table_style_cmds.append(("BACKGROUND", (0, row_idx), (-1, row_idx), colors.HexColor(bg_hex)))

    bio_table.setStyle(TableStyle(table_style_cmds))
    elements.append(bio_table)
    elements.append(Spacer(1, 8))

    # 6. Maternal Vitals & Clinical Notes per Checkup (aligned #idx across all checkups)
    elements.append(
        Paragraph(
            _safe_text("6. BẢNG SINH HIỆU MẸ & GHI CHÚ LÂM SÀNG THEO LẦN KHÁM", use_unicode),
            section_style,
        )
    )
    vitals_header = [
        _safe_text("Lần", use_unicode),
        _safe_text("Ngày khám", use_unicode),
        _safe_text("Tuổi thai", use_unicode),
        _safe_text("Cân nặng (kg)", use_unicode),
        _safe_text("Huyết áp (mmHg)", use_unicode),
        _safe_text("Ghi chú lâm sàng", use_unicode),
    ]
    vitals_rows: List[List[object]] = [vitals_header]
    for idx, chk in enumerate(checkups, start=1):
        wt_str = _fmt_num(float(chk.weight_kg), 1) if chk.weight_kg is not None else "-"
        bp_str = (
            f"{chk.blood_pressure_systolic}/{chk.blood_pressure_diastolic}"
            if chk.blood_pressure_systolic is not None and chk.blood_pressure_diastolic is not None
            else "-"
        )
        notes_str = _safe_para_text(chk.notes, use_unicode) if chk.notes else ("—" if use_unicode else "-")
        vitals_rows.append(
            [
                f"#{idx}",
                chk.checkup_date.strftime("%d/%m/%Y"),
                f"{chk.gestational_age_days // 7}w {chk.gestational_age_days % 7}d",
                wt_str,
                bp_str,
                Paragraph(notes_str, small_cell_style),
            ]
        )

    if len(vitals_rows) == 1:
        vitals_rows.append(
            [
                "-",
                "-",
                "-",
                "-",
                "-",
                _safe_text("Chưa có dữ liệu lần khám", use_unicode),
            ]
        )

    vitals_table = Table(
        vitals_rows,
        colWidths=[10 * mm, 21 * mm, 16 * mm, 22 * mm, 27 * mm, 88 * mm],
        repeatRows=1,
    )
    vitals_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, 0), font_bold),
                ("FONTNAME", (0, 1), (-1, -1), font_reg),
                ("FONTSIZE", (0, 0), (-1, -1), 7.2),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#275248")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
                ("ALIGN", (0, 0), (4, -1), "CENTER"),
                ("ALIGN", (5, 0), (5, 0), "CENTER"),
                ("ALIGN", (5, 1), (5, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    elements.append(vitals_table)
    elements.append(Spacer(1, 10))

    # 7. Mandatory Disclaimer & Signature
    disclaimer_text = (
        latest_analysis.disclaimer_text
        if latest_analysis
        else "Lưu ý y khoa: Báo cáo được tổng hợp tự động nhằm hỗ trợ quyết định lâm sàng, không thay thế thăm khám trực tiếp và chẩn đoán của bác sĩ sản khoa."
    )
    elements.append(Paragraph(_safe_para_text(disclaimer_text, use_unicode), disclaimer_style))
    elements.append(Spacer(1, 12))

    sig_table = Table(
        [
            [
                "",
                Paragraph(
                    _safe_text(
                        f"Ngày {generated_at_vn.day:02d} tháng {generated_at_vn.month:02d} năm {generated_at_vn.year}<br/>"
                        "<b>Bác sĩ chuyên khoa xác nhận</b><br/><br/><br/>"
                        "___________________________",
                        use_unicode,
                    ),
                    ParagraphStyle("SigStyle", parent=body_style, alignment=1),
                ),
            ]
        ],
        colWidths=[110 * mm, 74 * mm],
    )
    elements.append(sig_table)

    doc.build(elements)
    return buffer.getvalue(), trajectory


def _trimester_visit_guidance(ga_days: int) -> str:
    if ga_days < 98:
        return (
            "Tam cá nguyệt 1 (< 14 tuần): Khám thai định kỳ mỗi 4 tuần; "
            "lưu ý mốc siêu âm đo độ mờ da gáy (11w0d – 13w6d) và xét nghiệm sàng lọc sớm."
        )
    if ga_days < 196:
        return (
            "Tam cá nguyệt 2 (14 – 27 tuần): Khám thai định kỳ mỗi 4 tuần; "
            "lưu ý siêu âm hình thái học (20w – 24w) và nghiệm pháp dung nạp đường huyết (24w – 28w)."
        )
    return (
        "Tam cá nguyệt 3 (từ 28 tuần): Khám thai định kỳ mỗi 2 tuần (và hàng tuần từ tuần 36); "
        "theo dõi cử động thai mỗi ngày."
    )


def _friendly_point_note(t_pt: Optional[TrajectoryPoint], use_unicode: bool) -> str:
    if t_pt is None:
        return _safe_text("Khám thai định kỳ", use_unicode)
    if t_pt.is_trajectory_drop_alert or t_pt.classification in ("below_p3", "above_p97"):
        return _safe_text("Cần bác sĩ kiểm tra sớm", use_unicode)
    if t_pt.classification in ("p3_to_p10", "above_p90"):
        return _safe_text("Cần theo dõi thêm", use_unicode)
    return _safe_text("Phát triển bình thường", use_unicode)


def generate_patient_report_pdf(
    db: Session,
    pregnancy_profile_id: UUID,
    report_id: UUID,
    standard: GrowthStandard = "intergrowth_21st",
    version: str = DEFAULT_VERSION,
) -> Tuple[bytes, TrajectoryResponse]:
    """
    Build a simplified, warm, patient-friendly PDF report (A4) with EFW growth chart,
    plain-language status summary, and visit/warning guidance.
    """
    profile, trajectory = get_pregnancy_trajectory(
        db=db,
        pregnancy_profile_id=pregnancy_profile_id,
        metric="efw",
        standard=standard,
        version=version,
    )

    patient: Optional[User] = db.query(User).filter(User.id == profile.patient_id).first()
    doctor: Optional[User] = (
        db.query(User).filter(User.id == profile.primary_doctor_id).first()
        if profile.primary_doctor_id
        else None
    )

    checkups: List[Checkup] = (
        db.query(Checkup)
        .filter(
            Checkup.pregnancy_profile_id == profile.id,
            Checkup.is_deleted.is_(False),
        )
        .order_by(Checkup.gestational_age_days.asc(), Checkup.checkup_date.asc())
        .all()
    )
    checkup_ids = [c.id for c in checkups]
    bios_by_checkup: Dict[UUID, BiometricData] = {}
    if checkup_ids:
        bios = (
            db.query(BiometricData)
            .filter(
                BiometricData.checkup_id.in_(checkup_ids),
                BiometricData.is_deleted.is_(False),
            )
            .all()
        )
        for bio in bios:
            bios_by_checkup[bio.checkup_id] = bio

    latest_analysis: Optional[AnalysisResult] = (
        db.query(AnalysisResult)
        .filter(AnalysisResult.pregnancy_profile_id == profile.id)
        .order_by(AnalysisResult.analyzed_at.desc())
        .first()
    )

    traj_by_checkup: Dict[UUID, TrajectoryPoint] = {
        pt.checkup_id: pt for pt in trajectory.measurements
    }

    font_reg, font_bold = _get_pdf_fonts()
    use_unicode = font_reg != "Helvetica"

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=13 * mm,
        rightMargin=13 * mm,
        topMargin=13 * mm,
        bottomMargin=13 * mm,
        title=f"PreCare Mother Report - {profile.id}",
    )

    base_styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "PatientTitle",
        parent=base_styles["Heading1"],
        fontName=font_bold,
        fontSize=14,
        textColor=colors.HexColor("#1E6B5C"),
        spaceAfter=3,
    )
    subtitle_style = ParagraphStyle(
        "PatientSubtitle",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=8.5,
        textColor=colors.HexColor("#475569"),
        spaceAfter=8,
    )
    section_style = ParagraphStyle(
        "PatientSection",
        parent=base_styles["Heading2"],
        fontName=font_bold,
        fontSize=10.5,
        textColor=colors.HexColor("#1E6B5C"),
        spaceBefore=8,
        spaceAfter=5,
    )
    body_style = ParagraphStyle(
        "PatientBody",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=8.8,
        leading=13,
        textColor=colors.HexColor("#1E293B"),
    )
    small_cell_style = ParagraphStyle(
        "PatientSmallCell",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#1E293B"),
    )
    disclaimer_style = ParagraphStyle(
        "PatientDisclaimer",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#64748B"),
    )

    elements: List[object] = []

    # Header
    vn_tz = timezone(timedelta(hours=7))
    generated_at_vn = datetime.now(vn_tz)
    elements.append(
        Paragraph(
            _safe_text("SỔ THEO DÕI TĂNG TRƯỞNG THAI NHI — PRECARE", use_unicode),
            title_style,
        )
    )
    elements.append(
        Paragraph(
            _safe_text(
                f"Ngày xuất sổ: {generated_at_vn.strftime('%d/%m/%Y %H:%M (GMT+7)')}  |  Dành riêng cho Thai phụ",
                use_unicode,
            ),
            subtitle_style,
        )
    )

    # 1. Mother & Baby Profile
    today = date.today()
    gt_days = 280 - (profile.edd - today).days
    ga_detail = format_gestational_age(gt_days, today, profile.edd)
    ga_display = ga_detail.formatted

    elements.append(Paragraph(_safe_text("1. THÔNG TIN MẸ VÀ BÉ", use_unicode), section_style))
    profile_rows = [
        [
            _safe_text("Tên mẹ:", use_unicode),
            Paragraph(_safe_para_text(patient.full_name if patient else str(profile.patient_id), use_unicode), body_style),
            _safe_text("Ngày dự sinh (EDD):", use_unicode),
            profile.edd.strftime("%d/%m/%Y"),
        ],
        [
            _safe_text("Tuổi thai hiện tại:", use_unicode),
            _safe_text(str(ga_display), use_unicode),
            _safe_text("Bác sĩ đồng hành:", use_unicode),
            Paragraph(_safe_para_text(doctor.full_name if doctor else "Đang cập nhật", use_unicode), body_style),
        ],
    ]
    profile_table = Table(profile_rows, colWidths=[34 * mm, 58 * mm, 36 * mm, 56 * mm])
    profile_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), font_reg),
                ("FONTNAME", (0, 0), (0, -1), font_bold),
                ("FONTNAME", (2, 0), (2, -1), font_bold),
                ("FONTSIZE", (0, 0), (-1, -1), 8.8),
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F0FDF4")),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#A7F3D0")),
                ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#D1FAE5")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(profile_table)
    elements.append(Spacer(1, 6))

    # 2. Friendly Baby Development Status (no Z-score / model version / probability)
    elements.append(Paragraph(_safe_text("2. TÌNH TRẠNG PHÁT TRIỂN CỦA BÉ", use_unicode), section_style))
    if latest_analysis is not None:
        lvl = latest_analysis.warning_level.lower()
        if lvl == "red":
            badge_bg = "#FEE2E2"
            status_label = "Cần thăm khám sớm — Mẹ nên liên hệ bác sĩ để được kiểm tra kỹ hơn"
        elif lvl == "yellow":
            badge_bg = "#FEF3C7"
            status_label = "Cần theo dõi thêm — Mẹ hãy lưu ý đi khám đúng hẹn"
        else:
            badge_bg = "#DCFCE7"
            status_label = "Bình thường — Bé đang phát triển ổn định"

        status_rows = [
            [
                _safe_text("Đánh giá chung:", use_unicode),
                Paragraph(
                    _safe_para_text(status_label, use_unicode),
                    ParagraphStyle("PatLvl", parent=body_style, fontName=font_bold),
                ),
            ],
            [
                _safe_text("Giải thích dễ hiểu:", use_unicode),
                Paragraph(_safe_para_text(latest_analysis.explanation_patient, use_unicode), body_style),
            ],
        ]
        status_table = Table(status_rows, colWidths=[38 * mm, 146 * mm])
        status_table.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, -1), font_reg),
                    ("FONTNAME", (0, 0), (0, -1), font_bold),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.8),
                    ("BACKGROUND", (1, 0), (1, 0), colors.HexColor(badge_bg)),
                    ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        elements.append(status_table)
    else:
        elements.append(
            Paragraph(
                _safe_text(
                    "Chưa có đánh giá tự động cho lần khám gần nhất. Mẹ vui lòng xem biểu đồ cân nặng ước tính và lời dặn của bác sĩ bên dưới.",
                    use_unicode,
                ),
                body_style,
            )
        )
    elements.append(Spacer(1, 6))

    # 3. Single EFW Growth Chart
    elements.append(Paragraph(_safe_text("3. BIỂU ĐỒ CÂN NẶNG ƯỚC TÍNH CỦA BÉ (EFW)", use_unicode), section_style))
    efw_chart = build_growth_chart_drawing(
        trajectory=trajectory,
        width=184 * mm,
        height=72 * mm,
        font_reg=font_reg,
        font_bold=font_bold,
        title="Cân nặng ước tính của bé — EFW (gram)" if use_unicode else "Estimated Fetal Weight - EFW (gram)",
        compact=False,
        use_unicode=use_unicode,
    )
    elements.append(efw_chart)
    elements.append(Spacer(1, 6))

    # 4. Simplified Checkup Summary Table
    elements.append(Paragraph(_safe_text("4. TÓM TẮT CÁC LẦN KHÁM", use_unicode), section_style))
    visit_header = [
        _safe_text("Lần", use_unicode),
        _safe_text("Ngày khám", use_unicode),
        _safe_text("Tuổi thai", use_unicode),
        _safe_text("Cân nặng bé (g)", use_unicode),
        _safe_text("Nhận xét ngắn", use_unicode),
    ]
    visit_rows: List[List[object]] = [visit_header]
    for idx, chk in enumerate(checkups, start=1):
        bio = bios_by_checkup.get(chk.id)
        t_pt = traj_by_checkup.get(chk.id)
        efw_str = _fmt_num(float(bio.efw), 0) if (bio and bio.efw is not None) else "-"
        visit_rows.append(
            [
                f"#{idx}",
                chk.checkup_date.strftime("%d/%m/%Y"),
                f"{chk.gestational_age_days // 7}w {chk.gestational_age_days % 7}d",
                efw_str,
                _friendly_point_note(t_pt, use_unicode),
            ]
        )

    if len(visit_rows) == 1:
        visit_rows.append(
            [
                "-",
                "-",
                "-",
                "-",
                _safe_text("Chưa có dữ liệu lần khám", use_unicode),
            ]
        )

    visit_table = Table(
        visit_rows,
        colWidths=[14 * mm, 28 * mm, 24 * mm, 38 * mm, 80 * mm],
        repeatRows=1,
    )
    visit_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, 0), font_bold),
                ("FONTNAME", (0, 1), (-1, -1), font_reg),
                ("FONTSIZE", (0, 0), (-1, -1), 8.0),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E6B5C")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
                ("ALIGN", (0, 0), (3, -1), "CENTER"),
                ("ALIGN", (4, 0), (4, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    elements.append(visit_table)
    elements.append(Spacer(1, 8))

    # 5. Visit Advice & Warning Signs
    elements.append(
        Paragraph(_safe_text("5. LỜI DẶN THĂM KHÁM & DẤU HIỆU CẦN LƯU Ý", use_unicode), section_style)
    )
    latest_note_chk = next((c for c in reversed(checkups) if c.notes and c.notes.strip()), None)
    if latest_note_chk is not None:
        doctor_advice_text = (
            f"({latest_note_chk.checkup_date.strftime('%d/%m/%Y')}) {latest_note_chk.notes.strip()}"
        )
    else:
        doctor_advice_text = (
            "Tiếp tục duy trì chế độ dinh dưỡng đầy đủ, nghỉ ngơi hợp lý và uống bổ sung vi chất theo hướng dẫn của bác sĩ."
        )

    latest_ga = checkups[-1].gestational_age_days if checkups else max(0, gt_days)
    trimester_guidance = _trimester_visit_guidance(latest_ga)
    emergency_signs = (
        "Mẹ cần đến cơ sở y tế ngay nếu có một trong các dấu hiệu: "
        "ra huyết hoặc ra nước âm đạo; đau bụng từng cơn; thai máy yếu hoặc ít hơn bình thường; "
        "đau đầu dữ dội, hoa mắt, phù tay mặt đột ngột; sốt cao."
    )

    advice_rows = [
        [
            _safe_text("Lời dặn của bác sĩ:", use_unicode),
            Paragraph(_safe_para_text(doctor_advice_text, use_unicode), small_cell_style),
        ],
        [
            _safe_text("Gợi ý lịch khám:", use_unicode),
            Paragraph(_safe_para_text(trimester_guidance, use_unicode), small_cell_style),
        ],
        [
            _safe_text("Dấu hiệu đi khám ngay:", use_unicode),
            Paragraph(_safe_para_text(emergency_signs, use_unicode), small_cell_style),
        ],
    ]
    advice_table = Table(advice_rows, colWidths=[42 * mm, 142 * mm])
    advice_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), font_reg),
                ("FONTNAME", (0, 0), (0, -1), font_bold),
                ("FONTSIZE", (0, 0), (-1, -1), 8.2),
                ("BACKGROUND", (0, 0), (-1, 1), colors.HexColor("#F8FAFC")),
                ("BACKGROUND", (0, 2), (-1, 2), colors.HexColor("#FEF2F2")),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(advice_table)
    elements.append(Spacer(1, 10))

    # 6. Mandatory Disclaimer
    disclaimer_text = (
        latest_analysis.disclaimer_text
        if latest_analysis
        else "Lưu ý y khoa: Sổ theo dõi được tổng hợp nhằm hỗ trợ mẹ bầu theo dõi thai kỳ, không thay thế thăm khám trực tiếp và tư vấn của bác sĩ sản khoa."
    )
    elements.append(Paragraph(_safe_para_text(disclaimer_text, use_unicode), disclaimer_style))

    doc.build(elements)
    return buffer.getvalue(), trajectory
