import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, TrendingDown, TrendingUp } from 'lucide-react';
import { TrajectoryPoint } from '../types/trajectory.types';
import { useSettings } from '../context/SettingsContext';

export type FlagSeverity = 'red' | 'yellow' | 'green';

export function resolvePointSeverity(pt?: TrajectoryPoint | null): FlagSeverity {
  if (!pt) return 'green';
  if (pt.is_trajectory_drop_alert || pt.warning_level === 'red') return 'red';
  if (pt.warning_level === 'yellow') return 'yellow';
  return 'green';
}

export function getClassificationLabel(classification: string | null, isEn = false): string {
  switch (classification) {
    case 'below_p3':
      return isEn ? '< P3 (Severe FGR Risk)' : '< P3 (Nguy cơ FGR nặng)';
    case 'below_p10':
      return isEn ? 'P3–P10 (Monitor FGR)' : 'P3–P10 (Theo dõi FGR)';
    case 'normal':
      return isEn ? 'P10–P90 (Normal)' : 'P10–P90 (Bình thường)';
    case 'above_p90':
      return isEn ? 'P90–P97 (LGA)' : 'P90–P97 (Thai to / LGA)';
    case 'above_p97':
      return isEn ? '> P97 (Macrosomia Risk)' : '> P97 (Nguy cơ Macrosomia)';
    default:
      return isEn ? 'Unclassified' : 'Chưa phân loại';
  }
}

interface TrajectoryDeltaTableProps {
  measurements: TrajectoryPoint[];
  unit: string;
}

export const TrajectoryDeltaTable: React.FC<TrajectoryDeltaTableProps> = ({
  measurements,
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
            <th className="px-3 py-2.5">{isEn ? 'Alert & Classification' : 'Cảnh báo & Phân loại'}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {measurements.map((pt, index) => {
            const severity = resolvePointSeverity(pt);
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
                <td className="px-3 py-2.5 whitespace-nowrap font-bold text-[#275248]">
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
                          ? 'text-amber-700'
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
                  <div className="flex flex-col gap-1">
                    {severity === 'red' ? (
                      <span className="inline-flex w-fit items-center gap-1 rounded-full border border-rose-200 bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                        <AlertTriangle className="h-3 w-3" />
                        Red Flag
                      </span>
                    ) : severity === 'yellow' ? (
                      <span className="inline-flex w-fit items-center gap-1 rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                        <AlertCircle className="h-3 w-3" />
                        Yellow Flag
                      </span>
                    ) : (
                      <span className="inline-flex w-fit items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" />
                        {isEn ? 'Normal' : 'Bình thường'}
                      </span>
                    )}
                    <span className="text-[11px] text-slate-600">
                      {pt.is_trajectory_drop_alert
                        ? isEn
                          ? 'Drop >20 %ile pts'
                          : 'Tụt >20 điểm %ile'
                        : getClassificationLabel(pt.classification, isEn)}
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
