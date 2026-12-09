import React, { useState, useEffect } from 'react';
import { authApi } from './services/auth.service';
import { Dashboard } from './pages/Dashboard';
import { PatientDetail } from './pages/PatientDetail';
import { PregnancyProfile } from './pages/PregnancyProfile';
import { TestResults } from './pages/TestResults';
import { Reports } from './pages/Reports';
import { Register } from './pages/Register';
import { Login } from './pages/Login';
import { ForgotPassword } from './pages/ForgotPassword';
import { ResetPassword } from './pages/ResetPassword';
import { Settings as SettingsPage } from './pages/Settings';
import { NotificationsPage } from './pages/Notifications';
import { Consultations } from './pages/Consultations';
import precareIcon from './assets/precare-icon.png';
import { useSettings } from './context/SettingsContext';
// ============================================================================
import { ShieldAlert } from 'lucide-react';
import { DeletionRequestsReview } from './components/DeletionRequestsReview';
import { AdminWorkspace } from './components/admin/AdminWorkspace';
import { NotificationBell } from './components/NotificationBell';
import { useNotify } from './context/NotificationContext';
import {
  ConsultationSocketProvider,
  useConsultationSocket,
} from './context/ConsultationSocketContext';
import {
  HeartPulse,
  LayoutDashboard,
  BookOpen,
  BarChart2,
  Settings,
  Stethoscope,
  LogOut,
  ArrowRight,
  Loader2,
  ScanText,
  PanelLeftClose,
  Bell,
  PanelLeftOpen,
  MessageSquare,
} from 'lucide-react';

type AppView = 'login' | 'register' | 'app' | 'forgot-password' | 'reset-password';
type TabType = 'overview' | 'records' | 'results' | 'consultations' | 'deletions' | 'reports' | 'notifications' | 'settings';

interface ParsedRoute {
  view: AppView;
  tab: TabType;
  patientId: string | null;
}

/**
 * Phân tích URL pathname để ánh xạ chính xác View, Tab và ID bệnh nhân
 */
function parseLocation(pathname: string): ParsedRoute {
  if (typeof window === 'undefined') {
    return { view: 'login', tab: 'overview', patientId: null };
  }

  const path = pathname.toLowerCase().trim();
  let token = localStorage.getItem('precare_token');
  if (token?.startsWith('mock')) {
    localStorage.removeItem('precare_token');
    localStorage.removeItem('precare_refresh_token');
    localStorage.removeItem('precare_user');
    token = null;
  }

  // 1. Tuyến đường công khai (Auth)
  if (path === '/register' || path.startsWith('/register')) {
    return { view: 'register', tab: 'overview', patientId: null };
  }
  if (path === '/forgot-password' || path.startsWith('/forgot-password')) {
    return { view: 'forgot-password', tab: 'overview', patientId: null };
  }
  if (path === '/reset-password' || path.startsWith('/reset-password')) {
    return { view: 'reset-password', tab: 'overview', patientId: null };
  }

  // Nếu chưa đăng nhập, tự động chuyển về Login
  if (!token) {
    return { view: 'login', tab: 'overview', patientId: null };
  }

  // 2. Tuyến đường nội bộ đã xác thực (Doctor Portal)
  // Chi tiết bệnh án thai phụ: /pregnancy-profiles/{id} hoặc /patients/{id}
  const profileDetailMatch = pathname.match(/^\/pregnancy-profiles\/([a-zA-Z0-9_-]+)/i);
  if (profileDetailMatch && profileDetailMatch[1]) {
    return { view: 'app', tab: 'records', patientId: profileDetailMatch[1] };
  }
  const patientDetailMatch = pathname.match(/^\/patients\/([a-zA-Z0-9_-]+)/i);
  if (patientDetailMatch && patientDetailMatch[1]) {
    return { view: 'app', tab: 'records', patientId: patientDetailMatch[1] };
  }

  // Tab Quản lý Hồ sơ Thai kỳ: /pregnancy-profiles hoặc /records
  if (
    path === '/pregnancy-profiles' ||
    path.startsWith('/pregnancy-profiles') ||
    path === '/records' ||
    path.startsWith('/records') ||
    path === '/patients' ||
    path.startsWith('/patients')
  ) {
    return { view: 'app', tab: 'records', patientId: null };
  }

  // Tab Kết quả xét nghiệm: /results
  if (path === '/results' || path.startsWith('/results')) {
    return { view: 'app', tab: 'results', patientId: null };
  }

  // Tab Tư vấn trực tuyến: /consultations
  if (path === '/consultations' || path.startsWith('/consultations')) {
    return { view: 'app', tab: 'consultations', patientId: null };
  }

  if (path.startsWith('/deletions') || path.startsWith('/deletion-requests')) {
    return { view: 'app', tab: 'deletions', patientId: null };
  }

  // Tab Báo cáo: /reports
  if (path === '/reports' || path.startsWith('/reports')) {
    return { view: 'app', tab: 'reports', patientId: null };
  }

  if (path === '/notifications' || path.startsWith('/notifications')) {
    return { view: 'app', tab: 'notifications', patientId: null };
  }

  // Tab Cài đặt: /settings
  if (path === '/settings' || path.startsWith('/settings')) {
    return { view: 'app', tab: 'settings', patientId: null };
  }

  // Mặc định hoặc /dashboard -> Tab Tổng quan
  return { view: 'app', tab: 'overview', patientId: null };
}

