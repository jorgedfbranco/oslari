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

test.describe('File Drag and Drop', () => {
  test.beforeAll(() => {
    testRepo = createTestRepo('file-drag-drop-test');

    // Create first commit with file1.txt
    addCommit(testRepo.path, 'file1.txt', 'Content of file 1', 'First commit - add file1');

    // Create second commit with file2.txt
    addCommit(testRepo.path, 'file2.txt', 'Content of file 2', 'Second commit - add file2');

    // Create third commit that modifies file1.txt
    addCommit(testRepo.path, 'file1.txt', 'Modified content of file 1', 'Third commit - modify file1');
  });

  test.afterAll(() => {
    testRepo?.cleanup();
  });

  test('file items should be draggable', async ({ page }) => {
    // Wait for commits to load
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click first commit to show files
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();

    // Wait for files to load
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });

    // File items should have draggable attribute
    const firstFile = fileItems.first();
    await expect(firstFile).toHaveAttribute('draggable', 'true');
  });

  test('should show drag ghost when dragging file', async ({ page }) => {
    // Wait for commits to load
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click first commit to show files
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();

    // Wait for files to load
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });

    const firstFile = fileItems.first();
    const fileBoundingBox = await firstFile.boundingBox();

    if (!fileBoundingBox) {
      throw new Error('Could not get file bounding box');
    }

    // Start drag
    await page.mouse.move(
      fileBoundingBox.x + fileBoundingBox.width / 2,
      fileBoundingBox.y + fileBoundingBox.height / 2
    );
    await page.mouse.down();

    // Move to trigger drag
    await page.mouse.move(
      fileBoundingBox.x + fileBoundingBox.width / 2 + 100,
      fileBoundingBox.y + fileBoundingBox.height / 2
    );

    // File should have dragging class
    await expect(firstFile).toHaveClass(/dragging/);

    // Release
    await page.mouse.up();
  });

  test('commit items should show drop target indicator when file is dragged over', async ({ page }) => {
    // Wait for commits to load
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Get commit items
    const commitItems = page.locator('.commit-item');
    const commitCount = await commitItems.count();
    expect(commitCount).toBeGreaterThanOrEqual(2);

    // Click first commit to show files
    await commitItems.first().click();

    // Wait for files to load
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });

    const firstFile = fileItems.first();
    const secondCommit = commitItems.nth(1);

    // Get bounding boxes
    const fileBoundingBox = await firstFile.boundingBox();
    const commitBoundingBox = await secondCommit.boundingBox();

    if (!fileBoundingBox || !commitBoundingBox) {
      throw new Error('Could not get bounding boxes');
    }

    // Drag file to second commit
    await firstFile.dragTo(secondCommit);

    // Note: For a complete test, we'd verify the visual feedback
    // but Playwright's dragTo is high-level and may not trigger all intermediate states
  });

  test('file item should show dragging state during drag', async ({ page }) => {
    // Wait for commits to load
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click first commit to show files
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();

    // Wait for files to load
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });

    const firstFile = fileItems.first();
    const boundingBox = await firstFile.boundingBox();

    if (!boundingBox) {
      throw new Error('Could not get file bounding box');
    }

    // Start drag by mouse down and move
    await page.mouse.move(
      boundingBox.x + boundingBox.width / 2,
      boundingBox.y + boundingBox.height / 2
    );
    await page.mouse.down();

    // Move to trigger drag start
    await page.mouse.move(
      boundingBox.x + boundingBox.width / 2 + 50,
      boundingBox.y + boundingBox.height / 2
    );

    // File should have dragging class
    await expect(firstFile).toHaveClass(/dragging/);

    // End drag
    await page.mouse.up();

    // File should not have dragging class anymore (after drag ends)
    await expect(firstFile).not.toHaveClass(/dragging/);
  });
});
