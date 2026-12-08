import { LanguageCode } from '../types/settings.types';

export type TranslationKey =
  | 'nav.overview'
  | 'nav.records'
  | 'nav.results'
  | 'nav.consultations'
  | 'nav.deletions'
  | 'nav.reports'
  | 'nav.notifications'
  | 'nav.settings'
  | 'nav.logout'
  | 'nav.loggingOut'
  | 'nav.collapseSidebar'
  | 'nav.expandSidebar'
  | 'header.overview'
  | 'header.records'
  | 'header.results'
  | 'header.resultsSubtitle'
  | 'header.consultations'
  | 'header.deletions'
  | 'header.deletionsSubtitle'
  | 'header.reports'
  | 'header.notifications'
  | 'header.settings'
  | 'header.patientDetail'
  | 'header.hospitalName'
  | 'header.clinicRoom'
  | 'settings.title'
  | 'settings.subtitle'
  | 'settings.syncedBadge'
  | 'settings.appearance.title'
  | 'settings.appearance.desc'
  | 'settings.appearance.language'
  | 'settings.appearance.languageDesc'
  | 'settings.appearance.textSize'
  | 'settings.appearance.textSizeDesc'
  | 'settings.appearance.sizeSmall'
  | 'settings.appearance.sizeDefault'
  | 'settings.appearance.sizeLarge'
  | 'settings.appearance.sidebar'
  | 'settings.appearance.sidebarDesc'
  | 'settings.appearance.sidebarExpanded'
  | 'settings.appearance.sidebarCollapsed'
  | 'settings.appearance.previewTitle'
  | 'settings.appearance.previewSample'
  | 'settings.clinical.title'
  | 'settings.clinical.desc'
  | 'settings.clinical.standard'
  | 'settings.clinical.standardDesc'
  | 'settings.clinical.deltaTable'
  | 'settings.clinical.deltaTableDesc'
  | 'settings.notifications.title'
  | 'settings.notifications.desc'
  | 'settings.notifications.popup'
  | 'settings.notifications.popupDesc'
  | 'settings.notifications.poll'
  | 'settings.notifications.pollDesc'
  | 'settings.account.title'
  | 'settings.account.desc'
  | 'settings.account.currentPass'
  | 'settings.account.newPass'
  | 'settings.account.confirmPass'
  | 'settings.account.changePassBtn'
  | 'settings.resetDefaults';

