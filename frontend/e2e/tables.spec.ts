import { CUSTOMERS, expect, test } from './fixtures';

test('from a new project to a table with edited rows', async ({ page, account }) => {
  expect(account.email).toBeTruthy();
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill('Shop');
  await page.getByRole('button', { name: 'Create project' }).click();
  // The generated password is shown once, on the settings page.
  await expect(page).toHaveURL(/\/settings$/);
  await page.getByRole('link', { name: 'Back to project' }).click();
  await expect(page.getByText('This database has no tables.')).toBeVisible();

  await page.getByRole('button', { name: 'New table' }).first().click();
  const newTable = page.getByRole('dialog', { name: 'New table' });
  await newTable.getByLabel('Table name').fill('books');
  // Starts with id and created_at.
  await newTable.getByRole('button', { name: 'Add column' }).click();
  await newTable.getByLabel('Column 3 name').fill('title');
  await newTable.getByRole('button', { name: 'Create table' }).click();
  await expect(page.getByRole('heading', { name: 'books' })).toBeVisible();

  await page.getByRole('button', { name: 'Insert row' }).click();
  const insert = page.getByRole('dialog', { name: 'Insert row' });
  await insert.getByLabel('title').fill('Dune');
  await insert.getByRole('button', { name: 'Insert row' }).click();
  await expect(page.getByRole('cell', { name: 'Dune' })).toBeVisible();

  await page.getByRole('cell', { name: 'Dune' }).dblclick();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Emma');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('cell', { name: 'Emma' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('cell', { name: 'Emma' }), 'the edit was saved').toBeVisible();

  await page.getByRole('button', { name: 'Delete row' }).click();
  await expect(page.getByText('No rows found.')).toBeVisible();

  await page.getByRole('button', { name: 'More table actions' }).click();
  await page.getByRole('button', { name: 'Delete table' }).click();
  await expect(page.getByText('This database has no tables.')).toBeVisible();
});

test('the dashboard and overview describe a project’s tables', async ({ page, account }) => {
  await account.createProject('Shop', CUSTOMERS);
  await page.goto('/dashboard');
  await expect(page.getByText(/^2 tables, /)).toBeVisible();
  await page.getByRole('link', { name: 'Shop' }).click();
  await expect(page.getByRole('button', { name: /customers ~150 rows/ })).toBeVisible();

  // A table outside the current schema opens in its own.
  await page.getByRole('button', { name: /reports\.daily/ }).click();
  await expect(page.getByRole('heading', { name: 'reports.daily' })).toBeVisible();
  await expect(page.getByText('No rows found.')).toBeVisible();
  await expect(page, 'and stays open').toHaveURL(/table=daily/);
});

test('a link to a deleted table falls back to the overview', async ({ page, account }) => {
  const id = await account.createProject('Shop', CUSTOMERS);
  await page.goto(`/projects/${id}?table=gone`);
  await expect(page.getByText('Tables by size')).toBeVisible();
});

test('filtering, sorting and paging rows', async ({ page, account }) => {
  const id = await account.createProject('Shop', CUSTOMERS);
  await page.goto(`/projects/${id}?table=customers`);
  await expect(page.getByText('1–100 of 150 rows')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'NULL' }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: '2026-01-02 03:04:05 UTC' }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('101–150 of 150 rows')).toBeVisible();

  await page.getByRole('button', { name: /^id bigint/ }).click();
  await page.getByRole('button', { name: /^id bigint/ }).click();
  await expect(page.getByRole('row').nth(1)).toContainText('user150@example.com');

  await page.getByPlaceholder('value').fill('7');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('1–1 of 1 rows')).toBeVisible();
  await expect(page.getByRole('row').nth(1)).toContainText('user7@example.com');
});
