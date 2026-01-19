import { test as base, ElectronApplication, Page } from '@playwright/test';
import { _electron as electron } from 'playwright';
import * as path from 'path';

// Extended test fixture with Electron app
export const test = base.extend<{
  electronApp: ElectronApplication;
  page: Page;
}>({
  electronApp: async ({}, use) => {
    const appPath = path.join(__dirname, '..', '..');

    // Launch Electron app
    const electronApp = await electron.launch({
      args: [path.join(appPath, 'dist', 'main.js')],
      cwd: appPath,
    });

    await use(electronApp);

    // Cleanup
    await electronApp.close();
  },

  page: async ({ electronApp }, use) => {
    // Wait for the first window to open
    const page = await electronApp.firstWindow();

    // Wait for the app to be ready
    await page.waitForLoadState('domcontentloaded');

    await use(page);
  },
});

// Extended fixture that launches with a repository open
export const testWithRepo = base.extend<{
  electronApp: ElectronApplication;
  page: Page;
  repoPath: string;
}>({
  repoPath: ['', { option: true }],

  electronApp: async ({ repoPath }, use) => {
    const appPath = path.join(__dirname, '..', '..');

    const args = [path.join(appPath, 'dist', 'main.js')];
    if (repoPath) {
      args.push(repoPath);
    }

    // Launch Electron app with repo path
    const electronApp = await electron.launch({
      args,
      cwd: appPath,
    });

    await use(electronApp);
    await electronApp.close();
  },

  page: async ({ electronApp }, use) => {
    const page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await use(page);
  },
});

export { expect } from '@playwright/test';
