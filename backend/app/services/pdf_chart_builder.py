"""Vector growth chart builder for PreCare clinical PDF reports."""

import math
from typing import Dict, List, Optional, Tuple

from reportlab.graphics.shapes import Circle, Drawing, Line, PolyLine, Polygon, Rect, String
from reportlab.lib import colors
from reportlab.lib.units import mm

from app.schemas.trajectory import TrajectoryPoint, TrajectoryResponse


_CURVE_SPECS: List[Tuple[str, str, str, float, Optional[List[float]]]] = [
    ("p3", "P3", "#94A3B8", 0.7, [2.0, 2.0]),
    ("p10", "P10", "#64748B", 0.85, [4.0, 2.0]),
    ("p50", "P50", "#0F766E", 1.25, None),
    ("p90", "P90", "#64748B", 0.85, [4.0, 2.0]),
    ("p97", "P97", "#94A3B8", 0.7, [2.0, 2.0]),
]


def _safe_chart_text(text: str, use_unicode: bool) -> str:
    if use_unicode:
        return text
    return text.encode("ascii", "ignore").decode("ascii") or "-"


def _point_severity_color(point: TrajectoryPoint) -> colors.Color:
    """Derive marker color strictly from per-metric classification and drop alert."""
    if point.is_trajectory_drop_alert or point.classification in ("below_p3", "above_p97"):
        return colors.HexColor("#DC2626")
    if point.classification in ("p3_to_p10", "above_p90"):
        return colors.HexColor("#D97706")
    return colors.HexColor("#16A34A")


def _resolve_label_positions(
    targets: List[Tuple[str, float]],
    min_y: float,
    max_y: float,
    min_gap: float = 8.0,
) -> Dict[str, float]:
    """Adjust label Y positions so adjacent percentile labels never overlap."""
    if not targets:
        return {}

    ordered = sorted(targets, key=lambda item: item[1])
    ys = [max(min_y, min(max_y, y)) for _, y in ordered]

    # Forward pass: enforce minimum upward separation
    for i in range(1, len(ys)):
        if ys[i] < ys[i - 1] + min_gap:
            ys[i] = ys[i - 1] + min_gap

    # Backward pass: clamp top and push down if needed
    if ys[-1] > max_y:
        ys[-1] = max_y
        for i in range(len(ys) - 2, -1, -1):
            if ys[i] > ys[i + 1] - min_gap:
                ys[i] = ys[i + 1] - min_gap

    # Final clamp if span < (n - 1) * min_gap
    for i in range(len(ys)):
        ys[i] = max(min_y, min(max_y, ys[i]))

    return {label: ys[i] for i, (label, _) in enumerate(ordered)}


def _nice_tick_step(value_range: float, target_ticks: int = 5) -> float:
    if value_range <= 0:
        return 10.0
    raw_step = value_range / max(1, target_ticks)
    magnitude = 10.0 ** math.floor(math.log10(raw_step))
    residual = raw_step / magnitude
    for nice in (1.0, 2.0, 2.5, 5.0, 10.0):
        if residual <= nice:
            return nice * magnitude
    return 10.0 * magnitude


