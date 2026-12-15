import React, { useEffect, useRef, useState } from 'react';
import { useSettings } from '../../context/SettingsContext';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Stethoscope,
  Activity,
  Layers,
  Sparkles,
  Edit3,
  Calendar,
  UserCheck,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Trash2,
  Loader2,
  X,
} from 'lucide-react';
import { BiometricMetric, DocumentExtractionData, UploadFileItem } from './mockOcrData';
import { DocumentViewer } from './DocumentViewer';
import {
  getConfidenceTone,
  getExtractionBadgeInfo,
  isFastPathExtraction,
} from '../../lib/extractionDisplay';
import {
  computeExpectedGaDays,
  computeRuleEngineFlags,
  evaluateGaMismatch,
  evaluateLmsClassification,
  evaluateNonLmsMetric,
  formatPercentileLabel,
  formatStandardRange,
  NonLmsMetricCode,
  parseGestationalAgeDays,
} from '../../lib/biometricReference';
import { evaluateGrowthBatch } from '../../services/growthReference.service';
import type { GrowthBiometricMetric } from '../../types/growthReference.types';

const LMS_METRIC_CODES = ['BPD', 'HC', 'AC', 'FL', 'EFW', 'CRL'] as const;
type LmsMetricCode = (typeof LMS_METRIC_CODES)[number];

const NON_LMS_METRIC_CODES: readonly NonLmsMetricCode[] = ['FHR', 'AFI', 'NT'];

function isLmsCode(code: BiometricMetric['code']): code is LmsMetricCode {
  return (LMS_METRIC_CODES as readonly string[]).includes(code);
}

function isNonLmsCode(code: BiometricMetric['code']): code is NonLmsMetricCode {
  return (NON_LMS_METRIC_CODES as readonly string[]).includes(code);
}

interface Step2ReviewProps {
  files: UploadFileItem[];
  activeFileIndex: number;
  onSelectFileIndex: (index: number) => void;
  extractionData: DocumentExtractionData;
  onUpdateExtractionData: (data: DocumentExtractionData) => void;
  onBackToStep1: () => void;
  onBackToQueue?: () => void;
  onDeleteFile?: () => Promise<void> | void;
  isDeletingFile?: boolean;
  onProceedToStep3: () => void;
  patientName?: string;
  profileEdd?: string | null;
  profileGestationalAge?: string;
}

