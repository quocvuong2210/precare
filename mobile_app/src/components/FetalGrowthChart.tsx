import React, { useEffect, useId, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { useAppSettings } from '../context/AppSettingsContext';
import type { ClinicalRuleResult, GrowthReferencePoint, GrowthUnit } from '../services/api';
import {
  formatGrowthAge,
  formatGrowthDifference,
  formatGrowthValue,
  getClinicalResult,
  getGrowthLineValue,
  getGrowthPercentiles,
  getGrowthPosition,
  getGrowthViewport,
  getGrowthWarningLevel,
  GROWTH_PERCENTILE_KEYS,
  GROWTH_PERCENTILE_LABELS,
  GROWTH_PERCENTILE_NOTES,
  GROWTH_PERCENTILE_SHORT_LABELS,
  MAX_GROWTH_ZOOM,
  MIN_GROWTH_VIEW_DAYS,
  pickPercentileAtVerticalPosition,
  splitGrowthReferences,
  type GrowthMeasurement,
  type GrowthPercentileKey,
} from '../utils/fetalGrowth';

type Props = {
  unit: GrowthUnit;
  measurements: GrowthMeasurement[];
  references?: ReadonlyMap<number, GrowthReferencePoint>;
  throughGaDays: number;
  clinicalResults: readonly ClinicalRuleResult[];
  dropCheckups: ReadonlySet<string>;
  selectedId: string;
  onSelect: (id: string) => void;
};

const PLOT_TOP = 28;
const PLOT_HEIGHT = 184;
const AXIS_LEFT = 49;
const AXIS_RIGHT = 22;
const POINT_TARGET = 44;
const PERCENTILE_LINES = {
  p5: { light: '#9A4F0B', dark: '#F8BC6C', dash: '3 4' },
  p50: { light: '#2653AA', dark: '#9FB8FF', dash: undefined },
  p95: { light: '#743B99', dark: '#D5AAFF', dash: '8 4' },
};

const EMPTY_REFERENCES: ReadonlyMap<number, GrowthReferencePoint> = new Map();

export default function FetalGrowthChart({
  unit,
  measurements,
  references = EMPTY_REFERENCES,
  throughGaDays,
  clinicalResults,
  dropCheckups,
  selectedId,
  onSelect,
}: Props) {
  const { preferences, theme, scaleText, fontStyle } = useAppSettings();
  const { language, darkMode } = preferences;
  const isEn = language === 'en';
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [zoomFocusDay, setZoomFocusDay] = useState<number | null>(null);
  const [comparedPercentile, setComparedPercentile] = useState<GrowthPercentileKey>('p50');
  useEffect(() => {
    setComparedPercentile('p50');
    setZoomFocusDay(null);
  }, [selectedId]);
  const plotClipId = `growthPlot${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const tickSize = scaleText(11, { max: 13 });
  const valueColor = darkMode ? theme.tealText : '#0F766E';
  const bandColor = theme.badgeGreenBg;
  const lineColor = (key: typeof GROWTH_PERCENTILE_KEYS[number]) => PERCENTILE_LINES[key][darkMode ? 'dark' : 'light'];

  const { allSegments, percentileSegments, percentilesByDay } = useMemo(() => {
    const allSegments = splitGrowthReferences(references, throughGaDays);
    const rowsWithPercentiles = new Map<number, GrowthReferencePoint>();
    const percentilesByDay = new Map<number, NonNullable<ReturnType<typeof getGrowthPercentiles>>>();
    for (const point of allSegments.flat()) {
      const percentiles = getGrowthPercentiles(point);
      if (percentiles) {
        rowsWithPercentiles.set(point.ga_days, point);
        percentilesByDay.set(point.ga_days, percentiles);
      }
    }
    const percentileSegments = splitGrowthReferences(rowsWithPercentiles);
    return { allSegments, percentileSegments, percentilesByDay };
  }, [references, throughGaDays]);
  const referenceTable = allSegments[0]?.[0];
  const firstReferenceDay = referenceTable?.ga_days;
  const lastReferenceDay = allSegments[allSegments.length - 1]?.at(-1)?.ga_days;
  const firstDay = measurements.reduce((min, point) => Math.min(min, point.gaDays), firstReferenceDay ?? Infinity);
  const latestDays = measurements.reduce((max, point) => Math.max(max, point.gaDays), lastReferenceDay ?? 0);
  const lastDay = Math.max(firstDay + MIN_GROWTH_VIEW_DAYS, latestDays);
  const selectedMeasurement = measurements.find((point) => point.id === selectedId);
  const focusDay = zoomFocusDay ?? selectedMeasurement?.gaDays ?? latestDays;
  const { startDay: minDays, endDay: maxDays } = getGrowthViewport(firstDay, lastDay, focusDay, zoom);
  const span = maxDays - minDays;
  const plotWidth = width - AXIS_LEFT - AXIS_RIGHT;
  const inViewport = (gaDays: number) => gaDays >= minDays && gaDays <= maxDays;
  const segments = allSegments
    .map((points) => points.filter((point) => inViewport(point.ga_days)))
    .filter((points) => points.length > 0);
  const visiblePercentileSegments = percentileSegments
    .map((points) => points.filter((point) => inViewport(point.ga_days)))
    .filter((points) => points.length > 0);
  const plotValues = [
    ...measurements.filter((point) => inViewport(point.gaDays)).map((point) => point.value),
    ...[minDays, maxDays].flatMap((day) => {
      const point = getGrowthLineValue(measurements, day, selectedId);
      return point ? [point.value] : [];
    }),
    ...segments.flatMap((points) => points.flatMap((point) => {
      const percentiles = percentilesByDay.get(point.ga_days);
      return [percentiles?.p5 ?? point.p10, percentiles?.p95 ?? point.p90];
    })),
  ];
  const maxValue = plotValues.length ? Math.max(...plotValues) : 1;
  const minValue = Math.min(maxValue, ...plotValues);
  const padding = zoom > 1 ? Math.max((maxValue - minValue) * 0.08, maxValue * 0.04) : 0;
  const lowerValue = zoom > 1 ? Math.max(0, minValue - padding) : 0;
  const upperValue = maxValue + padding;
  const rawStep = (upperValue - lowerValue) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 2.5, 5, 10].find((size) => size * magnitude >= rawStep) ?? 10) * magnitude;
  const firstValueTick = Math.floor(lowerValue / step);
  const lastValueTick = Math.ceil(upperValue / step);
  const yTicks = Array.from({ length: lastValueTick - firstValueTick + 1 }, (_, index) => (firstValueTick + index) * step);

  const x = (gaDays: number) => AXIS_LEFT + (gaDays - minDays) / span * plotWidth;
  const y = (value: number) => PLOT_TOP + (1 - (value / step - firstValueTick) / (lastValueTick - firstValueTick)) * PLOT_HEIGHT;
  const plotBottom = PLOT_TOP + PLOT_HEIGHT;
  const showDayTicks = span <= 21;
  const tickUnit = showDayTicks ? 1 : 7;
  const tickDays = Math.ceil(span / (tickUnit * (width >= 340 ? 5 : 4))) * tickUnit;
  const firstDayTick = Math.ceil(minDays / tickDays) * tickDays;
  const dayTicks = [];
  for (let gaDays = firstDayTick; gaDays <= maxDays; gaDays += tickDays) dayTicks.push(gaDays);

  const dots = measurements.map((point) => {
    const range = point.gaDays <= throughGaDays ? references.get(point.gaDays) : undefined;
    const position = range && getGrowthPosition(point.value, range);
    const level = getGrowthWarningLevel(position, getClinicalResult(clinicalResults, point)?.warning_level, Boolean(range && dropCheckups.has(point.id)));
    const color = level === 'red' ? theme.danger : level === 'yellow' ? theme.badgeWarnText : valueColor;
    return { point, cx: x(point.gaDays), cy: y(point.value), color };
  });
  const visibleDots = dots.filter(({ point }) => inViewport(point.gaDays));
  const selectedDot = visibleDots.find(({ point }) => point.id === selectedId);
  const guideDay = selectedDot?.point.gaDays;
  const guideX = guideDay === undefined ? undefined : x(guideDay);
  const guidePercentiles = guideDay === undefined ? undefined : percentilesByDay.get(guideDay);
  const comparedValue = guidePercentiles?.[comparedPercentile];
  const comparedY = comparedValue === undefined ? undefined : y(comparedValue);
  const zoomInDisabled = zoom === MAX_GROWTH_ZOOM || span <= MIN_GROWTH_VIEW_DAYS;
  const plotLabel = isEn
    ? 'Tap above or below on the dashed vertical line to pick a reference point to compare'
    : 'Chạm lên trên hoặc xuống dưới trên nét đứt dọc để chọn mốc so sánh';

  return (
    <>
      <View style={styles.toolbarRow}>
        {referenceTable ? (
          <View style={[styles.lmsBadge, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
            <Text numberOfLines={1} style={[styles.lmsTitle, fontStyle(12, { min: 11, max: 13.5 }), { color: theme.textSecondary }]}>
              {isEn ? 'LMS' : 'Bảng LMS'} · {referenceTable.standard === 'intergrowth_21st' ? 'INTERGROWTH-21st' : 'Hadlock'} · {referenceTable.version}
            </Text>
          </View>
        ) : (
          <View style={styles.toolbarSpacer} />
        )}
        <View style={styles.zoomControls}>
          {([
            { amount: 0.5, symbol: '−', label: isEn ? 'Zoom out' : 'Thu nhỏ biểu đồ', disabled: zoom === 1 },
            { amount: 2, symbol: '+', label: isEn ? 'Zoom in' : 'Phóng to biểu đồ', disabled: zoomInDisabled },
          ] as const).map(({ amount, symbol, label, disabled }) => (
            <Pressable
              key={symbol}
              accessibilityRole="button"
              accessibilityLabel={label}
              disabled={disabled}
              onPress={() => {
                setZoomFocusDay(guideDay ?? null);
                setZoom((current) => Math.min(MAX_GROWTH_ZOOM, Math.max(1, current * amount)));
              }}
              style={[styles.zoomButton, { borderColor: theme.border, backgroundColor: theme.surfaceAlt, opacity: disabled ? 0.45 : 1 }]}
            >
              <Text style={[fontStyle(21, { min: 19 }), { color: theme.text }]}>{symbol}</Text>
            </Pressable>
          ))}
          <Text accessibilityLiveRegion="polite" style={[fontStyle(14, { min: 13 }), { color: theme.muted }]}>
            {zoom}×
          </Text>
        </View>
      </View>
      <View
        style={[styles.plot, { backgroundColor: theme.surfaceAlt }]}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      >
        {plotWidth > 0 && (
          <>
            <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Svg width={width} height={plotBottom + 29}>
                <Defs>
                  <ClipPath id={plotClipId}>
                    <Rect x={AXIS_LEFT} y={PLOT_TOP} width={plotWidth} height={PLOT_HEIGHT} />
                  </ClipPath>
                </Defs>
                <SvgText x={12} y={17} fill={theme.muted} fontSize={tickSize}>{unit}</SvgText>
                {segments.map((segment) => {
                  const first = segment[0];
                  if (segment.length === 1) {
                    return (
                      <Line key={first.ga_days} x1={x(first.ga_days)} x2={x(first.ga_days)} y1={y(first.p10)} y2={y(first.p90)} stroke={theme.tealBorder} strokeWidth={2} />
                    );
                  }
                  const coordinates = [
                    ...segment.map((point) => `${x(point.ga_days)},${y(point.p90)}`),
                    ...[...segment].reverse().map((point) => `${x(point.ga_days)},${y(point.p10)}`),
                  ].join(' ');
                  return <Polygon key={first.ga_days} points={coordinates} fill={bandColor} stroke={theme.tealBorder} strokeWidth={1} />;
                })}
                {yTicks.map((tick) => (
                  <React.Fragment key={tick}>
                    <Line x1={AXIS_LEFT} x2={width - AXIS_RIGHT} y1={y(tick)} y2={y(tick)} stroke={theme.border} />
                    <SvgText x={AXIS_LEFT - 7} y={y(tick) + 4} textAnchor="end" fill={theme.muted} fontSize={tickSize}>
                      {formatGrowthValue(tick, isEn)}
                    </SvgText>
                  </React.Fragment>
                ))}
                {dayTicks.map((gaDays) => (
                  <React.Fragment key={gaDays}>
                    <Line x1={x(gaDays)} x2={x(gaDays)} y1={PLOT_TOP} y2={plotBottom} stroke={theme.border} strokeDasharray="3 4" />
                    <SvgText x={x(gaDays)} y={plotBottom + 20} textAnchor="middle" fill={theme.muted} fontSize={tickSize}>
                      {showDayTicks ? `${Math.floor(gaDays / 7)}+${gaDays % 7}` : gaDays / 7}
                    </SvgText>
                  </React.Fragment>
                ))}
                <Rect x={AXIS_LEFT} y={PLOT_TOP} width={plotWidth} height={PLOT_HEIGHT} fill="none" stroke={theme.border} />
                {visiblePercentileSegments.map((segment) => GROWTH_PERCENTILE_KEYS.map((key) => {
                  const points = segment.flatMap(({ ga_days }) => {
                    const percentiles = percentilesByDay.get(ga_days);
                    return percentiles ? [{ x: x(ga_days), y: y(percentiles[key]) }] : [];
                  });
                  const lineKey = `${segment[0].ga_days}-${key}`;
                  const color = lineColor(key);
                  if (points.length === 1) {
                    return <Circle key={lineKey} cx={points[0].x} cy={points[0].y} r={2} fill={color} />;
                  }
                  return (
                    <Polyline
                      key={lineKey}
                      points={points.map((point) => `${point.x},${point.y}`).join(' ')}
                      fill="none"
                      stroke={color}
                      strokeWidth={1.4}
                      strokeDasharray={PERCENTILE_LINES[key].dash}
                    />
                  );
                }))}
                {guideX !== undefined && (
                  <Line x1={guideX} x2={guideX} y1={PLOT_TOP} y2={plotBottom} stroke={theme.muted} strokeWidth={1.6} strokeDasharray="4 4" />
                )}
                {dots.length > 1 && (
                  <Polyline
                    points={dots.map(({ cx, cy }) => `${cx},${cy}`).join(' ')}
                    fill="none"
                    stroke={valueColor}
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    clipPath={`url(#${plotClipId})`}
                  />
                )}
                {guideX !== undefined && selectedDot && comparedY !== undefined && (
                  <Line
                    x1={guideX}
                    x2={guideX}
                    y1={selectedDot.cy}
                    y2={comparedY}
                    stroke={lineColor(comparedPercentile)}
                    strokeWidth={3}
                  />
                )}
                {guideX !== undefined && guidePercentiles && GROWTH_PERCENTILE_KEYS.map((key) => {
                  const isActive = key === comparedPercentile;
                  const cy = y(guidePercentiles[key]);
                  const color = lineColor(key);
                  return (
                    <React.Fragment key={key}>
                      {isActive && <Circle cx={guideX} cy={cy} r={11} fill={color} fillOpacity={0.22} />}
                      <Circle
                        cx={guideX}
                        cy={cy}
                        r={isActive ? 6.5 : 4}
                        fill={isActive ? color : theme.surface}
                        stroke={isActive ? theme.surface : color}
                        strokeWidth={isActive ? 2.5 : 2}
                      />
                    </React.Fragment>
                  );
                })}
                {visibleDots.map(({ point, cx, cy, color }) => (
                  <Circle key={point.id} cx={cx} cy={cy} r={4.5} fill={color} stroke={theme.surface} strokeWidth={2} />
                ))}
                {selectedDot && (
                  <Circle cx={selectedDot.cx} cy={selectedDot.cy} r={7.5} fill={selectedDot.color} stroke={theme.surface} strokeWidth={2.5} />
                )}
              </Svg>
            </View>
            <Pressable
              accessibilityRole="adjustable"
              accessibilityLabel={plotLabel}
              accessibilityValue={{ text: GROWTH_PERCENTILE_LABELS[comparedPercentile][language] }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={({ nativeEvent }) => {
                const currentIdx = GROWTH_PERCENTILE_KEYS.indexOf(comparedPercentile);
                const nextIdx = nativeEvent.actionName === 'increment'
                  ? Math.min(GROWTH_PERCENTILE_KEYS.length - 1, currentIdx + 1)
                  : Math.max(0, currentIdx - 1);
                setComparedPercentile(GROWTH_PERCENTILE_KEYS[nextIdx]);
              }}
              onPress={({ nativeEvent }) => {
                if (!guidePercentiles) return;
                const picked = pickPercentileAtVerticalPosition(PLOT_TOP + nativeEvent.locationY, {
                  p5: y(guidePercentiles.p5),
                  p50: y(guidePercentiles.p50),
                  p95: y(guidePercentiles.p95),
                });
                if (picked) setComparedPercentile(picked);
              }}
              style={[styles.plotTarget, { left: AXIS_LEFT, top: PLOT_TOP, width: plotWidth, height: PLOT_HEIGHT }]}
            />
            {visibleDots.map(({ point, cx, cy }) => (
              <Pressable
                key={point.id}
                accessibilityRole="button"
                accessibilityLabel={`${formatGrowthAge(point.gaDays, isEn)}, ${formatGrowthValue(point.value, isEn)} ${unit}`}
                accessibilityState={{ selected: point.id === selectedId }}
                onPress={() => {
                  setZoomFocusDay(null);
                  onSelect(point.id);
                }}
                style={[
                  styles.pointTarget,
                  { left: cx - POINT_TARGET / 2, top: cy - POINT_TARGET / 2 },
                ]}
              />
            ))}
          </>
        )}
      </View>
      <Text style={[styles.axisTitle, fontStyle(13, { min: 11.5, max: 15.5 }), { color: theme.muted }]}>
        {showDayTicks
          ? (isEn ? 'Gestational age (weeks + days)' : 'Tuổi thai (tuần + ngày)')
          : (isEn ? 'Gestational age (weeks)' : 'Tuổi thai (tuần)')}
      </Text>
      {visiblePercentileSegments.length > 0 && (
        <View style={styles.percentileLegend}>
          {GROWTH_PERCENTILE_KEYS.map((key) => (
            <View key={key} style={styles.legendItem}>
              <Svg width={24} height={12} accessible={false}>
                <Line x1={0} y1={6} x2={24} y2={6} stroke={lineColor(key)} strokeWidth={2.5} strokeDasharray={PERCENTILE_LINES[key].dash} />
              </Svg>
              <Text style={[fontStyle(13.5, { min: 12, max: 16 }), { color: lineColor(key), flexShrink: 1 }]}>
                {GROWTH_PERCENTILE_LABELS[key][language]}
              </Text>
            </View>
          ))}
        </View>
      )}
      {guidePercentiles && selectedMeasurement ? (
        <View style={[styles.comparison, { borderColor: theme.border, backgroundColor: theme.surfaceAlt }]} accessibilityLiveRegion="polite">
          <Text style={[fontStyle(13.5, { lineHeight: 19, min: 12, max: 16 }), { color: theme.muted }]}>
            {isEn
              ? 'Tap above or below on the dashed vertical line to pick a reference point:'
              : 'Chạm lên trên hoặc xuống dưới trên nét đứt dọc để chọn điểm so sánh:'}
          </Text>
          <View style={styles.pillRow}>
            {GROWTH_PERCENTILE_KEYS.map((key) => {
              const active = key === comparedPercentile;
              const color = lineColor(key);
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setComparedPercentile(key)}
                  style={[
                    styles.pillButton,
                    {
                      backgroundColor: active ? theme.surface : 'transparent',
                      borderColor: active ? color : theme.border,
                    },
                  ]}
                >
                  <View style={[styles.pillDot, { backgroundColor: color }]} />
                  <Text
                    numberOfLines={1}
                    style={[
                      fontStyle(14, { min: 12, max: 16.5 }),
                      { color: active ? color : theme.textSecondary, fontWeight: active ? '700' : '500' },
                    ]}
                  >
                    {GROWTH_PERCENTILE_SHORT_LABELS[key][language]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text accessibilityRole="header" style={[styles.comparisonTitle, fontStyle(15.5, { min: 14, max: 18.5 }), { color: theme.text }]}>
            {isEn ? 'Comparing at' : 'Đang so sánh tại'} {formatGrowthAge(selectedMeasurement.gaDays, isEn)}
          </Text>
          <View style={styles.compareGrid}>
            <View style={[styles.compareBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.compareLabelRow}>
                <View style={[styles.pillDot, { backgroundColor: selectedDot?.color ?? valueColor }]} />
                <Text style={[fontStyle(13.5, { min: 12, max: 16 }), { color: theme.muted, flexShrink: 1 }]}>
                  {isEn ? 'Baby’s scan' : 'Số đo của bé'}
                </Text>
              </View>
              <Text style={[styles.compareValue, fontStyle(17, { min: 15, max: 20.5 }), { color: theme.text }]}>
                {formatGrowthValue(selectedMeasurement.value, isEn)} {unit}
              </Text>
            </View>
            <View style={[styles.compareBox, { backgroundColor: theme.surface, borderColor: lineColor(comparedPercentile) }]}>
              <View style={styles.compareLabelRow}>
                <View style={[styles.pillDot, { backgroundColor: lineColor(comparedPercentile) }]} />
                <Text style={[fontStyle(13.5, { min: 12, max: 16 }), { color: lineColor(comparedPercentile), flexShrink: 1 }]}>
                  {GROWTH_PERCENTILE_LABELS[comparedPercentile][language]}
                </Text>
              </View>
              <Text style={[styles.compareValue, fontStyle(17, { min: 15, max: 20.5 }), { color: theme.text }]}>
                {formatGrowthValue(guidePercentiles[comparedPercentile], isEn)} {unit}
              </Text>
            </View>
          </View>
          <Text style={[styles.compareResult, fontStyle(15.5, { lineHeight: 22, min: 14, max: 18.5 }), { color: theme.tealText }]}>
            {formatGrowthDifference(selectedMeasurement.value, guidePercentiles[comparedPercentile], isEn, unit)}
          </Text>
          <Text style={[fontStyle(14, { lineHeight: 20, min: 12.5, max: 16.5 }), { color: theme.textSecondary }]}>
            {GROWTH_PERCENTILE_NOTES[comparedPercentile][language]}
          </Text>
        </View>
      ) : (
        <Text style={[fontStyle(14.5, { min: 13, max: 17 }), { color: theme.textSecondary }]}>
          {isEn
            ? 'Tap a scan dot to inspect that visit.'
            : 'Chạm vào chấm số đo để xem chi tiết lần siêu âm đó.'}
        </Text>
      )}
      <View style={styles.legend}>
        {segments.length > 0 && (
          <View style={styles.legendItem}>
            <View style={[styles.legendBand, { backgroundColor: bandColor, borderColor: theme.tealBorder }]} />
            <Text style={[fontStyle(14, { min: 12.5, max: 16.5 }), { color: theme.textSecondary, flexShrink: 1 }]}>
              {isEn ? 'Reference band P10–P90' : 'Vùng tham chiếu P10–P90'}
            </Text>
          </View>
        )}
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: valueColor }]} />
          <Text style={[fontStyle(14, { min: 12.5, max: 16.5 }), { color: theme.textSecondary, flexShrink: 1 }]}>
            {isEn ? 'Baby’s measurements' : 'Số đo của bé'}
          </Text>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  toolbarRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  toolbarSpacer: { flex: 1 },
  lmsBadge: { flex: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, gap: 2 },
  lmsTitle: { fontWeight: '600' },
  plot: { height: PLOT_TOP + PLOT_HEIGHT + 29, borderRadius: 12 },
  plotTarget: { position: 'absolute' },
  pointTarget: { position: 'absolute', width: POINT_TARGET, height: POINT_TARGET },
  comparison: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 10 },
  comparisonTitle: { flexShrink: 1, fontWeight: '700' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pillButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, borderWidth: 1.5 },
  pillDot: { width: 9, height: 9, borderRadius: 5 },
  compareGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  compareBox: { flex: 1, minWidth: 130, borderWidth: 1, borderRadius: 10, padding: 10, gap: 4 },
  compareLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compareValue: { fontWeight: '700' },
  compareResult: { fontWeight: '700' },
  percentileLegend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 8 },
  zoomControls: { flexDirection: 'row', flexShrink: 0, justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  zoomButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 12 },
  axisTitle: { textAlign: 'center', marginTop: 5 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 13 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7, maxWidth: '100%' },
  legendBand: { width: 16, height: 12, borderRadius: 3, borderWidth: 1 },
  legendDot: { width: 9, height: 9, borderRadius: 5, marginHorizontal: 3 },
});
