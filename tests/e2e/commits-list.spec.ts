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

test.describe('Commits List', () => {
  test.beforeAll(() => {
    testRepo = createTestRepo('commits-list-test');
    addCommit(testRepo.path, 'file1.txt', 'Content 1', 'First commit');
    addCommit(testRepo.path, 'file2.txt', 'Content 2', 'Second commit');
    addCommit(testRepo.path, 'file3.txt', 'Content 3', 'Third commit');
  });

  test.afterAll(() => {
    testRepo?.cleanup();
  });

  test('should display commits list', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    const commitItems = page.locator('.commit-item');
    await expect(commitItems).toHaveCount(3);
  });

  test('commit hash should have expandable structure', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    const firstCommit = page.locator('.commit-item').first();
    const hashElement = firstCommit.locator('.commit-hash');

    // Should have the expandable class
    await expect(hashElement).toHaveClass(/expandable/);

    // Should have hash-base with 7 character short hash
    const hashBase = hashElement.locator('.hash-base');
    await expect(hashBase).toBeVisible();
    const shortHash = await hashBase.textContent();
    expect(shortHash).toMatch(/^[a-f0-9]{7}$/);

    // Should have hash-extra with remaining characters (hidden by default)
    const hashExtra = hashElement.locator('.hash-extra');
    await expect(hashExtra).toBeVisible(); // Element exists
    const extraHash = await hashExtra.textContent();
    expect(extraHash).toMatch(/^[a-f0-9]+$/); // Remaining hash chars

    // Full hash should be 40 characters
    expect((shortHash || '').length + (extraHash || '').length).toBe(40);
  });

  test('hash should expand on hover', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    const firstCommit = page.locator('.commit-item').first();
    const hashElement = firstCommit.locator('.commit-hash');
    const hashExtra = hashElement.locator('.hash-extra');

    // Before hover: hash-extra should have opacity 0
    const opacityBefore = await hashExtra.evaluate((el) => {
      return window.getComputedStyle(el).opacity;
    });
    expect(opacityBefore).toBe('0');

    // Hover over the hash
    await hashElement.hover();

    // After hover: hash-extra should have opacity 1
    // Wait for transition (0.5s)
    await page.waitForTimeout(600);

    const opacityAfter = await hashExtra.evaluate((el) => {
      return window.getComputedStyle(el).opacity;
    });
    expect(opacityAfter).toBe('1');
  });

  test('commit should have correct structure', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    const firstCommit = page.locator('.commit-item').first();

    // Should have hash
    await expect(firstCommit.locator('.commit-hash')).toBeVisible();

    // Should have message
    await expect(firstCommit.locator('.commit-message')).toBeVisible();

    // Should have meta row with author and stats
    const metaRow = firstCommit.locator('.commit-meta-row');
    await expect(metaRow).toBeVisible();
    await expect(metaRow.locator('.commit-meta')).toBeVisible();
    await expect(metaRow.locator('.commit-stats')).toBeVisible();
  });
});
