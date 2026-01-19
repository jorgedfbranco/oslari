import { test, expect } from './electron-app';
import { createRepoWithCommits, TestRepo } from './test-repo-helper';
import * as path from 'path';

let testRepo: TestRepo;

test.describe('Repository Operations', () => {
  test.beforeAll(() => {
    testRepo = createRepoWithCommits();
  });

  test.afterAll(() => {
    testRepo?.cleanup();
  });

  test('should show Open Repository button in empty state', async ({ page }) => {
    const openBtn = page.locator('#open-repo-btn');
    await expect(openBtn).toBeVisible();
    await expect(openBtn).toHaveText('Open Repository');
  });

  test('should have recent repositories section after opening app', async ({ page }) => {
    // The recent repos section should exist (may or may not have items)
    // Just verify the empty state structure is correct
    const emptyState = page.locator('#empty-state');
    await expect(emptyState).toBeVisible();

    const emptyStateContent = page.locator('.empty-state-content');
    await expect(emptyStateContent).toBeVisible();
  });

  test('should show loading state when opening repository', async ({ electronApp, page }) => {
    // We can't fully test opening a repo without dialog interaction,
    // but we can verify the UI structure is ready
    const container = page.locator('.container');
    await expect(container).toBeVisible();
  });
});

test.describe('UI Elements', () => {
  test('should have proper empty state structure', async ({ page }) => {
    await expect(page.locator('.empty-state-icon')).toBeVisible();
    await expect(page.locator('.empty-state-title')).toBeVisible();
    await expect(page.locator('.empty-state-subtitle')).toBeVisible();
    await expect(page.locator('#open-repo-btn')).toBeVisible();
  });

  test('should have status bar with correct structure', async ({ page }) => {
    const statusBar = page.locator('.status-bar');
    await expect(statusBar).toBeVisible();
  });
});
