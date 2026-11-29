from datetime import date, datetime, timezone
import io
import os
from typing import Dict, List, Optional, Tuple
from uuid import UUID

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.models.analysis_result import AnalysisResult
from app.models.biometric_data import BiometricData
from app.models.checkup import Checkup
from app.models.pregnancy_profile import PregnancyProfile
from app.models.user import User
from app.schemas.growth_reference import GrowthStandard
from app.schemas.trajectory import TrajectoryPoint, TrajectoryResponse
from app.services.growth_reference_seeder import DEFAULT_VERSION
from app.services.pregnancy_calculator import format_gestational_age
from app.services.trajectory_service import get_pregnancy_trajectory


_FONT_CANDIDATES: List[Tuple[str, str]] = [
    ("C:\\Windows\\Fonts\\arial.ttf", "C:\\Windows\\Fonts\\arialbd.ttf"),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
]

_REGISTERED_FONT_PAIR: Optional[Tuple[str, str]] = None


def _get_pdf_fonts() -> Tuple[str, str]:
    """Register a Unicode TTF font pair when available; fallback to Helvetica."""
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
) -> Tuple[bytes, TrajectoryResponse]:
    """
    Build a clinical obstetric PDF report (A4) for a pregnancy profile,
    including patient summary, latest L5 analysis, and longitudinal biometric delta table.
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
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"PreCare Clinical Report - {profile.id}",
    )

    base_styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "PreCareTitle",
        parent=base_styles["Heading1"],
        fontName=font_bold,
        fontSize=15,
        textColor=colors.HexColor("#1E3A34"),
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "PreCareSubtitle",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=9,
        textColor=colors.HexColor("#475569"),
        spaceAfter=8,
    )
    section_style = ParagraphStyle(
        "PreCareSection",
        parent=base_styles["Heading2"],
        fontName=font_bold,
        fontSize=11,
        textColor=colors.HexColor("#275248"),
        spaceBefore=8,
        spaceAfter=5,
    )
    body_style = ParagraphStyle(
        "PreCareBody",
        parent=base_styles["Normal"],
        fontName=font_reg,
        fontSize=9,
        leading=13,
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

    # 1. Header
    generated_at = datetime.now(timezone.utc)
    elements.append(
        Paragraph(
            _safe_text("BÁO CÁO LÂM SÀNG THEO DÕI TĂNG TRƯỞNG THAI NHI - PRECARE", use_unicode),
            title_style,
        )
    )
    std_label = "INTERGROWTH-21st" if standard == "intergrowth_21st" else "Hadlock"
    elements.append(
        Paragraph(
            _safe_text(
                f"Mã báo cáo: {report_id}  |  Ngày xuất: {generated_at.strftime('%Y-%m-%d %H:%M UTC')}  |  Chuẩn: {std_label} ({version})",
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
            _safe_text(patient.full_name if patient else str(profile.patient_id), use_unicode),
            _safe_text("Mã hồ sơ:", use_unicode),
            str(profile.id),
        ],
        [
            _safe_text("Ngày dự sinh (EDD):", use_unicode),
            profile.edd.isoformat(),
            _safe_text("Tuổi thai hiện tại:", use_unicode),
            _safe_text(str(ga_display), use_unicode),
        ],
        [
            _safe_text("Bác sĩ phụ trách:", use_unicode),
            _safe_text(doctor.full_name if doctor else "Chưa phân công", use_unicode),
            _safe_text("Trạng thái:", use_unicode),
            profile.status.upper(),
        ],
    ]
    profile_table = Table(profile_rows, colWidths=[36 * mm, 55 * mm, 36 * mm, 55 * mm])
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
        analysis_rows = [
            [
                _safe_text("Mức cảnh báo cuối:", use_unicode),
                f"{lvl} (Xác suất bất thường: {float(latest_analysis.anomaly_probability) * 100:.1f}%)",
            ],
            [
                _safe_text("Truy vết phiên bản:", use_unicode),
                f"Rules: {latest_analysis.rules_version}  |  Model: {latest_analysis.model_version}",
            ],
            [
                _safe_text("Nhận định chuyên môn:", use_unicode),
                Paragraph(_safe_text(latest_analysis.explanation_doctor, use_unicode), body_style),
            ],
        ]
        analysis_table = Table(analysis_rows, colWidths=[42 * mm, 140 * mm])
        analysis_table.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, -1), font_reg),
                    ("FONTNAME", (0, 0), (0, -1), font_bold),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                    ("BACKGROUND", (1, 0), (1, 0), colors.HexColor(badge_bg)),
                    ("FONTNAME", (1, 0), (1, 0), font_bold),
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

    # 4. Biometric Trajectory & Delta Table
    elements.append(
        Paragraph(
            _safe_text("3. BẢNG THEO DÕI SINH TRẮC & DELTA QUỸ ĐẠO TĂNG TRƯỞNG", use_unicode),
            section_style,
        )
    )
    table_header = [
        _safe_text("Lần", use_unicode),
        _safe_text("Ngày khám", use_unicode),
        _safe_text("Tuổi thai", use_unicode),
        "BPD (mm)",
        "HC (mm)",
        "AC (mm)",
        "FL (mm)",
        "EFW (g)",
        "EFW %ile (Z)",
        _safe_text("Cờ cảnh báo", use_unicode),
    ]
    bio_rows: List[List[object]] = [table_header]
    row_highlights: List[Tuple[int, str]] = []

    for idx, chk in enumerate(checkups, start=1):
        bio = bios_by_checkup.get(chk.id)
        if not bio:
            continue
        t_pt = traj_by_checkup.get(chk.id)
        pct_str = (
            f"P{t_pt.percentile:.1f} ({_fmt_num(t_pt.z_score, 2)})"
            if t_pt and t_pt.percentile is not None
            else "-"
        )
        flag_str = "GREEN"
        if t_pt:
            if t_pt.is_trajectory_drop_alert:
                flag_str = "RED (Drop >20%ile)"
                row_highlights.append((len(bio_rows), "#FEE2E2"))
            elif t_pt.warning_level == "red":
                flag_str = "RED"
                row_highlights.append((len(bio_rows), "#FEE2E2"))
            elif t_pt.warning_level == "yellow":
                flag_str = "YELLOW"
                row_highlights.append((len(bio_rows), "#FEF3C7"))

        bio_rows.append(
            [
                f"#{idx}",
                chk.checkup_date.isoformat(),
                f"{chk.gestational_age_days // 7}w {chk.gestational_age_days % 7}d",
                _fmt_num(float(bio.bpd) if bio.bpd is not None else None),
                _fmt_num(float(bio.hc) if bio.hc is not None else None),
                _fmt_num(float(bio.ac) if bio.ac is not None else None),
                _fmt_num(float(bio.fl) if bio.fl is not None else None),
                _fmt_num(float(bio.efw) if bio.efw is not None else None, 0),
                pct_str,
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
                _safe_text("Chưa có dữ liệu sinh trắc", use_unicode),
            ]
        )

    bio_table = Table(
        bio_rows,
        colWidths=[10 * mm, 21 * mm, 17 * mm, 16 * mm, 16 * mm, 16 * mm, 15 * mm, 17 * mm, 26 * mm, 28 * mm],
        repeatRows=1,
    )
    table_style_cmds = [
        ("FONTNAME", (0, 0), (-1, 0), font_bold),
        ("FONTNAME", (0, 1), (-1, -1), font_reg),
        ("FONTSIZE", (0, 0), (-1, -1), 7.5),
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
    elements.append(Spacer(1, 10))

    # 5. Mandatory Disclaimer & Signature
    disclaimer_text = (
        latest_analysis.disclaimer_text
        if latest_analysis
        else "Lưu ý y khoa: Báo cáo được tổng hợp tự động nhằm hỗ trợ quyết định lâm sàng, không thay thế thăm khám trực tiếp và chẩn đoán của bác sĩ sản khoa."
    )
    elements.append(Paragraph(_safe_text(disclaimer_text, use_unicode), disclaimer_style))
    elements.append(Spacer(1, 10))
    elements.append(
        Paragraph(
            _safe_text(
                f"Bác sĩ xác nhận: ___________________________    Ngày ký: ____/____/______",
                use_unicode,
            ),
            body_style,
        )
    )

    doc.build(elements)
    return buffer.getvalue(), trajectory
