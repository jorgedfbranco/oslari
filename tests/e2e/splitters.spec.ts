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

test.describe('Panel Splitters', () => {
  test.beforeAll(() => {
    testRepo = createTestRepo('splitters-test');
    addCommit(testRepo.path, 'file1.txt', 'Content 1', 'First commit');
    addCommit(testRepo.path, 'file2.txt', 'Content 2', 'Second commit');
    addCommit(testRepo.path, 'file3.txt', 'Content 3', 'Third commit');
  });

  test.afterAll(() => {
    testRepo?.cleanup();
  });

  test('should display main vertical splitter', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    const splitter = page.locator('#splitter');
    await expect(splitter).toBeVisible();
  });

  test('main vertical splitter should resize left panel', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    const splitter = page.locator('#splitter');
    const leftPanel = page.locator('.left-panel');
    await expect(splitter).toBeVisible();
    await expect(leftPanel).toBeVisible();

    // Get initial width
    const initialWidth = await leftPanel.evaluate((el) => el.getBoundingClientRect().width);

    // Drag splitter left by 100px (make panel narrower - this always works regardless of window size)
    const splitterBox = await splitter.boundingBox();
    if (splitterBox) {
      await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + splitterBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(splitterBox.x - 100, splitterBox.y + splitterBox.height / 2);
      await page.mouse.up();
    }

    // Verify width changed (should be smaller)
    const newWidth = await leftPanel.evaluate((el) => el.getBoundingClientRect().width);
    expect(newWidth).toBeLessThan(initialWidth);
    expect(newWidth).toBeGreaterThanOrEqual(200); // Minimum constraint
  });

  test('should display horizontal splitters when commit is selected', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click on first commit to show right panel content
    const firstCommit = page.locator('.commit-item').first();
    await firstCommit.click();
    await page.waitForTimeout(500);

    // Header splitter should be visible
    const headerSplitter = page.locator('#header-splitter');
    await expect(headerSplitter).toBeVisible();

    // Files/diff splitter should be visible
    const hSplitter = page.locator('#h-splitter');
    await expect(hSplitter).toBeVisible();
  });

  test('header splitter should resize commit header section', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click on first commit
    const firstCommit = page.locator('.commit-item').first();
    await firstCommit.click();
    await page.waitForTimeout(500);

    const headerSplitter = page.locator('#header-splitter');
    const commitHeader = page.locator('#commit-header');
    await expect(headerSplitter).toBeVisible();
    await expect(commitHeader).toBeVisible();

    // Get initial height
    const initialHeight = await commitHeader.evaluate((el) => el.getBoundingClientRect().height);

    // Drag splitter down by 50px
    const splitterBox = await headerSplitter.boundingBox();
    if (splitterBox) {
      await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + splitterBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + 50);
      await page.mouse.up();
    }

    // Verify height changed
    const newHeight = await commitHeader.evaluate((el) => el.getBoundingClientRect().height);
    expect(newHeight).toBeGreaterThan(initialHeight);
  });

  test('files/diff splitter should resize files section', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click on first commit
    const firstCommit = page.locator('.commit-item').first();
    await firstCommit.click();
    await page.waitForTimeout(500);

    const hSplitter = page.locator('#h-splitter');
    const filesSection = page.locator('#files-section');
    await expect(hSplitter).toBeVisible();
    await expect(filesSection).toBeVisible();

    // Get initial height
    const initialHeight = await filesSection.evaluate((el) => el.getBoundingClientRect().height);

    // Drag splitter down by 50px
    const splitterBox = await hSplitter.boundingBox();
    if (splitterBox) {
      await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + splitterBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + 50);
      await page.mouse.up();
    }

    // Verify height changed
    const newHeight = await filesSection.evaluate((el) => el.getBoundingClientRect().height);
    expect(newHeight).toBeGreaterThan(initialHeight);
  });

  test('console splitter should resize console panel', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Console panel might not be visible by default, check if visible
    const consoleSplitter = page.locator('#console-splitter');
    const isVisible = await consoleSplitter.isVisible().catch(() => false);

    if (isVisible) {
      const consolePanel = page.locator('.git-console');
      await expect(consolePanel).toBeVisible();

      // Get initial height
      const initialHeight = await consolePanel.evaluate((el) => el.getBoundingClientRect().height);

      // Drag splitter up by 50px
      const splitterBox = await consoleSplitter.boundingBox();
      if (splitterBox) {
        await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + splitterBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y - 50);
        await page.mouse.up();
      }

      // Verify height changed
      const newHeight = await consolePanel.evaluate((el) => el.getBoundingClientRect().height);
      expect(newHeight).toBeGreaterThan(initialHeight);
    } else {
      // Skip test if console panel is not visible
      test.skip();
    }
  });
});
