import { CUSTOMERS, expect, test } from './fixtures';

test('running, saving and reusing a query', async ({ page, account }) => {
  const id = await account.createProject('Shop', CUSTOMERS);
  await page.goto(`/projects/${id}?tab=sql`);
  const editor = page.getByRole('textbox').filter({ hasText: 'SELECT' });
  await expect(editor, 'starts from a real table').toHaveText('SELECT * FROM customers LIMIT 100;');

  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type("SELECT email FROM customers WHERE plan = 'pro' ORDER BY id LIMIT 3;");
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByText('3 row(s)')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'user2@example.com' })).toBeVisible();
  await expect(page.locator('.cm-line'), 'the shortcut adds no blank line').toHaveCount(1);

  await page.getByRole('button', { name: 'Saved and recent' }).click();
  await page.getByLabel('Save the query in the editor as').fill('Pro customers');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await page.reload();
  await expect(editor).toContainText('LIMIT 100');
  await page.getByRole('button', { name: 'Saved and recent' }).click();
  await expect(page.getByRole('dialog').getByText("plan = 'pro'"), 'once saved, once recent').toHaveCount(2);
  await page.getByRole('button', { name: /^Pro customers/ }).click();
  await expect(editor).toContainText("plan = 'pro'");
});

test('a mistake shows PostgreSQL’s own message', async ({ page, account }) => {
  const id = await account.createProject('Shop');
  await page.goto(`/projects/${id}?tab=sql`);
  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('SELECT * FROM missing');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByText('relation "missing" does not exist')).toBeVisible();
});
