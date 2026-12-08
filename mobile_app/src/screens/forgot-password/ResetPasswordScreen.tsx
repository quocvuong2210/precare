import React, { useState } from 'react';
import { PASSWORD_INPUT_PROPS, sanitizePasswordInput } from '../../utils/passwordInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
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

import PreCareLogo from '../../components/PreCareLogo';
import ScreenHeader from '../../components/ScreenHeader';
import { useAppSettings } from '../../context/AppSettingsContext';
import { resetPassword } from '../../services/api';

const translations = {
  vi: {
    strengthNone: 'Chưa có',
    strengthWeak: 'Yếu',
    strengthMedium: 'Trung bình',
    strengthStrong: 'Khá mạnh',
    strengthVeryStrong: 'Rất mạnh',
    notice: 'Thông báo',
    fillBothPasswords: 'Vui lòng nhập đầy đủ mật khẩu.',
    minLengthError: 'Mật khẩu phải có ít nhất 8 ký tự.',
    mismatchError: 'Mật khẩu xác nhận không khớp.',
    successTitle: 'Thành công',
    defaultSuccessMsg: 'Mật khẩu đã được thay đổi.',
    backToLoginBtn: 'Về đăng nhập',
    errorTitle: 'Không thể đổi mật khẩu',
    defaultErrorMsg: 'OTP không hợp lệ hoặc đã hết hạn.',
    stepText: 'Bước 3/3 · Mật khẩu mới',
    title: 'Đặt mật khẩu mới',
    description:
      'Tạo mật khẩu mới để bảo vệ tài khoản và hồ sơ thai kỳ của mẹ.',
    newPasswordLabel: 'Mật khẩu mới',
    newPasswordPlaceholder: 'Nhập mật khẩu mới',
    confirmPasswordLabel: 'Xác nhận mật khẩu mới',
    confirmPasswordPlaceholder: 'Nhập lại mật khẩu mới',
    mismatchInline: 'Mật khẩu xác nhận không khớp. Vui lòng nhập lại.',
    strengthTitle: 'Độ mạnh mật khẩu',
    reqMinLength: 'Có ít nhất 8 ký tự',
    reqUpperLower: 'Chứa chữ thường và chữ viết hoa',
    reqNumber: 'Có ít nhất một chữ số',
    reqSpecial: 'Có ít nhất một ký tự đặc biệt',
    securityNote:
      'Không chia sẻ mật khẩu của bạn với bất kỳ ai, kể cả người tự xưng là nhân viên PreCare.',
    submitButton: 'Đổi mật khẩu',
    backToLogin: 'Quay lại đăng nhập',
  },
  en: {
    strengthNone: 'None',
    strengthWeak: 'Weak',
    strengthMedium: 'Fair',
    strengthStrong: 'Strong',
    strengthVeryStrong: 'Very strong',
    notice: 'Notice',
    fillBothPasswords: 'Please fill in both password fields.',
    minLengthError: 'Password must be at least 8 characters long.',
    mismatchError: 'Confirmation password does not match.',
    successTitle: 'Success',
    defaultSuccessMsg: 'Your password has been updated.',
    backToLoginBtn: 'Go to Sign in',
    errorTitle: 'Unable to reset password',
    defaultErrorMsg: 'Invalid or expired OTP.',
    stepText: 'Step 3/3 · New password',
    title: 'Set a new password',
    description:
      'Create a new password to protect your account and pregnancy records.',
    newPasswordLabel: 'New password',
    newPasswordPlaceholder: 'Enter new password',
    confirmPasswordLabel: 'Confirm new password',
    confirmPasswordPlaceholder: 'Re-enter new password',
    mismatchInline: 'Confirmation password does not match. Please try again.',
    strengthTitle: 'Password strength',
    reqMinLength: 'At least 8 characters',
    reqUpperLower: 'Contains lowercase and uppercase letters',
    reqNumber: 'Contains at least one number',
    reqSpecial: 'Contains at least one special character',
    securityNote:
      'Never share your password with anyone, even someone claiming to be PreCare staff.',
    submitButton: 'Update password',
    backToLogin: 'Back to Sign in',
  },
};

