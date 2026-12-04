import React from 'react';

export const PASSWORD_INPUT_PROPS = {
  autoCapitalize: 'none',
  autoCorrect: 'off',
  spellCheck: false,
  lang: 'en',
} as const;

export function sanitizePasswordInput(value: string): string {
  return value.replace(/[^\x21-\x7E]/g, '');
}

export function preventPasswordSpaceKeyDown(
  e: React.KeyboardEvent<HTMLInputElement>
): void {
  if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault();
  }
}
