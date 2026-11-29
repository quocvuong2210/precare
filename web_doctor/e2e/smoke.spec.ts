import { expect, test } from '@playwright/test';

test.describe('Web Doctor Smoke Suite', () => {
  test('renders login page for unauthenticated visitor and toggles role state', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(/PreCare/i);
    await expect(page.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible();
    await expect(page.getByPlaceholder('Nhập email')).toBeVisible();
    await expect(page.getByPlaceholder('Nhập mật khẩu')).toBeVisible();

    await page.getByRole('button', { name: 'Quản trị viên' }).click();
    await expect(page.getByText('Giao diện Quản trị viên đang được phát triển')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Chưa hỗ trợ Quản trị viên' })).toBeDisabled();

    await page.getByRole('button', { name: 'Bác sĩ' }).click();
    await expect(page.getByRole('button', { name: 'Đăng nhập' })).toBeEnabled();
  });

  test('navigates from login to register and forgot-password pages', async ({ page }) => {
    await page.goto('/');

    await page.getByText('Đăng ký ngay').click();
    await expect(page).toHaveURL(/\/register/);
    await expect(page.getByRole('heading', { name: 'Đăng ký tài khoản bác sĩ' })).toBeVisible();

    await page.goto('/');
    await page.getByText('Quên mật khẩu?').click();
    await expect(page).toHaveURL(/\/forgot-password/);
    await expect(page.getByRole('heading', { name: 'Quên mật khẩu?' })).toBeVisible();
  });
});