def build_growth_chart_drawing(
    trajectory: TrajectoryResponse,
    width: float,
    height: float,
    font_reg: str,
    font_bold: str,
    title: str,
    compact: bool = False,
    use_unicode: bool = True,
) -> Drawing:
    """Build a ReportLab vector Drawing with LMS P3-P97 curves, direct labels, and measurement points."""
    drawing = Drawing(width, height)

    left_margin = (10.0 if compact else 12.5) * mm
    right_margin = 12.0 * mm
    bottom_margin = (7.0 if compact else 8.5) * mm
    top_margin = (9.5 if compact else 11.5) * mm

    plot_x = left_margin
    plot_y = bottom_margin
    plot_w = max(20.0, width - left_margin - right_margin)
    plot_h = max(20.0, height - bottom_margin - top_margin)

    # Outer subtle card border
    drawing.add(
        Rect(
            0,
            0,
            width,
            height,
            fillColor=colors.white,
            strokeColor=colors.HexColor("#E2E8F0"),
            strokeWidth=0.5,
            rx=2,
            ry=2,
        )
    )

    # Chart title
    title_size = 8.2 if compact else 9.5
    drawing.add(
        String(
            plot_x,
            height - (5.5 if compact else 6.2) * mm,
            _safe_chart_text(title, use_unicode),
            fontName=font_bold,
            fontSize=title_size,
            fillColor=colors.HexColor("#1E3A34"),
        )
    )

    # Legend in top-right header
    legend_size = 5.8 if compact else 6.8
    legend_text = _safe_chart_text(
        "Vùng xanh: P10-P90  |  P50: Trung vị" if use_unicode else "Band: P10-P90 | P50: Median",
        use_unicode,
    )
    drawing.add(
        String(
            plot_x + plot_w,
            height - (5.5 if compact else 6.2) * mm,
            legend_text,
            fontName=font_reg,
            fontSize=legend_size,
            fillColor=colors.HexColor("#64748B"),
            textAnchor="end",
        )
    )

    curve = sorted(trajectory.lms_curve, key=lambda pt: pt.ga_days)
    measurements = sorted(trajectory.measurements, key=lambda pt: pt.ga_days)

    if not curve:
        drawing.add(
            Rect(
                plot_x,
                plot_y,
                plot_w,
                plot_h,
                fillColor=colors.HexColor("#F8FAFC"),
                strokeColor=colors.HexColor("#CBD5E1"),
                strokeWidth=0.6,
            )
        )
        msg = _safe_chart_text(
            "Chưa có đường chuẩn tham chiếu" if use_unicode else "No reference curve",
            use_unicode,
        )
        drawing.add(
            String(
                plot_x + plot_w / 2.0,
                plot_y + plot_h / 2.0,
                msg,
                fontName=font_reg,
                fontSize=7.5,
                fillColor=colors.HexColor("#64748B"),
                textAnchor="middle",
            )
        )
        return drawing

    all_ga = [pt.ga_days for pt in curve] + [pt.ga_days for pt in measurements]
    x_min = float(min(all_ga))
    x_max = float(max(all_ga))
    if x_max <= x_min:
        x_max = x_min + 7.0

    all_y = [pt.p3 for pt in curve] + [pt.p97 for pt in curve] + [pt.value for pt in measurements]
    raw_y_min = min(all_y)
    raw_y_max = max(all_y)
    y_span = max(1.0, raw_y_max - raw_y_min)
    y_min = max(0.0, raw_y_min - y_span * 0.06)
    y_max = raw_y_max + y_span * 0.08

    tick_step = _nice_tick_step(y_max - y_min, target_ticks=4 if compact else 5)
    y_tick_start = math.floor(y_min / tick_step) * tick_step
    y_max = max(y_max, math.ceil(y_max / tick_step) * tick_step)
    y_min = max(0.0, y_tick_start)
    if y_max <= y_min:
        y_max = y_min + tick_step

    def to_px_x(ga_days: float) -> float:
        return plot_x + ((ga_days - x_min) / (x_max - x_min)) * plot_w

    def to_px_y(val: float) -> float:
        return plot_y + ((val - y_min) / (y_max - y_min)) * plot_h

    # Plot background
    drawing.add(
        Rect(
            plot_x,
            plot_y,
            plot_w,
            plot_h,
            fillColor=colors.HexColor("#FCFCFD"),
            strokeColor=colors.HexColor("#CBD5E1"),
            strokeWidth=0.6,
        )
    )

    # Shaded normal band between P10 and P90
    if len(curve) >= 2:
        band_coords: List[float] = []
        for pt in curve:
            band_coords.extend([to_px_x(pt.ga_days), to_px_y(pt.p10)])
        for pt in reversed(curve):
            band_coords.extend([to_px_x(pt.ga_days), to_px_y(pt.p90)])
        drawing.add(
            Polygon(
                band_coords,
                fillColor=colors.HexColor("#E6F4EF"),
                strokeColor=None,
                strokeWidth=0,
            )
        )

    # Horizontal gridlines & Y-axis tick labels
    axis_font_size = 5.8 if compact else 6.8
    curr_y = y_min
    while curr_y <= y_max + 1e-6:
        py = to_px_y(curr_y)
        drawing.add(
            Line(
                plot_x,
                py,
                plot_x + plot_w,
                py,
                strokeColor=colors.HexColor("#E2E8F0"),
                strokeWidth=0.4,
            )
        )
        label_str = f"{curr_y:.0f}" if tick_step >= 1.0 else f"{curr_y:.1f}"
        drawing.add(
            String(
                plot_x - 2.5,
                py - 2.0,
                label_str,
                fontName=font_reg,
                fontSize=axis_font_size,
                fillColor=colors.HexColor("#64748B"),
                textAnchor="end",
            )
        )
        curr_y += tick_step

    # Vertical gridlines & X-axis week ticks
    min_week = int(math.ceil(x_min / 7.0))
    max_week = int(math.floor(x_max / 7.0))
    week_step = 4 if (max_week - min_week) > 12 else 2
    first_tick_week = ((min_week + week_step - 1) // week_step) * week_step
    for wk in range(first_tick_week, max_week + 1, week_step):
        px = to_px_x(wk * 7.0)
        drawing.add(
            Line(
                px,
                plot_y,
                px,
                plot_y + plot_h,
                strokeColor=colors.HexColor("#E2E8F0"),
                strokeWidth=0.4,
            )
        )
        drawing.add(
            String(
                px,
                plot_y - (3.8 if compact else 4.5) * mm,
                f"{wk}w",
                fontName=font_reg,
                fontSize=axis_font_size,
                fillColor=colors.HexColor("#64748B"),
                textAnchor="middle",
            )
        )

    # Draw 5 percentile curves & collect curve-end label targets
    label_targets: List[Tuple[str, float]] = []
    label_colors: Dict[str, colors.Color] = {}
    end_x = to_px_x(curve[-1].ga_days)

    for attr, label, hex_color, stroke_w, dash in _CURVE_SPECS:
        stroke_col = colors.HexColor(hex_color)
        coords: List[float] = []
        for pt in curve:
            coords.extend([to_px_x(pt.ga_days), to_px_y(getattr(pt, attr))])
        line_kwargs = {
            "strokeColor": stroke_col,
            "strokeWidth": stroke_w,
        }
        if dash is not None:
            line_kwargs["strokeDashArray"] = dash
        drawing.add(PolyLine(coords, **line_kwargs))

        end_y = to_px_y(getattr(curve[-1], attr))
        label_targets.append((label, end_y))
        label_colors[label] = stroke_col

    # Direct curve-end labels (P97, P90, P50, P10, P3) with collision avoidance
    resolved_labels = _resolve_label_positions(
        label_targets,
        min_y=plot_y + 2.0,
        max_y=plot_y + plot_h - 3.0,
        min_gap=6.8 if compact else 7.8,
    )
    pct_font_size = 5.8 if compact else 6.8
    raw_y_by_label = dict(label_targets)
    for label, adj_y in resolved_labels.items():
        raw_y = raw_y_by_label[label]
        col = label_colors[label]
        if abs(adj_y - raw_y) > 1.5:
            drawing.add(
                Line(
                    end_x + 0.5,
                    raw_y,
                    end_x + 3.0,
                    adj_y,
                    strokeColor=col,
                    strokeWidth=0.45,
                )
            )
        drawing.add(
            String(
                end_x + 3.5,
                adj_y - 2.0,
                label,
                fontName=font_bold,
                fontSize=pct_font_size,
                fillColor=col,
            )
        )

    # Actual fetal measurements trajectory
    if measurements:
        if len(measurements) >= 2:
            meas_coords: List[float] = []
            for pt in measurements:
                meas_coords.extend([to_px_x(pt.ga_days), to_px_y(pt.value)])
            drawing.add(
                PolyLine(
                    meas_coords,
                    strokeColor=colors.HexColor("#1E293B"),
                    strokeWidth=1.4,
                )
            )
        radius = 2.6 if compact else 3.3
        for pt in measurements:
            drawing.add(
                Circle(
                    to_px_x(pt.ga_days),
                    to_px_y(pt.value),
                    radius,
                    fillColor=_point_severity_color(pt),
                    strokeColor=colors.white,
                    strokeWidth=0.7,
                )
            )
    else:
        empty_msg = _safe_chart_text(
            "Chưa có dữ liệu đo thực tế" if use_unicode else "No measurement data",
            use_unicode,
        )
        drawing.add(
            String(
                plot_x + plot_w / 2.0,
                plot_y + plot_h * 0.52,
                empty_msg,
                fontName=font_reg,
                fontSize=6.8 if compact else 7.8,
                fillColor=colors.HexColor("#64748B"),
                textAnchor="middle",
            )
        )

    return drawing
