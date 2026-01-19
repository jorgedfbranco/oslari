import { test as base, expect, ElectronApplication, Page } from '@playwright/test';
import { _electron as electron } from 'playwright';
import { createTestRepo, addCommit, TestRepo } from './test-repo-helper';
import { execSync } from 'child_process';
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

test.describe('Branch Selector', () => {
  let remoteRepoPath: string;

  test.beforeAll(() => {
    // Create a bare "remote" repo
    const os = require('os');
    const fs = require('fs');
    remoteRepoPath = path.join(os.tmpdir(), `remote-repo-${Date.now()}`);
    fs.mkdirSync(remoteRepoPath, { recursive: true });
    execSync('git init --bare', { cwd: remoteRepoPath, stdio: 'pipe' });

    // Create local test repo
    testRepo = createTestRepo('branch-selector-test');
    addCommit(testRepo.path, 'file1.txt', 'Content', 'Initial commit');

    // Add the bare repo as a remote and push
    execSync(`git remote add origin "${remoteRepoPath}"`, { cwd: testRepo.path, stdio: 'pipe' });
    execSync('git push -u origin master', { cwd: testRepo.path, stdio: 'pipe' });

    // Create local branches
    execSync('git branch feature-one', { cwd: testRepo.path, stdio: 'pipe' });
    execSync('git branch feature-two', { cwd: testRepo.path, stdio: 'pipe' });

    // Create a branch on the remote (simulating another developer's branch)
    // We do this by pushing a branch and then deleting it locally
    execSync('git checkout -b remote-only-branch', { cwd: testRepo.path, stdio: 'pipe' });
    addCommit(testRepo.path, 'remote-file.txt', 'Remote content', 'Remote commit');
    execSync('git push origin remote-only-branch', { cwd: testRepo.path, stdio: 'pipe' });
    execSync('git checkout master', { cwd: testRepo.path, stdio: 'pipe' });
    execSync('git branch -D remote-only-branch', { cwd: testRepo.path, stdio: 'pipe' });

    // Fetch to ensure we have remote-tracking branches
    execSync('git fetch origin', { cwd: testRepo.path, stdio: 'pipe' });
  });

  test.afterAll(() => {
    testRepo?.cleanup();
    // Clean up remote repo
    if (remoteRepoPath) {
      const fs = require('fs');
      try {
        fs.rmSync(remoteRepoPath, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    }
  });

  test('should show branch selector', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    const branchSection = page.locator('#branch-section');
    await expect(branchSection).toBeVisible();

    const branchSearch = page.locator('#branch-search');
    await expect(branchSearch).toBeVisible();
  });

  test('should only show local branches, not remote branches', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click on branch search to open dropdown
    const branchSearch = page.locator('#branch-search');
    await branchSearch.click();

    // Wait for dropdown to open
    const dropdown = page.locator('#branch-dropdown');
    await expect(dropdown).toBeVisible({ timeout: 5000 });

    // Get all branch options
    const branchOptions = dropdown.locator('.branch-option');
    const branchCount = await branchOptions.count();

    // Collect all branch names
    const branchNames: string[] = [];
    for (let i = 0; i < branchCount; i++) {
      const text = await branchOptions.nth(i).textContent();
      if (text) branchNames.push(text.trim());
    }

    // Should have our local branches
    expect(branchNames).toContain('master');
    expect(branchNames).toContain('feature-one');
    expect(branchNames).toContain('feature-two');

    // Should have exactly 3 local branches (not 4+ with remote branches)
    expect(branchNames.length).toBe(3);

    // Should NOT contain the remote-only branch that exists on origin
    expect(branchNames).not.toContain('remote-only-branch');
    expect(branchNames).not.toContain('origin/remote-only-branch');
    expect(branchNames).not.toContain('remotes/origin/remote-only-branch');

    // Should NOT have any remote branch prefixes
    for (const name of branchNames) {
      expect(name).not.toMatch(/^remotes\//);
      expect(name).not.toMatch(/^origin\//);
    }
  });

  test('should filter branches by search text', async ({ page }) => {
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    const branchSearch = page.locator('#branch-search');
    await branchSearch.click();
    await branchSearch.fill('feature');

    const dropdown = page.locator('#branch-dropdown');
    await expect(dropdown).toBeVisible();

    const branchOptions = dropdown.locator('.branch-option');
    const count = await branchOptions.count();

    // Should only show branches matching "feature"
    expect(count).toBe(2);

    for (let i = 0; i < count; i++) {
      const text = await branchOptions.nth(i).textContent();
      expect(text?.toLowerCase()).toContain('feature');
    }
  });
});
