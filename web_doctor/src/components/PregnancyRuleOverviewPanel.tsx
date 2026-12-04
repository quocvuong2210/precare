import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import {
  evaluateBiometricRules,
  fetchProfileRuleEvaluations,
} from '../services/clinicalRule.service';
import { fetchCheckupHistory } from '../services/checkup.service';
import { fetchPregnancyTrajectory } from '../services/trajectory.service';
import { TrajectoryChart } from './TrajectoryChart';
import { MedicalDisclaimerBanner } from './MedicalDisclaimerBanner';
import { enforceMandatoryDisclaimer, sanitizeClinicalDisplayText } from '../lib/clinicalSafety';
import type { ClinicalRuleEvaluateResponse } from '../types/clinicalRule.types';
import type { BiometricMetric, TrajectoryResponse } from '../types/trajectory.types';

type OverviewMetricKey = Exclude<BiometricMetric, 'crl'>;

const OVERVIEW_METRICS: Array<{
  key: OverviewMetricKey;
  label: 'EFW' | 'AC' | 'BPD' | 'HC' | 'FL';
  unit: string;
}> = [
  { key: 'efw', label: 'EFW', unit: 'g' },
  { key: 'ac', label: 'AC', unit: 'mm' },
  { key: 'bpd', label: 'BPD', unit: 'mm' },
  { key: 'hc', label: 'HC', unit: 'mm' },
  { key: 'fl', label: 'FL', unit: 'mm' },
];

interface PercentileCardItem {
  key: OverviewMetricKey;
  label: string;
  percentile: number | null;
  zscore: number | null;
  severity: 'red' | 'yellow' | 'normal' | 'none';
  statusLabel: string;
}

function classifyMetricPercentile(
  key: OverviewMetricKey,
  percentile: number | null,
  isEn: boolean
): { severity: 'red' | 'yellow' | 'normal' | 'none'; statusLabel: string } {
  if (percentile === null) {
    return {
      severity: 'none',
      statusLabel: isEn ? 'No data' : 'Chưa có số liệu',
    };
  }
  if (key === 'efw' || key === 'ac') {
    if (percentile < 3) {
      return {
        severity: 'red',
        statusLabel: isEn ? 'Severe (< P3)' : 'Nguy cơ cao (< P3)',
      };
    }
    if (percentile < 10) {
      return {
        severity: 'yellow',
        statusLabel: isEn ? 'Low (< P10)' : 'Theo dõi thấp (< P10)',
      };
    }
    if (percentile > 90) {
      return {
        severity: 'yellow',
        statusLabel: isEn ? 'High (> P90)' : 'Theo dõi cao (> P90)',
      };
    }
  } else {
    if (percentile < 5) {
      return {
        severity: 'yellow',
        statusLabel: isEn ? 'Low (< P5)' : 'Thấp (< P5)',
      };
    }
    if (percentile > 95) {
      return {
        severity: 'yellow',
        statusLabel: isEn ? 'High (> P95)' : 'Cao (> P95)',
      };
    }
  }
  return {
    severity: 'normal',
    statusLabel: isEn ? 'Normal range' : 'Trong ngưỡng chuẩn',
  };
}

interface PregnancyRuleOverviewPanelProps {
  pregnancyProfileId: string;
  onViewFullCharts?: () => void;
}

export const PregnancyRuleOverviewPanel: React.FC<
  PregnancyRuleOverviewPanelProps
