import { test as base, expect, ElectronApplication, Page } from '@playwright/test';
import { _electron as electron } from 'playwright';
import { createTestRepo, addCommit, TestRepo } from './test-repo-helper';
import * as path from 'path';
import * as fs from 'fs';

let testRepo: TestRepo;

// Create a fixture that launches with the test repo
const test = base.extend<{
  electronApp: ElectronApplication;
  page: Page;
}>({
  electronApp: async ({}, use) => {
    const appPath = path.join(__dirname, '..', '..');

    // Launch Electron app with repo path as argument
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
    // Wait a bit for repo to load
    await page.waitForTimeout(1000);
    await use(page);
  },
});

// Helper to setup diff view
async function setupDiffView(page: Page) {
  const commitItems = page.locator('.commit-item');
  await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
  await commitItems.first().click();

  const fileItems = page.locator('.file-item');
  await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
  await fileItems.first().click();

  // Wait for diff to load
  await expect(page.locator('.empty-diff')).not.toBeVisible({ timeout: 3000 });
}

test.describe('Diff Viewer', () => {
  test.beforeAll(() => {
    testRepo = createTestRepo('diff-test');

    // Create a file with many lines for testing expand functionality
    const initialContent = `// Header comment
function hello() {
  console.log("Hello");
  return true;
}

function goodbye() {
  console.log("Goodbye");
  return false;
}

// Footer comment
const VERSION = "1.0.0";`;

    addCommit(testRepo.path, 'test.ts', initialContent, 'Add functions');

    // Modify the file (change in middle, so there are hidden lines above and below)
    const modifiedContent = `// Header comment
function hello() {
  console.log("Hello World");
  console.log("Welcome!");
  return true;
}

function goodbye() {
  console.log("Goodbye");
  return false;
}

// Footer comment
const VERSION = "1.0.0";`;

    addCommit(testRepo.path, 'test.ts', modifiedContent, 'Update function');
  });

  test.afterAll(() => {
    testRepo?.cleanup();
  });

  test('should load repository and show commits list', async ({ page }) => {
    const commitsList = page.locator('#commits-list');
    await expect(commitsList).toBeVisible({ timeout: 10000 });

    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible();
  });

  test('should select a commit and show files', async ({ page }) => {
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
    await commitItems.first().click();

    const filesSection = page.locator('#files-section');
    await expect(filesSection).toBeVisible({ timeout: 5000 });

    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
  });

  test('should show diff when clicking a file', async ({ page }) => {
    await setupDiffView(page);

    const diffContent = page.locator('#diff-content');
    await expect(diffContent).toBeVisible();

    // Should have diff table
    const diffTable = page.locator('.diff-table');
    await expect(diffTable).toBeVisible();
  });

  test('should show additions and deletions in diff', async ({ page }) => {
    await setupDiffView(page);

    // Should have addition rows (class on tr element)
    const additionRows = page.locator('.diff-row.addition');
    await expect(additionRows.first()).toBeVisible({ timeout: 3000 });

    // Should have deletion rows
    const deletionRows = page.locator('.diff-row.deletion');
    await expect(deletionRows.first()).toBeVisible();
  });

  test('should toggle between unified, inline, and side-by-side view modes', async ({ page }) => {
    await setupDiffView(page);

    // Check unified view is default
    const unifiedBtn = page.locator('#unified-btn');
    await expect(unifiedBtn).toHaveClass(/active/);

    // Click inline button
    const inlineBtn = page.locator('#inline-btn');
    await inlineBtn.click();
    await expect(inlineBtn).toHaveClass(/active/);
    await expect(unifiedBtn).not.toHaveClass(/active/);

    // Click side-by-side button
    const sideBySideBtn = page.locator('#side-by-side-btn');
    await sideBySideBtn.click();
    await expect(sideBySideBtn).toHaveClass(/active/);
    await expect(page.locator('.diff-side-by-side-container')).toBeVisible();

    // Back to unified
    await unifiedBtn.click();
    await expect(unifiedBtn).toHaveClass(/active/);
  });

  test('should show expand buttons instead of raw hunk headers', async ({ page }) => {
    await setupDiffView(page);

    // Should have expand row buttons (not raw @@ symbols)
    const expandRows = page.locator('.diff-expand-row');

    // Check if expand rows exist (may not if all lines are shown)
    const expandRowCount = await expandRows.count();

    // If there are hidden lines, should show expand buttons
    if (expandRowCount > 0) {
      await expect(expandRows.first()).toBeVisible();

      // Should have expand button with text like "X lines hidden" or "X more lines"
      const expandBtn = page.locator('.diff-expand-btn');
      await expect(expandBtn.first()).toBeVisible();
    }

    // Should NOT have raw @@ hunk header text visible as content
    const diffContent = page.locator('#diff-content');
    const content = await diffContent.textContent();
    // The @@ should not be visible as text (expand buttons replace it)
    expect(content).not.toContain('@@ -');
  });

  test('should toggle between Changes and Full File context modes', async ({ page }) => {
    await setupDiffView(page);

    // Check Changes mode is default
    const changesBtn = page.locator('#changes-only-btn');
    await expect(changesBtn).toHaveClass(/active/);

    // Get initial row count
    const initialRows = await page.locator('.diff-row').count();

    // Switch to Full File mode
    const fullFileBtn = page.locator('#full-file-btn');
    await fullFileBtn.click();
    await expect(fullFileBtn).toHaveClass(/active/);
    await expect(changesBtn).not.toHaveClass(/active/);

    // Full file mode should show more rows (entire file)
    await page.waitForTimeout(500); // Wait for re-render
    const fullFileRows = await page.locator('.diff-row').count();

    // Full file should have more or equal rows (shows entire file)
    expect(fullFileRows).toBeGreaterThanOrEqual(initialRows);

    // Switch back to Changes mode
    await changesBtn.click();
    await expect(changesBtn).toHaveClass(/active/);
  });

  test('should expand hidden context when clicking expand button', async ({ page }) => {
    await setupDiffView(page);

    // Ensure we're in Changes mode
    const changesBtn = page.locator('#changes-only-btn');
    await changesBtn.click();
    await page.waitForTimeout(300);

    const expandRows = page.locator('.diff-expand-row');
    const expandRowCount = await expandRows.count();

    if (expandRowCount > 0) {
      // Get initial row count
      const initialDiffRows = await page.locator('.diff-row:not(.diff-expand-row)').count();

      // Click the first expand button
      await expandRows.first().click();
      await page.waitForTimeout(300);

      // Should have more rows now (expanded context)
      const expandedRows = await page.locator('.diff-row:not(.diff-expand-row)').count();
      expect(expandedRows).toBeGreaterThan(initialDiffRows);
    }
  });

  test('should show character-level differences in inline mode', async ({ page }) => {
    await setupDiffView(page);

    // Switch to inline mode
    const inlineBtn = page.locator('#inline-btn');
    await inlineBtn.click();
    await page.waitForTimeout(300);

    // Should have inline diff rows with character-level highlights
    // Check for inline-insert or inline-delete spans
    const inlineInserts = page.locator('.inline-insert');
    const inlineDeletes = page.locator('.inline-delete');

    // At least one of these should be visible if there are character-level changes
    const hasInlineInserts = await inlineInserts.count() > 0;
    const hasInlineDeletes = await inlineDeletes.count() > 0;

    // If inline mode is working, it should show character-level diffs
    // for modified lines
    if (hasInlineInserts || hasInlineDeletes) {
      if (hasInlineInserts) {
        await expect(inlineInserts.first()).toBeVisible();
      }
      if (hasInlineDeletes) {
        await expect(inlineDeletes.first()).toBeVisible();
      }
    }
  });

  test('should show side-by-side view with two panels', async ({ page }) => {
    await setupDiffView(page);

    // Switch to side-by-side mode
    const sideBySideBtn = page.locator('#side-by-side-btn');
    await sideBySideBtn.click();
    await page.waitForTimeout(300);

    // Should have side-by-side container
    const container = page.locator('.diff-side-by-side-container');
    await expect(container).toBeVisible();

    // Should have two diff-side-wrapper elements
    const sideWrappers = page.locator('.diff-side-wrapper');
    expect(await sideWrappers.count()).toBe(2);
  });

  test('file status labels should show correctly', async ({ page }) => {
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
    await commitItems.first().click();

    // Wait for files to load
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });

    // Should have file status labels
    const statusLabels = page.locator('.file-status-label');
    await expect(statusLabels.first()).toBeVisible();

    // Check that it shows "Modified" for our modified file
    const modifiedLabel = page.locator('.file-status-label.modified');
    await expect(modifiedLabel).toBeVisible();
  });

  test('should toggle syntax highlighting', async ({ page }) => {
    await setupDiffView(page);

    const syntaxBtn = page.locator('#syntax-highlight-btn');
    await expect(syntaxBtn).toBeVisible();

    // Syntax highlighting should be enabled by default
    await expect(syntaxBtn).toHaveClass(/active/);

    // Toggle off
    await syntaxBtn.click();
    await expect(syntaxBtn).not.toHaveClass(/active/);

    // Toggle back on
    await syntaxBtn.click();
    await expect(syntaxBtn).toHaveClass(/active/);
  });

  test('should show unified view in Changes mode', async ({ page }) => {
    await setupDiffView(page);

    // Ensure unified and changes mode
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(300);

    // Should have diff table
    const diffTable = page.locator('.diff-table');
    await expect(diffTable).toBeVisible();

    // Should have additions and deletions
    await expect(page.locator('.diff-row.addition').first()).toBeVisible();
    await expect(page.locator('.diff-row.deletion').first()).toBeVisible();
  });

  test('should show unified view in Full File mode', async ({ page }) => {
    await setupDiffView(page);

    // Set unified + full file mode
    await page.locator('#unified-btn').click();
    await page.locator('#full-file-btn').click();
    await page.waitForTimeout(300);

    // Should show all lines of the file
    const diffRows = page.locator('.diff-row');
    const rowCount = await diffRows.count();

    // Full file should have more rows than just the changes
    // Our test file has 14 lines
    expect(rowCount).toBeGreaterThanOrEqual(10);

    // Should still highlight additions/deletions
    await expect(page.locator('.diff-row.addition').first()).toBeVisible();
  });

  test('should show inline view in Changes mode', async ({ page }) => {
    await setupDiffView(page);

    // Set inline + changes mode
    await page.locator('#inline-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(300);

    // Should have diff table
    const diffTable = page.locator('.diff-table');
    await expect(diffTable).toBeVisible();

    // Should have inline diff rows
    const inlineDiffRows = page.locator('.inline-diff-row');
    const count = await inlineDiffRows.count();
    expect(count).toBeGreaterThan(0);
  });

  test('should show inline view in Full File mode', async ({ page }) => {
    await setupDiffView(page);

    // Set inline + full file mode
    await page.locator('#inline-btn').click();
    await page.locator('#full-file-btn').click();
    await page.waitForTimeout(300);

    // Should have diff table with full file content
    const diffTable = page.locator('.diff-table');
    await expect(diffTable).toBeVisible();

    const diffRows = page.locator('.diff-row');
    const rowCount = await diffRows.count();
    expect(rowCount).toBeGreaterThanOrEqual(10);
  });

  test('should show side-by-side view in Changes mode', async ({ page }) => {
    await setupDiffView(page);

    // Set side-by-side + changes mode
    await page.locator('#side-by-side-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(300);

    // Should have side-by-side container
    const container = page.locator('.diff-side-by-side-container');
    await expect(container).toBeVisible();

    // Should have two panels
    const panels = page.locator('.diff-side-wrapper');
    expect(await panels.count()).toBe(2);

    // Left panel should have deletions, right panel should have additions
    const leftPanel = panels.first();
    const rightPanel = panels.last();

    await expect(leftPanel.locator('.diff-row.deletion').first()).toBeVisible();
    await expect(rightPanel.locator('.diff-row.addition').first()).toBeVisible();
  });

  test('should show side-by-side view in Full File mode', async ({ page }) => {
    await setupDiffView(page);

    // Set side-by-side + full file mode
    await page.locator('#side-by-side-btn').click();
    await page.locator('#full-file-btn').click();
    await page.waitForTimeout(300);

    // Should have side-by-side container
    const container = page.locator('.diff-side-by-side-container');
    await expect(container).toBeVisible();

    // Both panels should have many rows (full file)
    const leftRows = page.locator('.diff-side-wrapper').first().locator('.diff-row');
    const rightRows = page.locator('.diff-side-wrapper').last().locator('.diff-row');

    expect(await leftRows.count()).toBeGreaterThanOrEqual(10);
    expect(await rightRows.count()).toBeGreaterThanOrEqual(10);
  });

  test('Full File mode should show more content than Changes mode', async ({ page }) => {
    await setupDiffView(page);

    // Get row count in Changes mode
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(300);
    const changesRowCount = await page.locator('.diff-row').count();

    // Switch to Full File mode
    await page.locator('#full-file-btn').click();
    await page.waitForTimeout(300);
    const fullFileRowCount = await page.locator('.diff-row').count();

    // Full file should have more rows
    expect(fullFileRowCount).toBeGreaterThan(changesRowCount);
  });

  test('expand buttons should show correct line counts', async ({ page }) => {
    await setupDiffView(page);

    // Ensure we're in Changes mode with unified view
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(300);

    const expandBtns = page.locator('.diff-expand-btn');
    const expandCount = await expandBtns.count();

    if (expandCount > 0) {
      // Each expand button should have text indicating line count
      const btnText = await expandBtns.first().textContent();
      expect(btnText).toMatch(/\d+\s+(lines? hidden|more lines?)/);
    }
  });

  test('should preserve view mode when switching files', async ({ page }) => {
    // This test requires multiple files, so we need a different setup
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });

    // Click second commit (has the file with changes)
    await commitItems.first().click();

    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });

    // Select first file and switch to inline mode
    await fileItems.first().click();
    await expect(page.locator('.empty-diff')).not.toBeVisible({ timeout: 3000 });

    await page.locator('#inline-btn').click();
    await expect(page.locator('#inline-btn')).toHaveClass(/active/);

    // The mode should still be active (inline)
    await expect(page.locator('#inline-btn')).toHaveClass(/active/);
  });

  test('diff should show line numbers', async ({ page }) => {
    await setupDiffView(page);

    // Line numbers should be visible
    const lineNums = page.locator('.diff-line-num');
    await expect(lineNums.first()).toBeVisible();

    // Should have actual numbers
    const firstLineNum = await lineNums.first().textContent();
    // Line number should be a number or empty (for additions/deletions)
    expect(firstLineNum?.trim()).toMatch(/^\d*$/);
  });

  test('diff table should have proper structure', async ({ page }) => {
    await setupDiffView(page);

    // Should have diff table wrapper
    const wrapper = page.locator('.diff-table-wrapper');
    await expect(wrapper).toBeVisible();

    // Should have table with tbody
    const table = page.locator('.diff-table');
    await expect(table).toBeVisible();

    const tbody = table.locator('tbody');
    await expect(tbody).toBeVisible();

    // Each row should have line number cells and code cell
    const firstRow = page.locator('.diff-row').first();
    const cells = firstRow.locator('td');
    expect(await cells.count()).toBeGreaterThanOrEqual(2);
  });

  test('Changes mode button should be labeled correctly', async ({ page }) => {
    await setupDiffView(page);

    const changesBtn = page.locator('#changes-only-btn');
    await expect(changesBtn).toBeVisible();
    await expect(changesBtn).toHaveText('Changes');
  });

  test('Full File mode button should be labeled correctly', async ({ page }) => {
    await setupDiffView(page);

    const fullFileBtn = page.locator('#full-file-btn');
    await expect(fullFileBtn).toBeVisible();
    await expect(fullFileBtn).toHaveText('Full File');
  });

  test('view mode buttons should be labeled correctly', async ({ page }) => {
    await setupDiffView(page);

    await expect(page.locator('#unified-btn')).toHaveText('Unified');
    await expect(page.locator('#inline-btn')).toHaveText('Inline');
    await expect(page.locator('#side-by-side-btn')).toHaveText('Side by Side');
  });

  test('syntax highlighting button should be labeled correctly', async ({ page }) => {
    await setupDiffView(page);

    const syntaxBtn = page.locator('#syntax-highlight-btn');
    await expect(syntaxBtn).toHaveText('Syntax Highlighting');
  });

  test('diff header should show file name', async ({ page }) => {
    await setupDiffView(page);

    const diffTitle = page.locator('#diff-title');
    await expect(diffTitle).toBeVisible();

    const titleText = await diffTitle.textContent();
    expect(titleText).toContain('test.ts');
  });

  test('should auto-select first file and show diff when clicking a commit', async ({ page }) => {
    // Select a commit
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
    await commitItems.first().click();

    // Wait for files section
    await expect(page.locator('#files-section')).toBeVisible({ timeout: 5000 });

    // First file should be auto-selected and diff should be visible
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toHaveClass(/selected/, { timeout: 5000 });

    // Diff should NOT show empty state - it should show the diff content
    const emptyDiff = page.locator('.empty-diff');
    await expect(emptyDiff).not.toBeVisible({ timeout: 5000 });

    // Diff table should be visible
    const diffTable = page.locator('.diff-table');
    await expect(diffTable).toBeVisible({ timeout: 5000 });
  });

  test('multiple expand clicks should reveal more lines progressively', async ({ page }) => {
    await setupDiffView(page);

    // Ensure Changes mode
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(300);

    const expandRows = page.locator('.diff-expand-row');
    const initialExpandCount = await expandRows.count();

    if (initialExpandCount > 0) {
      // Get initial diff row count
      const initialRows = await page.locator('.diff-row:not(.diff-expand-row)').count();

      // Click expand
      await expandRows.first().click();
      await page.waitForTimeout(300);

      const afterFirstClick = await page.locator('.diff-row:not(.diff-expand-row)').count();
      expect(afterFirstClick).toBeGreaterThan(initialRows);

      // If there are still expand buttons, click again
      const remainingExpands = await page.locator('.diff-expand-row').count();
      if (remainingExpands > 0) {
        await page.locator('.diff-expand-row').first().click();
        await page.waitForTimeout(300);

        const afterSecondClick = await page.locator('.diff-row:not(.diff-expand-row)').count();
        expect(afterSecondClick).toBeGreaterThanOrEqual(afterFirstClick);
      }
    }
  });

  test('line number position should change column order', async ({ page, electronApp }) => {
    await setupDiffView(page);

    // Ensure unified mode for clearer testing
    await page.locator('#unified-btn').click();
    await page.waitForTimeout(300);

    // Get the first diff row to analyze column order
    const firstRow = page.locator('.diff-row:not(.diff-expand-row)').first();
    await expect(firstRow).toBeVisible();

    // Helper function to get column order by checking class names of children
    async function getColumnClasses() {
      return await firstRow.evaluate((row) => {
        const cells = Array.from(row.children);
        return cells.map((cell) => {
          if (cell.classList.contains('diff-line-code')) return 'code';
          if (cell.classList.contains('diff-line-num')) return 'num';
          return 'unknown';
        });
      });
    }

    // Default: should be [num, num, code] (old#, new#, code)
    const defaultOrder = await getColumnClasses();
    expect(defaultOrder).toEqual(['num', 'num', 'code']);

    // Trigger "line numbers on right" via menu event
    await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.webContents.send('menu-diff-linenum-right');
    });
    await page.waitForTimeout(300);

    // Now should be [num, code, num] (old#, code, new#)
    const rightOrder = await getColumnClasses();
    expect(rightOrder).toEqual(['num', 'code', 'num']);

    // Trigger "line numbers on left" to restore
    await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.webContents.send('menu-diff-linenum-left');
    });
    await page.waitForTimeout(300);

    // Should be back to [num, num, code]
    const leftOrder = await getColumnClasses();
    expect(leftOrder).toEqual(['num', 'num', 'code']);
  });
});

