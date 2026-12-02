import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Calendar,
  AlertTriangle,
  FileText,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import {
  fetchPregnancyProfilesApi,
  PregnancyRecordItem,
} from '../services/pregnancyProfile.service';
import { ingestService } from '../services/ingest.service';
import { fetchNotifications } from '../services/notification.service';
import {
  CheckupTimelineRecord,
  fetchCheckupHistory,
} from '../services/checkup.service';
import { fetchPregnancyTrajectory } from '../services/trajectory.service';
import { getTodayISO } from '../services/pregnancyCalculator';

interface DashboardVisitRow {
  id: string;
  profileId: string;
  patientName: string;
  gestationalAge: string;
  dateDisplay: string;
  checkupDate: string;
  reason: string;
  ocrStatus: 'confirmed' | 'pending' | 'none';
}

interface RiskPatientItem {
  id: string;
  name: string;
  detail: string;
}

interface DashboardProps {
  onSelectPatient: (id: string) => void;
  onNavigate?: (tab: 'records' | 'results' | 'notifications') => void;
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
  const [todayVisitsCount, setTodayVisitsCount] = useState(0);
  const [pendingAlertsCount, setPendingAlertsCount] = useState(0);
  const [totalNotificationsCount, setTotalNotificationsCount] = useState(0);
  const [pendingOcrCount, setPendingOcrCount] = useState(0);
  const [verifiedOcrCount, setVerifiedOcrCount] = useState(0);
  const [visitRows, setVisitRows] = useState<DashboardVisitRow[]>([]);
  const [showingTodayOnly, setShowingTodayOnly] = useState(true);

  const [highRiskPatients, setHighRiskPatients] = useState<RiskPatientItem[]>([]);
  const [monitorPatients, setMonitorPatients] = useState<RiskPatientItem[]>([]);
  const [normalPatientsCount, setNormalPatientsCount] = useState(0);

  const loadDashboardData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [profilesRes, worklistRes, notificationsRes] = await Promise.allSettled([
        fetchPregnancyProfilesApi({ page: 1, page_size: 100 }),
        ingestService.listWorklistQueue({ page: 1, page_size: 100 }),
        fetchNotifications({ limit: 50, offset: 0 }),
      ]);

      const profiles: PregnancyRecordItem[] =
        profilesRes.status === 'fulfilled' ? profilesRes.value.items : [];
      const totalProf =
        profilesRes.status === 'fulfilled' ? profilesRes.value.pagination.total_items : 0;

      const activeProfiles = profiles.filter((p) => p.status === 'active');
      setTotalPatients(totalProf);
      setActivePatientsCount(activeProfiles.length);

      // Worklist OCR stats
      const worklistItems =
        worklistRes.status === 'fulfilled' ? worklistRes.value.items || [] : [];
      const pendingOcr = worklistItems.filter(
        (item) => item.status !== 'verified' && item.status !== 'failed'
      ).length;
      const verifiedOcr = worklistItems.filter(
        (item) => item.status === 'verified'
      ).length;
      setPendingOcrCount(pendingOcr);
      setVerifiedOcrCount(verifiedOcr);

      // Notifications / alerts stats
      if (notificationsRes.status === 'fulfilled') {
        setPendingAlertsCount(notificationsRes.value.unread_count);
        setTotalNotificationsCount(notificationsRes.value.total);
      } else {
        setPendingAlertsCount(0);
        setTotalNotificationsCount(0);
      }

      // Fetch checkups & EFW trajectories for active profiles (capped to 15 for speed)
      const targetProfiles = activeProfiles.slice(0, 15);
      const [checkupResults, trajectoryResults] = await Promise.all([
        Promise.allSettled(
          targetProfiles.map((p) => fetchCheckupHistory(p.id))
        ),
        Promise.allSettled(
          targetProfiles.slice(0, 10).map((p) =>
            fetchPregnancyTrajectory(p.id, { metric: 'efw', standard: preferences.default_growth_standard })
          )
        ),
      ]);

      const todayIso = getTodayISO();
      const allVisitRows: DashboardVisitRow[] = [];
      const highRiskMap = new Map<string, RiskPatientItem>();
      const monitorMap = new Map<string, RiskPatientItem>();

      const pendingWorklistByProfile = new Set(
        worklistItems
          .filter((w) => w.status !== 'verified' && w.status !== 'failed')
          .map((w) => w.pregnancy_profile_id)
      );

