import React from 'react';
import { Activity, AlertTriangle, Calendar } from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import type { BiometricSnapshot } from '../types/consultation.types';

interface BiometricSnapshotCardProps {
  snapshot: BiometricSnapshot;
  isOwn?: boolean;
}

export function formatGaDays(gaDays: number): string {
  const safeDays = Math.max(0, Math.floor(gaDays));
  const weeks = Math.floor(safeDays / 7);
  const days = safeDays % 7;
  return `${weeks}w ${days}d`;
}

function formatRecordedDate(isoDate: string, locale: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return parsed.toLocaleDateString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export const BiometricSnapshotCard: React.FC<BiometricSnapshotCardProps> = ({
  snapshot,
  isOwn = false,
}) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const hasAnomalies = snapshot.anomaly_flags.length > 0;

  const metrics: Array<{ label: string; value: string | null; unit: string }> = [
    {
      label: 'EFW',
      value: snapshot.efw_grams !== null ? `${snapshot.efw_grams}` : null,
      unit: 'g',
    },
    {
      label: 'BPD',
      value: snapshot.bpd_mm !== null ? `${snapshot.bpd_mm}` : null,
      unit: 'mm',
    },
    {
      label: 'HC',
      value: snapshot.hc_mm !== null ? `${snapshot.hc_mm}` : null,
      unit: 'mm',
    },
    {
      label: 'AC',
      value: snapshot.ac_mm !== null ? `${snapshot.ac_mm}` : null,
      unit: 'mm',
    },
    {
      label: 'FL',
      value: snapshot.fl_mm !== null ? `${snapshot.fl_mm}` : null,
      unit: 'mm',
    },
    {
      label: 'AFI',
      value: snapshot.afi_cm !== null ? `${snapshot.afi_cm}` : null,
      unit: 'cm',
    },
  ];

  return (
    <div
      className={`rounded-2xl border p-3.5 text-left shadow-2xs max-w-sm ${
        hasAnomalies
          ? 'border-rose-200 bg-rose-50/70'
          : isOwn
            ? 'border-teal-600/30 bg-white text-slate-800'
            : 'border-slate-200 bg-slate-50/80 text-slate-800'
      }`}
    >
      <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-slate-200/80">
        <div className="flex items-center gap-2">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
              hasAnomalies
                ? 'bg-rose-100 text-rose-600'
                : 'bg-teal-50 text-teal-700'
            }`}
          >
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-800">
              {isEn ? 'Fetal biometry' : 'Chỉ số sinh trắc thai nhi'}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-slate-500">
              <Calendar className="w-3 h-3" />
              <span>{formatRecordedDate(snapshot.recorded_at, isEn ? 'en-US' : 'vi-VN')}</span>
            </div>
          </div>
        </div>

        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#4D7D74] text-white shrink-0">
          GA {formatGaDays(snapshot.ga_days)}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-2.5">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="rounded-xl bg-white border border-slate-200/70 px-2.5 py-1.5"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {m.label}
            </div>
            <div className="text-xs font-bold text-slate-800 mt-0.5">
              {m.value !== null ? (
                <>
                  {m.value}{' '}
                  <span className="font-medium text-slate-500">{m.unit}</span>
                </>
              ) : (
                <span className="text-slate-400">--</span>
              )}
            </div>
          </div>
        ))}
      </div>

      {hasAnomalies && (
        <div className="mt-2.5 rounded-xl border border-rose-200 bg-rose-100/80 px-2.5 py-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700 mb-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{isEn ? 'Clinical alerts' : 'Cờ cảnh báo lâm sàng'}</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {snapshot.anomaly_flags.map((flag) => (
              <span
                key={flag}
                className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white text-rose-700 border border-rose-200"
              >
                {flag}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
