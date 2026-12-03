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
