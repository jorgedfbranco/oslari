import { test, expect } from './electron-app';

test.describe('App Launch', () => {
  test('should display empty state on first launch', async ({ page }) => {
    // Wait for the empty state to be visible
    const emptyState = page.locator('#empty-state');
    await expect(emptyState).toBeVisible({ timeout: 10000 });

    // Check for the main elements
    await expect(page.locator('.empty-state-title')).toHaveText('No repository open');
    await expect(page.locator('#open-repo-btn')).toBeVisible();
    await expect(page.locator('#open-repo-btn')).toHaveText('Open Repository');
  });

  test('should have correct window title', async ({ electronApp }) => {
    const page = await electronApp.firstWindow();
    const title = await page.title();
    expect(title).toBe('Oslari');
  });

  test('should show status bar', async ({ page }) => {
    const statusBar = page.locator('.status-bar');
    await expect(statusBar).toBeVisible();
  });
});
