import { test, expect, type Page } from '@playwright/test';

async function openProfile(page: Page, failSave = false) {
  let user = { profile_details: {} as Record<string,string>, id: 1, name: 'Test Reader', username: 'reader', email: 'reader@example.test', role_name: 'Member', ministries: [] };
  const writes: unknown[] = [];
  await page.addInitScript(() => {
    sessionStorage.setItem('dpc_intro_shown', 'true');
    localStorage.setItem('dpc_help_welcome_v1:1:Member', 'seen');
    localStorage.setItem('chms_token', 'e30.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.test');
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/profile') && route.request().method() === 'PUT') {
      const payload = route.request().postDataJSON();
      writes.push(payload);
      if (failSave) return route.fulfill({ status: 400, json: { error: 'This username is already taken' } });
      const { name, username, email, ...details } = payload;
      user = { ...user, name, username, email, profile_details: details };
      return route.fulfill({ json: { message: 'Profile updated', user } });
    }
    let json: unknown = [];
    if (path.endsWith('/auth/setup-status')) json = { hasUsers: true, hasAdmin: true };
    else if (path.endsWith('/auth/me')) json = { user };
    else if (path.endsWith('/settings/general')) json = { settings: {}, list: [] };
    else if (path.includes('/notifications')) json = { items: [], unread_count: 0 };
    await route.fulfill({ json });
  });
  await page.goto('/');
  await page.locator('aside').getByRole('button', { name: 'My Profile & Settings' }).click();
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue('reader');
  return writes;
}

test('profile unlocks with Edit, Cancel discards changes, and Save returns to read-only', async ({ page }) => {
  const writes = await openProfile(page);
  const form = page.locator('[data-guide="profile-form"]');
  const username = page.getByLabel('Username', { exact: true });
  await expect(username).not.toBeEditable();
  await expect(form.locator('select')).toBeDisabled();
  await expect(form.getByRole('button', { name: 'Save Profile Changes' })).toHaveCount(0);
  await form.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(username).toBeEditable();
  await expect(form.locator('select')).toBeEnabled();
  await username.fill('discard.this');
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(username).toHaveValue('reader');
  await expect(username).not.toBeEditable();
  expect(writes).toHaveLength(0);
  await form.getByRole('button', { name: 'Edit', exact: true }).click();
  await username.fill('reader.updated');
  const details = { 'Full Name': 'Updated Reader', 'Email Address': 'updated@example.test', 'Contact Phone': '09171234567', 'Date of Birth': '1990-05-12', 'Complete Home Address': 'Daet', 'Occupation / Workplace': 'Teacher', 'Hobbies / Interests': 'Reading', 'School Name': 'Test School', 'Program / Major': 'Education' };
  for (const [label, value] of Object.entries(details)) await form.getByLabel(label, { exact: true }).fill(value);
  await form.getByLabel('Gender', { exact: true }).selectOption('Female');
  await form.getByRole('button', { name: 'Save Profile Changes' }).click();
  await expect(username).not.toBeEditable();
  await expect(username).toHaveValue('reader.updated');
  for (const [label, value] of Object.entries(details)) {
    await expect(form.getByLabel(label, { exact: true })).toHaveValue(value);
    await expect(form.getByLabel(label, { exact: true })).not.toBeEditable();
  }
  expect(writes).toHaveLength(1);
  await page.reload();
  await page.locator('aside').getByRole('button', { name: 'My Profile & Settings' }).click();
  await expect(username).toHaveValue('reader.updated');
  await expect(username).not.toBeEditable();
  for (const [label, value] of Object.entries(details)) await expect(form.getByLabel(label, { exact: true })).toHaveValue(value);
  await expect(form.getByLabel('Gender', { exact: true })).toHaveValue('Female');
});

test('failed profile save keeps the draft editable for correction', async ({ page }) => {
  await openProfile(page, true);
  const form = page.locator('[data-guide="profile-form"]');
  await form.getByRole('button', { name: 'Edit', exact: true }).click();
  const username = page.getByLabel('Username', { exact: true });
  await username.fill('taken.name');
  await form.getByRole('button', { name: 'Save Profile Changes' }).click();
  await expect(form).toContainText('This username is already taken');
  await expect(username).toBeEditable();
  await expect(username).toHaveValue('taken.name');
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(username).toHaveValue('reader');
});
