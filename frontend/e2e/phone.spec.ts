import type { Page } from '@playwright/test';
import { CUSTOMERS, expect, test } from './fixtures';

const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('browsing tables on a phone', async ({ page, account }) => {
  const id = await account.createProject('Shop', `${CUSTOMERS} CREATE TABLE orders (total numeric);`);
  await page.goto(`/projects/${id}?table=customers`);
  await expect(page.getByRole('cell', { name: 'user1@example.com' })).toBeVisible();
  const tables = page.getByRole('complementary');
  await expect(tables, 'the table list does not cover the rows').toBeHidden();

  await page.getByRole('button', { name: 'Show tables' }).tap();
  await tables.getByRole('button', { name: 'orders' }).tap();
  await expect(page.getByRole('heading', { name: 'orders' })).toBeVisible();
  await expect(tables).toBeHidden();

  // Actions that have no room in the toolbar stay reachable.
  await page.getByRole('button', { name: 'More table actions' }).tap();
  await expect(page.getByRole('button', { name: 'Edit table' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Filter rows' }).tap();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeVisible();
});

test('no screen scrolls sideways on a phone', async ({ page, account }) => {
  const id = await account.createProject('Shop', CUSTOMERS);
  // Each paired with something that only appears once its data has loaded.
  const screens = [
    ['/dashboard', page.getByText(/^2 tables, /)],
    ['/account', page.getByText('Logged in as')],
    [`/projects/${id}`, page.getByText('Tables by size')],
    [`/projects/${id}?table=customers`, page.getByRole('cell', { name: 'user1@example.com' })],
    [`/projects/${id}?table=customers&tab=sql`, page.getByText('Results will appear here.')],
    [`/projects/${id}?table=customers&tab=policies`, page.getByText('No policies yet')],
    [`/projects/${id}/settings`, page.getByText('Danger zone')],
    [`/projects/${id}/mcp`, page.getByText('MCP').first()],
  ] as const;
  for (const [path, loaded] of screens) {
    await page.goto(path);
    await expect(loaded).toBeVisible();
    expect.soft(await sidewaysOverflow(page), path).toBeLessThanOrEqual(0);
  }
});
