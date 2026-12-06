import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  AlertTriangle,
  ScanText,
  RefreshCw,
  Loader2,
  CheckCircle2,
  Eye,
  FileCheck2,
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import authService from '../services/auth.service';
import { fetchDashboardSummary } from '../services/dashboard.service';
import { DashboardWelcomeBanner } from '../components/DashboardWelcomeBanner';
import { DataTable, DataTableColumn } from '../components/ui/DataTable';
import {
  UploadVerificationWizard,
  formatFileSize,
} from '../components/ocr-workflow';

interface AbnormalAlertRow {
  id: string;
  profileId: string;
  patientName: string;
  gestationalAge: string;
  severity: 'red' | 'yellow';
  detail: string;
  dateDisplay: string;
}

interface PendingOcrRow {
  id: string;
  profileId: string;
  patientName: string;
  gestationalAge: string;
  documentTypeLabel: string;
  fileName: string;
  fileSize: string;
  ocrConfidence: number;
  doctorPerformer: string;
  rawStatus: string;
  receivedAtDisplay: string;
}

interface DashboardProps {
  onSelectPatient: (id: string) => void;
  onNavigate?: (tab: 'records' | 'results' | 'notifications') => void;
}

function getDocumentTypeLabel(docType: string, isEn: boolean): string {
  switch (docType) {
    case 'blood_test':
      return isEn ? 'Hematology Lab' : 'Xét nghiệm máu';
    case 'urinalysis':
      return isEn ? 'Urinalysis' : 'Xét nghiệm nước tiểu';
    case 'comprehensive':
      return isEn ? 'Comprehensive Form' : 'Phiếu khám tổng quát';
    default:
      return isEn ? 'Ultrasound Report' : 'Phiếu siêu âm';
  }
}

