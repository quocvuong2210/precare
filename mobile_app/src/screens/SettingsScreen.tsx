import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useIsFocused } from "@react-navigation/native";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import appConfig from "../../app.json";
import ScreenHeader from "../components/ScreenHeader";
import { useAppSettings } from "../context/AppSettingsContext";
import type { MainTabParamList } from "../navigation/MainTabs";
import type { RootStackParamList } from "../navigation/AppNavigator";
import { colors } from "../theme/colors";
import { settingsThemes } from "../theme/settings";
import { logout } from "../services/api";

const translations = {
  vi: {
    title: "Cài đặt",
    back: "Quay lại trang chủ",
    close: "Đóng",
    account: "Tài khoản",
    personal: "Thông tin cá nhân",
    password: "Đổi mật khẩu",
    general: "Chung",
    language: "Ngôn ngữ",
    darkMode: "Chế độ tối",
    support: "Hỗ trợ",
    help: "Trung tâm trợ giúp",
    terms: "Điều khoản sử dụng",
    version: "Phiên bản",
    privacySupport: "Quyền riêng tư & hỗ trợ",
    delete: "Yêu cầu xóa dữ liệu",
    textSize: "Điều chỉnh cỡ chữ",
    logout: "Đăng xuất",
    cancel: "Hủy",
    continue: "Tiếp tục",
    understood: "Đã hiểu",
    small: "Nhỏ",
    standard: "Mặc định",
    large: "Lớn",
    sample: "Mẹ an tâm, bé khỏe mạnh",
    textSizeNote: "Chọn cỡ chữ phù hợp để áp dụng cho toàn bộ ứng dụng.",
    passwordNote: "Xác thực email của mẹ để đặt lại mật khẩu qua mã OTP.",
    logoutNote: "Mẹ có muốn đăng xuất khỏi PreCare?",
    loggingOut: "Đang đăng xuất…",
    logoutError:
      "Chưa thể xóa phiên đăng nhập trên thiết bị. Vui lòng thử lại.",
    exportNote:
      "Chưa có hồ sơ khám được kết nối để xuất PDF. Mẹ có thể tải phiếu khám hoặc xem thông tin trong mục Hồ sơ.",
    upload: "Tải phiếu khám",
    records: "Xem hồ sơ",
    termsUpdated: "Hiệu lực: Phiên bản hiện hành",
    termsIntro:
      "Khi sử dụng ứng dụng PreCare, mẹ bầu đồng ý với các điều khoản hỗ trợ theo dõi thai kỳ dưới đây:",
    termsSections: [
      {
        title: "1. Mục đích & Phạm vi dịch vụ",
        body: "PreCare hỗ trợ thai phụ lưu trữ phiếu khám, số hóa chỉ số siêu âm, theo dõi biểu đồ tăng trưởng thai nhi và kết nối thông tin với bác sĩ phụ trách.",
      },
      {
        title: "2. Miễn trừ trách nhiệm y khoa",
        body: "Biểu đồ tăng trưởng, mức cảnh báo và dữ liệu trích xuất OCR chỉ mang tính hỗ trợ theo dõi, không thay thế chẩn đoán hay chỉ định trực tiếp của bác sĩ chuyên khoa. Khi có dấu hiệu bất thường (thai máy giảm, ra huyết, đau bụng hoặc cảnh báo đỏ), mẹ bầu cần đến cơ sở y tế ngay.",
      },
      {
        title: "3. Tài khoản & Độ chính xác thông tin",
        body: "Người dùng chịu trách nhiệm bảo mật mật khẩu, mã OTP và kiểm tra tính chính xác của tài liệu tải lên hoặc số đo nhập thủ công trước khi gửi xác nhận.",
      },
      {
        title: "4. Quyền riêng tư & Dữ liệu sức khỏe",
        body: "Hồ sơ thai kỳ và tài liệu siêu âm được bảo vệ bằng xác thực tài khoản. Mẹ bầu có quyền xem, chỉnh sửa thông tin cá nhân trong mục Hồ sơ hoặc gửi Yêu cầu xóa dữ liệu bất kỳ lúc nào.",
      },
      {
        title: "5. Quy định sử dụng & Cập nhật",
        body: "Không sử dụng ứng dụng cho mục đích trái phép hoặc can thiệp vào hệ thống máy chủ. Điều khoản có thể được cập nhật theo từng phiên bản để phù hợp tính năng và quy định mới.",
      },
    ],
    privacyNote:
      "Chính sách bảo mật chính thức chưa được cập nhật trong phiên bản này. Mẹ có thể xem và chỉnh sửa thông tin cá nhân trong mục Hồ sơ.",
    helpProfile: "Xem chỉ số thai kỳ & sửa tài khoản ở đâu?",
    helpProfileAnswer:
      "Vào mục Hồ sơ để xem các chỉ số thai kỳ đã lưu và bấm Chỉnh sửa tài khoản để cập nhật thông tin cá nhân.",
    helpUpload: "Làm sao thêm phiếu khám?",
    helpUploadAnswer:
      "Vào Tải lên để chọn ảnh, chụp phiếu khám hoặc thêm tệp PDF.",
    storageError: "Chưa thể lưu cài đặt trên thiết bị. Vui lòng thử lại.",
  },
  en: {
    title: "Settings",
    back: "Back to home",
    close: "Close",
    account: "Account",
    personal: "Personal information",
    password: "Change password",
    general: "General",
    language: "Language",
    darkMode: "Dark mode",
    support: "Support",
    help: "Help center",
    terms: "Terms of use",
    privacy: "Privacy policy",
    version: "Version",
    privacySupport: "Privacy & support",
    delete: "Request data deletion",
    export: "Export health records (PDF)",
    textSize: "Text size",
    logout: "Log out",
    cancel: "Cancel",
    continue: "Continue",
    understood: "Got it",
    small: "Small",
    standard: "Default",
    large: "Large",
    sample: "Care for you, care for your baby",
    textSizeNote: "Choose a comfortable text size for the entire app.",
    passwordNote:
      "Verify your email with a one-time code to reset your password.",
    logoutNote: "Would you like to log out of PreCare?",
    loggingOut: "Logging out…",
    logoutError:
      "Unable to clear the session on this device. Please try again.",
    exportNote:
      "No connected health records are available to export as PDF yet. You can upload a document or view your profile.",
    upload: "Upload a document",
    records: "View profile",
    termsUpdated: "Effective: Current release",
    termsIntro:
      "By using PreCare, you agree to the following terms for digital pregnancy tracking:",
    termsSections: [
      {
        title: "1. Purpose & Scope",
        body: "PreCare helps expecting mothers store checkup records, digitize ultrasound documents, track fetal growth charts, and share verified data with their care team.",
      },
      {
        title: "2. Medical Disclaimer",
        body: "Growth charts, warning levels, and OCR-extracted values are for tracking support only and do not replace a qualified doctor’s diagnosis or clinical advice. Seek immediate medical care if you notice warning signs such as reduced fetal movement, bleeding, or red alerts.",
      },
      {
        title: "3. Account & Data Accuracy",
        body: "You are responsible for keeping your password and OTP codes confidential and reviewing uploaded documents or manually entered measurements before submitting.",
      },
      {
        title: "4. Privacy & Health Records",
        body: "Your pregnancy profile and ultrasound documents are protected via authenticated access. You can view, edit your details in Profile, or submit a Request data deletion at any time.",
      },
      {
        title: "5. Acceptable Use & Updates",
        body: "You agree not to misuse the app or interfere with server operations. These terms may be updated across app releases to reflect new features and safeguards.",
      },
    ],
    privacyNote:
      "The official privacy policy is not available in this version. You can view and edit your personal information in your profile.",
    helpProfile: "Where can I view pregnancy metrics or edit my account?",
    helpProfileAnswer:
      "Go to Profile to view your saved pregnancy metrics and tap Edit account to update your account details.",
    helpUpload: "How do I add a medical document?",
    helpUploadAnswer:
      "Go to Upload to choose an image, take a photo, or add a PDF.",
    storageError: "Unable to save settings on this device. Please try again.",
  },
};

