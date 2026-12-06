import React, { useEffect, useState } from 'react';
import {
  PASSWORD_INPUT_PROPS,
  preventPasswordSpaceKeyDown,
  sanitizePasswordInput,
} from '../lib/passwordInput';
import { createPortal } from 'react-dom';
import {
  Activity,
  BellRing,
  CheckCircle2,
  Globe,
  KeyRound,
  Languages,
  Loader2,
  Mail,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  RotateCcw,
  Save,
  ShieldCheck,
  Stethoscope,
  Type,
  User as UserIcon,
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import { useNotify } from '../context/NotificationContext';
import authService from '../services/auth.service';
import { changeDoctorPassword } from '../services/preferences.service';
import { LanguageCode, PollIntervalSeconds, TextSizeMode } from '../types/settings.types';
import { UserProfile } from '../types/auth.types';

type SettingsTab = 'security' | 'profile' | 'appearance';

export const Settings: React.FC = () => {
  const { preferences, isSyncing, updatePreferences, resetPreferences, t } =
    useSettings();
  const { notify } = useNotify();
  const isEn = preferences.language === 'en';

  const [activeTab, setActiveTab] = useState<SettingsTab>('security');

  // Security / Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Language modal state
  const [pendingLanguage, setPendingLanguage] = useState<LanguageCode | null>(null);

  // Personal profile state (loaded from GET /api/v1/auth/me)
  const initialUser = (() => {
    try {
      const raw = localStorage.getItem('precare_user');
      return raw ? (JSON.parse(raw) as UserProfile) : null;
    } catch {
      return null;
    }
  })();

  const [profile, setProfile] = useState<UserProfile | null>(initialUser);
  const [fullNameInput, setFullNameInput] = useState(
    initialUser?.full_name || initialUser?.fullName || ''
  );
  const [phoneInput, setPhoneInput] = useState(
    initialUser?.phone_number || initialUser?.phoneNumber || ''
  );
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  useEffect(() => {
    let mounted = true;
    setIsLoadingProfile(true);
    authService
      .getMe()
      .then((me) => {
        if (!mounted) return;
        setProfile(me);
        setFullNameInput(me.full_name || me.fullName || '');
        setPhoneInput(me.phone_number || me.phoneNumber || '');
      })
      .catch(() => {
        // Keep localStorage fallback if offline
      })
      .finally(() => {
        if (mounted) setIsLoadingProfile(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!pendingLanguage || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [pendingLanguage]);

  const handleUpdate = async (
    patch: Parameters<typeof updatePreferences>[0],
    feedbackVi: string,
    feedbackEn: string
  ) => {
    await updatePreferences(patch);
    notify.success(isEn ? feedbackEn : feedbackVi);
  };

  const handleReset = async () => {
    await resetPreferences();
    notify.info(
      isEn
        ? 'Restored default workspace settings.'
        : 'Đã khôi phục toàn bộ cài đặt mặc định.'
    );
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = fullNameInput.trim();
    const cleanedPhone = phoneInput.trim();

    if (cleanedName.length < 2) {
      notify.warning(
        isEn
          ? 'Full name must be at least 2 characters.'
          : 'Họ và tên phải có ít nhất 2 ký tự.'
      );
      return;
    }

    setIsSavingProfile(true);
    try {
      const updated = await authService.updateMe({
        full_name: cleanedName,
        phone_number: cleanedPhone || null,
      });
      setProfile(updated);
      setFullNameInput(updated.full_name || updated.fullName || cleanedName);
      setPhoneInput(updated.phone_number || updated.phoneNumber || '');
      notify.success(
        isEn
          ? 'Personal profile updated successfully.'
          : 'Đã cập nhật hồ sơ cá nhân thành công!'
      );
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { detail?: string } } };
      const detail = axiosErr.response?.data?.detail;
      notify.error(
        typeof detail === 'string'
          ? detail
          : isEn
            ? 'Could not update personal profile.'
            : 'Không thể cập nhật hồ sơ cá nhân. Vui lòng thử lại.'
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      notify.warning(
        isEn
          ? 'Please enter both current and new passwords.'
          : 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.'
      );
      return;
    }
    if (newPassword.length < 8) {
      notify.warning(
        isEn
          ? 'New password must be at least 8 characters.'
          : 'Mật khẩu mới phải có ít nhất 8 ký tự.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      notify.error(
        isEn
          ? 'Password confirmation does not match.'
          : 'Xác nhận mật khẩu mới không khớp.'
      );
      return;
    }

    setIsChangingPassword(true);
    try {
      await changeDoctorPassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      notify.success(
        isEn ? 'Password updated successfully.' : 'Đổi mật khẩu thành công!'
      );
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { detail?: string } } };
      const detail = axiosErr.response?.data?.detail;
      notify.error(
        typeof detail === 'string'
          ? detail
          : isEn
            ? 'Could not change password. Please verify your current password.'
            : 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.'
      );
    } finally {
      setIsChangingPassword(false);
    }
  };

  const textSizeOptions: Array<{ value: TextSizeMode; label: string }> = [
    { value: 'small', label: isEn ? 'Small' : 'Nhỏ' },
    { value: 'default', label: isEn ? 'Default' : 'Mặc định' },
    { value: 'large', label: isEn ? 'Large' : 'Lớn' },
  ];

  const pollOptions: PollIntervalSeconds[] = [15, 30, 60];

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'security',
      label: isEn ? 'Account & Security' : 'Tài khoản & bảo mật',
      icon: <ShieldCheck className="w-4 h-4" />,
    },
    {
      id: 'profile',
      label: isEn ? 'Personal Profile' : 'Hồ sơ cá nhân',
      icon: <UserIcon className="w-4 h-4" />,
    },
    {
      id: 'appearance',
      label: isEn ? 'Appearance' : 'Giao diện',
      icon: <Languages className="w-4 h-4" />,
    },
  ];

  const resolvedEmail = profile?.email || 'doctor@precare.vn';
  const resolvedRole = profile?.role || 'doctor';
  const resolvedActive = profile?.is_active ?? profile?.isActive ?? true;

  return (
    <div className="space-y-6 w-full">
      {/* Header Bar with Navigation Tabs */}
      <header className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-bold text-slate-900">
                {t('settings.title')}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                {isSyncing ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3 h-3" />
                )}
                {t('settings.syncedBadge')}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">{t('settings.subtitle')}</p>
          </div>

          {activeTab === 'appearance' && (
            <button
              type="button"
              onClick={() => void handleReset()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('settings.resetDefaults')}
            </button>
          )}
        </div>

        <nav
          role="tablist"
          aria-label={isEn ? 'Settings sections' : 'Danh mục cài đặt'}
          className="flex flex-wrap gap-1 border-t border-slate-100 bg-slate-50/60 px-4 pt-2"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-t-xl border-b-2 transition-all cursor-pointer ${
                  isActive
                    ? 'border-[#275248] bg-white text-[#275248] shadow-2xs'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* TAB 1: Tài khoản & bảo mật */}
      {activeTab === 'security' && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs space-y-5">
          <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-[#275248] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {t('settings.account.title')}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('settings.account.desc')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-full bg-white border border-slate-200 flex items-center justify-center text-[#275248] shrink-0">
                <Stethoscope className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">
                  {fullNameInput || 'Bác sĩ PreCare'}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {resolvedEmail} •{' '}
                  <span className="uppercase font-semibold text-[#275248]">
                    {resolvedRole}
                  </span>
                </div>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold border ${
                resolvedActive
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {resolvedActive
                ? isEn
                  ? 'Verified Account'
                  : 'Tài khoản đang hoạt động'
                : isEn
                  ? 'Inactive'
                  : 'Ngưng hoạt động'}
            </span>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              {isEn ? 'Change Password' : 'Đổi mật khẩu đăng nhập'}
            </h4>
            <form
              onSubmit={handleChangePassword}
              className="grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              <input
                type="password"
                value={currentPassword}
                onKeyDown={preventPasswordSpaceKeyDown}
                onChange={(e) => setCurrentPassword(sanitizePasswordInput(e.target.value))}
                placeholder={t('settings.account.currentPass')}
                {...PASSWORD_INPUT_PROPS}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-800 focus:border-[#275248] focus:outline-none"
              />
              <input
                type="password"
                value={newPassword}
                onKeyDown={preventPasswordSpaceKeyDown}
                onChange={(e) => setNewPassword(sanitizePasswordInput(e.target.value))}
                placeholder={t('settings.account.newPass')}
                {...PASSWORD_INPUT_PROPS}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-800 focus:border-[#275248] focus:outline-none"
              />
              <input
                type="password"
                value={confirmPassword}
                onKeyDown={preventPasswordSpaceKeyDown}
                onChange={(e) => setConfirmPassword(sanitizePasswordInput(e.target.value))}
                placeholder={t('settings.account.confirmPass')}
                {...PASSWORD_INPUT_PROPS}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-800 focus:border-[#275248] focus:outline-none"
              />
              <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-[11px] text-slate-500">
                  {isEn
                    ? 'Minimum 8 characters, no spaces.'
                    : 'Mật khẩu tối thiểu 8 ký tự, không chứa khoảng trắng.'}
                </p>
                <button
                  type="submit"
                  disabled={isChangingPassword}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#275248] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f423a] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isChangingPassword ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  {t('settings.account.changePassBtn')}
                </button>
              </div>
            </form>
          </div>
        </section>
      )}

      {/* TAB 2: Hồ sơ cá nhân */}
      {activeTab === 'profile' && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-[#275248] flex items-center justify-center shrink-0">
                <UserIcon className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isEn ? 'Personal Profile' : 'Hồ sơ cá nhân'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isEn
                    ? 'Manage your physician display name and contact phone synced with PreCare.'
                    : 'Cập nhật họ tên hiển thị và số điện thoại liên hệ đồng bộ trực tiếp với hệ thống.'}
                </p>
              </div>
            </div>
            {isLoadingProfile && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {isEn ? 'Loading...' : 'Đang tải...'}
              </span>
            )}
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  {isEn ? 'Full Name' : 'Họ và tên bác sĩ'} *
                </span>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={150}
                    value={fullNameInput}
                    onChange={(e) => setFullNameInput(e.target.value)}
                    placeholder={isEn ? 'Dr. Le Minh' : 'BS. Lê Minh'}
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-3.5 py-2.5 text-xs text-slate-800 focus:border-[#275248] focus:outline-none"
                  />
                </div>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  {isEn ? 'Phone Number' : 'Số điện thoại liên hệ'}
                </span>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    maxLength={20}
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="0912345678"
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-3.5 py-2.5 text-xs text-slate-800 focus:border-[#275248] focus:outline-none"
                  />
                </div>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  {isEn ? 'Work Email (Read-only)' : 'Email công việc (Không thể đổi)'}
                </span>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    readOnly
                    value={resolvedEmail}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3.5 py-2.5 text-xs text-slate-500 cursor-not-allowed"
                  />
                </div>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  {isEn ? 'System Role' : 'Vai trò hệ thống'}
                </span>
                <div className="relative">
                  <Stethoscope className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    readOnly
                    value={resolvedRole.toUpperCase()}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3.5 py-2.5 text-xs font-semibold text-[#275248] cursor-not-allowed"
                  />
                </div>
              </label>
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-4">
              <button
                type="submit"
                disabled={isSavingProfile}
                className="inline-flex items-center gap-2 rounded-xl bg-[#275248] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f423a] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {isSavingProfile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                {isEn ? 'Save Profile' : 'Lưu hồ sơ cá nhân'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 3: Giao diện (bao gồm Giao diện, Lâm sàng & Thông báo) */}
      {activeTab === 'appearance' && (
        <div className="space-y-6">
          {/* Appearance, Language & Accessibility */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs space-y-5">
            <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-[#275248] flex items-center justify-center shrink-0">
                <Languages className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {t('settings.appearance.title')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('settings.appearance.desc')}
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {/* Language Switcher */}
              <div className="py-4 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-slate-500" />
                    {t('settings.appearance.language')}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('settings.appearance.languageDesc')}
                  </p>
                </div>
                <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdate(
                        { language: 'vi' },
                        'Đã chuyển ngôn ngữ sang Tiếng Việt.',
                        'Switched language to Vietnamese.'
                      )
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      preferences.language === 'vi'
                        ? 'bg-white text-[#275248] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tiếng Việt
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (preferences.language !== 'en') {
                        setPendingLanguage('en');
                      }
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      preferences.language === 'en'
                        ? 'bg-white text-[#275248] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    English
                  </button>
                </div>
              </div>

              {/* Font Size Selector */}
              <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                    <Type className="w-4 h-4 text-slate-500" />
                    {t('settings.appearance.textSize')}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('settings.appearance.textSizeDesc')}
                  </p>
                </div>
                <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start sm:self-auto">
                  {textSizeOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        void handleUpdate(
                          { text_size: opt.value },
                          `Đã đổi cỡ chữ sang: ${opt.label}`,
                          `Font size updated: ${opt.label}`
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        preferences.text_size === opt.value
                          ? 'bg-white text-[#275248] shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sidebar Collapse Toggle */}
              <div className="py-4 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                    {preferences.sidebar_collapsed ? (
                      <PanelLeftOpen className="w-4 h-4 text-slate-500" />
                    ) : (
                      <PanelLeftClose className="w-4 h-4 text-slate-500" />
                    )}
                    {t('settings.appearance.sidebar')}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('settings.appearance.sidebarDesc')}
                  </p>
                </div>
                <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdate(
                        { sidebar_collapsed: false },
                        'Đã mở rộng thanh Sidebar.',
                        'Sidebar expanded.'
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      !preferences.sidebar_collapsed
                        ? 'bg-white text-[#275248] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('settings.appearance.sidebarExpanded')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdate(
                        { sidebar_collapsed: true },
                        'Đã thu gọn thanh Sidebar.',
                        'Sidebar collapsed.'
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      preferences.sidebar_collapsed
                        ? 'bg-white text-[#275248] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('settings.appearance.sidebarCollapsed')}
                  </button>
                </div>
              </div>
            </div>

            {/* Live Clinical Typography Preview */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                {t('settings.appearance.previewTitle')}
              </div>
              <p className="text-sm font-medium text-slate-800 leading-relaxed">
                {t('settings.appearance.previewSample')}
              </p>
            </div>
          </section>

          {/* Clinical Defaults */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs space-y-4">
            <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Activity className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {t('settings.clinical.title')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('settings.clinical.desc')}
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              <div className="py-3 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-800">
                    {t('settings.clinical.standard')}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('settings.clinical.standardDesc')}
                  </p>
                </div>
                <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdate(
                        { default_growth_standard: 'intergrowth_21st' },
                        'Đã đặt chuẩn mặc định: INTERGROWTH-21st.',
                        'Default standard set to INTERGROWTH-21st.'
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      preferences.default_growth_standard === 'intergrowth_21st'
                        ? 'bg-white text-[#275248] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    INTERGROWTH-21st
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdate(
                        { default_growth_standard: 'hadlock' },
                        'Đã đặt chuẩn mặc định: Hadlock.',
                        'Default standard set to Hadlock.'
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      preferences.default_growth_standard === 'hadlock'
                        ? 'bg-white text-[#275248] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Hadlock
                  </button>
                </div>
              </div>

              <div className="py-3 last:pb-0 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-800">
                    {t('settings.clinical.deltaTable')}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('settings.clinical.deltaTableDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences.auto_open_delta_table}
                  onClick={() =>
                    void handleUpdate(
                      { auto_open_delta_table: !preferences.auto_open_delta_table },
                      'Đã cập nhật hiển thị bảng Delta mặc định.',
                      'Updated default Delta table visibility.'
                    )
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    preferences.auto_open_delta_table ? 'bg-[#275248]' : 'bg-slate-200'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                      preferences.auto_open_delta_table ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>

          {/* Notification Preferences */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs space-y-4">
            <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <BellRing className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {t('settings.notifications.title')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('settings.notifications.desc')}
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              <div className="py-3 first:pt-0 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-800">
                    {t('settings.notifications.popup')}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('settings.notifications.popupDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences.popup_alerts_enabled}
                  onClick={() =>
                    void handleUpdate(
                      { popup_alerts_enabled: !preferences.popup_alerts_enabled },
                      'Đã cập nhật cài đặt Pop-up thông báo.',
                      'Updated system pop-up preference.'
                    )
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    preferences.popup_alerts_enabled ? 'bg-[#275248]' : 'bg-slate-200'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                      preferences.popup_alerts_enabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="py-3 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-800">
                    {t('settings.notifications.poll')}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('settings.notifications.pollDesc')}
                  </p>
                </div>
                <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start sm:self-auto">
                  {pollOptions.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() =>
                        void handleUpdate(
                          { notification_poll_seconds: sec },
                          `Đã đặt chu kỳ đồng bộ thông báo: ${sec} giây.`,
                          `Notification sync interval set to ${sec}s.`
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        preferences.notification_poll_seconds === sec
                          ? 'bg-white text-[#275248] shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Language Switch Confirmation Modal (Portal to document.body to cover full viewport) */}
      {pendingLanguage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          >
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-page-enter space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#275248] flex items-center justify-center shrink-0">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {pendingLanguage === 'en'
                      ? 'Xác nhận chuyển sang Tiếng Anh?'
                      : 'Confirm switching to Vietnamese?'}
                  </h4>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {pendingLanguage === 'en'
                      ? 'Giao diện điều hướng, thanh tiêu đề và trang cài đặt sẽ được chuyển sang English và lưu vào tài khoản của bạn.'
                      : 'Navigation, headers, and settings labels will switch to Vietnamese and sync to your account.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingLanguage(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetLang = pendingLanguage;
                    setPendingLanguage(null);
                    void handleUpdate(
                      { language: targetLang },
                      targetLang === 'en'
                        ? 'Đã chuyển ngôn ngữ sang English.'
                        : 'Đã chuyển ngôn ngữ sang Tiếng Việt.',
                      targetLang === 'en'
                        ? 'Switched language to English.'
                        : 'Switched language to Vietnamese.'
                    );
                  }}
                  className="rounded-xl bg-[#275248] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f423a] cursor-pointer"
                >
                  {isEn ? 'Confirm' : 'Xác nhận'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