export const TRANSLATIONS: Record<LanguageCode, Record<TranslationKey, string>> = {
  vi: {
    'nav.overview': 'Tổng quan',
    'nav.records': 'Hồ sơ thai kỳ',
    'nav.results': 'Đối chiếu kết quả',
    'nav.consultations': 'Tư vấn trực tuyến',
    'nav.deletions': 'Xét duyệt xóa hồ sơ',
    'nav.reports': 'Báo cáo',
    'nav.notifications': 'Thông báo',
    'nav.settings': 'Cài đặt',
    'nav.logout': 'Đăng xuất',
    'nav.loggingOut': 'Đang đăng xuất...',
    'nav.collapseSidebar': 'Thu gọn thanh bên',
    'nav.expandSidebar': 'Mở rộng thanh bên',
    'header.overview': 'Tổng quan hoạt động',
    'header.records': 'Quản lý Hồ sơ Thai kỳ',
    'header.results': 'Tiếp nhận & Đối chiếu Cận lâm sàng',
    'header.resultsSubtitle': 'Tiếp nhận tài liệu, trích xuất OCR số hóa và đối chiếu kết quả siêu âm, xét nghiệm toàn khoa.',
    'header.consultations': 'Tư vấn Sản khoa Trực tuyến',
    'header.deletions': 'Thẩm định Yêu cầu Xóa Hồ sơ Y tế',
    'header.deletionsSubtitle': 'Quy trình phê duyệt hai bước (Two-Step Approval) tuân thủ bảo mật dữ liệu y tế và quyền riêng tư NCKH.',
    'header.reports': 'Báo cáo thống kê',
    'header.notifications': 'Trung tâm Thông báo',
    'header.settings': 'Cài đặt hệ thống',
    'header.patientDetail': 'Chi tiết Hồ sơ Thai phụ',
    'header.hospitalName': 'Bệnh viện Phụ sản Trung ương',
    'header.clinicRoom': 'Phòng khám sản 402',
    'settings.title': 'Cài đặt không gian làm việc',
    'settings.subtitle': 'Tùy chỉnh ngôn ngữ, cỡ chữ, thanh điều hướng, chuẩn biểu đồ lâm sàng và bảo mật tài khoản bác sĩ.',
    'settings.syncedBadge': 'Đồng bộ tài khoản',
    'settings.appearance.title': 'Giao diện, Ngôn ngữ & Trợ năng',
    'settings.appearance.desc': 'Áp dụng tức thì trên toàn bộ cổng bác sĩ và lưu theo tài khoản.',
    'settings.appearance.language': 'Ngôn ngữ hiển thị',
    'settings.appearance.languageDesc': 'Chuyển đổi giao diện giữa Tiếng Việt và English.',
    'settings.appearance.textSize': 'Cỡ chữ hệ thống',
    'settings.appearance.textSizeDesc': 'Điều chỉnh tỷ lệ chữ đọc kết quả siêu âm và bảng biểu.',
    'settings.appearance.sizeSmall': 'Nhỏ (14px)',
    'settings.appearance.sizeDefault': 'Mặc định (16px)',
    'settings.appearance.sizeLarge': 'Lớn (18px)',
    'settings.appearance.sidebar': 'Thanh điều hướng (Sidebar)',
    'settings.appearance.sidebarDesc': 'Thu gọn để tăng không gian xem biểu đồ tăng trưởng.',
    'settings.appearance.sidebarExpanded': 'Mở rộng (260px)',
    'settings.appearance.sidebarCollapsed': 'Thu gọn (76px)',
    'settings.appearance.previewTitle': 'Mẫu xem trước cỡ chữ (Dữ liệu minh họa)',
    'settings.appearance.previewSample': 'Tuổi thai 32w 4d • EFW 1980 g (P52.4, Z = +0.06) — Quỹ đạo tăng trưởng ổn định.',
    'settings.clinical.title': 'Chuẩn Lâm sàng mặc định',
    'settings.clinical.desc': 'Thiết lập chuẩn tham chiếu khi mở biểu đồ quỹ đạo tăng trưởng.',
    'settings.clinical.standard': 'Chuẩn tham chiếu LMS mặc định',
    'settings.clinical.standardDesc': 'Áp dụng khi mở chi tiết thai phụ.',
    'settings.clinical.deltaTable': 'Tự động mở Bảng so sánh Delta',
    'settings.clinical.deltaTableDesc': 'Hiển thị sẵn bảng so sánh các lần khám ngay dưới mỗi biểu đồ.',
    'settings.notifications.title': 'Thông báo & Cảnh báo L5',
    'settings.notifications.desc': 'Kiểm soát pop-up khi có ca bất thường hoặc cập nhật OCR mới.',
    'settings.notifications.popup': 'Bật Pop-up thông báo hệ thống',
    'settings.notifications.popupDesc': 'Tự động hiển thị thông báo nổi khi có cảnh báo Đỏ/Vàng hoặc kết quả mới.',
    'settings.notifications.poll': 'Chu kỳ đồng bộ thông báo',
    'settings.notifications.pollDesc': 'Tần suất kiểm tra thông báo mới từ máy chủ.',
    'settings.account.title': 'Tài khoản & Đổi mật khẩu',
    'settings.account.desc': 'Thông tin bác sĩ đang đăng nhập và cập nhật mật khẩu bảo mật.',
    'settings.account.currentPass': 'Mật khẩu hiện tại',
    'settings.account.newPass': 'Mật khẩu mới (tối thiểu 8 ký tự)',
    'settings.account.confirmPass': 'Xác nhận mật khẩu mới',
    'settings.account.changePassBtn': 'Cập nhật mật khẩu',
    'settings.resetDefaults': 'Khôi phục mặc định',
  },
  en: {
    'nav.overview': 'Overview',
    'nav.records': 'Pregnancy Profiles',
    'nav.results': 'Paraclinical Queue',
    'nav.consultations': 'Live Consultation',
    'nav.deletions': 'Deletion Reviews',
    'nav.reports': 'Reports',
    'nav.notifications': 'Notifications',
    'nav.settings': 'Settings',
    'nav.logout': 'Sign Out',
    'nav.loggingOut': 'Signing out...',
    'nav.collapseSidebar': 'Collapse sidebar',
    'nav.expandSidebar': 'Expand sidebar',
    'header.overview': 'Clinical Overview',
    'header.records': 'Pregnancy Profile Management',
    'header.results': 'Paraclinical Document Queue & OCR',
    'header.resultsSubtitle': 'Ingest ultrasound documents, run OCR digitization, and verify clinical measurements.',
    'header.consultations': 'Live Obstetric Consultation',
    'header.deletions': 'Medical Record Deletion Reviews',
    'header.deletionsSubtitle': 'Two-step clinical approval workflow compliant with medical privacy regulations.',
    'header.reports': 'Clinical Reports',
    'header.notifications': 'Notification Center',
    'header.settings': 'System Settings',
    'header.patientDetail': 'Pregnancy Record Detail',
    'header.hospitalName': 'National Hospital of Obstetrics & Gynecology',
    'header.clinicRoom': 'Obstetrics Clinic 402',
    'settings.title': 'Workspace Settings',
    'settings.subtitle': 'Customize language, font scale, sidebar layout, default clinical standards, and account security.',
    'settings.syncedBadge': 'Account Synced',
    'settings.appearance.title': 'Appearance, Language & Accessibility',
    'settings.appearance.desc': 'Applied immediately across the Doctor Portal and synced to your account.',
    'settings.appearance.language': 'Display Language',
    'settings.appearance.languageDesc': 'Switch the interface between Vietnamese and English.',
    'settings.appearance.textSize': 'System Font Size',
    'settings.appearance.textSizeDesc': 'Scale typography for ultrasound readings and clinical tables.',
    'settings.appearance.sizeSmall': 'Small (14px)',
    'settings.appearance.sizeDefault': 'Default (16px)',
    'settings.appearance.sizeLarge': 'Large (18px)',
    'settings.appearance.sidebar': 'Navigation Sidebar',
    'settings.appearance.sidebarDesc': 'Collapse the sidebar to expand growth chart workspace.',
    'settings.appearance.sidebarExpanded': 'Expanded (260px)',
    'settings.appearance.sidebarCollapsed': 'Collapsed (76px)',
    'settings.appearance.previewTitle': 'Font Size Preview (Sample Data)',
    'settings.appearance.previewSample': 'GA 32w 4d • EFW 1980 g (P52.4, Z = +0.06) — Stable fetal growth trajectory.',
    'settings.clinical.title': 'Default Clinical Standards',
    'settings.clinical.desc': 'Configure default reference curves when opening fetal growth charts.',
    'settings.clinical.standard': 'Default LMS Reference Standard',
    'settings.clinical.standardDesc': 'Applied automatically when opening a patient record.',
    'settings.clinical.deltaTable': 'Auto-expand Delta Comparison Table',
    'settings.clinical.deltaTableDesc': 'Show visit-over-visit delta table below each growth chart.',
    'settings.notifications.title': 'Notifications & L5 Alerts',
    'settings.notifications.desc': 'Control pop-up alerts for Red/Yellow flags and new OCR results.',
    'settings.notifications.popup': 'Enable System Pop-up Alerts',
    'settings.notifications.popupDesc': 'Automatically display floating pop-ups for new clinical alerts.',
    'settings.notifications.poll': 'Notification Sync Interval',
    'settings.notifications.pollDesc': 'How often the portal checks for new server notifications.',
    'settings.account.title': 'Doctor Account & Password',
    'settings.account.desc': 'Signed-in clinician profile and password security update.',
    'settings.account.currentPass': 'Current Password',
    'settings.account.newPass': 'New Password (min 8 chars)',
    'settings.account.confirmPass': 'Confirm New Password',
    'settings.account.changePassBtn': 'Update Password',
    'settings.resetDefaults': 'Reset to Defaults',
  },
};