      targetProfiles.forEach((profile, idx) => {
        const res = checkupResults[idx];
        const visits: CheckupTimelineRecord[] =
          res?.status === 'fulfilled' ? res.value : [];

        // Check trajectory alerts
        const trajRes = trajectoryResults[idx];
        if (trajRes?.status === 'fulfilled') {
          const traj = trajRes.value;
          const latestPoint = traj.measurements[traj.measurements.length - 1];
          if (
            traj.summary.has_trajectory_drop_alert ||
            latestPoint?.warning_level === 'red'
          ) {
            highRiskMap.set(profile.id, {
              id: profile.id,
              name: profile.patientName,
              detail: traj.summary.has_trajectory_drop_alert
                ? isEn
                  ? 'EFW trajectory drop >20 %ile'
                  : 'Tụt >20 bách phân vị EFW'
                : isEn
                  ? 'EFW Red Flag alert'
                  : 'Cảnh báo Đỏ chỉ số EFW',
            });
          } else if (latestPoint?.warning_level === 'yellow') {
            monitorMap.set(profile.id, {
              id: profile.id,
              name: profile.patientName,
              detail: isEn
                ? 'EFW borderline (Yellow Flag)'
                : 'Chỉ số EFW vùng theo dõi (Vàng)',
            });
          }
        }

        // Check latest checkup BP status
        if (visits.length > 0) {
          const latestVisit = [...visits].sort((a, b) =>
            b.checkup_date.localeCompare(a.checkup_date)
          )[0];
          const bpStatus = latestVisit.vitals.blood_pressure_status;
          if (bpStatus === 'crisis' || bpStatus === 'stage1_hypertension') {
            if (!highRiskMap.has(profile.id)) {
              highRiskMap.set(profile.id, {
                id: profile.id,
                name: profile.patientName,
                detail: isEn ? 'Hypertension alert' : 'Cảnh báo tăng huyết áp',
              });
            }
          } else if (bpStatus === 'elevated') {
            if (!highRiskMap.has(profile.id) && !monitorMap.has(profile.id)) {
              monitorMap.set(profile.id, {
                id: profile.id,
                name: profile.patientName,
                detail: isEn ? 'Elevated blood pressure' : 'Huyết áp tăng nhẹ',
              });
            }
          }
        }

        visits.forEach((v) => {
          const dateOnly = v.checkup_date.slice(0, 10);
          const cleanNote = v.notes
            ?.replace(/^\[DỮ LIỆU DEMO TIMELINE\]\s*/, '')
            .trim();
          const hasPendingOcr = pendingWorklistByProfile.has(profile.id);
          const ocrStatus: DashboardVisitRow['ocrStatus'] =
            v.biometric_data?.status === 'verified'
              ? 'confirmed'
              : hasPendingOcr || v.biometric_data
                ? 'pending'
                : 'none';

          allVisitRows.push({
            id: v.id,
            profileId: profile.id,
            patientName: profile.patientName,
            gestationalAge:
              v.gestational_age.formatted ||
              profile.gestationalAgeFormatted ||
              profile.gestationalAgeDisplay,
            dateDisplay: dateOnly.split('-').reverse().join('/'),
            checkupDate: dateOnly,
            reason:
              cleanNote ||
              (isEn ? 'Routine prenatal checkup' : 'Khám thai định kỳ'),
            ocrStatus,
          });
        });
      });

      const todayRows = allVisitRows.filter((r) => r.checkupDate === todayIso);
      setTodayVisitsCount(todayRows.length);

      if (todayRows.length > 0) {
        setShowingTodayOnly(true);
        setVisitRows(todayRows.slice(0, 8));
      } else {
        setShowingTodayOnly(false);
        const recent = [...allVisitRows]
          .sort((a, b) => b.checkupDate.localeCompare(a.checkupDate))
          .slice(0, 8);
        setVisitRows(recent);
      }