export const Dashboard: React.FC<DashboardProps> = ({
  onSelectPatient,
  onNavigate,
}) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';

  const [isLoading, setIsLoading] = useState(true);
  const [totalPatients, setTotalPatients] = useState(0);
  const [activePatientsCount, setActivePatientsCount] = useState(0);
  const [redAlertsCount, setRedAlertsCount] = useState(0);
  const [yellowAlertsCount, setYellowAlertsCount] = useState(0);
  const [pendingOcrCount, setPendingOcrCount] = useState(0);
  const [verifiedOcrCount, setVerifiedOcrCount] = useState(0);

  const [abnormalAlerts, setAbnormalAlerts] = useState<AbnormalAlertRow[]>([]);
  const [pendingOcrQueue, setPendingOcrQueue] = useState<PendingOcrRow[]>([]);
  const [verifyingItem, setVerifyingItem] = useState<PendingOcrRow | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [doctorName, setDoctorName] = useState<string | null>(() => {
    try {
      const raw = localStorage.getItem('precare_user');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { full_name?: string; fullName?: string };
      return parsed.full_name || parsed.fullName || null;
    } catch {
      return null;
    }
  });

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const loadDashboardData = useCallback(async () => {
    setIsLoading(true);
    try {
      const summary = await fetchDashboardSummary({
        alerts_limit: 8,
        queue_limit: 8,
      });

      setActivePatientsCount(summary.kpis.active_pregnancies_count);
      setTotalPatients(summary.kpis.total_pregnancies_count);
      setRedAlertsCount(summary.kpis.red_alerts_count);
      setYellowAlertsCount(summary.kpis.yellow_alerts_count);
      setPendingOcrCount(summary.kpis.pending_ocr_count);
      setVerifiedOcrCount(summary.kpis.verified_ocr_count);

      const mappedAlerts: AbnormalAlertRow[] = summary.abnormal_alerts.map(
        (alert) => ({
          id: alert.pregnancy_profile_id,
          profileId: alert.pregnancy_profile_id,
          patientName: alert.patient_name,
          gestationalAge:
            alert.gestational_age_formatted ||
            (isEn ? 'Monitoring' : 'Đang theo dõi'),
          severity: alert.severity,
          detail: isEn ? alert.detail_en : alert.detail,
          dateDisplay: alert.alert_date
            ? alert.alert_date.split('-').reverse().join('/')
            : '—',
        })
      );
      setAbnormalAlerts(mappedAlerts);

      const mappedOcrQueue: PendingOcrRow[] = summary.pending_ocr_queue.map(
        (item) => ({
          id: item.id,
          profileId: item.pregnancy_profile_id,
          patientName: item.patient_name,
          gestationalAge:
            item.gestational_age_formatted ||
            (isEn ? 'Monitoring' : 'Đang theo dõi'),
          documentTypeLabel: getDocumentTypeLabel(item.document_type, isEn),
          fileName: item.file_name || 'Tai_lieu_kham.pdf',
          fileSize: item.file_size_bytes
            ? formatFileSize(item.file_size_bytes)
            : '—',
          ocrConfidence:
            item.ocr_confidence ?? (item.status === 'failed' ? 0 : 98.0),
          doctorPerformer:
            item.uploaded_by_name ||
            (isEn ? 'Ingestion System' : 'Hệ thống tiếp nhận'),
          rawStatus: item.status,
          receivedAtDisplay: new Date(item.created_at).toLocaleString(
            isEn ? 'en-US' : 'vi-VN',
            {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            }
          ),
        })
      );
      setPendingOcrQueue(mappedOcrQueue);
    } catch (error) {
      console.error('[Dashboard] Failed to load dashboard summary:', error);
    } finally {
      setIsLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  useEffect(() => {
    let isMounted = true;
    authService
      .getMe()
      .then((me) => {
        if (!isMounted) return;
        const resolvedName = me.full_name || me.fullName;
        if (resolvedName && resolvedName.trim()) {
          setDoctorName(resolvedName.trim());
        }
      })
      .catch(() => {
        // Keep storedUser fallback if /auth/me fails or user is offline
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Open side-by-side OCR verification screen when doctor clicks [Verify]
  if (verifyingItem) {
    return (
      <UploadVerificationWizard
        pregnancyProfileId={verifyingItem.profileId}
        patientName={verifyingItem.patientName}
        gestationalAge={verifyingItem.gestationalAge}
        initialStep={2}
        initialReviewFile={{
          id: verifyingItem.id,
          name: verifyingItem.fileName,
          sizeFormatted: verifyingItem.fileSize,
          ocrConfidence: verifyingItem.ocrConfidence,
          doctorPerformer: verifyingItem.doctorPerformer,
          isManualEntry: verifyingItem.rawStatus === 'failed',
        }}
        onClose={() => setVerifyingItem(null)}
        onSaveSuccess={async () => {
          setVerifyingItem(null);
          await loadDashboardData();
          showToast(
            isEn
              ? 'Verified and saved electronic record successfully!'
              : 'Đã đối chiếu và lưu hồ sơ điện tử thành công!'
          );
        }}
        onDeleteSuccess={async () => {
          setVerifyingItem(null);
          await loadDashboardData();
          showToast(
            isEn
              ? 'Removed paraclinical document from queue.'
              : 'Đã xóa phiếu cận lâm sàng khỏi hàng đợi.'
          );
        }}
      />
    );
  }

  const totalAlertsCount = redAlertsCount + yellowAlertsCount;

  return (
    <div className="space-y-6">
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 bg-emerald-900 text-white text-xs font-semibold rounded-xl shadow-lg border border-emerald-700 animate-in fade-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Welcome Banner Card */}
      <DashboardWelcomeBanner
        doctorName={doctorName}
        pendingOcrCount={pendingOcrCount}
        redAlertsCount={redAlertsCount}
        isEn={isEn}
        isLoading={isLoading}
      />

      {/* Top 3 KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* KPI 1: Tổng số thai phụ đang theo dõi */}
        <div
          onClick={() => onNavigate?.('records')}
          className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-teal-200 transition-all cursor-pointer"
        >
          <div className="flex items-start justify-between">
            <span className="text-sm font-medium text-slate-600">
              {isEn
                ? 'Active Monitored Pregnancies'
                : 'Tổng số thai phụ đang theo dõi'}
            </span>
            <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center text-teal-700 shrink-0">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4">
            <div className="text-3xl font-bold text-slate-800 tracking-tight">
              {isLoading ? '—' : activePatientsCount}
            </div>
            <p className="text-xs font-medium text-teal-600 mt-2">
              {isLoading
                ? isEn
                  ? 'Loading...'
                  : 'Đang tải...'
                : isEn
                  ? `Out of ${totalPatients} total managed records`
                  : `Trong tổng số ${totalPatients} hồ sơ quản lý`}
            </p>
          </div>
        </div>

        {/* KPI 2: Số ca có cảnh báo mức độ Cao/Trung bình (Red/Yellow Alerts) */}
        <div
          className={`rounded-2xl p-5 border shadow-sm flex flex-col justify-between hover:shadow-md transition-all ${
            redAlertsCount > 0
              ? 'bg-[#FFF5F5] border-red-100'
              : yellowAlertsCount > 0
                ? 'bg-[#FEFCE8] border-amber-200/80'
                : 'bg-white border-slate-200/80'
          }`}
        >
          <div className="flex items-start justify-between">
            <span
              className={`text-sm font-medium ${
                redAlertsCount > 0
                  ? 'text-rose-700'
                  : yellowAlertsCount > 0
                    ? 'text-amber-700'
                    : 'text-slate-600'
              }`}
            >
              {isEn
                ? 'Red / Yellow Alert Cases'
                : 'Số ca cảnh báo Cao / Trung bình'}
            </span>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                redAlertsCount > 0
                  ? 'bg-red-100/80 text-rose-600'
                  : yellowAlertsCount > 0
                    ? 'bg-amber-100/80 text-amber-600'
                    : 'bg-slate-100 text-slate-500'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4">
            <div
              className={`text-3xl font-bold tracking-tight ${
                redAlertsCount > 0
                  ? 'text-rose-600'
                  : yellowAlertsCount > 0
                    ? 'text-amber-600'
                    : 'text-slate-800'
              }`}
            >
              {isLoading ? '—' : totalAlertsCount}
            </div>
            <p
              className={`text-xs font-medium mt-2 ${
                redAlertsCount > 0
                  ? 'text-rose-600/90'
                  : yellowAlertsCount > 0
                    ? 'text-amber-700/90'
                    : 'text-slate-500'
              }`}
            >
              {isLoading
                ? isEn
                  ? 'Loading...'
                  : 'Đang tải...'
                : isEn
                  ? `${redAlertsCount} Red (High) · ${yellowAlertsCount} Yellow (Medium)`
                  : `${redAlertsCount} mức Cao (Đỏ) · ${yellowAlertsCount} mức Trung bình (Vàng)`}
            </p>
          </div>
        </div>

        {/* KPI 3: Số phiếu xét nghiệm đang chờ xác nhận OCR (Pending Verification) */}
        <div
          onClick={() => onNavigate?.('results')}
          className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-teal-200 transition-all cursor-pointer"
        >
          <div className="flex items-start justify-between">
            <span className="text-sm font-medium text-slate-600">
              {isEn
                ? 'Pending OCR Verification'
                : 'Phiếu xét nghiệm chờ xác nhận OCR'}
            </span>
            <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600 shrink-0">
              <ScanText className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4">
            <div className="text-3xl font-bold text-slate-800 tracking-tight">
              {isLoading ? '—' : pendingOcrCount}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {isLoading
                ? isEn
                  ? 'Loading...'
                  : 'Đang tải...'
                : isEn
                  ? `${verifiedOcrCount} verified documents`
                  : `${verifiedOcrCount} phiếu đã xác nhận`}
            </p>
          </div>
        </div>
      </div>

      {/* Actionable Queues: 2 concise tables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {/* Queue 1: Danh sách thai phụ có cảnh báo bất thường gần đây */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-800 truncate">
                  {isEn
                    ? 'Recent Abnormal Alerts'
                    : 'Thai phụ có cảnh báo bất thường gần đây'}
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  {isEn
                    ? 'Prioritized Red & Yellow clinical alerts for review'
                    : 'Ưu tiên xem xét các ca cảnh báo Đỏ và Vàng'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadDashboardData()}
                disabled={isLoading}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                title={isEn ? 'Refresh' : 'Làm mới'}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('records')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline cursor-pointer"
              >
                {isEn ? 'View all' : 'Xem tất cả'}
              </button>
            </div>
          </div>

          <div className="mt-2">
            <DataTable<AbnormalAlertRow>
              data={abnormalAlerts}
              rowKey={(item) => item.id}
              minWidthClass="min-w-full"
              tableLayout="auto"
              isLoading={isLoading}
              loadingRows={
                <tr>
                  <td colSpan={4} className="py-12">
                    <div className="flex items-center justify-center gap-2 text-xs text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                      <span>
                        {isEn
                          ? 'Loading alerts...'
                          : 'Đang tải danh sách cảnh báo...'}
                      </span>
                    </div>
                  </td>
                </tr>
              }
              emptyMessage={
                isEn
                  ? 'No abnormal Red/Yellow alerts detected.'
                  : 'Hiện chưa ghi nhận ca cảnh báo bất thường nào.'
              }
              columns={[
                {
                  key: 'patientName',
                  header: isEn ? 'Patient' : 'Thai phụ',
                  cellClassName: 'whitespace-nowrap',
                  render: (item) => (
                    <div>
                      <div className="font-bold text-slate-800 text-sm">
                        {item.patientName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {item.gestationalAge}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'severity',
                  header: isEn ? 'Level' : 'Mức độ',
                  cellClassName: 'whitespace-nowrap',
                  render: (item) =>
                    item.severity === 'red' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-100/80 text-rose-700">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                        {isEn ? 'High (Red)' : 'Cao (Đỏ)'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-100/80 text-amber-700">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        {isEn ? 'Medium (Yellow)' : 'Trung bình (Vàng)'}
                      </span>
                    ),
                },
                {
                  key: 'detail',
                  header: isEn ? 'Alert Detail' : 'Nội dung cảnh báo',
                  render: (item) => (
                    <div className="max-w-[200px]">
                      <div
                        className="text-xs font-medium text-slate-700 truncate"
                        title={item.detail}
                      >
                        {item.detail}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {item.dateDisplay}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'actions',
                  header: isEn ? 'Action' : 'Thao tác',
                  align: 'right',
                  cellClassName: 'whitespace-nowrap',
                  render: (item) => (
                    <button
                      type="button"
                      onClick={() => onSelectPatient(item.profileId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-[#345C59] hover:bg-[#2A4B48] transition-colors shadow-sm cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {isEn ? 'Review' : 'Xem hồ sơ'}
                    </button>
                  ),
                },
              ] as DataTableColumn<AbnormalAlertRow>[]}
            />
          </div>
        </div>

        {/* Queue 2: Hàng đợi phiếu khám mới tải lên chờ xác nhận OCR */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <FileCheck2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-800 truncate">
                  {isEn
                    ? 'Pending OCR Verification Queue'
                    : 'Hàng đợi phiếu khám chờ xác nhận OCR'}
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  {isEn
                    ? 'Click Verify to compare extracted data with original scan'
                    : 'Bấm Verify để mở màn hình đối chiếu bản gốc'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadDashboardData()}
                disabled={isLoading}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                title={isEn ? 'Refresh' : 'Làm mới'}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('results')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline cursor-pointer"
              >
                {isEn ? 'View all' : 'Xem tất cả'}
              </button>
            </div>
          </div>

          <div className="mt-2">
            <DataTable<PendingOcrRow>
              data={pendingOcrQueue}
              rowKey={(item) => item.id}
              minWidthClass="min-w-full"
              tableLayout="auto"
              isLoading={isLoading}
              loadingRows={
                <tr>
                  <td colSpan={4} className="py-12">
                    <div className="flex items-center justify-center gap-2 text-xs text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                      <span>
                        {isEn
                          ? 'Loading OCR queue...'
                          : 'Đang tải hàng đợi phiếu OCR...'}
                      </span>
                    </div>
                  </td>
                </tr>
              }
              emptyMessage={
                isEn
                  ? 'All uploaded documents have been verified.'
                  : 'Tất cả phiếu khám tải lên đã được xác nhận.'
              }
              columns={[
                {
                  key: 'patientName',
                  header: isEn ? 'Patient' : 'Thai phụ',
                  cellClassName: 'whitespace-nowrap',
                  render: (item) => (
                    <div>
                      <div className="font-bold text-slate-800 text-sm">
                        {item.patientName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {item.gestationalAge}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'document',
                  header: isEn ? 'Document' : 'Phiếu khám',
                  render: (item) => (
                    <div className="max-w-[180px]">
                      <div className="text-xs font-semibold text-slate-700 truncate">
                        {item.documentTypeLabel}
                      </div>
                      <div
                        className="text-[11px] text-slate-400 truncate"
                        title={item.fileName}
                      >
                        {item.fileName} · {item.receivedAtDisplay}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: isEn ? 'OCR Status' : 'Trạng thái',
                  cellClassName: 'whitespace-nowrap',
                  render: (item) =>
                    item.rawStatus === 'failed' ? (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-100/70 text-rose-700">
                        {isEn ? 'Manual Entry' : 'Cần nhập tay'}
                      </span>
                    ) : item.rawStatus === 'pending' ||
                      item.rawStatus === 'processing' ? (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-600">
                        {isEn ? 'Processing' : 'Đang OCR...'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-100/80 text-amber-700">
                        {isEn
                          ? `Pending (${item.ocrConfidence.toFixed(0)}%)`
                          : `Chờ duyệt (${item.ocrConfidence.toFixed(0)}%)`}
                      </span>
                    ),
                },
                {
                  key: 'actions',
                  header: isEn ? 'Action' : 'Thao tác',
                  align: 'right',
                  cellClassName: 'whitespace-nowrap',
                  render: (item) => (
                    <button
                      type="button"
                      onClick={() => setVerifyingItem(item)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors shadow-sm cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      Verify
                    </button>
                  ),
                },
              ] as DataTableColumn<PendingOcrRow>[]}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