type Theme = typeof settingsThemes.light;
type Dialog =
  | "language"
  | "textSize"
  | "help"
  | "terms"
  | "privacy"
  | "export"
  | "logout"
  | "password";
type IconName = keyof typeof Ionicons.glyphMap;
type FontStyleFn = (
  baseSize: number,
  options?: { min?: number; max?: number; lineHeight?: number },
) => { fontSize: number; lineHeight?: number };
type RowProps = {
  icon: IconName;
  label: string;
  theme: Theme;
  fontStyle: FontStyleFn;
  value?: string;
  last?: boolean;
  danger?: boolean;
  dangerLabel?: boolean;
  hideChevron?: boolean;
  onPress?: () => void;
  toggle?: {
    value: boolean;
    onChange: (value: boolean) => void;
    disabled: boolean;
  };
};

function SettingsRow({
  icon,
  label,
  theme,
  fontStyle,
  value,
  last,
  danger,
  dangerLabel,
  hideChevron,
  onPress,
  toggle,
}: RowProps) {
  const content = (
    <>
      <View
        style={[
          styles.iconBox,
          {
            backgroundColor: danger
              ? theme.dangerBackground
              : theme.iconBackground,
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={18}
          color={danger ? theme.danger : colors.primary}
        />
      </View>
      <View
        style={[
          styles.rowContent,
          !last && {
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.divider,
          },
        ]}
      >
        <Text
          style={[
            styles.rowLabel,
            fontStyle(15, { lineHeight: 22, min: 14 }),
            {
              color: dangerLabel ? theme.danger : theme.text,
            },
          ]}
        >
          {label}
        </Text>
        {toggle ? (
          <View style={styles.switchContainer}>
            <Switch
              accessibilityLabel={label}
              value={toggle.value}
              onValueChange={toggle.onChange}
              disabled={toggle.disabled}
              trackColor={{ false: theme.switchTrack, true: colors.primary }}
              thumbColor="#FFFFFF"
              ios_backgroundColor={theme.switchTrack}
              style={styles.switch}
            />
          </View>
        ) : (
          <>
            {value && (
              <Text
                style={[
                  styles.rowValue,
                  fontStyle(14, { min: 13 }),
                  { color: theme.muted },
                ]}
              >
                {value}
              </Text>
            )}
            {onPress && !hideChevron && (
              <Ionicons name="chevron-forward" size={17} color={theme.muted} />
            )}
          </>
        )}
      </View>
    </>
  );

  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={styles.row}>{content}</View>
  );
}

function SettingsSection({
  title,
  theme,
  fontStyle,
  children,
}: {
  title: string;
  theme: Theme;
  fontStyle: FontStyleFn;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text
        style={[
          styles.sectionTitle,
          fontStyle(12, { lineHeight: 17, min: 11, max: 14 }),
          { color: theme.muted },
        ]}
      >
        {title.toLocaleUpperCase()}
      </Text>
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

export default function SettingsScreen({
  navigation,
}: BottomTabScreenProps<MainTabParamList, "Settings">) {
  const { preferences, fontStyle, updatePreference, isLoaded, storageError } =
    useAppSettings();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const logoutInProgress = useRef(false);
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const theme = settingsThemes[preferences.darkMode ? "dark" : "light"];
  const copy = translations[preferences.language];
  const shared = { theme, fontStyle };
  const close = () => {
    if (!logoutInProgress.current) {
      setDialog(null);
      setLogoutError(false);
    }
  };
  const rootNavigation = () =>
    navigation.getParent<NativeStackNavigationProp<RootStackParamList>>();
  const handleLogout = async () => {
    if (logoutInProgress.current) return;
    const root = rootNavigation();
    if (!root) {
      setLogoutError(true);
      return;
    }
    logoutInProgress.current = true;
    setLoggingOut(true);
    setLogoutError(false);
    try {
      await logout();
      root.reset({ index: 0, routes: [{ name: "Login", params: { skipAutoLogin: true } }] });
    } catch {
      setLogoutError(true);
    } finally {
      logoutInProgress.current = false;
      setLoggingOut(false);
    }
  };
  const textStyle = { color: theme.muted, ...fontStyle(15, { lineHeight: 22, min: 14 }) };
  const dialogNotes = {
    password: copy.passwordNote,
    logout: copy.logoutNote,
    export: copy.exportNote,
    privacy: copy.privacyNote,
  };

  const button = (
    label: string,
    onPress: () => void,
    secondary = false,
    danger = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      disabled={loggingOut}
      accessibilityState={{ disabled: loggingOut }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        {
          backgroundColor: secondary
            ? theme.iconBackground
            : danger
              ? theme.danger
              : colors.primary,
        },
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.actionText,
          fontStyle(15, { min: 14 }),
          {
            color: secondary ? theme.text : "#FFFFFF",
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <SafeAreaView
      edges={["top"]}
      style={[styles.container, { backgroundColor: theme.surface }]}
    >
      {focused && <StatusBar style={preferences.darkMode ? "light" : "dark"} />}
      <ScreenHeader
        title={copy.title}
        onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Home"))}
        backLabel={copy.back}
      />

      <ScrollView
        style={{ backgroundColor: theme.background }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <SettingsSection title={copy.account} theme={theme} fontStyle={fontStyle}>
          <SettingsRow
            {...shared}
            icon="person-outline"
            label={copy.personal}
            onPress={() =>
              navigation.navigate("Records", { section: "personal" })
            }
          />
          <SettingsRow
            {...shared}
            icon="lock-closed-outline"
            label={copy.password}
            last
            onPress={() => rootNavigation()?.navigate("ChangePassword")}
          />
        </SettingsSection>

        <SettingsSection title={copy.general} theme={theme} fontStyle={fontStyle}>
          <SettingsRow
            {...shared}
            icon="globe-outline"
            label={copy.language}
            value={preferences.language === "vi" ? "Tiếng Việt" : "English"}
            onPress={() => setDialog("language")}
          />
          <SettingsRow
            {...shared}
            icon="moon-outline"
            label={copy.darkMode}
            last
            toggle={{
              value: preferences.darkMode,
              onChange: (value) => updatePreference("darkMode", value),
              disabled: !isLoaded,
            }}
          />
        </SettingsSection>

        <SettingsSection title={copy.support} theme={theme} fontStyle={fontStyle}>
          <SettingsRow
            {...shared}
            icon="help-circle-outline"
            label={copy.help}
            onPress={() => setDialog("help")}
          />
          <SettingsRow
            {...shared}
            icon="document-text-outline"
            label={copy.terms}
            onPress={() => setDialog("terms")}
          />
          <SettingsRow
            {...shared}
            icon="information-circle-outline"
            label={copy.version}
            value={`v${appConfig.expo.version}`}
            last
          />
        </SettingsSection>

        <SettingsSection title={copy.privacySupport} theme={theme} fontStyle={fontStyle}>
          <SettingsRow
            {...shared}
            icon="trash-outline"
            label={copy.delete}
            danger
            onPress={() => rootNavigation()?.navigate("DeletionRequest")}
          />
          <SettingsRow
            {...shared}
            icon="text-outline"
            label={copy.textSize}
            last
            onPress={() => setDialog("textSize")}
          />
        </SettingsSection>

        <View
          style={[
            styles.card,
            styles.logoutCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <SettingsRow
            {...shared}
            icon="log-out-outline"
            label={copy.logout}
            danger
            dangerLabel
            hideChevron
            last
            onPress={() => setDialog("logout")}
          />
        </View>
        {!!storageError && (
          <Text
            accessibilityRole="alert"
            style={[
              styles.storageError,
              fontStyle(13, { lineHeight: 19, min: 12 }),
              { color: theme.danger },
            ]}
          >
            {copy.storageError}
          </Text>
        )}
      </ScrollView>

      <Modal
        visible={dialog !== null}
        transparent
        animationType="fade"
        onRequestClose={close}
      >
        <View style={styles.overlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.close}
            style={StyleSheet.absoluteFill}
            onPress={close}
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                backgroundColor: theme.surface,
                paddingBottom: Math.max(insets.bottom, 20),
              },
            ]}
          >
            <View
              style={[styles.sheetHandle, { backgroundColor: theme.border }]}
            />
            <View style={styles.sheetHeader}>
              <Text
                accessibilityRole="header"
                style={[
                  styles.sheetTitle,
                  fontStyle(18, { max: 21 }),
                  { color: theme.text },
                ]}
              >
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={copy.close}
                onPress={close}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={22} color={theme.muted} />
              </Pressable>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetContent}
            >
              {dialog === "language" &&
                (
                  [
                    ["vi", "Tiếng Việt"],
                    ["en", "English"],
                  ] as const
                ).map(([value, label]) => (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityLabel={label}
                    accessibilityState={{
                      checked: preferences.language === value,
                      disabled: !isLoaded,
                    }}
                    disabled={!isLoaded}
                    onPress={() => {
                      updatePreference("language", value);
                      close();
                    }}
                    style={[
                      styles.option,
                      {
                        borderColor:
                          preferences.language === value
                            ? colors.primary
                            : theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.optionLabel,
                        fontStyle(15.5, { min: 14.5 }),
                        { color: theme.text },
                      ]}
                    >
                      {label}
                    </Text>
                    <Ionicons
                      name={
                        preferences.language === value
                          ? "radio-button-on"
                          : "radio-button-off"
                      }
                      size={21}
                      color={
                        preferences.language === value
                          ? colors.primary
                          : theme.muted
                      }
                    />
                  </Pressable>
                ))}

              {dialog === "textSize" && (
                <>
                  <Text style={[styles.bodyText, textStyle]}>
                    {copy.textSizeNote}
                  </Text>
                  <View style={styles.sizeOptions}>
                    {(
                      [
                        ["small", copy.small],
                        ["default", copy.standard],
                        ["large", copy.large],
                      ] as const
                    ).map(([value, label]) => (
                      <Pressable
                        key={value}
                        accessibilityRole="radio"
                        accessibilityLabel={label}
                        accessibilityState={{
                          checked: preferences.textSize === value,
                          disabled: !isLoaded,
                        }}
                        disabled={!isLoaded}
                        onPress={() => updatePreference("textSize", value)}
                        style={[
                          styles.sizeOption,
                          {
                            borderColor:
                              preferences.textSize === value
                                ? colors.primary
                                : theme.border,
                            backgroundColor:
                              preferences.textSize === value
                                ? theme.iconBackground
                                : theme.surface,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: theme.text,
                            fontSize:
                              value === "small"
                                ? 13
                                : value === "large"
                                  ? 17.5
                                  : 15,
                          }}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text
                    style={[
                      styles.sample,
                      fontStyle(18, { lineHeight: 27, min: 16 }),
                      { color: theme.text },
                    ]}
                  >
                    {copy.sample}
                  </Text>
                  {button(copy.understood, close)}
                </>
              )}

              {dialog === "help" && (
                <>
                  {[
                    [copy.helpProfile, copy.helpProfileAnswer],
                    [copy.helpUpload, copy.helpUploadAnswer],
                  ].map(([question, answer]) => (
                    <View key={question} style={styles.faq}>
                      <Text
                        style={[
                          styles.question,
                          fontStyle(15, { lineHeight: 22, min: 14 }),
                          { color: theme.text },
                        ]}
                      >
                        {question}
                      </Text>
                      <Text style={[styles.bodyText, textStyle]}>{answer}</Text>
                    </View>
                  ))}
                  {button(copy.understood, close)}
                </>
              )}

              {dialog === "terms" && (
                <>
                  <View
                    style={[
                      styles.termsBadge,
                      { backgroundColor: theme.tealSoft, borderColor: theme.tealBorder },
                    ]}
                  >
                    <Text
                      style={[
                        fontStyle(12.5, { min: 11.5, max: 15 }),
                        { color: theme.tealText, fontWeight: "700" },
                      ]}
                    >
                      {copy.termsUpdated} · v{appConfig.expo.version}
                    </Text>
                  </View>
                  <Text style={[styles.bodyText, textStyle]}>{copy.termsIntro}</Text>
                  {copy.termsSections.map((section) => (
                    <View
                      key={section.title}
                      style={[
                        styles.termsSection,
                        { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                      ]}
                    >
                      <Text
                        style={[
                          styles.question,
                          fontStyle(14.5, { lineHeight: 21, min: 13.5 }),
                          { color: theme.text },
                        ]}
                      >
                        {section.title}
                      </Text>
                      <Text
                        style={[
                          fontStyle(14, { lineHeight: 20, min: 13 }),
                          { color: theme.textSecondary },
                        ]}
                      >
                        {section.body}
                      </Text>
                    </View>
                  ))}
                  {button(copy.understood, close)}
                </>
              )}

              {dialog && dialog in dialogNotes && (
                <>
                  <Text style={[styles.bodyText, textStyle]}>
                    {dialogNotes[dialog as keyof typeof dialogNotes]}
                  </Text>
                  {dialog === "password" ? (
                    button(copy.continue, () => {
                      close();
                      rootNavigation()?.navigate("ForgotPassword");
                    })
                  ) : dialog === "logout" ? (
                    <>
                      {loggingOut && (
                        <ActivityIndicator color={colors.primary} />
                      )}
                      {logoutError && (
                        <Text
                          accessibilityRole="alert"
                          style={[styles.bodyText, textStyle, { color: theme.danger }]}
                        >
                          {copy.logoutError}
                        </Text>
                      )}
                      {button(
                        loggingOut ? copy.loggingOut : copy.logout,
                        handleLogout,
                        false,
                        true,
                      )}
                      {button(copy.cancel, close, true)}
                    </>
                  ) : dialog === "export" ? (
                    <>
                      {button(copy.upload, () => {
                        close();
                        navigation.navigate("Upload", { screen: "UploadHome" });
                      })}
                      {button(
                        copy.records,
                        () => {
                          close();
                          navigation.navigate("Records");
                        },
                        true,
                      )}
                    </>
                  ) : (
                    button(copy.understood, close)
                  )}
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerButton: {
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: { fontWeight: "600" },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 26,
    width: "100%",
    maxWidth: 600,
    alignSelf: "center",
  },
  section: { marginBottom: 22 },
  sectionTitle: {
    fontSize: 11.5,
    lineHeight: 17,
    fontWeight: "500",
    letterSpacing: 0.3,
    marginLeft: 7,
    marginBottom: 8,
  },
  card: { borderWidth: 1, borderRadius: 15, overflow: "hidden" },
  row: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 14,
    gap: 12,
  },
  iconBox: {
    width: 30,
    height: 30,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  rowContent: {
    flex: 1,
    minHeight: 58,
    paddingVertical: 12,
    paddingRight: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  rowLabel: { flex: 1, lineHeight: 21, fontWeight: "400" },
  rowValue: { flexShrink: 1, textAlign: "right" },
  switchContainer: {
    width: 42,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  switch: { transform: [{ scale: 0.82 }] },
  logoutCard: { marginTop: 0 },
  pressed: { opacity: 0.6 },
  storageError: { fontSize: 12, lineHeight: 18, marginTop: 12 },
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(15, 23, 42, 0.4)",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 22,
    paddingTop: 10,
    maxHeight: "85%",
    width: "100%",
    maxWidth: 600,
    alignSelf: "center",
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 10,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  sheetTitle: { flex: 1, fontWeight: "700" },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetContent: { paddingBottom: 8 },
  bodyText: { lineHeight: 23, marginBottom: 16 },
  option: {
    minHeight: 56,
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 10,
  },
  optionLabel: { flex: 1 },
  sizeOptions: { flexDirection: "row", gap: 10, marginBottom: 20 },
  sizeOption: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    padding: 6,
  },
  sample: { lineHeight: 29, textAlign: "center", marginBottom: 24 },
  actionButton: {
    minHeight: 48,
    borderRadius: 11,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  actionText: { fontWeight: "600", textAlign: "center" },
  faq: { marginBottom: 6 },
  question: { fontWeight: "600", lineHeight: 23, marginBottom: 5 },
  termsBadge: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginBottom: 10,
  },
  termsSection: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
});