      const highList = Array.from(highRiskMap.values());
      const monitorList = Array.from(monitorMap.values()).filter(
        (m) => !highRiskMap.has(m.id)
      );
      setHighRiskPatients(highList);
      setMonitorPatients(monitorList);
      setNormalPatientsCount(
        Math.max(0, activeProfiles.length - highList.length - monitorList.length)
      );
    } finally {
      setIsLoading(false);
    }
  }, [isEn, preferences.default_growth_standard]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  return (
    <div className="space-y-6">
      {/* Top 4 KPI / Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Card 1: Tổng thai phụ quản lý */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between">
            <span className="text-sm font-medium text-slate-600">
              {isEn ? 'Total Managed Patients' : 'Tổng thai phụ quản lý'}
            </span>
            <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center text-teal-700">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4">
            <div className="text-3xl font-bold text-slate-800 tracking-tight">
              {isLoading ? '—' : totalPatients}
            </div>
            <p className="text-xs font-medium text-teal-600 mt-2">
              {isLoading
                ? isEn
                  ? 'Loading...'
                  : 'Đang tải...'
                : isEn
                  ? `${activePatientsCount} active pregnancies`
                  : `${activePatientsCount} thai kỳ đang theo dõi`}
            </p>
          </div>
        </div>

        {/* Card 2: Lượt khám hôm nay */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between">
            <span className="text-sm font-medium text-slate-600">
              {isEn ? "Today's Visits" : 'Lượt khám hôm nay'}
            </span>
            <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center text-teal-700">
              <Calendar className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4">
            <div className="text-3xl font-bold text-slate-800 tracking-tight">
              {isLoading ? '—' : todayVisitsCount}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {isLoading
                ? isEn
                  ? 'Loading...'
                  : 'Đang tải...'
                : todayVisitsCount > 0
                  ? isEn
                    ? 'Recorded today'
                    : 'Đã ghi nhận trong ngày'
                  : isEn
                    ? `${visitRows.length} recent visits below`
                    : `${visitRows.length} lượt khám gần đây bên dưới`}
            </p>
          </div>
        </div>

        {/* Card 3: Cảnh báo chờ xử lý */}
        <div className="bg-[#FFF5F5] rounded-2xl p-5 border border-red-100 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between">
            <span className="text-sm font-medium text-rose-600">
              {isEn ? 'Pending Alerts' : 'Cảnh báo chờ xử lý'}
            </span>
            <div className="w-10 h-10 rounded-xl bg-red-100/70 flex items-center justify-center text-rose-500">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4">
            <div className="text-3xl font-bold text-rose-500 tracking-tight">
              {isLoading ? '—' : pendingAlertsCount}
            </div>
            <p className="text-xs font-normal text-rose-500/90 mt-2">
              {isLoading
                ? isEn
                  ? 'Loading...'
                  : 'Đang tải...'
                : isEn
                  ? `${totalNotificationsCount} total notifications`
                  : `Tổng ${totalNotificationsCount} thông báo hệ thống`}
            </p>
          </div>
        </div>

        {/* Card 4: Phiếu OCR chờ xác nhận */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between">
            <span className="text-sm font-medium text-slate-600">
              {isEn ? 'OCR Forms Pending Review' : 'Phiếu OCR chờ xác nhận'}
            </span>
            <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center text-teal-700">
              <FileText className="w-5 h-5" />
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

      {/* Main Grid: Lịch khám & Bảng phân loại nguy cơ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Lịch khám hôm nay / gần đây */}
        <div className="lg:col-span-8 bg-white rounded-2xl p-6 border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between pb-5 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-bold text-slate-800">
                {showingTodayOnly
                  ? isEn
                    ? "Today's Appointments"
                    : 'Lịch khám hôm nay'
                  : isEn
                    ? 'Recent Prenatal Visits'
                    : 'Lịch khám gần đây'}
              </h2>
              <button
                type="button"
                onClick={() => void loadDashboardData()}
                disabled={isLoading}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                title={isEn ? 'Refresh' : 'Làm mới'}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigate?.('records')}
              className="text-sm font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer"
            >
              {isEn ? 'View all' : 'Xem tất cả'}
            </button>
          </div>

          <div className="overflow-x-auto mt-2">
            {isLoading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                <span>{isEn ? 'Loading visit records...' : 'Đang tải dữ liệu khám...'}</span>
              </div>
            ) : visitRows.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                {isEn
                  ? 'No prenatal visits recorded in the database yet.'
                  : 'Chưa có lượt khám nào được ghi nhận trong cơ sở dữ liệu.'}
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="text-xs text-slate-500 font-semibold border-b border-slate-100">
                    <th className="py-3.5 px-2 font-medium">{isEn ? 'Full Name' : 'Họ và tên'}</th>
                    <th className="py-3.5 px-2 font-medium">{isEn ? 'Gestational Age' : 'Tuổi thai'}</th>
                    <th className="py-3.5 px-2 font-medium">{isEn ? 'Visit Date' : 'Ngày khám'}</th>
                    <th className="py-3.5 px-2 font-medium">{isEn ? 'Clinical Notes' : 'Ghi chú khám'}</th>
                    <th className="py-3.5 px-2 font-medium">{isEn ? 'OCR Status' : 'Trạng thái OCR'}</th>
                    <th className="py-3.5 px-2 font-medium text-center">{isEn ? 'Action' : 'Hành động'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visitRows.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-4 px-2 font-bold text-slate-800 whitespace-nowrap">
                        {item.patientName}
                      </td>
                      <td className="py-4 px-2 text-slate-600 whitespace-nowrap">
                        {item.gestationalAge}
                      </td>
                      <td className="py-4 px-2 text-slate-600 whitespace-nowrap font-medium">
                        {item.dateDisplay}
                      </td>
                      <td className="py-4 px-2 text-slate-600 max-w-[200px] truncate" title={item.reason}>
                        {item.reason}
                      </td>
                      <td className="py-4 px-2 whitespace-nowrap">
                        {item.ocrStatus === 'confirmed' ? (
                          <span className="inline-flex items-center px-3 py-1 rounded-md text-xs font-semibold bg-emerald-100/70 text-emerald-700">
                            {isEn ? 'Confirmed' : 'Đã xác nhận'}
                          </span>
                        ) : item.ocrStatus === 'pending' ? (
                          <span className="inline-flex items-center px-3 py-1 rounded-md text-xs font-semibold bg-rose-100/70 text-rose-600">
                            {isEn ? 'Pending' : 'Chờ duyệt'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-3 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-600">
                            {isEn ? 'Direct' : 'Khám trực tiếp'}
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-2 text-center whitespace-nowrap">
                        <button
                          onClick={() => onSelectPatient(item.profileId)}
                          className="inline-flex items-center justify-center px-4 py-1.5 rounded-lg text-xs font-medium text-white bg-[#345C59] hover:bg-[#2A4B48] transition-colors shadow-sm cursor-pointer"
                        >
                          {isEn ? 'View Profile' : 'Xem hồ sơ'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Right Column: Bảng phân loại nguy cơ */}
        <div className="lg:col-span-4 bg-white rounded-2xl p-6 border border-slate-200/80 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-800">
            {isEn ? 'Risk Classification' : 'Bảng phân loại nguy cơ'}
          </h2>

          <div className="space-y-3.5 pt-1">
            {/* 1. Nguy cơ cao */}
            <div className="bg-[#FEF2F2] border border-rose-200/70 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block shrink-0"></span>
                  <span className="text-xs font-bold text-rose-600 tracking-tight">
                    {isEn ? 'HIGH RISK (URGENT)' : 'NGUY CƠ CAO (CẤP BÁCH)'}
                  </span>
                </div>
                <span className="text-xs font-bold text-rose-600">{highRiskPatients.length}</span>
              </div>
              {highRiskPatients.length === 0 ? (
                <p className="text-xs text-slate-600 leading-relaxed pl-4.5">
                  {isEn ? 'No high-risk alerts currently.' : 'Hiện chưa có ca nguy cơ cao.'}
                </p>
              ) : (
                <ul className="space-y-1 pl-4.5 pt-1">
                  {highRiskPatients.slice(0, 3).map((p) => (
                    <li key={p.id} className="text-xs text-slate-700">
                      <button
                        type="button"
                        onClick={() => onSelectPatient(p.id)}
                        className="font-semibold text-rose-700 hover:underline cursor-pointer"
                      >
                        {p.name}
                      </button>{' '}
                      — <span className="text-slate-600">{p.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* 2. Cần theo dõi sát */}
            <div className="bg-[#FEFCE8] border border-amber-200/70 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block shrink-0"></span>
                  <span className="text-xs font-bold text-amber-600 tracking-tight">
                    {isEn ? 'CLOSE MONITORING' : 'CẦN THEO DÕI SÁT'}
                  </span>
                </div>
                <span className="text-xs font-bold text-amber-600">{monitorPatients.length}</span>
              </div>
              {monitorPatients.length === 0 ? (
                <p className="text-xs text-slate-600 leading-relaxed pl-4.5">
                  {isEn ? 'No borderline cases currently.' : 'Hiện chưa có ca cần theo dõi sát.'}
                </p>
              ) : (
                <ul className="space-y-1 pl-4.5 pt-1">
                  {monitorPatients.slice(0, 3).map((p) => (
                    <li key={p.id} className="text-xs text-slate-700">
                      <button
                        type="button"
                        onClick={() => onSelectPatient(p.id)}
                        className="font-semibold text-amber-700 hover:underline cursor-pointer"
                      >
                        {p.name}
                      </button>{' '}
                      — <span className="text-slate-600">{p.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* 3. Bình thường / Khỏe mạnh */}
            <div className="bg-[#F0FDF4] border border-emerald-200/70 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0"></span>
                  <span className="text-xs font-bold text-emerald-600 tracking-tight">
                    {isEn ? 'NORMAL / HEALTHY' : 'BÌNH THƯỜNG / KHỎE MẠNH'}
                  </span>
                </div>
                <span className="text-xs font-bold text-emerald-600">{normalPatientsCount}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed pl-4.5">
                {isEn
                  ? `${normalPatientsCount} active pregnancies with stable trajectory.`
                  : `${normalPatientsCount} thai kỳ đang phát triển ổn định.`}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
