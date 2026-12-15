import React from 'react';
import { AlertTriangle, TrendingDown, TrendingUp } from 'lucide-react';
import type { GrowthReferencePoint, TrajectoryPoint } from '../types/trajectory.types';
import { useSettings } from '../context/SettingsContext';
import { getMeasurementStatus, getPointFlagSeverity, type FlagSeverity } from '../lib/trajectoryStatus';

const statusClasses: Record<FlagSeverity, string> = {
  red: 'border-rose-200 bg-rose-50 text-rose-800',
  yellow: 'border-amber-200 bg-amber-50 text-amber-800',
  green: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  unclassified: 'border-slate-200 bg-slate-50 text-slate-600',
};

interface TrajectoryPointStatusProps {
  point: TrajectoryPoint;
  measurement: ReturnType<typeof getMeasurementStatus>;
  isEn: boolean;
}

export function TrajectoryPointStatus({ point, measurement, isEn }: TrajectoryPointStatusProps) {
  const badgeClass = 'inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold';
  const saved = point.warning_level;
  return (
    <div className="flex flex-col gap-1">
      <span className={`${badgeClass} ${statusClasses[measurement.severity]}`}>
        {measurement.label || (isEn ? 'No reference at this age' : 'Chưa có tham chiếu ở tuổi thai này')}
      </span>
      {point.is_trajectory_drop_alert && (
        <span className={`${badgeClass} ${statusClasses.red}`}>
          <AlertTriangle className="h-3 w-3" />
          {isEn ? 'Trend: drop >20 percentile points' : 'Xu hướng giảm >20 điểm bách phân vị'}
        </span>
      )}
      {(saved === 'red' || saved === 'yellow') && (
        <span className={`${badgeClass} ${statusClasses[saved]}`}>
          {saved === 'red'
            ? (isEn ? 'Saved visit alert: red' : 'Đánh giá đã lưu: mức đỏ')
            : (isEn ? 'Saved visit alert: yellow' : 'Đánh giá đã lưu: mức vàng')}
        </span>
      )}
    </div>
  );
}

interface TrajectoryDeltaTableProps {
  measurements: TrajectoryPoint[];
  references: ReadonlyMap<number, GrowthReferencePoint>;
  unit: string;
}

export const TrajectoryDeltaTable: React.FC<TrajectoryDeltaTableProps> = ({
  measurements,
  references,
  unit,
}) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';

  if (measurements.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-center text-xs text-slate-500">
        {isEn ? 'No visit data available for Delta comparison.' : 'Chưa có dữ liệu lần khám để so sánh Delta.'}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[760px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
            <th className="px-3 py-2.5">{isEn ? 'Visit' : 'Lần khám'}</th>
            <th className="px-3 py-2.5">{isEn ? 'GA' : 'Tuổi thai'}</th>
            <th className="px-3 py-2.5">{isEn ? 'Measured' : 'Giá trị đo'}</th>
            <th className="px-3 py-2.5">%ile / Z-score</th>
            <th className="px-3 py-2.5">{isEn ? 'vs. P50' : 'So với P50'}</th>
            <th className="px-3 py-2.5">{isEn ? 'Prev. Delta' : 'Delta lần trước'}</th>
            <th className="px-3 py-2.5">{isEn ? '%ile Change' : 'Biến động %ile'}</th>
            <th className="px-3 py-2.5">{isEn ? 'Reference range & alerts' : 'Khoảng tham chiếu và cảnh báo'}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {measurements.map((pt, index) => {
            const measurement = getMeasurementStatus(pt.value, references.get(pt.ga_days));
            const severity = getPointFlagSeverity(pt, measurement.severity);
            const rowBg =
              severity === 'red'
                ? 'bg-rose-50/50 hover:bg-rose-50/80'
                : severity === 'yellow'
                ? 'bg-amber-50/40 hover:bg-amber-50/70'
                : 'hover:bg-slate-50/70';

            return (
              <tr key={pt.biometric_data_id} className={`transition-colors ${rowBg}`}>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <div className="font-bold text-slate-800">
                    {isEn ? `Visit #${index + 1}` : `Lần #${index + 1}`}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {pt.checkup_date ?? '—'}
                  </div>
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap font-semibold text-slate-800">
                  {pt.ga_formatted}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap font-bold text-slate-800">
                  {pt.value} {unit}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  {pt.percentile !== null ? (
                    <div>
                      <span className="font-bold text-slate-900">
                        P{pt.percentile.toFixed(1)}
                      </span>
                      <span className="ml-1 text-[11px] text-slate-500">
                        (Z={pt.z_score !== null ? pt.z_score.toFixed(2) : '—'})
                      </span>
                    </div>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  {pt.delta_from_median !== null ? (
                    <div className="font-medium text-slate-700">
                      {pt.delta_from_median >= 0 ? '+' : ''}
                      {pt.delta_from_median} {unit}
                      {pt.delta_from_median_pct !== null && (
                        <span className="ml-1 text-[11px] text-slate-500">
                          ({pt.delta_from_median_pct >= 0 ? '+' : ''}
                          {pt.delta_from_median_pct}%)
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  {pt.delta_value_from_prev !== null ? (
                    <div>
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                        {pt.delta_value_from_prev >= 0 ? (
                          <TrendingUp className="h-3 w-3 text-teal-600" />
                        ) : (
                          <TrendingDown className="h-3 w-3 text-rose-600" />
                        )}
                        {pt.delta_value_from_prev >= 0 ? '+' : ''}
                        {pt.delta_value_from_prev} {unit}
                      </span>
                      <div className="text-[11px] text-slate-500">
                        {pt.delta_ga_days_from_prev !== null
                          ? `+${pt.delta_ga_days_from_prev} ${isEn ? 'days' : 'ngày'}`
                          : ''}
                        {pt.growth_velocity_per_week !== null
                          ? ` • ${pt.growth_velocity_per_week >= 0 ? '+' : ''}${pt.growth_velocity_per_week} ${unit}/${isEn ? 'wk' : 'tuần'}`
                          : ''}
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      {isEn ? 'Baseline' : 'Mốc đầu'}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  {pt.delta_percentile_from_prev !== null ? (
                    <span
                      className={`font-bold ${
                        pt.is_trajectory_drop_alert
                          ? 'text-rose-600'
                          : pt.delta_percentile_from_prev < 0
                          ? 'text-slate-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {pt.delta_percentile_from_prev >= 0 ? '+' : ''}
                      {pt.delta_percentile_from_prev} {isEn ? 'pts' : 'điểm'}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <TrajectoryPointStatus point={pt} measurement={measurement} isEn={isEn} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
