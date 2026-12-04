import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  ClipboardList,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { adminService } from '../../services/admin.service';
import type {
  AdminOverviewStats,
  AdminTabType,
} from '../../types/admin.types';

interface AdminOverviewProps {
  onNavigateTab: (tab: AdminTabType) => void;
}

export const AdminOverview: React.FC<AdminOverviewProps> = ({ onNavigateTab }) => {
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = async () => {
    setRefreshing(true);
    try {
      const s = await adminService.getOverviewStats();
      setStats(s);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const cards = [
    {
      label: 'Hồ sơ thai kỳ trên hệ thống',
      value: stats?.activePregnancies ?? '—',
      sub: 'Tổng hồ sơ thai kỳ đang quản lý',
      icon: UserCheck,
      tone: 'bg-emerald-50 text-emerald-700',
      onClick: () => onNavigateTab('assignments'),
    },
    {
      label: 'Hồ sơ chưa gán bác sĩ',
      value: stats?.unassignedProfiles ?? '—',
      sub: 'Cần điều phối bác sĩ phụ trách',
      icon: ShieldCheck,
      tone: 'bg-amber-50 text-amber-700',
      onClick: () => onNavigateTab('assignments'),
    },
    {
      label: 'Yêu cầu xóa đang chờ duyệt',
      value: stats?.pendingDeletions ?? '—',
      sub: 'Yêu cầu xóa hồ sơ chờ xử lý',
      icon: ShieldAlert,
      tone: 'bg-rose-50 text-rose-700',
      onClick: () => onNavigateTab('deletions'),
    },
    {
      label: 'Tổng tài khoản người dùng',
      value: stats?.totalUsers ?? '—',
      sub: 'Bác sĩ, thai phụ và quản trị viên',
      icon: Users,
      tone: 'bg-teal-50 text-teal-700',
      onClick: () => onNavigateTab('users'),
    },
  ];

  const dist = stats?.warningDistribution ?? {
    totalProfiles: 0,
    greenCount: 0,
    yellowCount: 0,
    redCount: 0,
  };
  const pct = (count: number, total: number) =>
    total > 0 ? Math.round((count / total) * 100) : 0;
  const greenPct = pct(dist.greenCount, dist.totalProfiles);
  const yellowPct = pct(dist.yellowCount, dist.totalProfiles);
  const redPct = pct(dist.redCount, dist.totalProfiles);

  const userBreak = stats?.userBreakdown ?? {
    doctors: 0,
    activeDoctors: 0,
    pregnantWomen: 0,
    admins: 0,
    lockedUsers: 0,
  };
  const totalUserCount = stats?.totalUsers ?? 0;

  const pregBreak = stats?.pregnancyBreakdown ?? {
    active: 0,
    completed: 0,
    terminated: 0,
    assigned: 0,
    unassigned: 0,
  };
  const totalPregCount = pregBreak.active + pregBreak.completed + pregBreak.terminated;
  const recentLogs = stats?.recentAuditLogs ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Activity className="w-4 h-4 text-teal-700" />
          <span>Bảng điều khiển tổng hợp dữ liệu thời gian thực từ Backend</span>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Làm mới Dashboard
        </button>
      </div>

      {/* 4 Thẻ KPI chính */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="text-left bg-white border border-slate-200/80 rounded-2xl p-5 hover:border-teal-300 hover:shadow-sm transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-500">{card.label}</span>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${card.tone}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold text-slate-900">{card.value}</div>
              <div className="text-xs text-slate-500 mt-1">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Hàng Dashboard giữa: Phân bố Tài khoản, Hồ sơ & Hoạt động gần đây */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-teal-700" />
              <h2 className="text-base font-bold text-slate-800">Phân bố tài khoản</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('users')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
            >
              Chi tiết →
            </button>
          </div>

          <div className="space-y-3.5">
            {[
              {
                label: 'Thai phụ',
                count: userBreak.pregnantWomen,
                bar: 'bg-sky-500',
              },
              {
                label: `Bác sĩ (${userBreak.activeDoctors} hoạt động)`,
                count: userBreak.doctors,
                bar: 'bg-teal-600',
              },
              {
                label: 'Quản trị viên',
                count: userBreak.admins,
                bar: 'bg-violet-500',
              },
            ].map((row) => {
              const p = pct(row.count, totalUserCount);
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">{row.label}</span>
                    <span className="font-bold text-slate-800 tabular-nums">
                      {row.count} ({p}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.bar} transition-all`}
                      style={{ width: `${p}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Tài khoản đang khóa</span>
            <span className="font-bold text-slate-800">{userBreak.lockedUsers}</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-teal-700" />
              <h2 className="text-base font-bold text-slate-800">Trạng thái hồ sơ thai kỳ</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('assignments')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
            >
              Phân công →
            </button>
          </div>

          <div className="space-y-3.5">
            {[
              { label: 'Đang theo dõi', count: pregBreak.active, bar: 'bg-emerald-500' },
              { label: 'Đã hoàn thành', count: pregBreak.completed, bar: 'bg-slate-400' },
              { label: 'Đã kết thúc', count: pregBreak.terminated, bar: 'bg-rose-400' },
            ].map((row) => {
              const p = pct(row.count, totalPregCount);
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">{row.label}</span>
                    <span className="font-bold text-slate-800 tabular-nums">
                      {row.count} ({p}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.bar} transition-all`}
                      style={{ width: `${p}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Đã phân công bác sĩ</span>
            <span className="font-bold text-teal-700">
              {pregBreak.assigned}/{totalPregCount} hồ sơ
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-bold text-slate-800">Hoạt động gần đây</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('audit-logs')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
              >
                Xem tất cả →
              </button>
            </div>

            {recentLogs.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">
                Chưa có nhật ký hoạt động nào.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-700 font-mono truncate">
                        {log.action}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {log.targetTable} · {log.actorRole || 'system'}
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono shrink-0">
                      {log.accessedAt
                        ? new Date(log.accessedAt).toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Hàng dưới: Phân bố mức cảnh báo lâm sàng & Cần xử lý */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200/80 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <h2 className="text-base font-bold text-slate-800">Phân bố mức cảnh báo lâm sàng</h2>
              <span className="text-xs text-slate-400">
                Theo kết quả phân tích gần nhất của mỗi hồ sơ
              </span>
            </div>

            <div className="flex items-baseline gap-2.5 mb-5">
              <span className="text-3xl font-extrabold text-slate-900">
                {dist.totalProfiles.toLocaleString('vi-VN')}
              </span>
              <span className="text-xs text-slate-500">
                thống kê trên các hồ sơ đã có kết quả phân tích
              </span>
            </div>

            <div className="h-4 w-full rounded-lg bg-slate-100 overflow-hidden flex gap-0.5 mb-6">
              {dist.totalProfiles > 0 ? (
                <>
                  {dist.greenCount > 0 && (
                    <div
                      className="h-full bg-emerald-500 rounded-l-lg transition-all"
                      style={{ width: `${greenPct}%` }}
                    />
                  )}
                  {dist.yellowCount > 0 && (
                    <div
                      className="h-full bg-amber-500 transition-all"
                      style={{ width: `${yellowPct}%` }}
                    />
                  )}
                  {dist.redCount > 0 && (
                    <div
                      className="h-full bg-rose-500 rounded-r-lg transition-all"
                      style={{ width: `${redPct}%` }}
                    />
                  )}
                </>
              ) : (
                <div className="h-full w-full bg-slate-100" />
              )}
            </div>

            <div className="space-y-3.5 text-sm">
              {[
                {
                  label: 'Xanh',
                  desc: 'Theo dõi thường xuyên',
                  dot: 'bg-emerald-500',
                  count: dist.greenCount,
                  percent: greenPct,
                },
                {
                  label: 'Vàng',
                  desc: 'Đề xuất theo dõi thêm',
                  dot: 'bg-amber-500',
                  count: dist.yellowCount,
                  percent: yellowPct,
                },
                {
                  label: 'Đỏ',
                  desc: 'Cần xem xét lâm sàng',
                  dot: 'bg-rose-500',
                  count: dist.redCount,
                  percent: redPct,
                },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${row.dot}`} />
                    <span className="font-semibold text-slate-800 w-12 shrink-0">{row.label}</span>
                    <span className="text-slate-500 truncate">{row.desc}</span>
                  </div>
                  <div className="flex items-center gap-5 shrink-0 tabular-nums">
                    <span className="font-bold text-slate-800">{row.count}</span>
                    <span className="text-xs text-slate-400 w-9 text-right">{row.percent}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-800 mb-4">Cần xử lý</h2>

            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold text-slate-800">Phân công bác sĩ phụ trách</div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                        (stats?.unassignedProfiles ?? 0) > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {stats?.unassignedProfiles ?? 0} chờ gán
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    {(stats?.unassignedProfiles ?? 0) > 0
                      ? `${stats?.unassignedProfiles} hồ sơ chưa có bác sĩ phụ trách chính`
                      : 'Tất cả hồ sơ hiện tại đã có bác sĩ phụ trách'}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('assignments')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:text-amber-900 cursor-pointer pt-0.5"
                  >
                    Điều phối bác sĩ <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200/80 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold text-slate-800">Xét duyệt yêu cầu xóa</div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                        (stats?.pendingDeletions ?? 0) > 0
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {stats?.pendingDeletions ?? 0} chờ duyệt
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    {(stats?.pendingDeletions ?? 0) > 0
                      ? `${stats?.pendingDeletions} yêu cầu xóa hồ sơ đang cần Admin phê duyệt`
                      : 'Không có yêu cầu xóa nào đang chờ xử lý'}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('deletions')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:text-rose-800 cursor-pointer pt-0.5"
                  >
                    Xem xét phê duyệt <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200/80 flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                  <ClipboardList className="w-4 h-4" />
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold text-slate-800">Kiểm tra nhật ký hệ thống</div>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-700 shrink-0">
                      Audit
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    Theo dõi truy cập dữ liệu và thao tác quản trị gần nhất
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('audit-logs')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800 cursor-pointer pt-0.5"
                  >
                    Mở nhật ký kiểm toán <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Truy cập dữ liệu bệnh nhân được ghi nhật ký đầy đủ.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
