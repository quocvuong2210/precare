import React, { useEffect, useState } from 'react';
import { PASSWORD_INPUT_PROPS, sanitizePasswordInput } from '../../utils/passwordInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import ScreenHeader from '../../components/ScreenHeader';
import { useAppSettings } from '../../context/AppSettingsContext';
import type { RootStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme/colors';
import {
  currentUserProfile,
  fetchCurrentUserFromDB,
  forgotPassword,
  login,
  resetPassword,
  restoreSession,
} from '../../services/api';

type Props = NativeStackScreenProps<RootStackParamList, 'ChangePassword'>;

type Step = 'verify-current' | 'update-password';

const RESEND_SECONDS = 60;

const translations = {
  vi: {
    headerTitle: 'Đổi mật khẩu',
    step1Label: 'Bước 1/2 · Xác nhận mật khẩu hiện tại',
    step2Label: 'Bước 2/2 · Nhập OTP & mật khẩu mới',
    accountEmailLabel: 'Tài khoản đang đăng nhập',
    loadingEmail: 'Đang tải email tài khoản…',
    noEmailError: 'Không tìm thấy email của tài khoản đang đăng nhập.',
    currentPassLabel: 'Mật khẩu hiện tại',
    currentPassPlaceholder: 'Nhập mật khẩu hiện tại',
    currentPassEmpty: 'Vui lòng nhập mật khẩu hiện tại.',
    currentPassWrong: 'Mật khẩu hiện tại không chính xác. Vui lòng thử lại.',
    step1Desc:
      'Để bảo mật tài khoản, vui lòng nhập mật khẩu hiện tại. PreCare sẽ gửi mã xác nhận 6 chữ số tới email của bạn.',
    sendOtpBtn: 'Tiếp tục & Gửi mã OTP',
    sendingOtp: 'Đang xác thực & gửi mã…',
    otpTitle: 'Mã xác nhận (OTP)',
    otpDesc: 'Nhập mã 6 chữ số đã được gửi về email',
    otpPlaceholder: 'Nhập 6 chữ số OTP',
    otpInvalid: 'Vui lòng nhập đủ 6 chữ số OTP.',
    resendWait: (s: number) => `Gửi lại mã (${s}s)`,
    resendBtn: 'Gửi lại mã OTP',
    resending: 'Đang gửi lại…',
    resendSuccess: 'Mã OTP mới đã được gửi về email của bạn.',
    newPassLabel: 'Mật khẩu mới',
    newPassPlaceholder: 'Nhập mật khẩu mới',
    confirmPassLabel: 'Xác nhận mật khẩu mới',
    confirmPassPlaceholder: 'Nhập lại mật khẩu mới',
    fillPasswords: 'Vui lòng nhập đầy đủ mật khẩu mới và xác nhận.',
    minLengthErr: 'Mật khẩu mới phải có ít nhất 8 ký tự.',
    sameAsCurrentErr: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
    mismatchErr: 'Mật khẩu xác nhận không khớp.',
    strengthTitle: 'Độ mạnh mật khẩu',
    strengthNone: 'Chưa có',
    strengthWeak: 'Yếu',
    strengthMedium: 'Trung bình',
    strengthStrong: 'Khá mạnh',
    strengthVeryStrong: 'Rất mạnh',
    reqMinLength: 'Có ít nhất 8 ký tự',
    reqUpperLower: 'Chứa chữ thường và chữ viết hoa',
    reqNumber: 'Có ít nhất một chữ số',
    reqSpecial: 'Có ít nhất một ký tự đặc biệt',
    updateBtn: 'Cập nhật mật khẩu',
    updating: 'Đang cập nhật…',
    backStep1: 'Quay lại bước 1',
    successTitle: 'Đổi mật khẩu thành công',
    successBody: 'Mật khẩu của bạn đã được cập nhật an toàn.',
    errorTitle: 'Không thể đổi mật khẩu',
    ok: 'Đóng',
  },
  en: {
    headerTitle: 'Change password',
    step1Label: 'Step 1/2 · Verify current password',
    step2Label: 'Step 2/2 · Enter OTP & new password',
    accountEmailLabel: 'Signed-in account',
    loadingEmail: 'Loading account email…',
    noEmailError: 'Could not find the signed-in account email.',
    currentPassLabel: 'Current password',
    currentPassPlaceholder: 'Enter current password',
    currentPassEmpty: 'Please enter your current password.',
    currentPassWrong: 'Current password is incorrect. Please try again.',
    step1Desc:
      'For your security, please confirm your current password. PreCare will send a 6-digit verification code to your email.',
    sendOtpBtn: 'Continue & Send OTP',
    sendingOtp: 'Verifying & sending code…',
    otpTitle: 'Verification code (OTP)',
    otpDesc: 'Enter the 6-digit code sent to',
    otpPlaceholder: 'Enter 6-digit OTP',
    otpInvalid: 'Please enter all 6 OTP digits.',
    resendWait: (s: number) => `Resend code (${s}s)`,
    resendBtn: 'Resend OTP',
    resending: 'Resending…',
    resendSuccess: 'A new OTP code has been sent to your email.',
    newPassLabel: 'New password',
    newPassPlaceholder: 'Enter new password',
    confirmPassLabel: 'Confirm new password',
    confirmPassPlaceholder: 'Re-enter new password',
    fillPasswords: 'Please enter and confirm your new password.',
    minLengthErr: 'New password must be at least 8 characters long.',
    sameAsCurrentErr: 'New password must differ from your current password.',
    mismatchErr: 'Confirmation password does not match.',
    strengthTitle: 'Password strength',
    strengthNone: 'None',
    strengthWeak: 'Weak',
    strengthMedium: 'Fair',
    strengthStrong: 'Strong',
    strengthVeryStrong: 'Very strong',
    reqMinLength: 'At least 8 characters',
    reqUpperLower: 'Contains lowercase and uppercase letters',
    reqNumber: 'Contains at least one number',
    reqSpecial: 'Contains at least one special character',
    updateBtn: 'Update password',
    updating: 'Updating…',
    backStep1: 'Back to step 1',
    successTitle: 'Password updated',
    successBody: 'Your password has been updated safely.',
    errorTitle: 'Unable to change password',
    ok: 'Done',
  },
};

export default function ChangePasswordScreen({ navigation }: Props) {
  const { preferences, theme, fontStyle } = useAppSettings();
  const isDark = preferences.darkMode;
  const copy = translations[preferences.language];

  const [email, setEmail] = useState(() => currentUserProfile?.email || '');
  const [step, setStep] = useState<Step>('verify-current');
  const [currentPassword, setCurrentPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    let active = true;
    async function loadAccountEmail() {
      const restored = currentUserProfile || (await restoreSession());
      const account = (await fetchCurrentUserFromDB()) || restored;
      if (active && account?.email) {
        setEmail(account.email.trim().toLowerCase());
      }
    }
    void loadAccountEmail();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const hasMinLength = newPassword.length >= 8;
  const hasLowerUpper = /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword);
  const hasNumber = /\d/.test(newPassword);
  const hasSpecial = /[!@#$%^&*(),.?":{}|<>_\-+=[\]\\/;'~`]/.test(newPassword);
  const passedChecks = [hasMinLength, hasLowerUpper, hasNumber, hasSpecial].filter(Boolean).length;

  const strengthLabel =
    passedChecks === 0
      ? copy.strengthNone
      : passedChecks === 1
        ? copy.strengthWeak
        : passedChecks === 2
          ? copy.strengthMedium
          : passedChecks === 3
            ? copy.strengthStrong
            : copy.strengthVeryStrong;

  const strengthColor =
    passedChecks <= 1
      ? theme.danger
      : passedChecks === 2
        ? theme.badgeWarnText
        : colors.primary;

  const handleVerifyCurrentAndSendOtp = async () => {
    if (submitting) return;
    setErrorMsg('');
    setInfoMsg('');

    if (!email) {
      setErrorMsg(copy.noEmailError);
      return;
    }
    if (!currentPassword) {
      setErrorMsg(copy.currentPassEmpty);
      return;
    }

    try {
      setSubmitting(true);
      try {
        await login(email, currentPassword);
      } catch {
        setErrorMsg(copy.currentPassWrong);
        return;
      }

      await forgotPassword(email);
      setStep('update-password');
      setCountdown(RESEND_SECONDS);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : copy.errorTitle;
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!email || countdown > 0 || resending) return;
    setErrorMsg('');
    setInfoMsg('');
    try {
      setResending(true);
      await forgotPassword(email);
      setCountdown(RESEND_SECONDS);
      setInfoMsg(copy.resendSuccess);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : copy.errorTitle;
      setErrorMsg(msg);
    } finally {
      setResending(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (submitting) return;
    setErrorMsg('');
    setInfoMsg('');

    const cleanOtp = otpCode.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setErrorMsg(copy.otpInvalid);
      return;
    }
    if (!newPassword || !confirmPassword) {
      setErrorMsg(copy.fillPasswords);
      return;
    }
    if (!hasMinLength) {
      setErrorMsg(copy.minLengthErr);
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMsg(copy.sameAsCurrentErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg(copy.mismatchErr);
      return;
    }

    try {
      setSubmitting(true);
      await resetPassword(email, cleanOtp, newPassword);
      // Re-authenticate with the new password so the active session tokens stay valid.
      try {
        await login(email, newPassword);
      } catch {
        // Password change already succeeded on server; ignore silent re-login failure.
      }
      Alert.alert(copy.successTitle, copy.successBody, [
        {
          text: copy.ok,
          onPress: () => navigation.goBack(),
        },
      ]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : copy.errorTitle;
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const renderRequirement = (met: boolean, text: string) => (
    <View key={text} style={styles.reqRow}>
      <Ionicons
        name={met ? 'checkmark-circle' : 'ellipse-outline'}
        size={17}
        color={met ? colors.primary : theme.muted}
      />
      <Text
        style={[
          fontStyle(13.5, { lineHeight: 19, min: 12.5, max: 16 }),
          styles.reqText,
          { color: met ? theme.text : theme.muted },
        ]}
      >
        {text}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.surface }]} edges={['top', 'bottom']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScreenHeader
        title={copy.headerTitle}
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={{ backgroundColor: theme.background }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.stepBarWrap}>
            <View style={styles.stepTrack}>
              <View style={[styles.stepSegment, { backgroundColor: colors.primary }]} />
              <View
                style={[
                  styles.stepSegment,
                  { backgroundColor: step === 'update-password' ? colors.primary : theme.border },
                ]}
              />
            </View>
            <Text style={[fontStyle(12.5, { min: 11.5, max: 15 }), { color: theme.muted, fontWeight: '600' }]}>
              {step === 'verify-current' ? copy.step1Label : copy.step2Label}
            </Text>
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[fontStyle(12, { min: 11, max: 14 }), { color: theme.muted, fontWeight: '600' }]}>
              {copy.accountEmailLabel}
            </Text>
            <View style={[styles.emailRow, { backgroundColor: theme.tealSoft, borderColor: theme.tealBorder }]}>
              <Ionicons name="mail-outline" size={18} color={theme.tealText} />
              <Text
                numberOfLines={1}
                style={[fontStyle(14.5, { min: 13.5, max: 17 }), styles.emailText, { color: theme.tealText }]}
              >
                {email || copy.loadingEmail}
              </Text>
            </View>

            {step === 'verify-current' ? (
              <>
                <Text style={[fontStyle(14, { lineHeight: 20, min: 13, max: 17 }), { color: theme.textSecondary }]}>
                  {copy.step1Desc}
                </Text>

                <View style={styles.fieldGroup}>
                  <Text style={[fontStyle(14, { min: 13, max: 17 }), styles.label, { color: theme.text }]}>
                    {copy.currentPassLabel}
                  </Text>
                  <View style={[styles.inputBox, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                    <TextInput
                      style={[styles.input, fontStyle(15, { min: 14, max: 18 }), { color: theme.text }]}
                      placeholder={copy.currentPassPlaceholder}
                      placeholderTextColor={theme.muted}
                      secureTextEntry={!showCurrent}
                      {...PASSWORD_INPUT_PROPS}
                      value={currentPassword}
                      onChangeText={(val) => {
                        setCurrentPassword(sanitizePasswordInput(val));
                        if (errorMsg) setErrorMsg('');
                      }}
                    />
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setShowCurrent((v) => !v)}
                      hitSlop={8}
                    >
                      <Ionicons
                        name={showCurrent ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={theme.muted}
                      />
                    </Pressable>
                  </View>
                </View>

                {errorMsg ? (
                  <View style={[styles.alertBox, { backgroundColor: theme.dangerBackground, borderColor: theme.dangerBorder }]}>
                    <Ionicons name="alert-circle-outline" size={18} color={theme.danger} />
                    <Text style={[fontStyle(13.5, { lineHeight: 19, min: 12.5, max: 16 }), styles.alertText, { color: theme.danger }]}>
                      {errorMsg}
                    </Text>
                  </View>
                ) : null}

                <TouchableOpacity
                  activeOpacity={0.85}
                  disabled={submitting || !email}
                  onPress={handleVerifyCurrentAndSendOtp}
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: colors.primary, opacity: submitting || !email ? 0.65 : 1 },
                  ]}
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={[fontStyle(15.5, { min: 14, max: 18 }), styles.primaryBtnText]}>
                      {copy.sendOtpBtn}
                    </Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={[fontStyle(14, { min: 13, max: 17 }), styles.label, { color: theme.text }]}>
                    {copy.otpTitle}
                  </Text>
                  <Text style={[fontStyle(13, { lineHeight: 18, min: 12, max: 15.5 }), { color: theme.muted }]}>
                    {copy.otpDesc} {email}
                  </Text>
                  <View style={[styles.inputBox, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                    <TextInput
                      style={[styles.input, styles.otpInput, fontStyle(17, { min: 15, max: 20 }), { color: theme.text }]}
                      placeholder={copy.otpPlaceholder}
                      placeholderTextColor={theme.muted}
                      keyboardType="number-pad"
                      maxLength={6}
                      value={otpCode}
                      onChangeText={(val) => {
                        setOtpCode(val.replace(/\D/g, ''));
                        if (errorMsg) setErrorMsg('');
                      }}
                    />
                  </View>
                  <View style={styles.resendRow}>
                    <Pressable
                      disabled={countdown > 0 || resending}
                      onPress={handleResendOtp}
                      hitSlop={8}
                    >
                      <Text
                        style={[
                          fontStyle(13.5, { min: 12.5, max: 16 }),
                          {
                            fontWeight: '600',
                            color: countdown > 0 || resending ? theme.muted : theme.tealText,
                          },
                        ]}
                      >
                        {resending
                          ? copy.resending
                          : countdown > 0
                            ? copy.resendWait(countdown)
                            : copy.resendBtn}
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[fontStyle(14, { min: 13, max: 17 }), styles.label, { color: theme.text }]}>
                    {copy.newPassLabel}
                  </Text>
                  <View style={[styles.inputBox, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                    <TextInput
                      style={[styles.input, fontStyle(15, { min: 14, max: 18 }), { color: theme.text }]}
                      placeholder={copy.newPassPlaceholder}
                      placeholderTextColor={theme.muted}
                      secureTextEntry={!showNew}
                      {...PASSWORD_INPUT_PROPS}
                      value={newPassword}
                      onChangeText={(val) => {
                        setNewPassword(sanitizePasswordInput(val));
                        if (errorMsg) setErrorMsg('');
                      }}
                    />
                    <Pressable accessibilityRole="button" onPress={() => setShowNew((v) => !v)} hitSlop={8}>
                      <Ionicons name={showNew ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.muted} />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[fontStyle(14, { min: 13, max: 17 }), styles.label, { color: theme.text }]}>
                    {copy.confirmPassLabel}
                  </Text>
                  <View style={[styles.inputBox, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                    <TextInput
                      style={[styles.input, fontStyle(15, { min: 14, max: 18 }), { color: theme.text }]}
                      placeholder={copy.confirmPassPlaceholder}
                      placeholderTextColor={theme.muted}
                      secureTextEntry={!showConfirm}
                      {...PASSWORD_INPUT_PROPS}
                      value={confirmPassword}
                      onChangeText={(val) => {
                        setConfirmPassword(sanitizePasswordInput(val));
                        if (errorMsg) setErrorMsg('');
                      }}
                    />
                    <Pressable accessibilityRole="button" onPress={() => setShowConfirm((v) => !v)} hitSlop={8}>
                      <Ionicons name={showConfirm ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.muted} />
                    </Pressable>
                  </View>
                </View>

                <View style={[styles.strengthBox, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                  <View style={styles.strengthHeader}>
                    <Text style={[fontStyle(13.5, { min: 12.5, max: 16 }), { color: theme.text, fontWeight: '700' }]}>
                      {copy.strengthTitle}
                    </Text>
                    <Text style={[fontStyle(13, { min: 12, max: 15.5 }), { color: strengthColor, fontWeight: '700' }]}>
                      {strengthLabel}
                    </Text>
                  </View>
                  <View style={styles.strengthBars}>
                    {[1, 2, 3, 4].map((idx) => (
                      <View
                        key={idx}
                        style={[
                          styles.strengthSegment,
                          { backgroundColor: passedChecks >= idx ? strengthColor : theme.border },
                        ]}
                      />
                    ))}
                  </View>
                  {renderRequirement(hasMinLength, copy.reqMinLength)}
                  {renderRequirement(hasLowerUpper, copy.reqUpperLower)}
                  {renderRequirement(hasNumber, copy.reqNumber)}
                  {renderRequirement(hasSpecial, copy.reqSpecial)}
                </View>

                {infoMsg ? (
                  <View style={[styles.alertBox, { backgroundColor: theme.tealSoft, borderColor: theme.tealBorder }]}>
                    <Ionicons name="checkmark-circle-outline" size={18} color={theme.tealText} />
                    <Text style={[fontStyle(13.5, { lineHeight: 19, min: 12.5, max: 16 }), styles.alertText, { color: theme.tealText }]}>
                      {infoMsg}
                    </Text>
                  </View>
                ) : null}

                {errorMsg ? (
                  <View style={[styles.alertBox, { backgroundColor: theme.dangerBackground, borderColor: theme.dangerBorder }]}>
                    <Ionicons name="alert-circle-outline" size={18} color={theme.danger} />
                    <Text style={[fontStyle(13.5, { lineHeight: 19, min: 12.5, max: 16 }), styles.alertText, { color: theme.danger }]}>
                      {errorMsg}
                    </Text>
                  </View>
                ) : null}

                <TouchableOpacity
                  activeOpacity={0.85}
                  disabled={submitting}
                  onPress={handleUpdatePassword}
                  style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: submitting ? 0.65 : 1 }]}
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={[fontStyle(15.5, { min: 14, max: 18 }), styles.primaryBtnText]}>
                      {copy.updateBtn}
                    </Text>
                  )}
                </TouchableOpacity>

                <Pressable
                  onPress={() => {
                    setErrorMsg('');
                    setInfoMsg('');
                    setStep('verify-current');
                  }}
                  style={styles.backLink}
                >
                  <Text style={[fontStyle(14, { min: 13, max: 16.5 }), { color: theme.tealText, fontWeight: '600' }]}>
                    {copy.backStep1}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  scrollContent: { width: '100%', maxWidth: 640, alignSelf: 'center', padding: 16, paddingBottom: 32, gap: 14 },
  stepBarWrap: { gap: 6 },
  stepTrack: { flexDirection: 'row', gap: 6 },
  stepSegment: { flex: 1, height: 5, borderRadius: 3 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 14 },
  emailRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  emailText: { flex: 1, fontWeight: '600' },
  fieldGroup: { gap: 6 },
  label: { fontWeight: '600' },
  inputBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, gap: 8 },
  input: { flex: 1, paddingVertical: 10 },
  otpInput: { letterSpacing: 4, fontWeight: '700' },
  resendRow: { alignItems: 'flex-end', marginTop: 2 },
  strengthBox: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 },
  strengthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  strengthBars: { flexDirection: 'row', gap: 5, marginBottom: 2 },
  strengthSegment: { flex: 1, height: 5, borderRadius: 3 },
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reqText: { flex: 1 },
  alertBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  alertText: { flex: 1, fontWeight: '500' },
  primaryBtn: { minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  primaryBtnText: { color: colors.white, fontWeight: '700' },
  backLink: { alignItems: 'center', paddingVertical: 6 },
});