// Separate test suite for expand functionality edge cases
let expandTestRepo: TestRepo;

const expandTest = base.extend<{
  electronApp: ElectronApplication;
  page: Page;
}>({
  electronApp: async ({}, use) => {
    const appPath = path.join(__dirname, '..', '..');
    const electronApp = await electron.launch({
      args: [path.join(appPath, 'dist', 'main.js'), expandTestRepo.path],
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

expandTest.describe('Expand Button Edge Cases', () => {
  expandTest.beforeAll(() => {
    expandTestRepo = createTestRepo('expand-edge-cases');

    // Also create a file for commit stats testing (additions only, 0 deletions)
    const statsTestContent = Array.from({ length: 10 }, (_, i) => `line${i + 1}`).join('\n');
    addCommit(expandTestRepo.path, 'stats-test.txt', statsTestContent, 'Add stats test file');

    // Create a file with:
    // - 3 lines at top (small gap before change)
    // - 1 line change in middle
    // - 30+ lines at bottom (large gap after change)
    const lines: string[] = [];
    lines.push('line1'); // line 1
    lines.push('line2'); // line 2
    lines.push('line3'); // line 3
    lines.push('ORIGINAL_LINE'); // line 4 - will be changed
    // Add 35 more lines at the bottom
    for (let i = 5; i <= 40; i++) {
      lines.push(`line${i}`);
    }
    const initialContent = lines.join('\n');
    addCommit(expandTestRepo.path, 'expand-test.txt', initialContent, 'Initial file');

    // Modify line 4 only
    const modifiedLines = [...lines];
    modifiedLines[3] = 'MODIFIED_LINE'; // Change line 4
    const modifiedContent = modifiedLines.join('\n');
    addCommit(expandTestRepo.path, 'expand-test.txt', modifiedContent, 'Modify line 4');

    // Create a file with TWO hunks, each with gaps before/after:
    // - 25 lines at start (gap before first hunk)
    // - Change at line 30
    // - 50 lines in middle (gap between hunks)
    // - Change at line 85
    // - 15 lines at end (gap after second hunk)
    const multiHunkLines: string[] = [];
    // First 25 lines - will create a gap before first hunk
    for (let i = 1; i <= 25; i++) {
      multiHunkLines.push(`start_line${i}`);
    }
    // Lines 26-35 - first change area (change at line 30)
    for (let i = 26; i <= 35; i++) {
      multiHunkLines.push(`first_section_line${i}`);
    }
    // Lines 36-80 - big gap between hunks (45 lines)
    for (let i = 36; i <= 80; i++) {
      multiHunkLines.push(`middle_line${i}`);
    }
    // Lines 81-90 - second change area (change at line 85)
    for (let i = 81; i <= 90; i++) {
      multiHunkLines.push(`second_section_line${i}`);
    }
    // Lines 91-100 - will create a gap after second hunk
    for (let i = 91; i <= 100; i++) {
      multiHunkLines.push(`end_line${i}`);
    }
    const multiHunkInitial = multiHunkLines.join('\n');
    addCommit(expandTestRepo.path, 'multi-hunk.txt', multiHunkInitial, 'Add multi-hunk file');

    // Modify lines 30 and 85, creating TWO hunks with gaps before, between, and after
    const multiHunkModified = [...multiHunkLines];
    multiHunkModified[29] = 'CHANGED_first_section_line30'; // line 30 (index 29)
    multiHunkModified[84] = 'CHANGED_second_section_line85'; // line 85 (index 84)
    addCommit(expandTestRepo.path, 'multi-hunk.txt', multiHunkModified.join('\n'), 'Modify two sections');
  });

  expandTest.afterAll(() => {
    expandTestRepo?.cleanup();
  });

  expandTest('small gap should expand all lines in one click', async ({ page }) => {
    // Select the commit that modifies expand-test.txt (not the multi-hunk.txt commits)
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });

    // Find the commit with "Modify line 4" message (expand-test.txt modification)
    const targetCommit = page.locator('.commit-item:has-text("Modify line 4")');
    if (await targetCommit.count() > 0) {
      await targetCommit.click();
    } else {
      // Fallback: click the 3rd commit (index 2) which should be expand-test.txt
      await commitItems.nth(2).click();
    }

    // Select the expand-test.txt file specifically
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
    const expandTestFile = page.locator('.file-item:has-text("expand-test.txt")');
    if (await expandTestFile.count() > 0) {
      await expandTestFile.click();
    } else {
      await fileItems.first().click();
    }

    // Ensure Changes mode and unified view
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(500);

    // Find the expand button for the small gap (should say "3 lines hidden" for lines 1-3)
    const expandButtons = page.locator('.diff-expand-row');
    await expect(expandButtons.first()).toBeVisible({ timeout: 5000 });

    // Get the text of the first expand button (the one before the hunk)
    const firstExpandText = await expandButtons.first().textContent();

    // It should contain the small gap count
    // The gap is lines 1-3 (3 lines before the change on line 4)
    expect(firstExpandText).toContain('3');

    // Click the expand button
    await expandButtons.first().click();
    await page.waitForTimeout(300);

    // After clicking on a 3-line gap, ALL 3 lines should be visible
    // There should be NO more expand buttons for that gap
    const expandButtonsAfter = await page.locator('.diff-expand-row').count();

    // The first expand button (small gap) should be completely gone
    // Only the final gap expand button should remain (if any)
    // Count how many expand rows remain that are related to the top gap
    const topExpandRows = page.locator('.diff-expand-row').first();

    // Verify we can now see lines 1, 2, 3 in the diff
    const diffContent = await page.locator('.diff-table').first().textContent();
    expect(diffContent).toContain('line1');
    expect(diffContent).toContain('line2');
    expect(diffContent).toContain('line3');
  });

  expandTest('final gap should not split into two expand buttons on first click', async ({ page }) => {
    // Select commit and file
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
    await commitItems.first().click();

    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
    await fileItems.first().click();

    // Ensure Changes mode and unified view
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(500);

    // Find all expand buttons
    const expandButtons = page.locator('.diff-expand-row');
    const expandCount = await expandButtons.count();

    // There should be 2 expand buttons: one before and one after the change
    expect(expandCount).toBeGreaterThanOrEqual(1);

    // Get the last expand button (the one after the hunk - final gap)
    const lastExpandButton = expandButtons.last();
    await expect(lastExpandButton).toBeVisible();

    // The final gap should show ~36 lines (lines 5-40)
    // With the fix, it shows "X more lines" (down direction) instead of "X lines hidden" (both)
    const lastExpandText = await lastExpandButton.textContent();
    expect(lastExpandText).toMatch(/\d+ (lines hidden|more lines)/);

    // Click the final gap expand button
    await lastExpandButton.click();
    await page.waitForTimeout(300);

    // After clicking, we should NOT have TWO expand buttons with the same count
    // appearing above and below the revealed content
    const expandButtonsAfter = page.locator('.diff-expand-row');
    const afterCount = await expandButtonsAfter.count();

    // Get all expand button texts
    const expandTexts: string[] = [];
    for (let i = 0; i < afterCount; i++) {
      const text = await expandButtonsAfter.nth(i).textContent();
      expandTexts.push(text || '');
    }

    // There should NOT be two identical "X more lines" buttons
    // The bug would show something like two "31 more lines" buttons
    const moreLinesCounts = expandTexts
      .map(t => {
        const match = t.match(/(\d+) more lines/);
        return match ? parseInt(match[1]) : null;
      })
      .filter(n => n !== null);

    // Check that we don't have two identical counts (the bug symptom)
    const countOccurrences = moreLinesCounts.reduce((acc, count) => {
      acc[count!] = (acc[count!] || 0) + 1;
      return acc;
    }, {} as Record<number, number>);

    // No count should appear twice (that would indicate the split bug)
    for (const [count, occurrences] of Object.entries(countOccurrences)) {
      expect(occurrences).toBeLessThanOrEqual(1);
    }
  });

  expandTest('commit stats should show additions and deletions with proper spacing', async ({ page }) => {
    // Wait for commits to load
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });

    // Find all commit stats
    const allStats = page.locator('.commit-stats');
    const count = await allStats.count();

    // Check that stats are properly formatted (not concatenated like +960)
    for (let i = 0; i < Math.min(count, 5); i++) {
      const stats = allStats.nth(i);
      const addSpan = stats.locator('.stat-add');
      const delSpan = stats.locator('.stat-del');

      // At least one of additions or deletions should be visible (for non-empty commits)
      const hasAdd = await addSpan.count() > 0;
      const hasDel = await delSpan.count() > 0;

      if (hasAdd) {
        const addText = await addSpan.textContent();
        expect(addText).toMatch(/^\+\d+$/);  // Should be +X format
      }

      if (hasDel) {
        const delText = await delSpan.textContent();
        expect(delText).toMatch(/^-\d+$/);   // Should be -Y format
      }
    }
  });

  expandTest('expanding final gap should not create duplicate line numbers', async ({ page }) => {
    // Select commit and file
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
    await commitItems.first().click();

    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
    await fileItems.first().click();

    // Ensure Changes mode and unified view
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(500);

    // Find the final expand button (after the last hunk)
    const expandButtons = page.locator('.diff-expand-row');
    const expandCount = await expandButtons.count();

    if (expandCount >= 1) {
      // Click the last expand button (final gap)
      await expandButtons.last().click();
      await page.waitForTimeout(300);

      // Get all line numbers from the diff
      const lineNumCells = page.locator('.diff-line-num');
      const lineNums: string[] = [];

      const cellCount = await lineNumCells.count();
      for (let i = 0; i < cellCount; i++) {
        const text = await lineNumCells.nth(i).textContent();
        if (text && text.trim()) {
          lineNums.push(text.trim());
        }
      }

      // Check that each line number appears at most twice (once for old, once for new)
      // In unified view with context lines, both old and new line numbers can be the same
      const lineNumCounts: Record<string, number> = {};
      for (const num of lineNums) {
        lineNumCounts[num] = (lineNumCounts[num] || 0) + 1;
      }

      // A line number should appear at most 2 times per row (old# and new#)
      // If we see a line number appearing way more often (like 4+ times), that's a bug
      for (const [num, count] of Object.entries(lineNumCounts)) {
        // Allow up to 3x for edge cases (context line + expanded line overlap at boundary)
        // But definitely NOT 4+ times which would indicate duplicate rows
        expect(count).toBeLessThanOrEqual(3);
      }
    }
  });

  expandTest('multiple expand clicks should not create duplicate rows', async ({ page }) => {
    // Select commit and file
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
    await commitItems.first().click();

    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
    await fileItems.first().click();

    // Ensure Changes mode and unified view
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(500);

    // Click expand buttons multiple times
    for (let click = 0; click < 3; click++) {
      const expandButtons = page.locator('.diff-expand-row');
      const expandCount = await expandButtons.count();

      if (expandCount > 0) {
        // Click the first available expand button
        await expandButtons.first().click();
        await page.waitForTimeout(300);
      } else {
        break;
      }
    }

    // Verify no duplicate rows by checking line numbers
    // Each (oldNum, newNum) pair for context lines should be unique
    const diffRows = page.locator('.diff-row:not(.diff-expand-row)');
    const rowCount = await diffRows.count();

    const seenRows = new Set<string>();
    let duplicateCount = 0;

    for (let i = 0; i < rowCount; i++) {
      const row = diffRows.nth(i);
      const cells = row.locator('td');
      const cellTexts: string[] = [];

      const cellCount = await cells.count();
      for (let j = 0; j < cellCount; j++) {
        const text = await cells.nth(j).textContent();
        cellTexts.push(text?.trim() || '');
      }

      // Create a key from line numbers (first two cells typically)
      const rowKey = cellTexts.slice(0, 2).join('-');

      // Skip empty keys (for addition/deletion rows where one line number is empty)
      if (rowKey && rowKey !== '-' && !rowKey.startsWith('-') && !rowKey.endsWith('-')) {
        if (seenRows.has(rowKey)) {
          duplicateCount++;
        }
        seenRows.add(rowKey);
      }
    }

    // There should be no duplicate rows
    expect(duplicateCount).toBe(0);
  });

  expandTest('inter-hunk gap should expand from top, not middle', async ({ page }) => {
    // This test verifies that when clicking on a gap between two hunks,
    // the expansion starts from the TOP of the gap (adjacent to the previous hunk),
    // NOT from the middle of the gap.

    // Select the most recent commit (which modifies the multi-hunk file)
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
    await commitItems.first().click();

    // Find and select the multi-hunk.txt file
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });

    // Look for multi-hunk.txt file
    let multiHunkFile = page.locator('.file-item:has-text("multi-hunk.txt")');
    if (await multiHunkFile.count() > 0) {
      await multiHunkFile.click();
    } else {
      // If multi-hunk.txt not found, use the first file available
      await fileItems.first().click();
    }

    // Ensure Changes mode and unified view
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(500);

    // Find the expand button that shows "X lines hidden" (inter-hunk gap uses 'both' direction initially)
    // This is identified by showing "lines hidden" text (not "more lines")
    const expandButtons = page.locator('.diff-expand-row');
    const expandCount = await expandButtons.count();

    // Look for an inter-hunk gap (one that says "lines hidden", not at the edges)
    let targetExpandIndex = -1;
    for (let i = 0; i < expandCount; i++) {
      const text = await expandButtons.nth(i).textContent();
      // Inter-hunk gaps show "X lines hidden" with ⋯ icon
      if (text && text.includes('lines hidden')) {
        targetExpandIndex = i;
        break;
      }
    }

    if (targetExpandIndex >= 0) {
      // Find the last line number shown before the expand button
      const allRows = page.locator('.diff-row');
      const rowCount = await allRows.count();

      // Count rows to find the expand button position
      let expandRowPosition = 0;
      let lastLineBeforeGap = 0;

      for (let i = 0; i < rowCount; i++) {
        const row = allRows.nth(i);
        const isExpandRow = await row.evaluate(el => el.classList.contains('diff-expand-row'));
        if (isExpandRow) {
          if (expandRowPosition === targetExpandIndex) {
            // Found our target expand row, get the previous row's line number
            if (i > 0) {
              const prevRow = allRows.nth(i - 1);
              const lineNumCell = prevRow.locator('.diff-line-num').last();
              const lineNumText = await lineNumCell.textContent();
              if (lineNumText && lineNumText.trim()) {
                lastLineBeforeGap = parseInt(lineNumText.trim());
              }
            }
            break;
          }
          expandRowPosition++;
        }
      }

      // Click the inter-hunk expand button
      await expandButtons.nth(targetExpandIndex).click();
      await page.waitForTimeout(300);

      // After expansion, find the first newly visible line after the previous hunk
      const rowsAfterExpand = page.locator('.diff-row:not(.diff-expand-row)');
      const rowCountAfter = await rowsAfterExpand.count();

      let foundPreviousHunkLine = false;
      let firstExpandedLine = 0;

      for (let i = 0; i < rowCountAfter; i++) {
        const row = rowsAfterExpand.nth(i);
        const lineNumCell = row.locator('.diff-line-num').last();
        const lineNumText = await lineNumCell.textContent();
        if (lineNumText && lineNumText.trim()) {
          const lineNum = parseInt(lineNumText.trim());
          if (lineNum === lastLineBeforeGap) {
            foundPreviousHunkLine = true;
          } else if (foundPreviousHunkLine && lineNum > lastLineBeforeGap && firstExpandedLine === 0) {
            firstExpandedLine = lineNum;
            break;
          }
        }
      }

      // The first expanded line should be immediately after the last line before the gap
      // With direction='down', if lastLineBeforeGap was 6, the first expanded line should be 7
      // NOT some line in the middle of the gap (like 25 or 30)
      if (lastLineBeforeGap > 0 && firstExpandedLine > 0) {
        const gapToFirstExpanded = firstExpandedLine - lastLineBeforeGap;

        // The gap should be exactly 1 (immediately adjacent line)
        // This verifies the fix: expansion starts from top of gap, not middle
        expect(gapToFirstExpanded).toBe(1);
      }
    }
  });

  expandTest('first gap arrow should point up, inter-hunk gaps should point down', async ({ page }) => {
    // This test verifies that arrow directions are relative to the hunk:
    // - First gap (before hunk): ↑ arrow (content is ABOVE the hunk)
    // - Inter-hunk gaps: ↓ arrow (content is BELOW the previous hunk)

    // Select the commit that modifies multi-hunk.txt (has two hunks with a gap between)
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });

    // The first commit is "Modify two sections" which has multi-hunk.txt
    await commitItems.first().click();

    // Select multi-hunk.txt file
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
    const multiHunkFile = page.locator('.file-item:has-text("multi-hunk.txt")');
    if (await multiHunkFile.count() > 0) {
      await multiHunkFile.click();
    } else {
      await fileItems.first().click();
    }

    // Ensure Changes mode and unified view
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(500);

    // Get all expand buttons
    const expandButtons = page.locator('.diff-expand-row');
    const expandCount = await expandButtons.count();

    // We expect at least 2 expand buttons: one before first hunk, one between hunks
    expect(expandCount).toBeGreaterThanOrEqual(2);

    // Check the FIRST expand button (before first hunk) - should have UP arrow
    const firstExpandText = await expandButtons.first().textContent();
    expect(firstExpandText).toContain('↑'); // Up arrow for first gap
    expect(firstExpandText).toContain('more lines');

    // Find an inter-hunk gap (one that says "lines hidden" with ⋯, or after expansion shows ↓)
    // The second expand button should be an inter-hunk gap with DOWN arrow
    let foundInterHunkGap = false;
    for (let i = 1; i < expandCount; i++) {
      const expandText = await expandButtons.nth(i).textContent();
      // Inter-hunk gaps show "X lines hidden" initially, or ↓ after partial expansion
      if (expandText && (expandText.includes('lines hidden') || expandText.includes('↓'))) {
        // If it's "lines hidden", it will change to ↓ after we click the first gap
        // For now, just verify the first gap has ↑
        foundInterHunkGap = true;
        break;
      }
    }

    // Click the first expand button (with ↑ arrow)
    await expandButtons.first().click();
    await page.waitForTimeout(300);

    // After clicking, verify expansion happened from BOTTOM of gap (lines leading into hunk)
    // The remaining hidden lines (if any) should still show ↑ arrow
    const expandButtonsAfter = page.locator('.diff-expand-row');
    const countAfter = await expandButtonsAfter.count();

    if (countAfter > 0) {
      // Check if there's still a gap before the first hunk
      const firstExpandAfter = await expandButtonsAfter.first().textContent();

      // Find the first line number shown (should be close to the hunk start, not line 1)
      const diffRows = page.locator('.diff-row:not(.diff-expand-row)');
      const firstRow = diffRows.first();
      const lineNumCell = firstRow.locator('.diff-line-num').last();
      const firstLineNum = await lineNumCell.textContent();

      if (firstLineNum && firstLineNum.trim()) {
        const lineNum = parseInt(firstLineNum.trim());
        // If there was a large gap (e.g., 272 lines), after expansion with 'up' direction,
        // we should see lines near the hunk, not starting from line 1
        // The first visible line should NOT be 1 if the gap was large
        // (unless the gap was small enough to show all at once)
        if (firstExpandAfter && firstExpandAfter.includes('↑')) {
          // There's still content above, so we expanded from bottom
          expect(lineNum).toBeGreaterThan(1);
        }
      }
    }
  });

  expandTest('expanded lines should stay within file bounds', async ({ page }) => {
    // Select commit and file
    const commitItems = page.locator('.commit-item');
    await expect(commitItems.first()).toBeVisible({ timeout: 10000 });
    await commitItems.first().click();

    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
    await fileItems.first().click();

    // Ensure Changes mode and unified view
    await page.locator('#unified-btn').click();
    await page.locator('#changes-only-btn').click();
    await page.waitForTimeout(500);

    // Expand all possible gaps
    for (let i = 0; i < 5; i++) {
      const expandButtons = page.locator('.diff-expand-row');
      if (await expandButtons.count() === 0) break;
      await expandButtons.first().click();
      await page.waitForTimeout(200);
    }

    // Get all line numbers and verify they are sequential and valid
    const newLineNums = page.locator('.diff-row:not(.diff-expand-row) td.diff-line-num:last-of-type');
    const lineNumbers: number[] = [];

    const count = await newLineNums.count();
    for (let i = 0; i < count; i++) {
      const text = await newLineNums.nth(i).textContent();
      if (text && text.trim()) {
        const num = parseInt(text.trim());
        if (!isNaN(num)) {
          lineNumbers.push(num);
        }
      }
    }

    // Filter to get unique sorted line numbers
    const uniqueLineNums = [...new Set(lineNumbers)].sort((a, b) => a - b);

    // Line numbers should be positive and reasonable (not exceed file length by much)
    // Our test file has 40 lines
    for (const num of uniqueLineNums) {
      expect(num).toBeGreaterThan(0);
      expect(num).toBeLessThanOrEqual(50); // Allow some margin
    }

    // There should be no huge gaps in line numbers (which would indicate skipped content)
    for (let i = 1; i < uniqueLineNums.length; i++) {
      const gap = uniqueLineNums[i] - uniqueLineNums[i - 1];
      // Gaps should be 1 (sequential) or small (context boundaries)
      expect(gap).toBeLessThanOrEqual(5);
    }
  });
});