export const Step2Review: React.FC<Step2ReviewProps> = ({
  files,
  activeFileIndex,
  onSelectFileIndex,
  extractionData,
  onUpdateExtractionData,
  onBackToStep1,
  onBackToQueue,
  onDeleteFile,
  isDeletingFile = false,
  onProceedToStep3,
  patientName,
  profileEdd = null,
  profileGestationalAge = '',
}) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  // Collapsible sections state
  const [openSection, setOpenSection] = useState<'vitals' | 'biometrics' | 'labs' | 'conclusions'>('biometrics');
  const [hasModified, setHasModified] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  const activeFileId = files[activeFileIndex]?.id ?? extractionData.fileId;
  const latestExtractionRef = useRef(extractionData);
  latestExtractionRef.current = extractionData;
  const onUpdateRef = useRef(onUpdateExtractionData);
  onUpdateRef.current = onUpdateExtractionData;

  const commitExtractionUpdate = (next: DocumentExtractionData) => {
    latestExtractionRef.current = next;
    onUpdateRef.current(next);
  };

  const lmsValuesKey = LMS_METRIC_CODES.map((code) => {
    const bio = extractionData.biometrics.find((b) => b.code === code);
    return `${code}:${bio?.value ?? ''}`;
  }).join('|');

  const nonLmsValuesKey = NON_LMS_METRIC_CODES.map((code) => {
    const bio = extractionData.biometrics.find((b) => b.code === code);
    return `${code}:${bio?.value ?? ''}:${bio?.unit ?? ''}`;
  }).join('|');

  // Synchronously evaluate non-LMS metrics (FHR, AFI, NT)
  useEffect(() => {
    const current = latestExtractionRef.current;
    const gaDays = parseGestationalAgeDays(current.gestationalAgeFormatted || '');
    let changed = false;

    const nextBiometrics = current.biometrics.map((m) => {
      if (!isNonLmsCode(m.code)) return m;
      const numericValue =
        m.code === 'AFI' && m.unit === 'mm' ? m.value / 10 : m.value;
      const evaluated = evaluateNonLmsMetric(m.code, gaDays, numericValue);
      if (
        m.standardRange === evaluated.standardRange &&
        m.percentile === evaluated.badge
      ) {
        return m;
      }
      changed = true;
      return {
        ...m,
        standardRange: evaluated.standardRange,
        percentile: evaluated.badge,
      };
    });

    if (changed) {
      commitExtractionUpdate({
        ...current,
        biometrics: nextBiometrics,
      });
    }
  }, [activeFileId, extractionData.gestationalAgeFormatted, nonLmsValuesKey]);

  // Debounced (300ms) LMS biometric evaluation against backend growth references
  useEffect(() => {
    const current = latestExtractionRef.current;
    const gaDays = parseGestationalAgeDays(current.gestationalAgeFormatted || '');

    if (gaDays === null || gaDays < 14 || gaDays > 310) {
      const nextRange = gaDays === null ? 'Cần tuổi thai' : 'Ngoài cửa sổ đo';
      const nextPct = '--';
      let changed = false;
      const nextBiometrics = current.biometrics.map((m) => {
        if (!isLmsCode(m.code)) return m;
        if (m.standardRange === nextRange && m.percentile === nextPct) return m;
        changed = true;
        return { ...m, standardRange: nextRange, percentile: nextPct };
      });
      if (changed) {
        commitExtractionUpdate({ ...current, biometrics: nextBiometrics });
      }
      return;
    }

    let loadingChanged = false;
    const loadingBiometrics = current.biometrics.map((m) => {
      if (!isLmsCode(m.code)) return m;
      if (m.standardRange === 'Đang tính...') return m;
      loadingChanged = true;
      return { ...m, standardRange: 'Đang tính...' };
    });
    if (loadingChanged) {
      commitExtractionUpdate({ ...current, biometrics: loadingBiometrics });
    }

    const controller = new AbortController();
    const metrics: Partial<Record<GrowthBiometricMetric, number | null>> = {};
    for (const code of LMS_METRIC_CODES) {
      const bio = current.biometrics.find((b) => b.code === code);
      const key = code.toLowerCase() as GrowthBiometricMetric;
      metrics[key] =
        bio && Number.isFinite(bio.value) && bio.value > 0 ? bio.value : null;
    }

    const timer = window.setTimeout(async () => {
      try {
        const response = await evaluateGrowthBatch(
          {
            ga_days: gaDays,
            standard: 'intergrowth_21st',
            metrics,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;

        const latest = latestExtractionRef.current;
        let changed = false;
        const nextBiometrics = latest.biometrics.map((m) => {
          if (!isLmsCode(m.code)) return m;
          const res =
            response.results[m.code.toLowerCase() as GrowthBiometricMetric];
          if (
            !res ||
            !res.available ||
            res.p10 == null ||
            res.p90 == null ||
            !res.unit
          ) {
            const nextRange = 'Ngoài cửa sổ đo';
            const nextPct = '--';
            if (m.standardRange === nextRange && m.percentile === nextPct) {
              return m;
            }
            changed = true;
            return { ...m, standardRange: nextRange, percentile: nextPct };
          }
          const nextRange = formatStandardRange(res.p10, res.p90, res.unit);
          const nextPct = formatPercentileLabel(res.percentile, m.value);
          const nextAssessment = evaluateLmsClassification(
            m.label,
            res.percentile,
            m.value,
          ).assessment;
          if (
            m.standardRange === nextRange &&
            m.percentile === nextPct &&
            m.assessment === nextAssessment
          ) {
            return m;
          }
          changed = true;
          return {
            ...m,
            standardRange: nextRange,
            percentile: nextPct,
            assessment: nextAssessment,
          };
        });

        if (changed) {
          commitExtractionUpdate({ ...latest, biometrics: nextBiometrics });
        }
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          (err instanceof Error &&
            (err.name === 'AbortError' || err.name === 'CanceledError'))
        ) {
          return;
        }
        const latest = latestExtractionRef.current;
        let changed = false;
        const nextBiometrics = latest.biometrics.map((m) => {
          if (!isLmsCode(m.code)) return m;
          const nextRange = 'Không thể tính chuẩn';
          const nextPct = '--';
          if (m.standardRange === nextRange && m.percentile === nextPct) {
            return m;
          }
          changed = true;
          return { ...m, standardRange: nextRange, percentile: nextPct };
        });
        if (changed) {
          commitExtractionUpdate({ ...latest, biometrics: nextBiometrics });
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeFileId, extractionData.gestationalAgeFormatted, lmsValuesKey]);

  const formattedVisitDate = (() => {
    if (!extractionData.visitDate) return (isEn ? "Unknown date" : "Chưa rõ ngày");
    const m = extractionData.visitDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : extractionData.visitDate;
  })();

  const vitalsFilledCount = [
    extractionData.vitals.bloodPressureSystolic > 0 && extractionData.vitals.bloodPressureDiastolic > 0,
    extractionData.vitals.weightKg > 0,
    extractionData.vitals.heartRateBpm > 0,
    extractionData.vitals.temperatureC > 0,
    extractionData.vitals.bmi > 0,
  ].filter(Boolean).length;

  const bioFilledCount = extractionData.biometrics.filter((b) => b.value > 0).length;
  const labsFilledCount = extractionData.labs.filter((l) => Boolean(l.value && l.value.trim())).length;

  // Field change handlers
  const handleVitalChange = (field: keyof DocumentExtractionData['vitals'], value: number) => {
    onUpdateExtractionData({
      ...extractionData,
      vitals: {
        ...extractionData.vitals,
        [field]: value,
      },
    });
    setHasModified(true);
  };

  const handleBiometricChange = (code: string, value: number) => {
    onUpdateExtractionData({
      ...extractionData,
      biometrics: extractionData.biometrics.map((m) =>
        m.code === code ? { ...m, value } : m
      ),
    });
    setHasModified(true);
  };

  const handleLabChange = (code: string, value: string) => {
    onUpdateExtractionData({
      ...extractionData,
      labs: extractionData.labs.map((l) =>
        l.code === code ? { ...l, value } : l
      ),
    });
    setHasModified(true);
  };

  const handleConclusionChange = (
    field: keyof DocumentExtractionData['conclusions'],
    value: string
  ) => {
    onUpdateExtractionData({
      ...extractionData,
      conclusions: {
        ...extractionData.conclusions,
        [field]: value,
      },
    });
    setHasModified(true);
  };

  const isBatch = files.length > 1;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header & Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {onBackToQueue && (
            <button
              type="button"
              onClick={onBackToQueue}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200/80 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 text-slate-500" />
              <span>{isEn ? "Back to queue" : "Quay lại hàng đợi"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBackToStep1}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200/80 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>{onBackToQueue ? (isEn ? "Replace or reupload file (step 1)" : "Thay thế / Tải lại tệp (Bước 1)") : (isEn ? "Back to step 1 (upload)" : "Quay lại Bước 1 (Tải tệp)")}</span>
          </button>
          {onDeleteFile && (
            <button
              type="button"
              onClick={() => setIsDeleteConfirmOpen(true)}
              disabled={isDeletingFile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50/80 border border-rose-200 hover:bg-rose-100 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
              <span>{isEn ? "Delete this document" : "Xóa phiếu này"}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {extractionData.isManualEntry ? (
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200 flex items-center gap-1.5">
              <Edit3 className="w-3.5 h-3.5 text-rose-600" />
              {isEn ? "Manual entry (OCR failed)" : "Chế độ nhập tay (OCR thất bại)"}
            </span>
          ) : (() => {
            const badge = getExtractionBadgeInfo(
              extractionData.extractionMethod,
              extractionData.ocrConfidence
            );
            const pillClass =
              badge.mode === 'fast_path'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : badge.tone === 'low'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : badge.tone === 'warning'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-teal-50 text-[#275248] border-teal-200/80';
            return (
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold border ${pillClass}`}
              >
                {badge.label}
              </span>
            );
          })()}
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1">
            <Edit3 className="w-3.5 h-3.5 text-amber-600" />
            {extractionData.isManualEntry ? (isEn ? "Awaiting manual entry" : "Chờ bác sĩ nhập liệu") : (isEn ? "Awaiting physician review" : "Chờ bác sĩ đối chiếu")}
          </span>
        </div>
      </div>

      {/* Main Title */}
      <div>
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          {extractionData.isManualEntry
            ? (isEn ? "Enter prenatal measurements manually (OCR failed)" : "Nhập tay chỉ số khám thai (OCR thất bại)")
            : (isEn ? "Review AI-extracted data" : "Đối chiếu dữ liệu trích xuất AI")}
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          {extractionData.isManualEntry
            ? (isEn ? "Use the original document on the left to enter vital signs, fetal biometry, lab results, and findings before saving." : "Quan sát tài liệu gốc bên trái và nhập đầy đủ sinh hiệu, sinh trắc học thai nhi, xét nghiệm & kết luận trước khi lưu.")
            : (isEn ? "Compare the extracted results with the original document before syncing to the medical record." : "Kiểm tra trực tiếp kết quả bóc tách tự động so với tài liệu gốc trước khi đồng bộ vào bệnh án điện tử.")}
        </p>
      </div>

      {/* 3-Step Stepper Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Step 1: Completed */}
        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white border border-emerald-200 shadow-2xs">
          <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
            ✓
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-800">{isEn ? "1. Choose and upload files" : "1. Chọn & tải tệp"}</div>
            <div className="text-[10px] text-emerald-700 font-semibold truncate">{isEn ? `Complete (${files.length} files)` : `Đã xong (${files.length} tệp)`}</div>
          </div>
        </div>

        {/* Step 2: Active */}
        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white border-2 border-[#275248] shadow-xs">
          <div className="w-7 h-7 rounded-full bg-[#275248] text-white flex items-center justify-center text-xs font-bold shrink-0">
            2
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#275248]">{isEn ? "2. Process and reconcile files" : "2. Xử lý & đối chiếu tài liệu"}</div>
            <div className="text-[10px] text-slate-500 truncate">{isEn ? "OCR and RACA-Net review" : "Đối chiếu OCR & RACA-Net"}</div>
          </div>
        </div>

        {/* Step 3: Pending */}
        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white border border-slate-200/80 opacity-70">
          <div className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center text-xs font-bold shrink-0">
            3
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-700">{isEn ? "3. Review and confirm" : "3. Kiểm tra & xác nhận"}</div>
            <div className="text-[10px] text-slate-400 truncate">{isEn ? "Sign and sync the medical record" : "Ký số & đồng bộ bệnh án"}</div>
          </div>
        </div>
      </div>

      {/* BATCH MODE TOOLBAR (Shown when multiple files uploaded) */}
      {isBatch && (
        <div className="p-4 bg-white rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-teal-700" />
              <span className="font-bold text-slate-800">
                {isEn ? "Batch review" : "Chế độ duyệt hàng loạt (Batch Review)"}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-600 font-medium">
                {isEn ? 'File' : 'Đang xử lý tệp'} {activeFileIndex + 1} / {files.length}
              </span>
            </div>

            {/* Quick switcher buttons */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSelectFileIndex(Math.max(0, activeFileIndex - 1))}
                disabled={activeFileIndex === 0}
                className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 border border-slate-200 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
              >
                {isEn ? "Previous file" : "Tệp trước"}
              </button>
              <button
                type="button"
                onClick={() =>
                  onSelectFileIndex(Math.min(files.length - 1, activeFileIndex + 1))
                }
                disabled={activeFileIndex >= files.length - 1}
                className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 border border-slate-200 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
              >
                {isEn ? "Next file" : "Tệp sau"}
              </button>
            </div>
          </div>

          {/* File Switcher Cards Carousel / Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {files.map((file, idx) => {
              const isSelected = idx === activeFileIndex;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onSelectFileIndex(idx)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-all border shrink-0 text-left cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/70 border-[#275248] ring-1 ring-[#275248] font-bold text-slate-900'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 ${
                      isSelected
                        ? 'bg-[#275248] text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {idx + 1}
                  </div>
                  <div className="min-w-0 max-w-[160px] truncate">
                    <div className="truncate">{file.name}</div>
                    <div className="text-[10px] text-slate-400 font-normal">
                      {file.sizeFormatted}
                    </div>
                  </div>
                  {isSelected && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* SPLIT VIEW: Left Original Document Viewer + Right Verification & Editing Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (5 cols on lg, 6 cols on xl): Original Document Viewer */}
        <div className="lg:col-span-5 xl:col-span-6 h-[820px] sticky top-6">
          <DocumentViewer
            data={extractionData}
            patientName={patientName}
          />
        </div>

        {/* Right Column (7 cols on lg, 6 cols on xl): Verification & Editing Forms */}
        <div className="lg:col-span-7 xl:col-span-6 space-y-5">
          {/* 1. Visit Grouping Rules ("Ghép phiên khám / Nhóm lần khám") */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#275248]" />
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  {isEn ? "Group with a visit" : "Quy tắc ghép phiên khám (Visit Grouping)"}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-600">
                  {isEn ? "Visit date:" : "Ngày khám:"}
                </label>
                <input
                  type="date"
                  aria-label={isEn ? "Visit date" : "Ngày khám thực hiện"}
                  max={new Date().toISOString().slice(0, 10)}
                  value={extractionData.visitDate}
                  onChange={(e) =>
                    onUpdateExtractionData({
                      ...extractionData,
                      visitDate: e.target.value,
                    })
                  }
                  className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50/70 text-[11px] font-bold text-emerald-900 outline-none focus:bg-white focus:border-[#275248]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label
                className={`p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                  extractionData.groupingOption === 'merge_existing'
                    ? 'border-[#275248] bg-teal-50/40 text-slate-900 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                }`}
              >
                <input
                  type="radio"
                  name="grouping_option"
                  checked={extractionData.groupingOption === 'merge_existing'}
                  onChange={() =>
                    onUpdateExtractionData({
                      ...extractionData,
                      groupingOption: 'merge_existing',
                    })
                  }
                  className="mt-0.5 accent-[#275248]"
                />
                <div>
                  <div className="font-bold text-slate-900">
                    {isEn ? "Link to the current visit" : "Ghép vào lần khám hiện tại"}
                  </div>
                  <div className="text-[10px] text-slate-500 font-normal mt-0.5">
                    {formattedVisitDate} • {extractionData.gestationalAgeFormatted || (isEn ? "Gestational age unknown" : "Chưa xác định tuổi thai")}
                  </div>
                </div>
              </label>

              <label
                className={`p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                  extractionData.groupingOption === 'create_new'
                    ? 'border-[#275248] bg-teal-50/40 text-slate-900 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                }`}
              >
                <input
                  type="radio"
                  name="grouping_option"
                  checked={extractionData.groupingOption === 'create_new'}
                  onChange={() =>
                    onUpdateExtractionData({
                      ...extractionData,
                      groupingOption: 'create_new',
                    })
                  }
                  className="mt-0.5 accent-[#275248]"
                />
                <div>
                  <div className="font-bold text-slate-900">
                    {isEn ? "Create a new visit" : "Tạo phiên khám mới độc lập"}
                  </div>
                  <div className="text-[10px] text-slate-500 font-normal mt-0.5">
                    {isEn ? "Save as a separate clinical visit" : "Ghi nhận như một lượt khám lâm sàng riêng biệt"}
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* 1.5. GA Mismatch Warning Banner (Profile GA vs OCR Document GA) */}
          {(() => {
            const docGaDays = parseGestationalAgeDays(
              extractionData.gestationalAgeFormatted || '',
            );
            const expectedGaDays =
              computeExpectedGaDays(profileEdd, extractionData.visitDate) ??
              parseGestationalAgeDays(profileGestationalAge || '');
            const mismatch = evaluateGaMismatch(docGaDays, expectedGaDays);
            if (!mismatch) return null;
            const isHigh = mismatch.severity === 'high';
            return (
              <div
                className={`rounded-2xl p-4 border shadow-xs space-y-2 ${
                  isHigh
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-tight">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      isHigh ? 'text-rose-600' : 'text-amber-600'
                    }`}
                  />
                  <span>
                    {isHigh
                      ? 'CẢNH BÁO LỆCH TUỔI THAI NGHIÊM TRỌNG (KHÁC QUÝ / >= 4 TUẦN)'
                      : 'LƯU Ý LỆCH TUỔI THAI (> 2 TUẦN)'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed font-medium">
                  {mismatch.message}
                </p>
              </div>
            );
          })()}

          {/* 2. Rule Engine Clinical Screening Card (Deterministic Hadlock/Obstetric Rules) */}
          {(() => {
            const gaDays = parseGestationalAgeDays(
              extractionData.gestationalAgeFormatted || '',
            );
            const flags = computeRuleEngineFlags(
              extractionData.biometrics,
              gaDays,
            );

            const hasFlags = flags.length > 0;
            const hasAnyBio = extractionData.biometrics.some((b) => b.value > 0);
            if (!hasAnyBio && !hasFlags) return null;

            return (
              <div
                className={`rounded-2xl p-5 border shadow-xs space-y-3 ${
                  hasFlags
                    ? 'bg-rose-50/80 border-rose-300'
                    : 'bg-emerald-50/70 border-emerald-200'
                }`}
              >
                <div
                  className={`flex items-center justify-between pb-2 border-b ${
                    hasFlags ? 'border-rose-200' : 'border-emerald-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {hasFlags ? (
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <h3
                      className={`text-xs font-bold uppercase tracking-tight ${
                        hasFlags ? 'text-rose-900' : 'text-emerald-900'
                      }`}
                    >
                      {hasFlags
                        ? (isEn ? "CLINICAL RULE ENGINE ALERT" : "CẢNH BÁO RULE ENGINE LÂM SÀNG")
                        : (isEn ? "RULE ENGINE: VALUES WITHIN THRESHOLDS" : "RULE ENGINE: CHỈ SỐ TRONG NGƯỠNG AN TOÀN")}
                    </h3>
                  </div>
                  <span
                    className={`text-[10px] font-black tracking-wider px-2 py-0.5 rounded ${
                      hasFlags
                        ? 'bg-rose-200 text-rose-900'
                        : 'bg-emerald-200 text-emerald-900'
                    }`}
                  >
                    Rule Engine
                  </span>
                </div>

                {hasFlags ? (
                  <ul className="space-y-1 text-xs text-rose-900 font-medium list-disc pl-4">
                    {flags.map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-emerald-900 leading-relaxed font-medium">
                    {isEn ? "No acute red flags were found for NT, AFI, or FHR. Full Hadlock IV percentile and RACA-Net analysis runs after confirmation in step 3." : "Các chỉ số sinh trắc học hiện tại không ghi nhận cờ đỏ ngưỡng cấp tính (NT, AFI, FHR). Phân tích bách phân vị Hadlock IV & RACA-Net đầy đủ sẽ được thực hiện khi xác nhận lưu ở Bước 3."}
                  </p>
                )}
              </div>
            );
          })()}

          {/* 3. Editable Verification Forms */}
          <div className="space-y-4">
            {/* Section I: Thông tin khám & Sinh hiệu */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  setOpenSection(openSection === 'vitals' ? 'biometrics' : 'vitals')
                }
                className="w-full flex items-center justify-between p-4 bg-slate-50/70 hover:bg-slate-100/60 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-teal-50 text-[#275248] text-xs font-bold flex items-center justify-center">
                    I
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      {isEn ? "Visit details and vital signs" : "Thông tin khám & Chỉ số sinh hiệu"}
                    </h4>
                    <span className="text-[10px] text-slate-500 font-normal">
                      {isEn ? "Blood pressure, weight, pulse, temperature, BMI" : "Huyết áp, cân nặng, mạch, thân nhiệt, BMI"}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
                    {vitalsFilledCount}/5 {isEn ? 'values available' : 'chỉ số đã có'}
                  </span>
                  {openSection === 'vitals' ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>
              </button>

              {openSection === 'vitals' && (
                <div className="p-5 space-y-4 border-t border-slate-100 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        {isEn ? "Visit date" : "Ngày khám thực hiện"}
                      </label>
                      <input
                        type="date"
                        value={extractionData.visitDate}
                        onChange={(e) =>
                          onUpdateExtractionData({
                            ...extractionData,
                            visitDate: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 outline-none focus:border-[#275248]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        {isEn ? "Ultrasound clinician" : "Bác sĩ thực hiện siêu âm"}
                      </label>
                      <input
                        type="text"
                        value={extractionData.doctorPerformer}
                        onChange={(e) =>
                          onUpdateExtractionData({
                            ...extractionData,
                            doctorPerformer: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 outline-none focus:border-[#275248]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                    {/* Huyết áp (Tâm thu / Tâm trương) */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1 whitespace-nowrap">
                        {isEn ? "Blood pressure (systolic / diastolic)" : "Huyết áp (Tâm thu / Tâm trương)"}
                      </label>
                      <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white focus-within:border-[#275248] focus-within:ring-1 focus-within:ring-[#275248] transition-colors">
                        <input
                          type="number"
                          aria-label={isEn ? "Systolic blood pressure" : "Huyết áp tâm thu"}
                          value={extractionData.vitals.bloodPressureSystolic}
                          onChange={(e) =>
                            handleVitalChange(
                              'bloodPressureSystolic',
                              Number(e.target.value)
                            )
                          }
                          className="w-full min-w-0 text-xs font-bold text-slate-800 text-left outline-none bg-transparent"
                        />
                        <span className="text-slate-300 font-bold select-none">/</span>
                        <input
                          type="number"
                          aria-label={isEn ? "Diastolic blood pressure" : "Huyết áp tâm trương"}
                          value={extractionData.vitals.bloodPressureDiastolic}
                          onChange={(e) =>
                            handleVitalChange(
                              'bloodPressureDiastolic',
                              Number(e.target.value)
                            )
                          }
                          className="w-full min-w-0 text-xs font-bold text-slate-800 text-left outline-none bg-transparent"
                        />
                        <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                          mmHg
                        </span>
                      </div>
                    </div>

                    {/* Cân nặng */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1 whitespace-nowrap">
                        {isEn ? "Weight" : "Cân nặng"}
                      </label>
                      <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white focus-within:border-[#275248] focus-within:ring-1 focus-within:ring-[#275248] transition-colors">
                        <input
                          type="number"
                          step="0.1"
                          aria-label={isEn ? "Weight" : "Cân nặng"}
                          value={extractionData.vitals.weightKg}
                          onChange={(e) =>
                            handleVitalChange('weightKg', Number(e.target.value))
                          }
                          className="w-full min-w-0 text-xs font-bold text-slate-800 text-left outline-none bg-transparent"
                        />
                        <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                          kg
                        </span>
                      </div>
                    </div>

                    {/* Mạch */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1 whitespace-nowrap">
                        {isEn ? "Pulse" : "Mạch"}
                      </label>
                      <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white focus-within:border-[#275248] focus-within:ring-1 focus-within:ring-[#275248] transition-colors">
                        <input
                          type="number"
                          aria-label={isEn ? "Pulse" : "Mạch"}
                          value={extractionData.vitals.heartRateBpm}
                          onChange={(e) =>
                            handleVitalChange(
                              'heartRateBpm',
                              Number(e.target.value)
                            )
                          }
                          className="w-full min-w-0 text-xs font-bold text-slate-800 text-left outline-none bg-transparent"
                        />
                        <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                          bpm
                        </span>
                      </div>
                    </div>

                    {/* Thân nhiệt */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1 whitespace-nowrap">
                        {isEn ? "Temperature" : "Thân nhiệt"}
                      </label>
                      <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white focus-within:border-[#275248] focus-within:ring-1 focus-within:ring-[#275248] transition-colors">
                        <input
                          type="number"
                          step="0.1"
                          aria-label={isEn ? "Temperature" : "Thân nhiệt"}
                          value={extractionData.vitals.temperatureC}
                          onChange={(e) =>
                            handleVitalChange(
                              'temperatureC',
                              Number(e.target.value)
                            )
                          }
                          className="w-full min-w-0 text-xs font-bold text-slate-800 text-left outline-none bg-transparent"
                        />
                        <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                          °C
                        </span>
                      </div>
                    </div>

                    {/* BMI */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1 whitespace-nowrap">
                        {isEn ? "BMI" : "Chỉ số BMI"}
                      </label>
                      <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white focus-within:border-[#275248] focus-within:ring-1 focus-within:ring-[#275248] transition-colors">
                        <input
                          type="number"
                          step="0.1"
                          aria-label={isEn ? "BMI" : "Chỉ số BMI"}
                          value={extractionData.vitals.bmi}
                          onChange={(e) =>
                            handleVitalChange('bmi', Number(e.target.value))
                          }
                          className="w-full min-w-0 text-xs font-bold text-slate-800 text-left outline-none bg-transparent"
                        />
                        <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                          kg/m²
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Section II: Sinh trắc học thai nhi 4D (Core Section) */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  setOpenSection(
                    openSection === 'biometrics' ? 'vitals' : 'biometrics'
                  )
                }
                className="w-full flex items-center justify-between p-4 bg-slate-50/70 hover:bg-slate-100/60 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-teal-50 text-[#275248] text-xs font-bold flex items-center justify-center">
                    II
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      {isEn ? "Fetal biometry (32-week 4D ultrasound)" : "Sinh trắc học thai nhi (Siêu âm 4D Tuần 32)"}
                    </h4>
                    <span className="text-[10px] text-slate-500 font-normal">
                      BPD, HC, AC, FL, EFW (Hadlock IV), AFI
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
                    {bioFilledCount}/{extractionData.biometrics.length} {isEn ? 'values extracted' : 'chỉ số đã trích xuất'}
                  </span>
                  {openSection === 'biometrics' ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>
              </button>

              {openSection === 'biometrics' && (
                <div className="p-5 space-y-3 border-t border-slate-100 text-xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-500 text-[11px] font-semibold">
                          <th className="py-2.5 px-2">{isEn ? "Biometric measurement" : "Chỉ số sinh trắc"}</th>
                          <th className="py-2.5 px-2 text-center">{isEn ? "Reviewed value" : "Giá trị hiệu chỉnh"}</th>
                          <th className="py-2.5 px-2 text-center">{isEn ? "Reference range" : "Khoảng chuẩn"}</th>
                          <th className="py-2.5 px-2 text-center">{isEn ? "Percentile" : "Bách phân vị"}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {extractionData.biometrics.map((metric) => (
                          <tr
                            key={metric.code}
                            className="hover:bg-slate-50/70 transition-colors"
                          >
                            <td className="py-3 px-2 font-bold text-slate-800">
                              {metric.label}
                            </td>
                            <td className="py-3 px-2 text-center">
                              <div className="inline-flex items-center gap-1.5">
                                <input
                                  type="number"
                                  value={metric.value}
                                  onChange={(e) =>
                                    handleBiometricChange(
                                      metric.code,
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-20 px-2 py-1 rounded-lg border border-slate-200 text-xs font-black text-slate-900 text-center outline-none focus:border-[#275248] focus:ring-1 focus:ring-[#275248]"
                                />
                                <span className="text-[10px] text-slate-500 font-medium">
                                  {metric.unit}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-2 text-center text-slate-500 text-[11px]">
                              {metric.standardRange}
                            </td>
                            <td className="py-3 px-2 text-center">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200/60">
                                {metric.percentile}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Section III: Xét nghiệm Huyết học & Nước tiểu */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  setOpenSection(openSection === 'labs' ? 'biometrics' : 'labs')
                }
                className="w-full flex items-center justify-between p-4 bg-slate-50/70 hover:bg-slate-100/60 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-teal-50 text-[#275248] text-xs font-bold flex items-center justify-center">
                    III
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      {isEn ? "Blood tests and urinalysis" : "Xét nghiệm huyết học & Sinh hóa nước tiểu"}
                    </h4>
                    <span className="text-[10px] text-slate-500 font-normal">
                      {isEn ? "Hemoglobin, blood glucose, urine protein, pH, leukocytes" : "Huyết sắc tố, đường huyết, protein niệu, pH, bạch cầu"}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                    {labsFilledCount}/{extractionData.labs.length} {isEn ? 'values available' : 'chỉ số đã có'}
                  </span>
                  {openSection === 'labs' ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>
              </button>

              {openSection === 'labs' && (
                <div className="p-5 space-y-3 border-t border-slate-100 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {extractionData.labs.map((lab) => (
                      <div
                        key={lab.code}
                        className={`p-3 rounded-xl border space-y-1.5 ${
                          lab.isAbnormal
                            ? 'bg-amber-50/70 border-amber-300'
                            : 'bg-slate-50/60 border-slate-200/80'
                        }`}
                      >
                        <div className="flex justify-between items-start">
                          <div>
                            <div className="font-bold text-slate-800">
                              {lab.label}
                            </div>
                            {lab.sublabel && (
                              <div className="text-[10px] text-slate-400">
                                {lab.sublabel}
                              </div>
                            )}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              lab.isAbnormal
                                ? 'bg-amber-200 text-amber-900'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {lab.status}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={lab.value}
                            onChange={(e) =>
                              handleLabChange(lab.code, e.target.value)
                            }
                            className="w-24 px-2 py-1 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-white"
                          />
                          <span className="text-[11px] text-slate-500 font-medium">
                            {lab.unit}
                          </span>
                          <span className="text-[10px] text-slate-400 ml-auto">
                            [{lab.normalRange}]
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Section IV: Kết luận chuyên môn & Dặn dò điều trị */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  setOpenSection(
                    openSection === 'conclusions' ? 'biometrics' : 'conclusions'
                  )
                }
                className="w-full flex items-center justify-between p-4 bg-slate-50/70 hover:bg-slate-100/60 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-teal-50 text-[#275248] text-xs font-bold flex items-center justify-center">
                    IV
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      {isEn ? "Clinical findings and care instructions" : "Kết luận chuyên môn & Dặn dò điều trị"}
                    </h4>
                    <span className="text-[10px] text-slate-500 font-normal">
                      {isEn ? "Fetal status, blood pressure monitoring, and follow-up" : "Tình trạng thai, theo dõi huyết áp & lịch tái khám"}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded">
                    {isEn ? "Normalized" : "Đã chuẩn hóa"}
                  </span>
                  {openSection === 'conclusions' ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>
              </button>

              {openSection === 'conclusions' && (
                <div className="p-5 space-y-3.5 border-t border-slate-100 text-xs">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      {isEn ? "1. Fetal and placental status" : "1. Tình trạng thai & Bánh nhau"}
                    </label>
                    <textarea
                      rows={2}
                      value={extractionData.conclusions.fetalCondition}
                      onChange={(e) =>
                        handleConclusionChange('fetalCondition', e.target.value)
                      }
                      className="w-full p-2.5 rounded-xl border border-slate-200 text-xs font-normal text-slate-800 outline-none focus:border-[#275248]"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      {isEn ? "2. Medical notes and patient guidance" : "2. Lưu ý y khoa & Hướng dẫn mẹ bầu"}
                    </label>
                    <textarea
                      rows={2}
                      value={extractionData.conclusions.maternalNotes}
                      onChange={(e) =>
                        handleConclusionChange('maternalNotes', e.target.value)
                      }
                      className="w-full p-2.5 rounded-xl border border-slate-200 text-xs font-normal text-slate-800 outline-none focus:border-[#275248]"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      {isEn ? "3. Follow-up and warning signs" : "3. Hẹn tái khám & Dấu hiệu cảnh báo"}
                    </label>
                    <input
                      type="text"
                      value={extractionData.conclusions.followUpAdvice}
                      onChange={(e) =>
                        handleConclusionChange('followUpAdvice', e.target.value)
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-normal text-slate-800 outline-none focus:border-[#275248]"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {isDeleteConfirmOpen && onDeleteFile &&
        createPortal(
          <div className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {isEn ? "Remove this document from the queue?" : "Xóa phiếu khỏi hàng đợi tiếp nhận?"}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {isEn ? "This removes the original file and its unapproved extraction data." : "Thao tác này sẽ xóa tệp gốc và dữ liệu trích xuất chưa phê duyệt."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(false)}
                disabled={isDeletingFile}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700">
              <div className="font-semibold text-slate-900 truncate">{extractionData.fileName}</div>
              {patientName && (
                <div className="text-[11px] text-slate-500 mt-0.5">Thai phụ: {patientName}</div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(false)}
                disabled={isDeletingFile}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isEn ? "Cancel" : "Hủy"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteFile();
                  setIsDeleteConfirmOpen(false);
                }}
                disabled={isDeletingFile}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors shadow-xs cursor-pointer disabled:opacity-60"
              >
                {isDeletingFile ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isEn ? "Deleting…" : "Đang xóa..."}</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isEn ? "Confirm deletion" : "Xác nhận xóa"}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Bottom Sticky Action Bar */}
      <div className="pt-4 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToStep1}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>{isEn ? "Back to step 1 (upload)" : "Quay lại Bước 1 (Tải tệp)"}</span>
        </button>

        <div className="flex items-center gap-3">
          {hasModified && (
            <span className="text-[11px] text-amber-700 font-medium">
              {isEn ? "* Some values were manually edited by the doctor" : "* Có thông số đã được bác sĩ hiệu chỉnh thủ công"}
            </span>
          )}

          <button
            type="button"
            onClick={onProceedToStep3}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-[#275248] hover:bg-[#1f423a] shadow-sm transition-all cursor-pointer"
          >
            <span>{isEn ? "Continue to step 3 (review and confirm)" : "Tiếp tục: Kiểm tra & Xác nhận (Bước 3)"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
