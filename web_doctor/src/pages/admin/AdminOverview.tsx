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