export default function ResetPasswordScreen({ navigation, route }: any) {
  const email = route.params?.email || '';
  const otp_code = route.params?.otp_code || '';
  const { preferences, theme, fontStyle } = useAppSettings();
  const isDark = preferences.darkMode;
  const copy = translations[preferences.language];

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const hasMinLength = newPassword.length >= 8;
  const hasUppercase = /[A-Z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSpecial = /[^A-Za-z0-9]/.test(newPassword);

  const strengthCount = [
    hasMinLength,
    hasUppercase,
    hasNumber,
    hasSpecial,
  ].filter(Boolean).length;

  const strengthLabel =
    !newPassword
      ? copy.strengthNone
      : strengthCount <= 1
        ? copy.strengthWeak
        : strengthCount <= 2
          ? copy.strengthMedium
          : strengthCount === 3
            ? copy.strengthStrong
            : copy.strengthVeryStrong;

  const passwordsMismatch =
    submitted &&
    confirmPassword.length > 0 &&
    newPassword !== confirmPassword;

  const handleResetPassword = async () => {
    setSubmitted(true);

    if (loading) return;

    if (!newPassword || !confirmPassword) {
      Alert.alert(copy.notice, copy.fillBothPasswords);
      return;
    }

    if (newPassword.length < 8) {
      Alert.alert(copy.notice, copy.minLengthError);
      return;
    }

    if (newPassword !== confirmPassword) {
      Alert.alert(copy.notice, copy.mismatchError);
      return;
    }

    try {
      setLoading(true);

      const result = await resetPassword(email, otp_code, newPassword);

      Alert.alert(
        copy.successTitle,
        result.message || copy.defaultSuccessMsg,
        [
          {
            text: copy.backToLoginBtn,
            onPress: () => navigation.navigate('Login'),
          },
        ],
      );
    } catch (error: any) {
      Alert.alert(
        copy.errorTitle,
        error.message || copy.defaultErrorMsg,
      );
    } finally {
      setLoading(false);
    }
  };

  const renderRequirement = (valid: boolean, text: string) => (
    <View style={styles.requirementRow} key={text}>
      <Ionicons
        name={valid ? 'checkmark-circle' : 'ellipse-outline'}
        size={14}
        color={valid ? '#22B981' : theme.muted}
      />
      <Text
        style={[
          styles.requirementText,
          fontStyle(13.5, { lineHeight: 19, min: 12.5 }),
          { color: theme.muted },
          valid && styles.requirementValid,
        ]}
      >
        {text}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.surface }]} edges={['top', 'bottom']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScreenHeader
        title={preferences.language === 'en' ? 'Reset password' : 'Đặt lại mật khẩu'}
        onBack={() => navigation.goBack()}
      />
      <KeyboardAvoidingView
        style={[styles.flex, { backgroundColor: theme.background }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.progressArea}>
            <View style={styles.progressTrack}>
              <View style={styles.progressDone} />
              <View style={styles.progressDone} />
              <View style={styles.progressActive} />
            </View>

            <Text style={[styles.progressText, fontStyle(12, { min: 11, max: 14 }), { color: theme.muted }]}>
              {copy.stepText}
            </Text>
          </View>

          <View style={styles.brand}>
            <PreCareLogo />
          </View>

          <Text style={[styles.title, fontStyle(23, { lineHeight: 30, min: 21, max: 27 }), { color: theme.text }]}>
            {copy.title}
          </Text>

          <Text style={[styles.description, fontStyle(15, { lineHeight: 22, min: 14 }), { color: theme.textSecondary }]}>
            {copy.description}
          </Text>

          <View style={styles.form}>
            <Text style={[styles.label, fontStyle(14.5, { min: 13.5 }), { color: theme.text }]}>
              {copy.newPasswordLabel}
              <Text style={styles.required}> *</Text>
            </Text>

            <View
              style={[
                styles.inputContainer,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <TextInput
                style={[styles.input, fontStyle(15.5, { min: 14.5, max: 18 }), { color: theme.text }]}
                placeholder={copy.newPasswordPlaceholder}
                placeholderTextColor={theme.muted}
                value={newPassword}
                onChangeText={(value) => {
                  setNewPassword(sanitizePasswordInput(value));
                  setSubmitted(false);
                }}
                secureTextEntry={!showPassword}
                {...PASSWORD_INPUT_PROPS}
                editable={!loading}
                returnKeyType="next"
              />

              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() => setShowPassword(!showPassword)}
                disabled={loading}
              >
                <Ionicons
                  name={showPassword ? 'eye-outline' : 'eye-off-outline'}
                  size={19}
                  color={theme.muted}
                />
              </TouchableOpacity>
            </View>

            <Text style={[styles.labelConfirm, fontStyle(14.5, { min: 13.5 }), { color: theme.text }]}>
              {copy.confirmPasswordLabel}
              <Text style={styles.required}> *</Text>
            </Text>

            <View
              style={[
                styles.inputContainer,
                { backgroundColor: theme.surface, borderColor: theme.border },
                passwordsMismatch && [
                  styles.inputError,
                  { borderColor: theme.danger },
                ],
              ]}
            >
              <TextInput
                style={[styles.input, fontStyle(15.5, { min: 14.5, max: 18 }), { color: theme.text }]}
                placeholder={copy.confirmPasswordPlaceholder}
                placeholderTextColor={theme.muted}
                value={confirmPassword}
                onChangeText={(value) => setConfirmPassword(sanitizePasswordInput(value))}
                secureTextEntry={!showConfirmPassword}
                {...PASSWORD_INPUT_PROPS}
                editable={!loading}
                returnKeyType="done"
                onSubmitEditing={handleResetPassword}
              />

              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() =>
                  setShowConfirmPassword(!showConfirmPassword)
                }
                disabled={loading}
              >
                <Ionicons
                  name={
                    showConfirmPassword ? 'eye-outline' : 'eye-off-outline'
                  }
                  size={19}
                  color={theme.muted}
                />
              </TouchableOpacity>
            </View>

            {passwordsMismatch ? (
              <View style={styles.errorRow}>
                <Ionicons
                  name="alert-circle-outline"
                  size={14}
                  color={theme.danger}
                />
                <Text style={[styles.errorText, fontStyle(13, { lineHeight: 18, min: 12 }), { color: theme.danger }]}>
                  {copy.mismatchInline}
                </Text>
              </View>
            ) : null}

            <View
              style={[
                styles.strengthCard,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View style={styles.strengthHeader}>
                <Text
                  style={[styles.strengthTitle, fontStyle(13.5, { min: 12.5 }), { color: theme.textSecondary }]}
                >
                  {copy.strengthTitle}
                </Text>

                <Text
                  style={[
                    styles.strengthLabel,
                    fontStyle(13, { min: 12 }),
                    { color: theme.muted },
                    strengthCount >= 3 && styles.strengthStrong,
                    strengthCount <= 1 && newPassword.length > 0
                      ? [styles.strengthWeak, { color: theme.danger }]
                      : null,
                  ]}
                >
                  {strengthLabel}
                </Text>
              </View>

              <View style={styles.strengthBars}>
                {[0, 1, 2, 3].map((index) => (
                  <View
                    key={index}
                    style={[
                      styles.strengthBar,
                      { backgroundColor: theme.divider },
                      index < strengthCount && {
                        backgroundColor:
                          strengthCount <= 1
                            ? '#EF4444'
                            : strengthCount === 2
                              ? '#F59E0B'
                              : '#22B981',
                      },
                    ]}
                  />
                ))}
              </View>

              {renderRequirement(hasMinLength, copy.reqMinLength)}
              {renderRequirement(hasUppercase, copy.reqUpperLower)}
              {renderRequirement(hasNumber, copy.reqNumber)}
              {renderRequirement(hasSpecial, copy.reqSpecial)}
            </View>

            <View
              style={[
                styles.note,
                {
                  backgroundColor: theme.tealSoft,
                  borderColor: theme.tealBorder,
                  borderWidth: isDark ? 1 : 0,
                },
              ]}
            >
              <Ionicons
                name="shield-checkmark-outline"
                size={16}
                color={theme.tealText}
              />
              <Text style={[styles.noteText, fontStyle(13.5, { lineHeight: 19, min: 12.5 }), { color: theme.tealText }]}>
                {copy.securityNote}
              </Text>
            </View>
          </View>

          <View style={styles.bottomArea}>
            <TouchableOpacity
              style={[
                styles.button,
                loading && styles.buttonDisabled,
              ]}
              onPress={handleResetPassword}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={[styles.buttonText, fontStyle(15.5, { min: 14.5, max: 18 })]}>{copy.submitButton}</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.footer}
              onPress={() => navigation.navigate('Login')}
              disabled={loading}
            >
              <Text style={[styles.footerText, fontStyle(14, { min: 13, max: 16 }), { color: theme.tealText }]}>
                {copy.backToLogin}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: '#F7F9FC',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 12,
  },
  progressArea: {
    marginBottom: 25,
  },
  brand: {
    alignItems: 'center',
    marginBottom: 25,
  },
  progressTrack: {
    flexDirection: 'row',
    height: 3,
    gap: 4,
  },
  progressDone: {
    flex: 1,
    backgroundColor: '#438F87',
    borderRadius: 3,
  },
  progressActive: {
    flex: 1,
    backgroundColor: '#258D83',
    borderRadius: 3,
  },
  progressText: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 9,
  },
  title: {
    color: '#172033',
    fontSize: 23,
    fontWeight: '800',
    marginBottom: 6,
  },
  description: {
    color: '#718096',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 24,
  },
  form: {
    width: '100%',
  },
  label: {
    color: '#263449',
    fontSize: 14.5,
    fontWeight: '700',
    marginBottom: 8,
  },
  labelConfirm: {
    color: '#263449',
    fontSize: 14.5,
    fontWeight: '700',
    marginTop: 19,
    marginBottom: 8,
  },
  required: {
    color: '#EF4444',
  },
  inputContainer: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    paddingLeft: 12,
    paddingRight: 5,
  },
  inputError: {
    borderColor: '#EF4444',
  },
  input: {
    flex: 1,
    paddingVertical: 10,
    color: '#263449',
    fontSize: 15.5,
  },
  eyeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
    marginTop: 6,
  },
  errorText: {
    flex: 1,
    color: '#EF4444',
    fontSize: 13,
    lineHeight: 18,
  },
  strengthCard: {
    padding: 12,
    marginTop: 17,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7EDF3',
    borderRadius: 10,
  },
  strengthHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  strengthTitle: {
    color: '#64748B',
    fontSize: 13.5,
  },
  strengthLabel: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '700',
  },
  strengthStrong: {
    color: '#22B981',
  },
  strengthWeak: {
    color: '#EF4444',
  },
  strengthBars: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 8,
    marginBottom: 10,
  },
  strengthBar: {
    flex: 1,
    height: 3,
    borderRadius: 3,
    backgroundColor: '#E2E8F0',
  },
  requirementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 5,
  },
  requirementText: {
    color: '#94A3B8',
    fontSize: 13.5,
  },
  requirementValid: {
    color: '#22A879',
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    backgroundColor: '#F0FAF8',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 13,
    marginTop: 17,
  },
  noteText: {
    flex: 1,
    color: '#39847E',
    fontSize: 13.5,
    lineHeight: 19,
  },
  bottomArea: {
    marginTop: 'auto',
    paddingTop: 24,
  },
  button: {
    minHeight: 48,
    paddingVertical: 12,
    backgroundColor: '#438F87',
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
  },
  footer: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
  },
  footerText: {
    color: '#168C80',
    fontSize: 14,
    fontWeight: '700',
  },
});
