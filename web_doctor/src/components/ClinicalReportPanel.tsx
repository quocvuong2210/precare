import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  History,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  downloadRecordPdfBlob,
  exportRecordPdf,
  listRecordReports,
} from '../services/report.service';
import { ReportHistoryItem } from '../types/report.types';
import { GrowthStandard } from '../types/trajectory.types';
import { useSettings } from '../context/SettingsContext';
import { MedicalDisclaimerBanner } from './MedicalDisclaimerBanner';

interface ClinicalReportPanelProps {
  pregnancyProfileId: string;
  patientName?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ClinicalReportPanel: React.FC<ClinicalReportPanelProps> = ({
  pregnancyProfileId,
  patientName,
}) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const [standard, setStandard] = useState<GrowthStandard>('intergrowth_21st');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [history, setHistory] = useState<ReportHistoryItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadPreview = useCallback(async () => {
    setIsLoadingPreview(true);
    setErrorMessage(null);
    try {
      const blob = await downloadRecordPdfBlob(pregnancyProfileId, standard, 'v1.0');
      const objectUrl = URL.createObjectURL(blob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return objectUrl;
      });
    } catch {
      setErrorMessage(
        isEn
          ? 'Unable to load PDF preview from the server.'
          : 'Không thể tải bản xem trước PDF từ máy chủ.'
      );
    } finally {
      setIsLoadingPreview(false);
    }
  }, [pregnancyProfileId, standard, isEn]);

  const loadHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const res = await listRecordReports(pregnancyProfileId);
      setHistory(res.items);
    } catch {
      setHistory([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [pregnancyProfileId]);

  useEffect(() => {
    void loadPreview();
    void loadHistory();
  }, [loadPreview, loadHistory]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleExportPdf = async () => {
    setIsExporting(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const exported = await exportRecordPdf(pregnancyProfileId, {
        standard,
        version: 'v1.0',
        expires_in_seconds: 1800,
      });
      setSuccessMessage(
        isEn
          ? `Exported and saved PDF report to MinIO/S3 (${formatBytes(exported.file_size_bytes)}).`
          : `Đã kết xuất và lưu báo cáo PDF lên MinIO/S3 (${formatBytes(exported.file_size_bytes)}).`
      );
      window.open(exported.download_url, '_blank', 'noopener,noreferrer');
      await loadHistory();
    } catch {
      setErrorMessage(
        isEn
          ? 'Failed to export and save PDF report to MinIO/S3.'
          : 'Kết xuất và lưu báo cáo PDF lên MinIO/S3 thất bại.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#275248]" />
            {isEn ? 'Preview & Export Clinical PDF Report' : 'Xem trước & Kết xuất Báo cáo Lâm sàng PDF'}
          </h3>
          {patientName && (
            <p className="text-xs text-slate-500 mt-0.5">
              {isEn ? 'Patient:' : 'Thai phụ:'}{' '}
              <span className="font-semibold text-slate-700">{patientName}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => setStandard('intergrowth_21st')}
              className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                standard === 'intergrowth_21st'
                  ? 'bg-white text-[#275248] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              INTERGROWTH-21st
            </button>
            <button
              type="button"
              onClick={() => setStandard('hadlock')}
              className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                standard === 'hadlock'
                  ? 'bg-white text-[#275248] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hadlock
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadPreview()}
            disabled={isLoadingPreview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingPreview ? 'animate-spin' : ''}`} />
            {isEn ? 'Refresh Preview' : 'Làm mới Preview'}
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#275248] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f423a] disabled:opacity-50 shadow-xs cursor-pointer"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            {isExporting
              ? isEn
                ? 'Exporting PDF...'
                : 'Đang xuất PDF...'
              : isEn
                ? 'Export PDF (Save S3)'
                : 'Export PDF (Lưu S3)'}
          </button>
        </div>
      </div>

      {successMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Main Split: Preview + History */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* PDF Preview Pane */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-slate-100 overflow-hidden min-h-[540px] flex flex-col">
          <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between text-xs text-slate-600">
            <span className="font-semibold">
              {isEn ? 'PDF Preview (A4 Format)' : 'Bản xem trước PDF (Khổ A4)'}
            </span>
            {previewUrl && (
              <a
                href={previewUrl}
                download={`precare-report-${pregnancyProfileId}.pdf`}
                className="text-[#275248] font-semibold hover:underline inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> {isEn ? 'Quick Download' : 'Tải nhanh'}
              </a>
            )}
          </div>
          {isLoadingPreview ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs p-8">
              <Loader2 className="w-6 h-6 animate-spin text-[#275248]" />
              <span>
                {isEn
                  ? 'Generating clinical PDF preview...'
                  : 'Đang tạo bản xem trước PDF chuyên môn...'}
              </span>
            </div>
          ) : previewUrl ? (
            <iframe
              title="PDF Clinical Report Preview"
              src={previewUrl}
              className="w-full flex-1 min-h-[500px] border-0"
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500 p-8">
              {isEn ? 'No PDF preview available.' : 'Chưa có bản xem trước PDF.'}
            </div>
          )}
        </div>

        {/* Report History List */}
        <div className="rounded-2xl border border-slate-200 bg-white flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#275248]" />
              <h4 className="text-xs font-bold text-slate-800">
                {isEn ? `Report History (${history.length})` : `Lịch sử báo cáo (${history.length})`}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={isLoadingHistory}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {isEn ? 'Refresh' : 'Làm mới'}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[500px]">
            {isLoadingHistory && history.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                {isEn ? 'Loading report history...' : 'Đang tải lịch sử báo cáo...'}
              </div>
            ) : history.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {isEn
                  ? 'No PDF reports have been saved to MinIO/S3 for this profile yet.'
                  : 'Chưa có báo cáo PDF nào được lưu trên MinIO/S3 cho hồ sơ này.'}
              </div>
            ) : (
              history.map((item) => (
                <div
                  key={item.report_id}
                  className="p-3.5 hover:bg-slate-50/80 transition-colors flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 truncate">
                      {isEn ? 'Report' : 'Báo cáo'} #{item.report_id.slice(0, 8)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {new Date(item.created_at).toLocaleString(isEn ? 'en-US' : 'vi-VN')} •{' '}
                      {formatBytes(item.file_size_bytes)}
                    </p>
                  </div>
                  <a
                    href={item.download_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {isEn ? 'Open PDF' : 'Mở PDF'}
                  </a>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <MedicalDisclaimerBanner compact />
    </div>
  );
};
