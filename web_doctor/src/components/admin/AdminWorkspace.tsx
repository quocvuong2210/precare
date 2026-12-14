import React, { useEffect, useState } from 'react';
import {
  ClipboardList,
  LayoutDashboard,
  Loader2,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import type { AdminTabType } from '../../types/admin.types';
import { AdminOverview } from '../../pages/admin/AdminOverview';
import { AdminUsers } from '../../pages/admin/AdminUsers';
import { AdminAssignments } from '../../pages/admin/AdminAssignments';
import { AdminAuditLogs } from '../../pages/admin/AdminAuditLogs';
import { DeletionRequestsReview } from '../DeletionRequestsReview';
import { NotificationBell } from '../NotificationBell';
import precareIcon from '../../assets/precare-icon.png';

interface AdminWorkspaceProps {
  storedUser: {
    full_name?: string;
    email?: string;
  } | null;
  isLoggingOut: boolean;
  onLogout: () => void;
}

const ADMIN_NAV_ITEMS: Array<{
  id: AdminTabType;
  label: string;
  path: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'overview',
    label: 'Tổng quan hệ thống',
    path: '/admin/overview',
    title: 'Tổng quan Quản trị Hệ thống',
    subtitle: 'Giám sát tài khoản, hạ tầng microservices và phiên bản chuẩn LMS.',
    icon: LayoutDashboard,
  },
  {
    id: 'users',
    label: 'Quản lý tài khoản',
    path: '/admin/users',
    title: 'Quản lý Bác sĩ & Thai phụ',
    subtitle: 'Tạo tài khoản bác sĩ, tra cứu danh sách người dùng và khóa/mở tài khoản.',
    icon: Users,
  },
  {
    id: 'assignments',
    label: 'Phân công bác sĩ',
    path: '/admin/assignments',
    title: 'Điều phối Bác sĩ phụ trách',
    subtitle: 'Gán hoặc chuyển đổi bác sĩ phụ trách chính cho từng hồ sơ thai kỳ.',
    icon: UserCheck,
  },
  {
    id: 'deletions',
    label: 'Xét duyệt xóa dữ liệu',
    path: '/admin/deletions',
    title: 'Thẩm định Yêu cầu Xóa Hồ sơ (Toàn hệ thống)',
    subtitle: 'Phê duyệt hai bước các yêu cầu xóa dữ liệu y tế từ thai phụ và bác sĩ.',
    icon: ShieldAlert,
  },
  {
    id: 'audit-logs',
    label: 'Nhật ký kiểm toán',
    path: '/admin/audit-logs',
    title: 'Nhật ký Kiểm toán (Audit Logs)',
    subtitle: 'Theo dõi thao tác quản trị và lâm sàng theo UUID (Zero PII).',
    icon: ClipboardList,
  },
];

function parseAdminTab(pathname: string): AdminTabType {
  const lower = pathname.toLowerCase();
  if (lower.startsWith('/admin/users')) return 'users';
  if (lower.startsWith('/admin/assignments')) return 'assignments';
  if (lower.startsWith('/admin/deletions')) return 'deletions';
  if (lower.startsWith('/admin/audit-logs')) return 'audit-logs';
  return 'overview';
}

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({
  storedUser,
  isLoggingOut,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTabType>(() =>
    typeof window !== 'undefined' ? parseAdminTab(window.location.pathname) : 'overview',
  );

  const navigateTab = (tab: AdminTabType) => {
    setActiveTab(tab);
    const meta = ADMIN_NAV_ITEMS.find((item) => item.id === tab);
    if (meta && typeof window !== 'undefined' && window.location.pathname !== meta.path) {
      window.history.pushState(null, '', meta.path);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const meta = ADMIN_NAV_ITEMS.find((item) => item.id === activeTab);
    if (meta && !window.location.pathname.startsWith('/admin')) {
      window.history.replaceState(null, '', meta.path);
    }
    const onPop = () => setActiveTab(parseAdminTab(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [activeTab]);

  const currentMeta = ADMIN_NAV_ITEMS.find((item) => item.id === activeTab) || ADMIN_NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800 font-sans">
      <aside className="w-[260px] bg-white border-r border-slate-200/80 flex flex-col justify-between shrink-0 min-h-screen sticky top-0 h-screen p-5">
        <div className="space-y-7">
          <div
            className="flex items-center gap-3 cursor-pointer select-none"
            onClick={() => navigateTab('overview')}
          >
            <img
              src={precareIcon}
              alt="PreCare Logo"
              className="w-10 h-10 rounded-xl object-contain shrink-0 drop-shadow-xs"
            />
            <div>
              <div className="text-xl font-bold text-slate-800 tracking-tight leading-tight">PreCare</div>
              <div className="text-[10px] font-bold tracking-wider text-teal-700 uppercase">ADMIN PORTAL</div>
            </div>
          </div>

          <nav className="space-y-1.5">
            {ADMIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTab(item.id)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3 rounded-xl text-sm font-medium text-left transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#0F766E] text-white shadow-sm font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2">
          <div className="border border-slate-200/80 rounded-2xl p-3 bg-white flex items-center gap-3 shadow-xs">
            <div className="w-11 h-11 rounded-full bg-teal-50 shrink-0 border border-teal-100 flex items-center justify-center text-teal-700">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-800 truncate">
                {storedUser?.full_name || 'Quản trị viên'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {storedUser?.email || 'admin@precare.vn'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            disabled={isLoggingOut}
            className="w-full flex items-center justify-center gap-2 py-2 text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer disabled:opacity-50"
          >
            {isLoggingOut ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
            ) : (
              <LogOut className="w-3.5 h-3.5" />
            )}
            <span>{isLoggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white/80 backdrop-blur-md border-b border-slate-200/80 px-8 py-4 sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-800 tracking-tight truncate">
              {currentMeta.title}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 truncate">{currentMeta.subtitle}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <NotificationBell />
            <span className="px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-xs font-bold text-teal-800">
              Admin Mode
            </span>
          </div>
        </header>

        <main className="p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'users' ? (
            <AdminUsers />
          ) : activeTab === 'assignments' ? (
            <AdminAssignments />
          ) : activeTab === 'deletions' ? (
            <DeletionRequestsReview />
          ) : activeTab === 'audit-logs' ? (
            <AdminAuditLogs />
          ) : (
            <AdminOverview onNavigateTab={navigateTab} />
          )}
        </main>
      </div>
    </div>
  );
};
