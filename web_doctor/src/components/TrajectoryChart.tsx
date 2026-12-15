import { useSettings } from '../context/SettingsContext';
import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Table2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { TrajectoryDeltaTable, TrajectoryPointStatus } from './TrajectoryDeltaTable';
import {
  getMeasurementStatus,
  getPointFlagSeverity,
  getVisitAlertSeverity,
  type FlagSeverity,
} from '../lib/trajectoryStatus';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import {
  BiometricMetric,
  GrowthReferencePoint,
  TrajectoryPoint,
  TrajectoryResponse,
} from '../types/trajectory.types';

interface TrajectoryChartProps {
  trajectory?: TrajectoryResponse | null;
  biometricType?: 'EFW' | 'AC' | 'BPD' | 'HC' | 'FL' | 'CRL';
}

interface ChartDatum {
  ga_days: number;
  ga_weeks: number;
  ga_label: string;
  p3: number | null;
  p10: number | null;
  p50: number | null;
  p90: number | null;
  p97: number | null;
  band_p3_p10: [number, number] | null;
  band_p10_p90: [number, number] | null;
  band_p90_p97: [number, number] | null;
  patient_val: number | null;
  point?: TrajectoryPoint;
  reference?: GrowthReferencePoint;
}

const METRIC_LABELS_EN: Record<string, string> = { efw: 'Estimated Fetal Weight (EFW)', ac: 'Abdominal Circumference (AC)', bpd: 'Biparietal Diameter (BPD)', hc: 'Head Circumference (HC)', fl: 'Femur Length (FL)', crl: 'Crown-Rump Length (CRL)' };
const METRIC_LABELS: Record<string, string> = {
  efw: 'Ước tính cân nặng thai nhi (EFW)',
  ac: 'Chu vi vòng bụng (AC)',
  bpd: 'Đường kính lưỡng đỉnh (BPD)',
  hc: 'Chu vi vòng đầu (HC)',
  fl: 'Chiều dài xương đùi (FL)',
  crl: 'Chiều dài đầu mông (CRL)',
};

const POINT_COLORS: Record<FlagSeverity, string> = {
  red: '#DC2626',
  yellow: '#D97706',
  green: '#0F766E',
  unclassified: '#64748B',
};

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
  isEn?: boolean; unit: string;
}

