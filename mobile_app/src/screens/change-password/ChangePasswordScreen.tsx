import React, { useEffect, useState } from 'react';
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
