import { randomUUID } from 'node:crypto';
import { expect, login, PASSWORD, test } from './fixtures';

test('sign up, log out and log back in', async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign up' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/dashboard');
  await expect(page, 'pages stay closed after logging out').toHaveURL(/\/login$/);

  await login(page, email, 'wrong-password');
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
  await login(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('changing the password logs out the other device, not this one', async ({ page, account, browser }) => {
  const other = await (await browser.newContext()).newPage();
  await login(other, account.email, PASSWORD);
  await expect(other).toHaveURL(/\/dashboard$/);

  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Account' }).click();
  await page.getByLabel('Current password').fill('not-it');
  await page.getByLabel('New password').fill('new-password');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert')).toHaveText('Current password is incorrect');

  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();
  await page.reload();
  await expect(page.getByText(`Logged in as ${account.email}`)).toBeVisible();

  await other.getByRole('button', { name: 'Refresh projects' }).click();
  await expect(other).toHaveURL(/\/login$/);
  await login(other, account.email, 'new-password');
  await expect(other).toHaveURL(/\/dashboard$/);
  await other.context().close();
});

test('logging out everywhere ends both logins', async ({ page, account, browser }) => {
  const other = await (await browser.newContext()).newPage();
  await login(other, account.email, PASSWORD);
  await expect(other).toHaveURL(/\/dashboard$/);

  await page.goto('/account');
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Log out everywhere' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await other.getByRole('button', { name: 'Refresh projects' }).click();
  await expect(other).toHaveURL(/\/login$/);
  await other.context().close();
});

test('the login page hides signup when the server has it off', async ({ page }) => {
  // Answered here because the shared backend has signup on; the refusal itself is tested there.
  await page.route('**/api/auth/config', (route) => route.fulfill({ json: { signupEnabled: false } }));
  await page.goto('/signup');
  await expect(page.getByText('New accounts are turned off')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Log in' }).click();
  await expect(page.getByRole('link', { name: 'Sign up' })).toHaveCount(0);
});
