import { test, expect } from '@playwright/test';
import { _electron as electron } from 'playwright';
import { createTestRepo, addCommit, TestRepo } from './test-repo-helper';
import * as path from 'path';

let testRepo: TestRepo;

test.describe('Recent Repositories', () => {
  test.beforeAll(() => {
    // Create a test repository
    testRepo = createTestRepo('recent-repos-test');
    addCommit(testRepo.path, 'README.md', '# Test Repo', 'Initial commit');
  });

  test.afterAll(() => {
    testRepo?.cleanup();
  });

  test('should show recently opened repository after reopening app', async () => {
    const appPath = path.join(__dirname, '..', '..');
    const mainJsPath = path.join(appPath, 'dist', 'main.js');

    // Step 1: Launch app with the test repo to add it to recent repos
    const firstApp = await electron.launch({
      args: [mainJsPath, testRepo.path],
      cwd: appPath,
    });

    const firstPage = await firstApp.firstWindow();
    await firstPage.waitForLoadState('domcontentloaded');

    // Wait for repo to fully load (commits list should be visible)
    const commitsList = firstPage.locator('#commits-list');
    await expect(commitsList).toBeVisible({ timeout: 10000 });

    // Close the first app instance
    await firstApp.close();

    // Step 2: Launch a fresh app instance (without repo argument)
    const secondApp = await electron.launch({
      args: [mainJsPath],
      cwd: appPath,
    });

    const secondPage = await secondApp.firstWindow();
    await secondPage.waitForLoadState('domcontentloaded');

    // Should show empty state since no repo is open
    const emptyState = secondPage.locator('#empty-state');
    await expect(emptyState).toBeVisible({ timeout: 5000 });

    // Step 3: Verify recent repos section is visible
    const recentReposSection = secondPage.locator('#recent-repos-section');
    await expect(recentReposSection).toBeVisible({ timeout: 5000 });

    // Step 4: Verify the test repo is in the list
    const recentReposList = secondPage.locator('#recent-repos-list');
    await expect(recentReposList).toBeVisible();

    // Check that our test repo path is shown
    const repoItems = secondPage.locator('.recent-repo-item');
    await expect(repoItems.first()).toBeVisible();

    // The repo name should be shown (last part of path)
    const repoName = testRepo.path.split(/[/\\]/).pop()!;
    const repoNameElement = secondPage.locator('.recent-repo-name', { hasText: repoName });
    await expect(repoNameElement).toBeVisible();

    // The full path should also be shown
    const repoPathElement = secondPage.locator('.recent-repo-path', { hasText: testRepo.path });
    await expect(repoPathElement).toBeVisible();

    // Cleanup
    await secondApp.close();
  });

  test('should open repository when clicking on recent repo item', async () => {
    const appPath = path.join(__dirname, '..', '..');
    const mainJsPath = path.join(appPath, 'dist', 'main.js');

    // First, ensure the repo is in recent list by opening it
    const firstApp = await electron.launch({
      args: [mainJsPath, testRepo.path],
      cwd: appPath,
    });

    const firstPage = await firstApp.firstWindow();
    await firstPage.waitForLoadState('domcontentloaded');
    await expect(firstPage.locator('#commits-list')).toBeVisible({ timeout: 10000 });
    await firstApp.close();

    // Now open fresh app and click on the recent repo
    const app = await electron.launch({
      args: [mainJsPath],
      cwd: appPath,
    });

    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');

    // Wait for empty state and recent repos
    await expect(page.locator('#empty-state')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#recent-repos-section')).toBeVisible({ timeout: 5000 });

    // Click on the first recent repo item
    const repoItem = page.locator('.recent-repo-item').first();
    await repoItem.click();

    // Should now show the commits list (repo is open)
    const commitsList = page.locator('#commits-list');
    await expect(commitsList).toBeVisible({ timeout: 10000 });

    // Empty state should be gone
    await expect(page.locator('#empty-state')).not.toBeVisible();

    await app.close();
  });

  test('should show repo name and full path in recent repos list', async () => {
    const appPath = path.join(__dirname, '..', '..');
    const mainJsPath = path.join(appPath, 'dist', 'main.js');

    // First add repo to recent list
    const firstApp = await electron.launch({
      args: [mainJsPath, testRepo.path],
      cwd: appPath,
    });

    const firstPage = await firstApp.firstWindow();
    await firstPage.waitForLoadState('domcontentloaded');
    await expect(firstPage.locator('#commits-list')).toBeVisible({ timeout: 10000 });
    await firstApp.close();

    // Open fresh app to check recent repos display
    const app = await electron.launch({
      args: [mainJsPath],
      cwd: appPath,
    });

    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#recent-repos-section')).toBeVisible({ timeout: 5000 });

    // Get the first recent repo item
    const repoItem = page.locator('.recent-repo-item').first();

    // Should have the repo name (folder name)
    const expectedName = testRepo.path.split(/[/\\]/).pop()!;
    const nameSpan = repoItem.locator('.recent-repo-name');
    await expect(nameSpan).toHaveText(expectedName);

    // Should have the full path
    const pathSpan = repoItem.locator('.recent-repo-path');
    await expect(pathSpan).toHaveText(testRepo.path);

    // Should have title attribute with full path for tooltip
    await expect(repoItem).toHaveAttribute('title', testRepo.path);

    await app.close();
  });

  test('should display repo name and path on separate lines', async () => {
    const appPath = path.join(__dirname, '..', '..');
    const mainJsPath = path.join(appPath, 'dist', 'main.js');

    // First add repo to recent list
    const firstApp = await electron.launch({
      args: [mainJsPath, testRepo.path],
      cwd: appPath,
    });

    const firstPage = await firstApp.firstWindow();
    await firstPage.waitForLoadState('domcontentloaded');
    await expect(firstPage.locator('#commits-list')).toBeVisible({ timeout: 10000 });
    await firstApp.close();

    // Open fresh app to check layout
    const app = await electron.launch({
      args: [mainJsPath],
      cwd: appPath,
    });

    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#recent-repos-section')).toBeVisible({ timeout: 5000 });

    const repoItem = page.locator('.recent-repo-item').first();

    // Verify the container uses flex column layout to stack children vertically
    await expect(repoItem).toHaveCSS('display', 'flex');
    await expect(repoItem).toHaveCSS('flex-direction', 'column');

    await app.close();
  });
});
