import React, { useState } from 'react';
import {
  X,
  FileText,
  Stethoscope,
  HeartPulse,
  Ruler,
  Eye,
  ShieldCheck,
  Activity,
  ClipboardList,
} from 'lucide-react';
import { CheckupTimelineRecord } from '../services/checkup.service';
import { DocumentViewer } from './ocr-workflow/DocumentViewer';
import { DocumentExtractionData } from './ocr-workflow/mockOcrData';
import { useSettings } from '../context/SettingsContext';
import { ModalPortal } from './ui/ModalPortal';

interface CheckupDetailModalProps {
  visit: CheckupTimelineRecord;
  onClose: () => void;
  patientName?: string;
  documentData?: DocumentExtractionData | null;
}

export const CheckupDetailModal: React.FC<CheckupDetailModalProps> = ({
  visit,
  onClose,
  patientName,
  documentData = null,
}) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const resolvedPatientName = patientName || (isEn ? 'Patient' : 'Thai phụ');
  const [showOriginalDoc, setShowOriginalDoc] = useState(false);

  const notRecorded = isEn ? 'Not recorded' : 'Chưa ghi nhận';
  const byGa = isEn ? 'By GA' : 'Theo tuổi thai';

  const biometric = visit.biometric_data;
  const bp =
    visit.vitals.blood_pressure_systolic != null &&
    visit.vitals.blood_pressure_diastolic != null
      ? `${visit.vitals.blood_pressure_systolic}/${visit.vitals.blood_pressure_diastolic} mmHg`
      : documentData?.vitals.bloodPressureSystolic && documentData?.vitals.bloodPressureDiastolic
        ? `${documentData.vitals.bloodPressureSystolic}/${documentData.vitals.bloodPressureDiastolic} mmHg`
        : notRecorded;

  const weightDisplay =
    visit.vitals.weight_kg != null
      ? `${visit.vitals.weight_kg} kg`
      : documentData?.vitals.weightKg
        ? `${documentData.vitals.weightKg} kg`
        : notRecorded;

  const heartRateDisplay = documentData?.vitals.heartRateBpm
    ? `${documentData.vitals.heartRateBpm} ${isEn ? 'bpm' : 'lần/phút'}`
    : notRecorded;
  const tempDisplay = documentData?.vitals.temperatureC
    ? `${documentData.vitals.temperatureC} °C`
    : notRecorded;
  const bmiDisplay = documentData?.vitals.bmi
    ? `${documentData.vitals.bmi} kg/m²`
    : notRecorded;

  const findDocBiometric = (code: 'FHR' | 'BPD' | 'FL' | 'AC' | 'EFW' | 'AFI') =>
    documentData?.biometrics.find((b) => b.code === code);

  const fhrMetric = findDocBiometric('FHR');
  const afiMetric = findDocBiometric('AFI');

  const biometricRows = [
    {
      label: isEn ? 'Fetal Heart Rate (FHR)' : 'Tim thai (FHR)',
      value: fhrMetric && fhrMetric.value > 0 ? `${fhrMetric.value} bpm` : null,
      range: '120 - 160 bpm',
      percentile: fhrMetric?.value ? fhrMetric.percentile || '—' : '—',
    },
    {
      label: isEn ? 'Biparietal Diameter (BPD)' : 'Đường kính lưỡng đỉnh (BPD)',
      value:
        biometric?.bpd != null
          ? `${biometric.bpd} mm`
          : findDocBiometric('BPD')?.value
            ? `${findDocBiometric('BPD')?.value} mm`
            : null,
      range: byGa,
      percentile: findDocBiometric('BPD')?.value ? findDocBiometric('BPD')?.percentile || '—' : '—',
    },
    {
      label: isEn ? 'Head Circumference (HC)' : 'Chu vi vòng đầu (HC)',
      value: biometric?.hc != null ? `${biometric.hc} mm` : null,
      range: byGa,
      percentile: '—',
    },
    {
      label: isEn ? 'Femur Length (FL)' : 'Chiều dài xương đùi (FL)',
      value:
        biometric?.fl != null
          ? `${biometric.fl} mm`
          : findDocBiometric('FL')?.value
            ? `${findDocBiometric('FL')?.value} mm`
            : null,
      range: byGa,
      percentile: findDocBiometric('FL')?.value ? findDocBiometric('FL')?.percentile || '—' : '—',
    },
    {
      label: isEn ? 'Abdominal Circumference (AC)' : 'Chu vi vòng bụng (AC)',
      value:
        biometric?.ac != null
          ? `${biometric.ac} mm`
          : findDocBiometric('AC')?.value
            ? `${findDocBiometric('AC')?.value} mm`
            : null,
      range: byGa,
      percentile: findDocBiometric('AC')?.value ? findDocBiometric('AC')?.percentile || '—' : '—',
    },
    {
      label: isEn ? 'Estimated Fetal Weight (EFW)' : 'Cân nặng ước tính (EFW)',
      value:
        biometric?.efw != null
          ? `${biometric.efw.toLocaleString(isEn ? 'en-US' : 'vi-VN')} g`
          : findDocBiometric('EFW')?.value
            ? `${findDocBiometric('EFW')?.value.toLocaleString(isEn ? 'en-US' : 'vi-VN')} g`
            : null,
      range: byGa,
      percentile: findDocBiometric('EFW')?.value ? findDocBiometric('EFW')?.percentile || '—' : '—',
    },
    {
      label: isEn ? 'Amniotic Fluid Index (AFI)' : 'Chỉ số ối (AFI)',
      value: afiMetric && afiMetric.value > 0 ? `${afiMetric.value} ${afiMetric.unit}` : null,
      range: '5 - 24 cm',
      percentile: afiMetric?.value ? afiMetric.percentile || '—' : '—',
    },
  ];

  const recordedLabs = (documentData?.labs || []).filter(
    (lab) => lab.value && lab.value.trim() !== '' && lab.value.trim() !== '--'
  );

  const formattedDate = (() => {
    try {
      const [year, month, day] = visit.checkup_date.slice(0, 10).split('-').map(Number);
      return new Intl.DateTimeFormat(isEn ? 'en-US' : 'vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(year, month - 1, day));
    } catch {
      return visit.checkup_date;
    }
  })();

  const notesText = visit.notes || '';
  const lines = notesText
    .replace(/^\[DỮ LIỆU DEMO TIMELINE\]\s*/, '')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 my-auto">
        {/* Header Modal */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#275248] flex items-center justify-center shrink-0 border border-teal-100">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn
                    ? 'Visit Record & Paraclinical Results Detail'
                    : 'Chi tiết hồ sơ lần khám & Kết quả cận lâm sàng'}
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {isEn
                    ? `Week ${visit.gestational_age.weeks}${
                        visit.gestational_age.remaining_days > 0
                          ? ` + ${visit.gestational_age.remaining_days}d`
                          : ''
                      }`
                    : `Tuần ${visit.gestational_age.weeks}${
                        visit.gestational_age.remaining_days > 0
                          ? ` + ${visit.gestational_age.remaining_days} ngày`
                          : ''
                      }`}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {isEn ? 'Visit date:' : 'Ngày khám:'} <strong>{formattedDate}</strong> •{' '}
                {isEn ? 'Attending Physician:' : 'Bác sĩ phụ trách:'}{' '}
                <strong>{isEn ? 'Dr.' : 'BS.'} {visit.doctor.full_name}</strong> •{' '}
                {isEn ? `Trimester ${visit.gestational_age.trimester}` : `Quý ${visit.gestational_age.trimester}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {documentData && (
              <button
                type="button"
                onClick={() => setShowOriginalDoc(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 shadow-2xs transition-colors cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-slate-500" />
                <span>{isEn ? 'View original file' : 'Xem file gốc'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Top File Attachment Banner */}
          <div className="p-3.5 rounded-xl bg-teal-50/50 border border-teal-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <FileText className="w-4 h-4 text-[#275248]" />
              <div>
                <span className="font-bold text-slate-800">
                  {documentData
                    ? `${isEn ? 'Attached document:' : 'Tài liệu đính kèm:'} ${documentData.fileName}`
                    : isEn
                      ? 'Electronic Visit Record'
                      : 'Hồ sơ lần khám điện tử'}
                </span>
                <span className="text-[11px] text-slate-500 ml-2">
                  {documentData
                    ? isEn
                      ? '(OCR verified & Doctor approved)'
                      : '(Đã qua đối chiếu OCR & Bác sĩ phê duyệt)'
                    : isEn
                      ? '(Stored in medical record)'
                      : '(Dữ liệu lưu trữ trong bệnh án)'}
                </span>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              {isEn ? 'Record Verified' : 'Đã xác nhận hồ sơ'}
            </span>
          </div>

          {/* 1. Thông tin mẹ & Sinh hiệu */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
              <HeartPulse className="w-4 h-4 text-rose-500" />
              <span>{isEn ? 'I. Maternal Vital Signs' : 'I. Thông tin sinh hiệu mẹ bầu'}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">
                  {isEn ? 'Blood Pressure' : 'Huyết áp'}
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">{bp}</div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">
                  {isEn ? 'Weight' : 'Cân nặng'}
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {weightDisplay}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">
                  {isEn ? 'Pulse' : 'Mạch'}
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {heartRateDisplay}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">
                  {isEn ? 'Temperature' : 'Thân nhiệt'}
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {tempDisplay}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">
                  {isEn ? 'BMI' : 'Chỉ số BMI'}
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {bmiDisplay}
                </div>
              </div>
            </div>
          </div>

          {/* 2. Sinh trắc học thai nhi */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
                <Ruler className="w-4 h-4 text-emerald-700" />
                <span>
                  {isEn
                    ? 'II. Fetal Biometry (Ultrasound)'
                    : 'II. Chỉ số sinh trắc học thai nhi (Siêu âm)'}
                </span>
              </div>
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                {biometric?.status === 'verified'
                  ? isEn
                    ? 'Doctor Verified'
                    : 'Đã bác sĩ đối chiếu'
                  : isEn
                    ? 'Recorded Data'
                    : 'Dữ liệu ghi nhận'}
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 text-[11px] font-semibold border-b border-slate-200">
                    <th className="py-2.5 px-3">{isEn ? 'METRIC' : 'CHỈ SỐ'}</th>
                    <th className="py-2.5 px-3 text-center">{isEn ? 'MEASURED' : 'GIÁ TRỊ ĐO ĐƯỢC'}</th>
                    <th className="py-2.5 px-3 text-center">{isEn ? 'REFERENCE' : 'THAM CHIẾU'}</th>
                    <th className="py-2.5 px-3 text-center">{isEn ? 'PERCENTILE' : 'BÁCH PHÂN VỊ'}</th>
                    <th className="py-2.5 px-3 text-right">{isEn ? 'STATUS' : 'TRẠNG THÁI'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {biometricRows.map((row) => (
                    <tr key={row.label}>
                      <td className="py-2.5 px-3 font-semibold text-slate-800">
                        {row.label}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-slate-900">
                        {row.value ?? (
                          <span className="text-slate-400 font-normal">{notRecorded}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-500">
                        {row.range}
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-700">
                        {row.percentile}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold">
                        {row.value ? (
                          <span className="text-emerald-700">
                            {isEn ? 'Recorded' : 'Đã ghi nhận'}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. Xét nghiệm Huyết học & Nước tiểu */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
                <Activity className="w-4 h-4 text-teal-700" />
                <span>
                  {isEn
                    ? 'III. Biochemistry & Urinalysis Lab Results'
                    : 'III. Kết quả xét nghiệm sinh hóa & nước tiểu'}
                </span>
              </div>
            </div>

            {recordedLabs.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {recordedLabs.map((lab) => (
                  <div
                    key={lab.code}
                    className={`p-3 rounded-xl border ${
                      lab.isAbnormal
                        ? 'border-amber-300 bg-amber-50/60'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <div className="text-[10px] text-slate-500 font-semibold">
                      {lab.label}
                    </div>
                    <div className="text-sm font-bold text-slate-900 mt-0.5">
                      {lab.value} {lab.unit}
                    </div>
                    {lab.normalRange && (
                      <div className="text-[10px] text-slate-400 mt-1">
                        {isEn ? 'Normal range:' : 'Ngưỡng chuẩn:'} {lab.normalRange}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-500">
                {isEn
                  ? 'No biochemistry or urinalysis lab results recorded on this visit.'
                  : 'Chưa ghi nhận chỉ số xét nghiệm sinh hóa / nước tiểu trên phiếu này.'}
              </div>
            )}
          </div>

          {/* 4. KẾT LUẬN & DẶN DÒ ĐIỀU TRỊ CỦA BÁC SĨ */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2.5">
            <div className="flex items-center gap-2 text-slate-900 font-bold uppercase tracking-wider">
              <Stethoscope className="w-4 h-4 text-[#275248]" />
              <span>
                {isEn
                  ? 'IV. Clinical Conclusion & Treatment Advice'
                  : 'IV. Kết luận chuyên môn & Lời dặn dò điều trị'}
              </span>
            </div>

            {lines.length > 0 ? (
              <div className="space-y-1.5 text-slate-800 leading-relaxed pl-1">
                {lines.map((line, idx) => (
                  <p key={idx} className="font-medium">
                    {line}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-slate-500 italic pl-1">
                {isEn
                  ? 'No clinical conclusion or advice recorded by the doctor for this visit.'
                  : 'Chưa có kết luận hoặc lời dặn dò từ bác sĩ cho lần khám này.'}
              </p>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between shrink-0 text-xs">
          <span className="text-slate-400">
            {isEn ? 'Record ID:' : 'Mã định danh bản ghi:'} {visit.id}
          </span>
          <div className="flex items-center gap-2">
            {documentData && (
              <button
                type="button"
                onClick={() => setShowOriginalDoc(true)}
                className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer"
              >
                {isEn ? 'View original scan' : 'Xem tài liệu scan gốc'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-xl bg-[#275248] hover:bg-[#1f423a] text-white font-semibold cursor-pointer shadow-2xs"
            >
              {isEn ? 'Close' : 'Đóng'}
            </button>
          </div>
        </div>
      </div>

      {/* Modal View Original Document */}
      {showOriginalDoc && documentData && (
        <ModalPortal>
          <div className="fixed inset-0 z-60 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-4xl h-[88vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95">
              <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 bg-slate-50">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#275248]" />
                  <span className="text-xs font-bold text-slate-800">
                    {isEn
                      ? `Original document (${formattedDate}): ${documentData.fileName}`
                      : `Tài liệu gốc lần khám ${formattedDate}: ${documentData.fileName}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOriginalDoc(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 p-2 bg-slate-100 overflow-hidden">
                <DocumentViewer
                  data={documentData}
                  patientName={resolvedPatientName}
                />
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
    </ModalPortal>
  );
};
