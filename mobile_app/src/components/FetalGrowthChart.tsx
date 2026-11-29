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
