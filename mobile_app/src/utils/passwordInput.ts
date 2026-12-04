import { Platform, TextInputProps } from 'react-native';

export const PASSWORD_INPUT_PROPS: Partial<TextInputProps> = {
  autoCapitalize: 'none',
  autoCorrect: false,
  spellCheck: false,
  ...(Platform.OS === 'ios' ? { keyboardType: 'ascii-capable' as const } : {}),
};

export function sanitizePasswordInput(value: string): string {
  return value.replace(/[^\x21-\x7E]/g, '');
}