const AppInner: React.FC = () => {
  const initialRoute = parseLocation(typeof window !== 'undefined' ? window.location.pathname : '');

  const [currentView, setCurrentView] = useState<AppView>(initialRoute.view);
  const { notify, unreadCount, refreshNotifications, resetNotificationState } = useNotify();
  const { unreadTotal: consultationUnreadTotal, queueCount: consultationQueueCount } = useConsultationSocket();
  const { preferences, updatePreferences, syncFromServer, t } = useSettings();
  const [activeTab, setActiveTab] = useState<TabType>(initialRoute.tab);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(initialRoute.patientId);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Đồng bộ chuyển tab và cập nhật URL trình duyệt (Two-way SPA Routing)
  const syncRoute = (tab: TabType, patientId: string | null = null) => {
    let targetPath = '/dashboard';
    if (patientId && tab !== 'results') {
      targetPath = `/pregnancy-profiles/${patientId}`;
    } else if (tab === 'records') {
      targetPath = '/pregnancy-profiles';
    } else if (tab === 'results') {
      targetPath = '/results';
    } else if (tab === 'consultations') {
      targetPath = '/consultations';
    } else if (tab === 'reports') {
      targetPath = '/reports';
    } else if (tab === 'settings') {
      targetPath = '/settings';
    } else if (tab === 'deletions') {
      targetPath = '/deletions';
    } else {
      targetPath = '/dashboard';
    }

    setActiveTab(tab);
    setSelectedPatientId(patientId);

    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  // Điều hướng giữa các View lớn (Login, Register, App)
  const navigateTo = (view: AppView, initialTab: TabType = 'overview') => {
    setCurrentView(view);
    let targetPath = '/login';
    if (view === 'app') {
      targetPath = initialTab === 'records' ? '/pregnancy-profiles' : '/dashboard';
      setActiveTab(initialTab);
      setSelectedPatientId(null);
    } else if (view === 'register') {
      targetPath = '/register';
    } else if (view === 'forgot-password') {
      targetPath = '/forgot-password';
    } else if (view === 'reset-password') {
      targetPath = '/reset-password';
    } else {
      targetPath = '/login';
    }

    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseLocation(window.location.pathname);
      setCurrentView(parsed.view);
      setActiveTab(parsed.tab);
      setSelectedPatientId(parsed.patientId);
    };
    window.addEventListener('popstate', handlePopState);

    // Đồng bộ URL khi truy cập root path '/'
    if (window.location.pathname === '/' || window.location.pathname === '') {
      const token = localStorage.getItem('precare_token');
      if (token) {
        window.history.replaceState(null, '', '/dashboard');
      } else {
        window.history.replaceState(null, '', '/login');
      }
    }

    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    try {
      setIsLoggingOut(true);
      await authApi.logout();
    } catch (err) {
      console.warn('Logout error:', err);
    } finally {
      setIsLoggingOut(false);
      localStorage.removeItem('precare_token');
      localStorage.removeItem('precare_refresh_token');
      localStorage.removeItem('precare_user');
      sessionStorage.clear();
      window.dispatchEvent(new Event('precare:auth-changed'));
      resetNotificationState();
      notify.info('Đã đăng xuất khỏi hệ thống.');
      navigateTo('login');
    }
  };

  const readStoredUser = () => {
    try {
      const u = localStorage.getItem('precare_user');
      return u ? JSON.parse(u) : null;
    } catch {
      return null;
    }
  };

  const [storedUser, setStoredUser] = useState(readStoredUser);

  useEffect(() => {
    const syncStoredUser = () => {
      setStoredUser(readStoredUser());
    };
    window.addEventListener('precare:user-updated', syncStoredUser);
    window.addEventListener('precare:auth-changed', syncStoredUser);
    window.addEventListener('storage', syncStoredUser);
    return () => {
      window.removeEventListener('precare:user-updated', syncStoredUser);
      window.removeEventListener('precare:auth-changed', syncStoredUser);
      window.removeEventListener('storage', syncStoredUser);
    };
  }, []);

  // VIEW 1: ĐĂNG NHẬP (LOGIN THEO THIẾT KẾ FIGMA)
  if (currentView === 'login') {
    return (
      <div className="relative">
        <Login
          onSuccess={(authData) => {
            window.dispatchEvent(new Event('precare:auth-changed'));
            void refreshNotifications();
            void syncFromServer();
            notify.success('Đăng nhập hệ thống thành công!');
            syncRoute('overview', null);
            setCurrentView('app');
          }}
          onLoginSuccess={(_role) => {
            window.dispatchEvent(new Event('precare:auth-changed'));
            syncRoute('overview', null);
            setCurrentView('app');
          }}
          onNavigateToRegister={() => navigateTo('register')}
        />
      </div>
    );
  }

  // VIEW 2: ĐĂNG KÝ (REGISTER 5 BƯỚC)
  if (currentView === 'register') {
    return (
      <div className="relative">
        <Register
          onLoginClick={() => navigateTo('login')}
          onSuccess={(userData) => {
            console.log('Registration success:', userData);
            navigateTo('app');
          }}
        />
      </div>
    );
  }

  // VIEW 3: QUÊN MẬT KHẨU
  if (currentView === 'forgot-password') {
    return (
      <ForgotPassword
        onNavigateToLogin={() => navigateTo('login')}
      />
    );
  }

  // VIEW 4: ĐẶT LẠI MẬT KHẨU (từ link email)
  if (currentView === 'reset-password') {
    return (
      <ResetPassword
        onNavigateToLogin={() => navigateTo('login')}
      />
    );
  }

  if (storedUser?.role === 'admin') {
    return (
      <AdminWorkspace
        storedUser={storedUser}
        isLoggingOut={isLoggingOut}
        onLogout={handleLogout}
      />
    );
  }

  // VIEW 3: GIAO DIỆN BÁC SĨ (DASHBOARD)
  const isCollapsed = preferences.sidebar_collapsed;
  const consultationBadgeCount = consultationUnreadTotal + consultationQueueCount;
  const navItems = [
    { id: 'overview', label: t('nav.overview'), icon: LayoutDashboard },
    { id: 'records', label: t('nav.records'), icon: BookOpen },
    { id: 'results', label: t('nav.results'), icon: ScanText },
    { id: 'consultations', label: t('nav.consultations'), icon: MessageSquare },
    { id: 'deletions', label: t('nav.deletions'), icon: ShieldAlert },
    { id: 'reports', label: t('nav.reports'), icon: BarChart2 },
    { id: 'notifications', label: t('nav.notifications'), icon: Bell },
    { id: 'settings', label: t('nav.settings'), icon: Settings },
  ] as const;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800 font-sans">
      {/* Left Sidebar (260px / 76px collapsed) */}
      <aside
        className={`${
          isCollapsed ? 'w-[76px] px-3 py-5' : 'w-[260px] p-5'
        } bg-white border-r border-slate-200/80 flex flex-col justify-between shrink-0 min-h-screen sticky top-0 h-screen transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]`}
      >
        <div className="space-y-6">
          {/* Logo & Collapse Button */}
          <div className={`flex items-center ${isCollapsed ? 'flex-col gap-3' : 'justify-between'}`}>
            <div
              className="flex items-center gap-3 cursor-pointer select-none min-w-0"
              onClick={() => syncRoute('overview', null)}
            >
              <img src={precareIcon} alt="PreCare" className={`${isCollapsed ? 'w-11 h-11' : 'w-12 h-12'} rounded-xl object-contain shrink-0`} />
              {!isCollapsed && (
                <div className="min-w-0">
                  <div className="text-xl font-bold text-slate-800 tracking-tight leading-tight">PreCare</div>
                  <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">DIGITAL OBSTETRICS</div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void updatePreferences({ sidebar_collapsed: !isCollapsed })}
              aria-label={isCollapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
              title={isCollapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
              className="w-8 h-8 rounded-lg border border-slate-200/80 bg-slate-50 hover:bg-slate-100 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              {isCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Navigation Items */}
          <nav className="space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => syncRoute(item.id, null)}
                  title={isCollapsed ? item.label : undefined}
                  className={`w-full flex items-center ${
                    isCollapsed ? 'justify-center px-2 py-3' : 'gap-3.5 px-4 py-3 text-left'
                  } rounded-xl text-sm font-medium transition-all duration-300 ease-out cursor-pointer ${
                    isActive
                      ? 'bg-[#4D7D74] text-white shadow-sm font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                  {!isCollapsed && <span className="truncate flex-1">{item.label}</span>}
                  {!isCollapsed && item.id === 'notifications' && unreadCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                  {!isCollapsed && item.id === 'consultations' && consultationBadgeCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white">
                      {consultationBadgeCount > 99 ? '99+' : consultationBadgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Doctor Profile Card & Logout */}
        <div className="space-y-2">
          <div
            className={`border border-slate-200/80 rounded-2xl bg-white flex items-center shadow-xs ${
              isCollapsed ? 'justify-center p-2' : 'gap-3 p-3'
            }`}
          >
            <div className="w-10 h-10 rounded-full bg-slate-100 overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center text-teal-800">
              <Stethoscope className="w-5 h-5 text-teal-700" />
            </div>
            {!isCollapsed && (
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-800 truncate">
                  {storedUser?.full_name || (preferences.language === 'en' ? 'Account' : 'Tài khoản')}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {storedUser?.email || (preferences.language === 'en' ? 'No email' : 'Chưa có email')}
                </div>
              </div>
            )}
          </div>

          <button
            onClick={handleLogout}
            disabled={isLoggingOut}
            title={isCollapsed ? t('nav.logout') : undefined}
            className="w-full flex items-center justify-center gap-2 py-2 text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoggingOut ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
            ) : (
              <LogOut className="w-3.5 h-3.5" />
            )}
            {!isCollapsed && (
              <span>{isLoggingOut ? t('nav.loggingOut') : t('nav.logout')}</span>
            )}
          </button>
        </div>
      </aside>
      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        {!selectedPatientId && (
          <header className="bg-white/80 backdrop-blur-md border-b border-slate-200/80 px-8 py-4 sticky top-0 z-30 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-slate-800 tracking-tight truncate">
                {selectedPatientId && activeTab !== 'results'
                  ? t('header.patientDetail')
                  : activeTab === 'records'
                    ? t('header.records')
                    : activeTab === 'results'
                      ? t('header.results')
                      : activeTab === 'consultations'
                        ? t('header.consultations')
                        : activeTab === 'deletions'
                        ? t('header.deletions')
                        : activeTab === 'reports'
                          ? t('header.reports')
                          : activeTab === 'notifications'
                            ? t('header.notifications')
                          : activeTab === 'settings'
                            ? t('header.settings')
                            : t('header.overview')}
              </h1>
              {activeTab === 'deletions' && (
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {t('header.deletionsSubtitle')}
                </p>
              )}
            </div>

            {/* Right Header Info */}
            <div className="flex items-center gap-3 shrink-0">
              <NotificationBell onNavigate={syncRoute} />

              <div className="hidden xl:block text-right pl-2">
                <div className="text-sm font-bold text-slate-800 leading-tight">{t('header.hospitalName')}</div>
                <div className="text-xs text-slate-500">{t('header.clinicRoom')}</div>
              </div>
            </div>
          </header>
        )}

        {/* Page Content Body */}
        <main className="p-8 max-w-[1440px] w-full mx-auto">
          <div key={`${activeTab}-${selectedPatientId ?? 'list'}`} className="animate-page-enter">
          {selectedPatientId && activeTab !== 'results' ? (
            <PatientDetail
              patientId={selectedPatientId}
              onBack={() => syncRoute('records', null)}
              onNavigateToResults={(pid) => syncRoute('results', pid)}
            />
          ) : activeTab === 'results' ? (
            <TestResults
              initialPatientId={selectedPatientId}
              onNavigateToProfile={(pid) => syncRoute('records', pid)}
            />
          ) : activeTab === 'records' ? (
            <PregnancyProfile onSelectPatient={(id) => syncRoute('records', id)} />
          ) : activeTab === 'consultations' ? (
            <Consultations />
          ) : activeTab === 'deletions' ? (
            <DeletionRequestsReview />
          ) : activeTab === 'reports' ? (
            <Reports />
          ) : activeTab === 'notifications' ? (
            <NotificationsPage onNavigate={syncRoute} />
          ) : activeTab === 'settings' ? (
            <SettingsPage />
          ) : (
            <Dashboard
              onSelectPatient={(id) => syncRoute('records', id)}
              onNavigate={(tab) => syncRoute(tab, null)}
            />
          )}
          </div>
        </main>
      </div>
    </div>
  );
};

export const App: React.FC = () => (
  <ConsultationSocketProvider>
    <AppInner />
  </ConsultationSocketProvider>
);

export default App;