> = ({ pregnancyProfileId, onViewFullCharts }) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const standard = preferences.default_growth_standard;

  const [isLoading, setIsLoading] = useState(true);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [evaluations, setEvaluations] = useState<ClinicalRuleEvaluateResponse[]>(
    []
  );
  const [latestBiometricId, setLatestBiometricId] = useState<string | null>(null);
  const [selectedMetric, setSelectedMetric] =
    useState<OverviewMetricKey>('efw');
  const [trajectory, setTrajectory] = useState<TrajectoryResponse | null>(null);
  const [isChartLoading, setIsChartLoading] = useState(false);

  const loadRuleAndCheckupData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [rulesRes, checkupsRes] = await Promise.allSettled([
        fetchProfileRuleEvaluations(pregnancyProfileId),
        fetchCheckupHistory(pregnancyProfileId),
      ]);

      if (rulesRes.status === 'fulfilled') {
        setEvaluations(rulesRes.value);
      } else {
        setEvaluations([]);
      }

      if (checkupsRes.status === 'fulfilled') {
        const sortedWithBio = [...checkupsRes.value]
          .filter((c) => Boolean(c.biometric_data?.id))
          .sort((a, b) => b.checkup_date.localeCompare(a.checkup_date));
        setLatestBiometricId(sortedWithBio[0]?.biometric_data?.id ?? null);
      } else {
        setLatestBiometricId(null);
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      setErrorMsg(
        e.message ||
          (isEn
            ? 'Unable to load Rule Engine status.'
            : 'Không thể tải trạng thái đánh giá Rule Engine.')
      );
    } finally {
      setIsLoading(false);
    }
  }, [pregnancyProfileId, isEn]);

  const loadOverviewChart = useCallback(async () => {
    setIsChartLoading(true);
    try {
      const data = await fetchPregnancyTrajectory(pregnancyProfileId, {
        metric: selectedMetric,
        standard,
      });
      setTrajectory(data);
    } catch {
      setTrajectory(null);
    } finally {
      setIsChartLoading(false);
    }
  }, [pregnancyProfileId, selectedMetric, standard]);

  useEffect(() => {
    void loadRuleAndCheckupData();
  }, [loadRuleAndCheckupData]);

  useEffect(() => {
    void loadOverviewChart();
  }, [loadOverviewChart]);

  const handleRunEvaluation = async () => {
    if (!latestBiometricId) return;
    setIsEvaluating(true);
    setErrorMsg(null);
    try {
      await evaluateBiometricRules({
        biometric_data_id: latestBiometricId,
        standard,
      });
      await loadRuleAndCheckupData();
    } catch (err: unknown) {
      const e = err as {
        response?: { data?: { detail?: string } };
        message?: string;
      };
      setErrorMsg(
        e.response?.data?.detail ||
          e.message ||
          (isEn
            ? 'Failed to run Rule Engine evaluation.'
            : 'Không thể chạy đánh giá Rule Engine.')
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  const latestEvaluation = evaluations[0] ?? null;

  const percentileCards = useMemo<PercentileCardItem[]>(() => {
    if (!latestEvaluation) return [];
    const mapping: Array<{
      key: OverviewMetricKey;
      label: string;
      p: number | null;
      z: number | null;
    }> = [
      {
        key: 'efw',
        label: 'EFW',
        p: latestEvaluation.efw_percentile,
        z: latestEvaluation.efw_zscore,
      },
      {
        key: 'ac',
        label: 'AC',
        p: latestEvaluation.ac_percentile,
        z: latestEvaluation.ac_zscore,
      },
      {
        key: 'bpd',
        label: 'BPD',
        p: latestEvaluation.bpd_percentile,
        z: latestEvaluation.bpd_zscore,
      },
      {
        key: 'hc',
        label: 'HC',
        p: latestEvaluation.hc_percentile,
        z: latestEvaluation.hc_zscore,
      },
      {
        key: 'fl',
        label: 'FL',
        p: latestEvaluation.fl_percentile,
        z: latestEvaluation.fl_zscore,
      },
    ];

    return mapping.map((item) => {
      const cls = classifyMetricPercentile(item.key, item.p, isEn);
      return {
        key: item.key,
        label: item.label,
        percentile: item.p,
        zscore: item.z,
        severity: cls.severity,
        statusLabel: cls.statusLabel,
      };
    });
  }, [latestEvaluation, isEn]);

  const activeMetricLabel =
    OVERVIEW_METRICS.find((m) => m.key === selectedMetric)?.label ?? 'EFW';

  return (
    <div className="space-y-6">
      {/* 1. Rule Engine Current Clinical Alert & Percentile Cards */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">
                {isEn
                  ? 'Clinical Rule Engine Assessment'
                  : 'Cảnh báo hiện tại từ Rule Engine'}
              </h3>
              <p className="text-xs text-slate-500">
                {isEn
                  ? '3-level fetal biometry & trajectory evaluation'
                  : 'Đánh giá cờ đỏ 3 mức (Xanh / Vàng / Đỏ) theo sinh trắc & quỹ đạo thai kỳ'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {latestBiometricId && (
              <button
                type="button"
                onClick={() => void handleRunEvaluation()}
                disabled={isEvaluating || isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200/70 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isEvaluating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                {latestEvaluation
                  ? isEn
                    ? 'Re-evaluate'
                    : 'Đánh giá lại'
                  : isEn
                    ? 'Run Rule Engine'
                    : 'Chạy đánh giá Rule Engine'}
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {errorMsg}
          </div>
        )}

        {isLoading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
            <span>
              {isEn
                ? 'Loading Rule Engine evaluation...'
                : 'Đang tải đánh giá Rule Engine...'}
            </span>
          </div>
        ) : !latestEvaluation ? (
          /* Empty state when analysis_results is empty — show explicit reason */
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-200/80 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                <Info className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-slate-800">
                  {isEn
                    ? 'No Rule Engine Evaluation Yet'
                    : 'Chưa có đánh giá Rule Engine'}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {latestBiometricId
                    ? isEn
                      ? 'Reason: Biometric measurements from the latest checkup have been recorded, but Rule Engine evaluation has not been triggered yet.'
                      : 'Lý do: Hồ sơ đã ghi nhận chỉ số sinh trắc ở lần khám gần nhất nhưng chưa kích hoạt đánh giá Rule Engine.'
                    : isEn
                      ? 'Reason: No confirmed ultrasound biometric measurements (BPD, HC, AC, FL, EFW) have been recorded for this pregnancy yet.'
                      : 'Lý do: Thai kỳ chưa có dữ liệu sinh trắc siêu âm (BPD, HC, AC, FL, EFW) từ lần khám đã xác nhận để Rule Engine phân tích.'}
                </p>
              </div>
            </div>

            {latestBiometricId && (
              <button
                type="button"
                onClick={() => void handleRunEvaluation()}
                disabled={isEvaluating}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors shadow-sm cursor-pointer shrink-0 disabled:opacity-50"
              >
                {isEvaluating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {isEn ? 'Evaluate Now' : 'Chạy đánh giá ngay'}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Warning Banner */}
            <div
              className={`rounded-2xl p-4 border ${
                latestEvaluation.warning_level === 'red'
                  ? 'bg-[#FFF5F5] border-rose-200 text-rose-900'
                  : latestEvaluation.warning_level === 'yellow'
                    ? 'bg-[#FEFCE8] border-amber-200 text-amber-900'
                    : 'bg-[#F0FDF4] border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  {latestEvaluation.warning_level === 'red' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  ) : latestEvaluation.warning_level === 'yellow' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  )}
                  <span
                    className={`px-2.5 py-0.5 rounded-md text-xs font-bold uppercase tracking-wide ${
                      latestEvaluation.warning_level === 'red'
                        ? 'bg-rose-600 text-white'
                        : latestEvaluation.warning_level === 'yellow'
                          ? 'bg-amber-500 text-white'
                          : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {latestEvaluation.warning_level === 'red'
                      ? isEn
                        ? 'RED ALERT (URGENT)'
                        : 'CẢNH BÁO ĐỎ (CẤP BÁCH)'
                      : latestEvaluation.warning_level === 'yellow'
                        ? isEn
                          ? 'YELLOW ALERT (MONITOR)'
                          : 'CẢNH BÁO VÀNG (THEO DÕI)'
                        : isEn
                          ? 'GREEN (NORMAL)'
                          : 'BÌNH THƯỜNG (XANH)'}
                  </span>
                </div>

                <div className="text-[11px] opacity-75 font-medium">
                  {latestEvaluation.rules_version} ·{' '}
                  {new Date(latestEvaluation.analyzed_at).toLocaleString(
                    isEn ? 'en-US' : 'vi-VN',
                    {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    }
                  )}
                </div>
              </div>

              <p className="text-xs font-medium leading-relaxed">
                {sanitizeClinicalDisplayText(latestEvaluation.explanation_doctor, isEn)}
              </p>

              <p className="text-[11px] opacity-75 mt-2">
                {enforceMandatoryDisclaimer(latestEvaluation.disclaimer_text, isEn)}
              </p>
            </div>

            {/* Biometric Percentile Cards (Abnormal indicators highlighted) */}
            <div>
              <div className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2.5">
                {isEn
                  ? 'Biometric Percentiles (Latest Evaluation)'
                  : 'Bách phân vị các chỉ số sinh trắc (Đánh giá gần nhất)'}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {percentileCards.map((card) => {
                  const isRed = card.severity === 'red';
                  const isYellow = card.severity === 'yellow';
                  const isNormal = card.severity === 'normal';

                  return (
                    <div
                      key={card.key}
                      onClick={() => setSelectedMetric(card.key)}
                      className={`rounded-xl p-3.5 border transition-all cursor-pointer ${
                        isRed
                          ? 'bg-rose-50/90 border-rose-300 ring-1 ring-rose-200'
                          : isYellow
                            ? 'bg-amber-50/90 border-amber-300 ring-1 ring-amber-200'
                            : isNormal
                              ? 'bg-emerald-50/40 border-emerald-200/70 hover:border-teal-300'
                              : 'bg-slate-50 border-slate-200/80'
                      } ${
                        selectedMetric === card.key
                          ? 'shadow-sm outline outline-2 outline-teal-600/30'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700">
                          {card.label}
                        </span>
                        {(isRed || isYellow) && (
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isRed ? 'bg-rose-600' : 'bg-amber-500'
                            }`}
                          />
                        )}
                      </div>

                      <div
                        className={`text-xl font-black mt-1.5 ${
                          isRed
                            ? 'text-rose-700'
                            : isYellow
                              ? 'text-amber-700'
                              : isNormal
                                ? 'text-slate-800'
                                : 'text-slate-400'
                        }`}
                      >
                        {card.percentile !== null
                          ? `P${card.percentile.toFixed(1)}`
                          : '—'}
                      </div>

                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {card.zscore !== null
                          ? `Z = ${card.zscore.toFixed(2)}`
                          : 'Z = —'}
                      </div>

                      <div
                        className={`text-[11px] font-semibold mt-1.5 truncate ${
                          isRed
                            ? 'text-rose-700'
                            : isYellow
                              ? 'text-amber-700'
                              : isNormal
                                ? 'text-emerald-700'
                                : 'text-slate-400'
                        }`}
                        title={card.statusLabel}
                      >
                        {card.statusLabel}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Overview Biometric Trajectory Chart */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">
                {isEn
                  ? 'Overview Growth Trajectory'
                  : 'Biểu đồ chỉ số tăng trưởng (Mức tổng quan)'}
              </h3>
              <p className="text-xs text-slate-500">
                {isEn
                  ? 'Reference bands P3, P10, P50, P90, P97'
                  : 'Hiển thị các dải bách phân vị chuẩn P3, P10, P50, P90, P97'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
              {OVERVIEW_METRICS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setSelectedMetric(m.key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selectedMetric === m.key
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {onViewFullCharts && (
              <button
                type="button"
                onClick={onViewFullCharts}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline px-2 cursor-pointer"
              >
                {isEn ? 'Full Growth Charts →' : 'Xem đầy đủ biểu đồ →'}
              </button>
            )}
          </div>
        </div>

        {isChartLoading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
            <span>
              {isEn ? 'Loading growth chart...' : 'Đang tải biểu đồ tăng trưởng...'}
            </span>
          </div>
        ) : (
          <TrajectoryChart
            trajectory={trajectory}
            biometricType={activeMetricLabel}
          />
        )}
      </div>

      <MedicalDisclaimerBanner compact />
    </div>
  );
};