const TrajectoryTooltip: React.FC<CustomTooltipProps> = ({ active, payload, unit, isEn = false }) => {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0].payload;
  const pt = datum.point;

  return (
    <div className="min-w-[230px] rounded-xl border border-slate-200 bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs">
      <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1.5">
        <span className="font-bold text-slate-900">{isEn ? 'GA' : 'Tuổi thai'}: {datum.ga_label}</span>
        {pt?.checkup_date && (
          <span className="text-[11px] text-slate-500">{pt.checkup_date}</span>
        )}
      </div>

      {pt ? (
        <div className="space-y-1.5">
          <TrajectoryPointStatus point={pt} measurement={getMeasurementStatus(pt.value, datum.reference)} isEn={isEn} />
          <div className="flex items-center justify-between">
            <span className="text-slate-600">{isEn ? 'Measured:' : 'Giá trị đo:'}</span>
            <span className="font-black text-[#275248]">
              {pt.value} {unit}
            </span>
          </div>
          {pt.percentile !== null && (
            <div className="flex items-center justify-between">
              <span className="text-slate-600">{isEn ? 'Percentile / Z:' : 'Bách phân vị / Z:'}</span>
              <span className="font-bold text-slate-800">
                P{pt.percentile.toFixed(1)} (Z = {pt.z_score?.toFixed(2) ?? '—'})
              </span>
            </div>
          )}
          {pt.delta_from_median !== null && (
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Delta vs P50:</span>
              <span className="font-semibold text-slate-700">
                {pt.delta_from_median >= 0 ? '+' : ''}
                {pt.delta_from_median} {unit} (
                {pt.delta_from_median_pct !== null
                  ? `${pt.delta_from_median_pct >= 0 ? '+' : ''}${pt.delta_from_median_pct}%`
                  : '—'}
                )
              </span>
            </div>
          )}
          {pt.delta_value_from_prev !== null && (
            <div className="flex items-center justify-between">
              <span className="text-slate-600">{isEn ? 'Prev. Delta:' : 'Delta lần trước:'}</span>
              <span className="font-semibold text-slate-700">
                {pt.delta_value_from_prev >= 0 ? '+' : ''}
                {pt.delta_value_from_prev} {unit}
                {pt.growth_velocity_per_week !== null &&
                  ` (${pt.growth_velocity_per_week >= 0 ? '+' : ''}${pt.growth_velocity_per_week} ${unit}/${isEn ? 'wk' : 'tuần'})`}
              </span>
            </div>
          )}
          {pt.delta_percentile_from_prev !== null && (
            <div className="flex items-center justify-between">
              <span className="text-slate-600">{isEn ? '%ile Change:' : 'Biến động %ile:'}</span>
              <span
                className={`font-bold ${
                  pt.is_trajectory_drop_alert ? 'text-rose-600' : 'text-slate-700'
                }`}
              >
                {pt.delta_percentile_from_prev >= 0 ? '+' : ''}
                {pt.delta_percentile_from_prev} {isEn ? 'pts' : 'điểm'}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-0.5 text-[11px] text-slate-600">
          <div>P97: {datum.p97} {unit} • P90: {datum.p90} {unit}</div>
          <div className="font-semibold text-blue-700">P50 ({isEn ? 'Median' : 'Trung vị'}): {datum.p50} {unit}</div>
          <div>P10: {datum.p10} {unit} • P3: {datum.p3} {unit}</div>
        </div>
      )}
    </div>
  );
};

interface PatientDotProps {
  cx?: number;
  cy?: number;
  payload?: ChartDatum;
  active?: boolean;
}

const PatientMeasurementDot: React.FC<PatientDotProps> = ({ cx, cy, payload, active = false }) => {
  const point = payload?.point;
  if (typeof cx !== 'number' || typeof cy !== 'number' || !point) {
    return null;
  }
  const { severity } = getMeasurementStatus(point.value, payload.reference);
  const fill = POINT_COLORS[severity];
  const alert = getVisitAlertSeverity(point);

  return (
    <g>
      {alert && (
        <circle
          cx={cx}
          cy={cy}
          r={active ? 11 : 9}
          fill="none"
          stroke={POINT_COLORS[alert]}
          strokeWidth={2}
        />
      )}
      <circle
        cx={cx}
        cy={cy}
        r={active ? 7 : 5.5}
        fill={fill}
        stroke="#FFFFFF"
        strokeWidth={2}
      />
    </g>
  );
};

export const TrajectoryChart: React.FC<TrajectoryChartProps> = ({
  trajectory,
  biometricType = 'EFW',
}) => {
  const metricKey = (trajectory?.metric ?? biometricType.toLowerCase()) as BiometricMetric;
  const unit = trajectory?.unit ?? (metricKey === 'efw' ? 'g' : 'mm');
  const standardLabel = trajectory?.standard === 'who_2017' ? 'WHO 2017'
    : trajectory?.standard === 'hadlock' ? 'Hadlock LMS' : 'INTERGROWTH-21st';

  const references = useMemo(
    () => new Map(trajectory?.lms_curve.map((point) => [point.ga_days, point])),
    [trajectory],
  );
  const chartData = useMemo<ChartDatum[]>(() => {
    const measurements = new Map(trajectory?.measurements.map((point) => [point.ga_days, point]));
    const days = [...new Set([...references.keys(), ...measurements.keys()])].sort((a, b) => a - b);
    if (days.length === 0) return [];

    // Keep missing reference days as gaps, even when there is a measurement on that day.
    return Array.from({ length: days[days.length - 1] - days[0] + 1 }, (_, index): ChartDatum => {
      const day = days[0] + index;
      const reference = references.get(day);
      const point = measurements.get(day);
      return {
        ga_days: day,
        ga_weeks: day / 7,
        ga_label: point?.ga_formatted ?? `${Math.floor(day / 7)}w ${day % 7}d`,
        p3: reference?.p3 ?? null,
        p10: reference?.p10 ?? null,
        p50: reference?.p50 ?? null,
        p90: reference?.p90 ?? null,
        p97: reference?.p97 ?? null,
        band_p3_p10: reference ? [reference.p3, reference.p10] : null,
        band_p10_p90: reference ? [reference.p10, reference.p90] : null,
        band_p90_p97: reference ? [reference.p90, reference.p97] : null,
        patient_val: point?.value ?? null,
        point,
        reference,
      };
    });
  }, [trajectory, references]);

  const summary = trajectory?.summary;
  const measurements = trajectory?.measurements ?? [];
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const [showDeltaTable, setShowDeltaTable] = useState<boolean>(preferences.auto_open_delta_table && measurements.length > 0);
  const flagCounts = { red: 0, yellow: 0 };
  for (const point of measurements) {
    const measurement = getMeasurementStatus(point.value, references.get(point.ga_days));
    const severity = getPointFlagSeverity(point, measurement.severity);
    if (severity === 'red' || severity === 'yellow') flagCounts[severity] += 1;
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            {(isEn ? METRIC_LABELS_EN[metricKey] : METRIC_LABELS[metricKey]) ??
              (isEn
                ? `Fetal Growth - ${metricKey.toUpperCase()}`
                : `Tăng trưởng thai nhi - ${metricKey.toUpperCase()}`)}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {isEn
              ? 'Five reference percentiles (P3, P10, P50, P90, P97)'
              : '5 mốc bách phân vị tham chiếu (P3, P10, P50, P90, P97)'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {flagCounts.red > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700">
              <AlertTriangle className="h-3.5 w-3.5" />
              {flagCounts.red} Red Flag
            </span>
          )}
          {flagCounts.yellow > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800">
              <AlertCircle className="h-3.5 w-3.5" />
              {flagCounts.yellow} Yellow Flag
            </span>
          )}
          {summary?.has_trajectory_drop_alert && (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700">
              <AlertTriangle className="h-3.5 w-3.5" />
              {isEn ? 'Drop >20 percentile points' : 'Giảm >20 điểm bách phân vị'}
            </span>
          )}
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800 border border-emerald-200/70">
            {standardLabel}
          </span>
        </div>
      </div>

      {summary && summary.total_points > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50/80 p-3 text-xs sm:grid-cols-4">
          <div>
            <div className="text-[11px] text-slate-500">{isEn ? 'Latest' : 'Đo gần nhất'}</div>
            <div className="font-bold text-slate-900">
              {summary.latest_value} {unit}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">{isEn ? 'Percentile' : 'Bách phân vị'}</div>
            <div className="font-bold text-[#275248]">
              {summary.latest_percentile !== null ? `P${summary.latest_percentile}` : '—'}
              {summary.latest_z_score !== null && ` (Z=${summary.latest_z_score})`}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">{isEn ? 'Value Delta' : 'Delta giá trị'}</div>
            <div className="flex items-center gap-1 font-bold text-slate-800">
              {summary.overall_delta_value !== null ? (
                <>
                  <TrendingUp className="h-3.5 w-3.5 text-teal-600" />
                  {summary.overall_delta_value >= 0 ? '+' : ''}
                  {summary.overall_delta_value} {unit}
                </>
              ) : (
                '—'
              )}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">{isEn ? 'Percentile change, first to last' : 'Đổi bách phân vị từ lần đầu đến lần cuối'}</div>
            <div className="flex items-center gap-1 font-bold text-slate-800">
              {summary.overall_delta_percentile !== null ? (
                <>
                  {summary.overall_delta_percentile < 0 && (
                    <TrendingDown className="h-3.5 w-3.5 text-slate-600" />
                  )}
                  {summary.overall_delta_percentile >= 0 ? '+' : ''}
                  {summary.overall_delta_percentile} {isEn ? 'pts' : 'điểm'}
                </>
              ) : (
                '—'
              )}
            </div>
          </div>
        </div>
      )}

      {trajectory && trajectory.lms_curve.length === 0 && (
        <p className="mb-3 text-xs text-slate-600">
          {isEn ? 'No reference range is available for this metric and standard.' : 'Chuẩn đã chọn chưa có đường tham chiếu cho chỉ số này.'}
        </p>
      )}
      {chartData.length > 0 ? (
      <div style={{ width: '100%', height: 340 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 10, right: 24, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis
              dataKey="ga_weeks"
              type="number"
              tickFormatter={(weeks: number) => Number(weeks.toFixed(1)).toString()}
              domain={['dataMin', 'dataMax']}
              unit="w"
              stroke="#64748B"
              tick={{ fill: '#64748B', fontSize: 12 }}
            />
            <YAxis
              unit={` ${unit}`}
              stroke="#64748B"
              tick={{ fill: '#64748B', fontSize: 12 }}
            />
            <Tooltip content={<TrajectoryTooltip unit={unit} isEn={isEn} />} />
            <Legend wrapperStyle={{ paddingTop: '10px', fontSize: '11px' }} />

            {/* Shaded LMS Percentile Bands */}
            <Area
              type="monotone"
              dataKey="band_p3_p10"
              name={isEn ? 'P3–P10 Zone' : 'Vùng P3–P10'}
              stroke="none"
              fill="#FDE68A"
              fillOpacity={0.22}
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="band_p10_p90"
              name={isEn ? 'Normal Zone P10–P90' : 'Vùng sinh lý P10–P90'}
              stroke="none"
              fill="#A7F3D0"
              fillOpacity={0.28}
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="band_p90_p97"
              name={isEn ? 'P90–P97 Zone' : 'Vùng P90–P97'}
              stroke="none"
              fill="#FDE68A"
              fillOpacity={0.25}
              isAnimationActive={false}
            />

            {/* 5 Percentile Reference Lines */}
            <Line type="monotone" dataKey="p97" name="P97" stroke="#D97706" strokeDasharray="4 4" dot={false} strokeWidth={1.2} />
            <Line type="monotone" dataKey="p90" name="P90" stroke="#F59E0B" strokeDasharray="2 3" dot={false} strokeWidth={1} />
            <Line type="monotone" dataKey="p50" name={isEn ? 'P50 (Median)' : 'P50 (Trung vị)'} stroke="#2563EB" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="p10" name="P10" stroke="#F97316" strokeDasharray="2 3" dot={false} strokeWidth={1} />
            <Line type="monotone" dataKey="p3" name="P3" stroke="#DC2626" strokeDasharray="4 4" dot={false} strokeWidth={1.2} />

            {/* Patient Measurements Trajectory */}
            <Line
              type="monotone"
              dataKey="patient_val"
              name={isEn ? 'Fetal Measurement' : 'Chỉ số thai nhi'}
              stroke="#0F766E"
              strokeWidth={2.75}
              dot={<PatientMeasurementDot />}
              activeDot={<PatientMeasurementDot active />}
              connectNulls
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      ) : (
        <p className="py-6 text-center text-sm text-slate-600">
          {isEn ? 'No growth chart data is available.' : 'Chưa có dữ liệu để hiển thị biểu đồ.'}
        </p>
      )}

      {/* Flag Legend & Delta Comparison Table Toggle */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
            P10–P90
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />
            P3–P10 / P90–P97
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" />
            {'< P3 / > P97'}
          </span>
          {measurements.some((point) => getVisitAlertSeverity(point)) && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-slate-500" />
              {isEn ? 'Outline: trend or saved visit alert' : 'Viền: cảnh báo xu hướng hoặc đánh giá đã lưu'}
            </span>
          )}
          {measurements.some((point) => !references.has(point.ga_days)) && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#64748B]" />
              {isEn ? 'No reference at this age' : 'Chưa có tham chiếu ở tuổi thai này'}
            </span>
          )}
        </div>

        {measurements.length > 0 && (
          <button
            type="button"
            onClick={() => setShowDeltaTable((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Table2 className="h-3.5 w-3.5 text-[#275248]" />
            {isEn ? `Delta Comparison Table (${measurements.length} visits)` : `Bảng so sánh Delta (${measurements.length} lần)`}
            {showDeltaTable ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {showDeltaTable && measurements.length > 0 && (
        <div className="mt-3">
          <TrajectoryDeltaTable measurements={measurements} references={references} unit={unit} />
        </div>
      )}
    </div>
  );
};
