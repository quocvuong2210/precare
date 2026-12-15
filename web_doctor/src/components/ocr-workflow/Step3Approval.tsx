import { useSettings } from '../../context/SettingsContext';
import React, { useState } from 'react';
import {
  ChevronLeft,
  CheckCircle2,
  AlertTriangle,
  FileText,
  ShieldCheck,
  Eye,
  Check,
  Send,
  Lock,
  Sparkles,
  ArrowRight,
  Stethoscope,
  X,
} from 'lucide-react';
import { DocumentExtractionData } from './mockOcrData';
import { DocumentViewer } from './DocumentViewer';
import { getExtractionBadgeInfo } from '../../lib/extractionDisplay';
import {
  computeExpectedGaDays,
  computeRuleEngineFlags,
  evaluateGaMismatch,
  parseGestationalAgeDays,
} from '../../lib/biometricReference';
import { ModalPortal } from '../ui/ModalPortal';

interface Step3ApprovalProps {
  extractionData: DocumentExtractionData;
  onBackToStep2: () => void;
  onConfirmAndSave: () => Promise<void> | void;
  patientName?: string;
  profileEdd?: string | null;
  profileGestationalAge?: string;
}

export const Step3Approval: React.FC<Step3ApprovalProps> = ({
  extractionData,
  onBackToStep2,
  onConfirmAndSave,
  patientName,
  profileEdd = null,
  profileGestationalAge = '',
}) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const [isChecked1, setIsChecked1] = useState(true);
  const [isChecked2, setIsChecked2] = useState(true);
  const [gaMismatchConfirmed, setGaMismatchConfirmed] = useState(false);
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const vitalsFilledCount = [
    extractionData.vitals.bloodPressureSystolic > 0 && extractionData.vitals.bloodPressureDiastolic > 0,
    extractionData.vitals.weightKg > 0,
    extractionData.vitals.heartRateBpm > 0,
    extractionData.vitals.temperatureC > 0,
    extractionData.vitals.bmi > 0,
  ].filter(Boolean).length;

  const bioFilledCount = extractionData.biometrics.filter((b) => b.value > 0).length;

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onConfirmAndSave();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header & Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToStep2}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200/80 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4 text-slate-500" />
          <span>{isEn ? "Back to step 2 (reconcile)" : "Quay lại Bước 2 (Đối chiếu)"}</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-teal-50 text-[#275248] border border-teal-200/80 flex items-center gap-1.5">

            {getExtractionBadgeInfo(extractionData.extractionMethod, extractionData.ocrConfidence).label}
          </span>
        </div>
      </div>

      {/* Main Title */}
      <div>
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          {isEn ? "Review and approve for the medical record" : "Kiểm tra tổng hợp & Phê duyệt lưu vào hồ sơ điện tử"}
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          {isEn ? "Verify all extracted values before saving them to the medical record." : "Đảm bảo toàn bộ chỉ số trích xuất đã được bác sĩ xác minh tính chính xác trước khi lưu vào CSDL."}
        </p>
      </div>

      {/* 3-Step Stepper Bar (Matching Image 3) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Step 1: Đã xong */}
        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white border border-emerald-200 shadow-2xs">
          <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
            ✓
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-800">{isEn ? "1. Choose and upload files" : "1. Chọn & tải tệp"}</div>
            <div className="text-[10px] text-emerald-700 font-semibold truncate">{isEn ? "Complete" : "Đã xong"}</div>
          </div>
        </div>

        {/* Step 2: Đã xong */}
        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white border border-emerald-200 shadow-2xs">
          <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
            ✓
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-800">{isEn ? "2. Process and reconcile files" : "2. Xử lý & đối chiếu tài liệu"}</div>
            <div className="text-[10px] text-emerald-700 font-semibold truncate">{isEn ? "Complete" : "Đã xong"}</div>
          </div>
        </div>

        {/* Step 3: Đang làm (Active) */}
        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white border-2 border-[#275248] shadow-xs">
          <div className="w-7 h-7 rounded-full bg-[#275248] text-white flex items-center justify-center text-xs font-bold shrink-0">
            3
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#275248]">{isEn ? "3. Review and confirm" : "3. Kiểm tra & xác nhận"}</div>
            <div className="text-[10px] text-slate-500 font-medium truncate">{isEn ? "In progress" : "Đang làm"}</div>
          </div>
        </div>
      </div>

      {/* File Metadata Banner Card (Matching Image 3) */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#275248] flex items-center justify-center shrink-0 border border-teal-100">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900 truncate">
                {extractionData.fileName}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-[#275248] border border-teal-200">
                {getExtractionBadgeInfo(extractionData.extractionMethod, extractionData.ocrConfidence).label}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-0.5 truncate">
              {extractionData.fileSizeFormatted} • {isEn ? 'Visit date:' : 'Ngày khám:'}{' '}
              <strong className="text-slate-700">
                {(() => {
                  const m = extractionData.visitDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                  return m ? `${m[3]}/${m[2]}/${m[1]}` : extractionData.visitDate || (isEn ? "Today" : "Hôm nay");
                })()}
              </strong>{' '}
              • {isEn ? 'Clinician:' : 'BS thực hiện:'}{' '}
              <strong className="text-slate-700">{extractionData.doctorPerformer}</strong> •{' '}
              {extractionData.department}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsPreviewModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors shadow-2xs shrink-0 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-slate-500" />
          <span>{isEn ? "View original file" : "Xem file gốc"}</span>
        </button>
      </div>

      {/* Main 2-Column Grid Layout (Matching Image 3) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (8 cols): Read-only Summary Cards */}
        <div className="lg:col-span-8 space-y-5">
          {/* Section I: THÔNG TIN THAI PHỤ & CHỈ SỐ SINH HIỆU */}
          {(() => {
            const v = extractionData.vitals;
            const vitalCards = [
              v.bloodPressureSystolic > 0 && v.bloodPressureDiastolic > 0
                ? { label: (isEn ? "Blood pressure" : "Huyết áp"), value: `${v.bloodPressureSystolic}/${v.bloodPressureDiastolic}`, unit: 'mmHg' }
                : null,
              v.weightKg > 0 ? { label: (isEn ? "Weight" : "Cân nặng"), value: `${v.weightKg}`, unit: 'kg' } : null,
              v.heartRateBpm > 0 ? { label: (isEn ? "Pulse" : "Mạch"), value: `${v.heartRateBpm}`, unit: (isEn ? "bpm" : "lần/phút") } : null,
              v.temperatureC > 0 ? { label: (isEn ? "Temperature" : "Thân nhiệt"), value: `${v.temperatureC}`, unit: '°C' } : null,
              v.bmi > 0 ? { label: (isEn ? "BMI" : "Chỉ số BMI"), value: `${v.bmi}`, unit: 'kg/m²' } : null,
            ].filter((item): item is { label: string; value: string; unit: string } => item !== null);

            return (
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h3 className="text-xs font-bold text-slate-900 tracking-wider uppercase">
                    {isEn ? "I. PATIENT DETAILS AND VITAL SIGNS" : "I. THÔNG TIN THAI PHỤ & CHỈ SỐ SINH HIỆU"}
                  </h3>
                  <span
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded border ${
                      vitalsFilledCount > 0
                        ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                        : 'text-slate-500 bg-slate-100 border-slate-200'
                    }`}
                  >
                    {vitalsFilledCount}/5 {isEn ? 'values available' : 'chỉ số đã có'}
                  </span>
                </div>

                {vitalCards.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 text-xs text-slate-500 text-center">
                    {isEn ? "No vital signs were recorded on this document." : "Không có chỉ số sinh hiệu nào được ghi nhận trên phiếu này."}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {vitalCards.map((card) => (
                      <div
                        key={card.label}
                        className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/80 text-center"
                      >
                        <div className="text-[10px] text-slate-500 font-semibold uppercase">
                          {card.label}
                        </div>
                        <div className="text-base font-black text-slate-900 mt-1">
                          {card.value}
                          <span className="text-[10px] font-normal text-slate-500 ml-1">
                            {card.unit}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Section II: SINH TRẮC HỌC THAI NHI */}
          {(() => {
            const filledBiometrics = extractionData.biometrics.filter((m) => m.value > 0);
            return (
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h3 className="text-xs font-bold text-slate-900 tracking-wider uppercase">
                    {isEn ? "II. FETAL BIOMETRY (ULTRASOUND)" : "II. SINH TRẮC HỌC THAI NHI (SIÊU ÂM)"}
                  </h3>
                  <span
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded border ${
                      bioFilledCount > 0
                        ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                        : 'text-slate-500 bg-slate-100 border-slate-200'
                    }`}
                  >
                    {bioFilledCount}/{extractionData.biometrics.length} {isEn ? 'values available' : 'chỉ số đã có'}
                  </span>
                </div>

                {filledBiometrics.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 text-xs text-slate-500 text-center">
                    {isEn ? "No fetal biometry was recorded on this document." : "Không có chỉ số sinh trắc học thai nhi nào được ghi nhận trên phiếu này."}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-500 text-[11px] font-semibold">
                          <th className="py-2.5 px-2">{isEn ? "MEASUREMENT" : "CHỈ SỐ"}</th>
                          <th className="py-2.5 px-2 text-center">{isEn ? "EXTRACTED VALUE" : "GIÁ TRỊ TRÍCH XUẤT"}</th>
                          <th className="py-2.5 px-2 text-center">{isEn ? "REFERENCE RANGE" : "KHOẢNG CHUẨN THAM CHIẾU"}</th>
                          <th className="py-2.5 px-2 text-center">{isEn ? "PERCENTILE (GA)" : "BÁCH PHÂN VỊ (GA)"}</th>
                          <th className="py-2.5 px-2 text-right">{isEn ? "ASSESSMENT" : "ĐÁNH GIÁ"}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filledBiometrics.map((m) => (
                          <tr key={m.code} className="hover:bg-slate-50/60 transition-colors">
                            <td className="py-3 px-2 font-bold text-slate-800">
                              {m.label}
                            </td>
                            <td className="py-3 px-2 text-center font-black text-slate-900">
                              {m.code === 'EFW'
                                ? `${m.value.toLocaleString()} ± 120 g`
                                : `${m.value.toLocaleString()} ${m.unit}`}
                            </td>
                            <td className="py-3 px-2 text-center text-slate-500 text-[11px]">
                              {m.standardRange}
                            </td>
                            <td className="py-3 px-2 text-center">
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold text-slate-700 bg-slate-100">
                                {m.percentile}
                              </span>
                            </td>
                            <td className="py-3 px-2 text-right">
                              <span
                                className={`inline-block px-2.5 py-0.5 rounded text-[10px] font-bold border ${
                                  m.assessment.includes('Cảnh báo') ||
                                  m.assessment.includes('Nhỏ') ||
                                  m.assessment.includes('Lớn')
                                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                                    : m.assessment === 'Bình thường'
                                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                      : 'text-slate-600 bg-slate-50 border-slate-200'
                                }`}
                              >
                                {m.assessment}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Section III: XÉT NGHIỆM HUYẾT HỌC & SINH HÓA NƯỚC TIỂU */}
          {(() => {
            const filledLabs = extractionData.labs.filter((l) =>
              Boolean(l.value && l.value.trim())
            );
            const abnormalLabsCount = filledLabs.filter((l) => l.isAbnormal).length;
            return (
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h3 className="text-xs font-bold text-slate-900 tracking-wider uppercase">
                    {isEn ? "III. BLOOD TESTS AND URINALYSIS" : "III. XÉT NGHIỆM HUYẾT HỌC & SINH HÓA NƯỚC TIỂU"}
                  </h3>
                  {abnormalLabsCount > 0 ? (
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded border border-amber-200">
                      {abnormalLabsCount} {isEn ? 'values need attention' : 'chỉ số cần chú ý'}
                    </span>
                  ) : filledLabs.length > 0 ? (
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200">
                      {filledLabs.length}/{extractionData.labs.length} {isEn ? 'values available' : 'chỉ số đã có'}
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded border border-slate-200">
                      0/{extractionData.labs.length} {isEn ? 'values available' : 'chỉ số đã có'}
                    </span>
                  )}
                </div>

                {filledLabs.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 text-xs text-slate-500 text-center">
                    {isEn ? "No blood or urine test values were recorded on this document." : "Không có chỉ số xét nghiệm huyết học / sinh hóa nước tiểu nào được ghi nhận trên phiếu này."}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {filledLabs.map((lab) => (
                      <div
                        key={lab.code}
                        className={`p-3.5 rounded-xl border space-y-1 ${
                          lab.isAbnormal
                            ? 'sm:col-span-2 border-amber-300 bg-[#FFFBEB]'
                            : 'border-slate-200/80 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={`text-[10px] font-semibold ${
                              lab.isAbnormal ? 'text-amber-950 font-bold text-[11px]' : 'text-slate-500'
                            }`}
                          >
                            {lab.label}
                            {lab.sublabel ? ` (${lab.sublabel})` : ''}
                          </div>
                          {lab.status && (
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                lab.isAbnormal
                                  ? 'text-amber-900 bg-amber-200'
                                  : 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                              }`}
                            >
                              {lab.status}
                            </span>
                          )}
                        </div>
                        <div className="flex items-baseline gap-2">
                          <div
                            className={`text-sm font-black ${
                              lab.isAbnormal ? 'text-base text-amber-950' : 'text-slate-900'
                            }`}
                          >
                            {lab.value}{' '}
                            {lab.unit && (
                              <span
                                className={`text-xs font-normal ${
                                  lab.isAbnormal ? 'text-amber-900' : 'text-slate-500'
                                }`}
                              >
                                {lab.unit}
                              </span>
                            )}
                          </div>
                        </div>
                        {lab.normalRange && (
                          <div
                            className={`text-[10px] ${
                              lab.isAbnormal ? 'text-amber-800 font-medium' : 'text-slate-400'
                            }`}
                          >
                            ({lab.normalRange})
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Section IV: KẾT LUẬN CHUYÊN MÔN & DẶN DÒ ĐIỀU TRỊ */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-xs font-bold text-slate-900 tracking-wider uppercase">
                {isEn ? "IV. CLINICAL FINDINGS AND CARE INSTRUCTIONS" : "IV. KẾT LUẬN CHUYÊN MÔN & DẶN DÒ ĐIỀU TRỊ"}
              </h3>
              <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                {isEn ? "Edited by a doctor" : "Đã hiệu chỉnh bởi BS"}
              </span>
            </div>

            {!extractionData.conclusions.fetalCondition?.trim() &&
            !extractionData.conclusions.maternalNotes?.trim() &&
            !extractionData.conclusions.followUpAdvice?.trim() ? (
              <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 text-xs text-slate-500 text-center">
                {isEn ? "No clinical findings or care instructions were recorded on this document." : "Không có kết luận chuyên môn hoặc dặn dò điều trị nào được ghi nhận trên phiếu này."}
              </div>
            ) : (
              <div className="p-4 bg-slate-50/70 rounded-xl border border-slate-200/80 text-xs text-slate-800 space-y-2 leading-relaxed">
                {extractionData.conclusions.fetalCondition?.trim() && (
                  <p>
                    <strong>{isEn ? "1. Fetal status:" : "1. Tình trạng thai:"}</strong>{' '}
                    {extractionData.conclusions.fetalCondition}
                  </p>
                )}
                {extractionData.conclusions.maternalNotes?.trim() && (
                  <p>
                    <strong>{isEn ? "2. Maternal care notes:" : "2. Lưu ý y mẹ:"}</strong>{' '}
                    {extractionData.conclusions.maternalNotes}
                  </p>
                )}
                {extractionData.conclusions.followUpAdvice?.trim() && (
                  <p>
                    <strong>{isEn ? "3. Follow-up:" : "3. Hẹn tái khám:"}</strong>{' '}
                    {extractionData.conclusions.followUpAdvice}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Column (4 cols): GA Mismatch + Rule Engine + RACA-Net Card + Digital Signature Section */}
        <div className="lg:col-span-4 space-y-4">
          {/* Card -1: GA Mismatch Warning */}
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
                      ? 'CẢNH BÁO LỆCH TUỔI THAI NGHIÊM TRỌNG'
                      : 'LƯU Ý LỆCH TUỔI THAI (> 2 TUẦN)'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed font-medium">
                  {mismatch.message}
                </p>
              </div>
            );
          })()}

          {/* Card 0: Rule Engine Clinical Screening Card */}
          {(() => {
            const gaDays = parseGestationalAgeDays(
              extractionData.gestationalAgeFormatted || '',
            );
            const flags = computeRuleEngineFlags(
              extractionData.biometrics,
              gaDays,
            );
            const hasAnyBio = extractionData.biometrics.some((b) => b.value > 0);
            if (!hasAnyBio && flags.length === 0) return null;
            const hasFlags = flags.length > 0;
            return (
              <div
                className={`rounded-2xl p-5 border shadow-xs space-y-2.5 ${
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
                        ? 'CẢNH BÁO RULE ENGINE LÂM SÀNG'
                        : 'RULE ENGINE: CHƯA PHÁT HIỆN CỜ ĐỎ'}
                    </h3>
                  </div>
                </div>
                {hasFlags ? (
                  <ul className="space-y-1.5 text-[11px] text-rose-900 font-medium list-disc pl-4">
                    {flags.map((flag, idx) => (
                      <li key={idx}>{flag}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-emerald-800">
                    Các chỉ số sinh trắc đã xác minh nằm trong ngưỡng tham chiếu chuẩn theo tuổi thai.
                  </p>
                )}
              </div>
            );
          })()}

          {/* Card 1: RACA-Net Clinical Alert Card (Matching Image 3) */}
          <div className="bg-[#FFFBEB] rounded-2xl p-5 border border-amber-300 shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <h3 className="text-xs font-bold text-amber-900 uppercase tracking-tight">
                  {isEn ? "CLINICAL ADVISORY (ORANGE)" : "LƯU Ý LÂM SÀNG (MỨC CAM)"}
                </h3>
              </div>
              <span className="text-[10px] font-black tracking-wider px-2 py-0.5 rounded bg-amber-200 text-amber-900">
                RACA-Net
              </span>
            </div>

            <p className="text-xs text-slate-800 leading-relaxed font-medium">
              {extractionData.racaNetAlert.summary}
            </p>

            <div className="p-3 bg-amber-100/70 rounded-xl text-xs text-amber-950 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-amber-800" />
                <span>{isEn ? "Suggested further assessment:" : "Đề xuất đánh giá bổ sung:"}</span>
              </div>
              <p className="leading-relaxed text-[11px]">
                {extractionData.racaNetAlert.recommendation.replace(
                  'Đề xuất bác sĩ đánh giá bổ sung: ',
                  ''
                )}
              </p>
            </div>

            <p className="text-[10px] text-amber-900/80 italic">
              {extractionData.racaNetAlert.disclaimer}
            </p>
          </div>

          {/* Card 2: Phân quyền & Chữ ký điện tử duyệt hồ sơ (Matching Image 3) */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider pb-2 border-b border-slate-100">
              {isEn ? "Authorization and digital approval" : "Phân quyền & Chữ ký điện tử duyệt hồ sơ"}
            </h3>

            {/* Doctor 1 Item */}
            <div className="p-3 rounded-xl border border-teal-200 bg-teal-50/40 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-800 font-black text-xs flex items-center justify-center shrink-0 border border-emerald-300">
                  LM
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    BS. Lê Minh
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {isEn ? "Approving doctor • Biometric verification complete" : "Bác sĩ ký duyệt • Đã xác thực sinh trắc học"}
                  </div>
                </div>
              </div>
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
            </div>

            {/* Doctor 2 Item */}
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-teal-50 text-teal-800 font-bold text-xs flex items-center justify-center shrink-0 border border-teal-200">
                  TV
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    BS. CKI. Trần Ngọc Thảo Vy
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {isEn ? "Ultrasound and reporting doctor • Recorded" : "Bác sĩ siêu âm & lập phiếu • Đã ghi nhận"}
                  </div>
                </div>
              </div>
              <Check className="w-4 h-4 text-slate-400 shrink-0" />
            </div>

            {/* Checkboxes */}
            <div className="space-y-3 pt-1 text-xs">
              <label className="flex items-start gap-2.5 cursor-pointer text-slate-700 leading-snug">
                <input
                  type="checkbox"
                  checked={isChecked1}
                  onChange={(e) => setIsChecked1(e.target.checked)}
                  className="mt-0.5 rounded text-[#275248] focus:ring-[#275248] accent-[#275248]"
                />
                <span className="text-[11px] font-medium">
                  {isEn ? "I verified the extracted data against the original document and take clinical responsibility." : "Tôi đã kiểm tra đối chiếu dữ liệu trích xuất với phiếu khám gốc và chịu trách nhiệm chuyên môn."}
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer text-slate-700 leading-snug">
                <input
                  type="checkbox"
                  checked={isChecked2}
                  onChange={(e) => setIsChecked2(e.target.checked)}
                  className="mt-0.5 rounded text-[#275248] focus:ring-[#275248] accent-[#275248]"
                />
                <span className="text-[11px] font-medium">
                  {isEn ? "Notify the patient and update the PreCare Mom app." : "Gửi thông báo và cập nhật dữ liệu vào ứng dụng dành cho mẹ bầu (PreCare Mom App)."}
                </span>
              </label>

              {(() => {
                const docGaDays = parseGestationalAgeDays(
                  extractionData.gestationalAgeFormatted || '',
                );
                const expectedGaDays =
                  computeExpectedGaDays(profileEdd, extractionData.visitDate) ??
                  parseGestationalAgeDays(profileGestationalAge || '');
                const mismatch = evaluateGaMismatch(docGaDays, expectedGaDays);
                if (!mismatch) return null;
                return (
                  <label className="flex items-start gap-2.5 cursor-pointer text-rose-800 bg-rose-50/90 border border-rose-200 rounded-xl p-2.5 leading-snug">
                    <input
                      type="checkbox"
                      checked={gaMismatchConfirmed}
                      onChange={(e) => setGaMismatchConfirmed(e.target.checked)}
                      className="mt-0.5 rounded text-rose-700 focus:ring-rose-600 accent-rose-700"
                    />
                    <span className="text-[11px] font-bold">
                      Tôi xác nhận đã kiểm tra lại đúng bệnh nhân/đúng phiếu siêu âm dù tuổi thai trên phiếu lệch với hồ sơ.
                    </span>
                  </label>
                );
              })()}
            </div>

            {/* Main Action Button inside Card (Matching Image 3) */}
            {(() => {
              const docGaDays = parseGestationalAgeDays(
                extractionData.gestationalAgeFormatted || '',
              );
              const expectedGaDays =
                computeExpectedGaDays(profileEdd, extractionData.visitDate) ??
                parseGestationalAgeDays(profileGestationalAge || '');
              const hasMismatch = evaluateGaMismatch(docGaDays, expectedGaDays) !== null;
              const disabled = !isChecked1 || (hasMismatch && !gaMismatchConfirmed) || isSaving;
              return (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={disabled}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold text-white bg-[#275248] hover:bg-[#1f423a] disabled:opacity-50 disabled:cursor-not-allowed shadow-sm transition-all cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {isSaving
                      ? (isEn ? 'Syncing record…' : 'Đang đồng bộ hồ sơ...')
                      : (isEn ? 'Confirm and sync to the patient record' : 'Xác nhận & Đồng bộ vào Hồ sơ bệnh nhân')}
                  </span>
                </button>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Bottom Fixed/Sticky Bar (Matching Image 3) */}
      <div className="pt-4 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToStep2}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <span>{isEn ? "Review the OCR comparison" : "Xem lại đối chiếu OCR"}</span>
        </button>

        {(() => {
          const docGaDays = parseGestationalAgeDays(
            extractionData.gestationalAgeFormatted || '',
          );
          const expectedGaDays =
            computeExpectedGaDays(profileEdd, extractionData.visitDate) ??
            parseGestationalAgeDays(profileGestationalAge || '');
          const hasMismatch = evaluateGaMismatch(docGaDays, expectedGaDays) !== null;
          const disabled = !isChecked1 || (hasMismatch && !gaMismatchConfirmed) || isSaving;
          return (
            <button
              type="button"
              onClick={handleSave}
              disabled={disabled}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-[#275248] hover:bg-[#1f423a] disabled:opacity-50 disabled:cursor-not-allowed shadow-sm transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {isSaving
                  ? (isEn ? 'Saving to the medical record…' : 'Đang lưu vào hồ sơ...')
                  : (isEn ? 'Confirm and save record' : 'Xác nhận & Lưu hồ sơ')}
              </span>
            </button>
          );
        })()}
      </div>

      {/* Modal Preview Document (When clicking "Xem file gốc") */}
      {isPreviewModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-4xl h-[88vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#275248]" />
                <span className="text-xs font-bold text-slate-800">
                  {isEn ? "Original document:" : "Tài liệu gốc:"} {extractionData.fileName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 p-2 bg-slate-100 overflow-hidden">
              <DocumentViewer
                data={extractionData}
                patientName={patientName}
              />
            </div>
          </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
