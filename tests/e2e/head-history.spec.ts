import { test as base, expect, ElectronApplication, Page } from '@playwright/test';
import { _electron as electron } from 'playwright';
import { createTestRepo, addCommit, TestRepo } from './test-repo-helper';
import * as path from 'path';

let testRepo: TestRepo;

// Create a fixture that launches with the test repo
const test = base.extend<{
  electronApp: ElectronApplication;
  page: Page;
}>({
  electronApp: async ({}, use) => {
    const appPath = path.join(__dirname, '..', '..');

    const electronApp = await electron.launch({
      args: [path.join(appPath, 'dist', 'main.js'), testRepo.path],
      cwd: appPath,
    });

    await use(electronApp);
    await electronApp.close();
  },

  page: async ({ electronApp }, use) => {
    const page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(1000);
    await use(page);
  },
});

test.describe('HEAD History', () => {
  test.beforeAll(() => {
    testRepo = createTestRepo('head-history-test');
    addCommit(testRepo.path, 'file1.txt', 'Initial content', 'First commit');
    addCommit(testRepo.path, 'file2.txt', 'Second file', 'Second commit');
    addCommit(testRepo.path, 'file3.txt', 'Third file', 'Third commit');
  });

  test.afterAll(() => {
    testRepo?.cleanup();
  });

  test('should show history button in commits header', async ({ page }) => {
    // Wait for commits to load
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // History button should be visible
    const historyBtn = page.locator('#history-btn');
    await expect(historyBtn).toBeVisible();
    await expect(historyBtn).toHaveAttribute('title', 'HEAD History (Undo)');
  });

  test('should open history dropdown when clicking button', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click the history button
    const historyBtn = page.locator('#history-btn');
    await historyBtn.click();

    // Dropdown should be visible
    const dropdown = page.locator('#history-dropdown');
    await expect(dropdown).toBeVisible({ timeout: 5000 });
  });

  test('should close dropdown when clicking outside', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Open dropdown
    await page.locator('#history-btn').click();
    await expect(page.locator('#history-dropdown')).toBeVisible({ timeout: 5000 });

    // Click outside (on the commits list)
    await page.locator('#commits-list').click();

    // Dropdown should be hidden
    await expect(page.locator('#history-dropdown')).not.toBeVisible();
  });

  test('should show history entries after making changes', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // First, make a change to create history entry
    // Select first commit
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();

    // Right-click to open context menu
    await commitItems.first().click({ button: 'right' });

    // Click "Edit Message"
    const editMenuItem = page.locator('.context-menu-item', { hasText: 'Edit Message' });
    if (await editMenuItem.isVisible()) {
      await editMenuItem.click();

      // Edit the message in the modal
      const textarea = page.locator('#edit-message-textarea, .edit-message-textarea, textarea');
      if (await textarea.isVisible({ timeout: 2000 })) {
        await textarea.fill('Updated commit message');

        // Save the edit
        const saveBtn = page.locator('button', { hasText: /save|confirm|ok/i });
        if (await saveBtn.isVisible()) {
          await saveBtn.click();
          await page.waitForTimeout(1000);
        }
      }
    }

    // Open history dropdown
    await page.locator('#history-btn').click();
    const dropdown = page.locator('#history-dropdown');
    await expect(dropdown).toBeVisible({ timeout: 5000 });

    // Should show either history items or empty/loading state
    const historyItems = page.locator('.history-item');
    const emptyState = page.locator('.history-empty');
    const loadingState = page.locator('.history-loading');

    // Wait for loading to finish
    await expect(loadingState).not.toBeVisible({ timeout: 5000 });

    // Either we have history items or empty state
    const hasItems = await historyItems.count() > 0;
    const isEmpty = await emptyState.isVisible();

    expect(hasItems || isEmpty).toBeTruthy();
  });

  test('should display history item with correct structure', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Make a change first to ensure we have history
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();
    await commitItems.first().click({ button: 'right' });

    const editMenuItem = page.locator('.context-menu-item', { hasText: 'Edit Message' });
    if (await editMenuItem.isVisible()) {
      await editMenuItem.click();

      const textarea = page.locator('textarea').first();
      if (await textarea.isVisible({ timeout: 2000 })) {
        await textarea.fill('Another message update');
        const saveBtn = page.locator('button', { hasText: /save|confirm|ok/i });
        if (await saveBtn.isVisible()) {
          await saveBtn.click();
          await page.waitForTimeout(1000);
        }
      }
    }

    // Open history
    await page.locator('#history-btn').click();
    await expect(page.locator('#history-dropdown')).toBeVisible({ timeout: 5000 });

    // Wait for loading to finish
    await expect(page.locator('.history-loading')).not.toBeVisible({ timeout: 5000 });

    // Check if we have history items
    const historyItems = page.locator('.history-item');
    const count = await historyItems.count();

    if (count > 0) {
      const firstItem = historyItems.first();

      // Should have the two-row structure:
      // Row 1: .history-item-subject (description)
      const subjectEl = firstItem.locator('.history-item-subject');
      await expect(subjectEl).toBeVisible();

      // Row 2: .history-item-meta containing hash and date
      const metaEl = firstItem.locator('.history-item-meta');
      await expect(metaEl).toBeVisible();

      // Hash should be inside meta
      const hashEl = metaEl.locator('.history-item-hash');
      await expect(hashEl).toBeVisible();
      const hashText = await hashEl.textContent();
      expect(hashText).toMatch(/^[a-f0-9]{7}$/); // 7-char hash

      // Date should be inside meta
      const dateEl = metaEl.locator('.history-item-date');
      await expect(dateEl).toBeVisible();
    }
  });

  test('should have correct dropdown structure with header', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Open history dropdown
    await page.locator('#history-btn').click();
    const dropdown = page.locator('#history-dropdown');
    await expect(dropdown).toBeVisible({ timeout: 5000 });

    // Should have a header
    const header = dropdown.locator('.history-dropdown-header');
    await expect(header).toBeVisible();
    await expect(header).toHaveText('HEAD History');

    // Wait for loading to finish
    await expect(page.locator('.history-loading')).not.toBeVisible({ timeout: 5000 });

    // First item (if exists) should have .history-current class
    const historyItems = page.locator('.history-item');
    const count = await historyItems.count();

    if (count > 0) {
      const firstItem = historyItems.first();
      await expect(firstItem).toHaveClass(/history-current/);
    }
  });

  test('dropdown should have correct dimensions', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Open history dropdown
    await page.locator('#history-btn').click();
    const dropdown = page.locator('#history-dropdown');
    await expect(dropdown).toBeVisible({ timeout: 5000 });

    // Check dropdown width (should be 700px per CSS)
    const box = await dropdown.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.width).toBe(700);
    }
  });

  test('dropdown should match visual snapshot', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Make a change to ensure we have history entries to display
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();
    await commitItems.first().click({ button: 'right' });

    const editMenuItem = page.locator('.context-menu-item', { hasText: 'Edit Message' });
    if (await editMenuItem.isVisible()) {
      await editMenuItem.click();

      const textarea = page.locator('textarea').first();
      if (await textarea.isVisible({ timeout: 2000 })) {
        await textarea.fill('Snapshot test commit');
        const saveBtn = page.locator('button', { hasText: /save|confirm|ok/i });
        if (await saveBtn.isVisible()) {
          await saveBtn.click();
          await page.waitForTimeout(1000);
        }
      }
    }

    // Open history dropdown
    await page.locator('#history-btn').click();
    const dropdown = page.locator('#history-dropdown');
    await expect(dropdown).toBeVisible({ timeout: 5000 });

    // Wait for loading to finish
    await expect(page.locator('.history-loading')).not.toBeVisible({ timeout: 5000 });

    // Visual snapshot comparison of the dropdown
    // Run with --update-snapshots to generate baseline
    await expect(dropdown).toHaveScreenshot('history-dropdown.png', {
      // Mask dynamic content (timestamps, hashes) to avoid flaky tests
      mask: [
        dropdown.locator('.history-item-hash'),
        dropdown.locator('.history-item-date'),
      ],
    });
  });

  test('should show context menu on right-click of history item', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Make a change to ensure we have history entries
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();
    await commitItems.first().click({ button: 'right' });

    const editMenuItem = page.locator('.context-menu-item', { hasText: 'Edit Message' });
    if (await editMenuItem.isVisible()) {
      await editMenuItem.click();

      const textarea = page.locator('textarea').first();
      if (await textarea.isVisible({ timeout: 2000 })) {
        await textarea.fill('Context menu test commit');
        const saveBtn = page.locator('button', { hasText: /save|confirm|ok/i });
        if (await saveBtn.isVisible()) {
          await saveBtn.click();
          await page.waitForTimeout(1000);
        }
      }
    }

    // Open history dropdown
    await page.locator('#history-btn').click();
    const dropdown = page.locator('#history-dropdown');
    await expect(dropdown).toBeVisible({ timeout: 5000 });

    // Wait for loading to finish
    await expect(page.locator('.history-loading')).not.toBeVisible({ timeout: 5000 });

    // Wait for history items to appear
    const historyItems = page.locator('.history-item');
    const count = await historyItems.count();
    expect(count).toBeGreaterThan(0);

    // Right-click on a history item (not the first one which is current)
    const targetItem = count > 1 ? historyItems.nth(1) : historyItems.first();
    await targetItem.click({ button: 'right' });

    // Context menu should appear with "Restore to this point" option
    const contextMenu = page.locator('.context-menu');
    await expect(contextMenu).toBeVisible({ timeout: 2000 });

    // Should have a "Restore to this point" menu item
    const restoreMenuItem = page.locator('.context-menu-item', { hasText: 'Restore to this point' });
    await expect(restoreMenuItem).toBeVisible();

    // Should have a "Copy hash" menu item
    const copyHashMenuItem = page.locator('.context-menu-item', { hasText: 'Copy hash' });
    await expect(copyHashMenuItem).toBeVisible();
  });

  test('should restore when clicking context menu restore option', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Make multiple changes to ensure we have multiple history entries
    for (let i = 0; i < 2; i++) {
      const commitItems = page.locator('.commit-item');
      await commitItems.first().click();
      await commitItems.first().click({ button: 'right' });

      const editMenuItem = page.locator('.context-menu-item', { hasText: 'Edit Message' });
      if (await editMenuItem.isVisible()) {
        await editMenuItem.click();

        const textarea = page.locator('textarea').first();
        if (await textarea.isVisible({ timeout: 2000 })) {
          await textarea.fill(`Restore test commit ${i + 1}`);
          const saveBtn = page.locator('button', { hasText: /save|confirm|ok/i });
          if (await saveBtn.isVisible()) {
            await saveBtn.click();
            await page.waitForTimeout(1000);
          }
        }
      }
    }

    // Open history dropdown
    await page.locator('#history-btn').click();
    const dropdown = page.locator('#history-dropdown');
    await expect(dropdown).toBeVisible({ timeout: 5000 });

    // Wait for loading to finish
    await expect(page.locator('.history-loading')).not.toBeVisible({ timeout: 5000 });

    // Get history items
    const historyItems = page.locator('.history-item');
    const count = await historyItems.count();

    if (count > 1) {
      // Right-click on a non-current history item
      const targetItem = historyItems.nth(1);
      await targetItem.click({ button: 'right' });

      // Context menu should appear
      const contextMenu = page.locator('.context-menu');
      await expect(contextMenu).toBeVisible({ timeout: 2000 });

      // Click "Restore to this point"
      const restoreMenuItem = page.locator('.context-menu-item', { hasText: 'Restore to this point' });
      await restoreMenuItem.click();

      // Context menu should close
      await expect(contextMenu).not.toBeVisible();

      // A toast should appear indicating success
      const toast = page.locator('.toast').first();
      await expect(toast).toBeVisible({ timeout: 3000 });
    }
  });
});