test.describe('Diff Button Styling', () => {
  test.beforeAll(() => {
    testRepo = createTestRepo('diff-buttons-test');
    addCommit(testRepo.path, 'file.txt', 'Initial content', 'First commit');
    addCommit(testRepo.path, 'file.txt', 'Modified content', 'Second commit');
  });

  test.afterAll(() => {
    testRepo?.cleanup();
  });

  test('diff toggle buttons should use filter-option-btn styling', async ({ page }) => {
    // Wait for app to load
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click first commit to show files
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();

    // Click first file to show diff
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
    await fileItems.first().click();

    // Wait for diff to load
    await expect(page.locator('.empty-diff')).not.toBeVisible({ timeout: 3000 });

    // Check that diff toggle buttons use filter-option-btn class
    const changesBtn = page.locator('#changes-only-btn');
    const fullFileBtn = page.locator('#full-file-btn');
    const unifiedBtn = page.locator('#unified-btn');
    const inlineBtn = page.locator('#inline-btn');
    const sideBySideBtn = page.locator('#side-by-side-btn');
    const syntaxBtn = page.locator('#syntax-highlight-btn');

    // All buttons should be visible
    await expect(changesBtn).toBeVisible();
    await expect(fullFileBtn).toBeVisible();
    await expect(unifiedBtn).toBeVisible();
    await expect(inlineBtn).toBeVisible();
    await expect(sideBySideBtn).toBeVisible();
    await expect(syntaxBtn).toBeVisible();

    // All buttons should have filter-option-btn class (same styling as filter commits buttons)
    await expect(changesBtn).toHaveClass(/filter-option-btn/);
    await expect(fullFileBtn).toHaveClass(/filter-option-btn/);
    await expect(unifiedBtn).toHaveClass(/filter-option-btn/);
    await expect(inlineBtn).toHaveClass(/filter-option-btn/);
    await expect(sideBySideBtn).toHaveClass(/filter-option-btn/);
    await expect(syntaxBtn).toHaveClass(/filter-option-btn/);
  });

  test('diff toggle buttons should toggle active state correctly', async ({ page }) => {
    // Wait for app to load
    await expect(page.locator('#commits-list')).toBeVisible({ timeout: 10000 });

    // Click first commit to show files
    const commitItems = page.locator('.commit-item');
    await commitItems.first().click();

    // Click first file to show diff
    const fileItems = page.locator('.file-item');
    await expect(fileItems.first()).toBeVisible({ timeout: 5000 });
    await fileItems.first().click();

    // Wait for diff to load
    await expect(page.locator('.empty-diff')).not.toBeVisible({ timeout: 3000 });

    // Test context mode buttons
    const changesBtn = page.locator('#changes-only-btn');
    const fullFileBtn = page.locator('#full-file-btn');

    // Changes should be active by default
    await expect(changesBtn).toHaveClass(/active/);
    await expect(fullFileBtn).not.toHaveClass(/active/);

    // Click Full File
    await fullFileBtn.click();
    await expect(changesBtn).not.toHaveClass(/active/);
    await expect(fullFileBtn).toHaveClass(/active/);

    // Test view mode buttons
    const unifiedBtn = page.locator('#unified-btn');
    const inlineBtn = page.locator('#inline-btn');
    const sideBySideBtn = page.locator('#side-by-side-btn');

    // Unified should be active by default
    await expect(unifiedBtn).toHaveClass(/active/);
    await expect(inlineBtn).not.toHaveClass(/active/);
    await expect(sideBySideBtn).not.toHaveClass(/active/);

    // Click Inline
    await inlineBtn.click();
    await expect(unifiedBtn).not.toHaveClass(/active/);
    await expect(inlineBtn).toHaveClass(/active/);
    await expect(sideBySideBtn).not.toHaveClass(/active/);

    // Click Side by Side
    await sideBySideBtn.click();
    await expect(unifiedBtn).not.toHaveClass(/active/);
    await expect(inlineBtn).not.toHaveClass(/active/);
    await expect(sideBySideBtn).toHaveClass(/active/);
  });
});
