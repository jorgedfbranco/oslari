/**
 * Integration tests for edit commit mode operations:
 * - startEditCommit: Starts interactive rebase and stops at target commit
 * - finishEditCommit: Amends the commit with changes and continues rebase
 * - cancelEditCommit: Aborts rebase and restores original state
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  createFixtureA,
  createFixtureC,
  createTestRepo,
  cleanupTempDir,
  assertRepoState,
  getFileHistoryContents,
  getFileContent,
  checkInProgressOperations,
  getCommitMessages,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';

describe('editCommit', () => {
  let repoPath: string;
  let gitService: GitService;
  let hashes: string[];

  afterEach(() => {
    // Clean up any in-progress rebase before removing temp dir
    if (repoPath && gitService) {
      try {
        if (gitService.isRebaseInProgress()) {
          // Force abort synchronously if possible
          const { execSync } = require('child_process');
          execSync('git rebase --abort', { cwd: repoPath, stdio: 'ignore' });
        }
      } catch {
        // Ignore cleanup errors
      }
    }
    cleanupTempDir(repoPath);
  });

  describe('startEditCommit', () => {
    beforeEach(async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [commit5, commit4, commit3, commit2, commit1] (newest first)
    });

    describe('Position Variants', () => {
      test('EC-001: Start edit on HEAD commit', async () => {
        const headHash = hashes[0];

        const result = await gitService.startEditCommit(headHash);

        // Should return original HEAD and branch
        expect(result.originalHead).toBe(headHash);
        expect(result.originalBranch).toBeTruthy();

        // Should be in rebase state
        expect(gitService.isRebaseInProgress()).toBe(true);

        // Working directory should be at the commit being edited
        const content = getFileContent(repoPath, 'file.txt');
        expect(content).toBe('line1\nline2\nline3\nline4\nline5\n');
      });

      test('EC-002: Start edit on middle commit', async () => {
        const middleHash = hashes[2]; // commit 3

        const result = await gitService.startEditCommit(middleHash);

        // Should return original HEAD
        expect(result.originalHead).toBe(hashes[0]);
        expect(result.originalBranch).toBeTruthy();

        // Should be in rebase state
        expect(gitService.isRebaseInProgress()).toBe(true);

        // Working directory should be at commit 3's state (line1, line2, line3)
        const content = getFileContent(repoPath, 'file.txt');
        expect(content).toBe('line1\nline2\nline3\n');
      });

      test('EC-003: Start edit on base (first) commit', async () => {
        const baseHash = hashes[4]; // commit 1 (oldest)

        const result = await gitService.startEditCommit(baseHash);

        // Should return original HEAD
        expect(result.originalHead).toBe(hashes[0]);
        expect(result.originalBranch).toBeTruthy();

        // Should be in rebase state
        expect(gitService.isRebaseInProgress()).toBe(true);

        // Working directory should be at commit 1's state (only line1)
        const content = getFileContent(repoPath, 'file.txt');
        expect(content).toBe('line1\n');
      });
    });

    describe('Error Cases', () => {
      test('EC-010: Error when rebase already in progress', async () => {
        // Start first edit
        await gitService.startEditCommit(hashes[2]);
        expect(gitService.isRebaseInProgress()).toBe(true);

        // Try to start another edit
        await expect(gitService.startEditCommit(hashes[3]))
          .rejects.toThrow('rebase is already in progress');
      });

      test('EC-011: Error when commit not found', async () => {
        const fakeHash = 'abcdef1234567890abcdef1234567890abcdef12';

        await expect(gitService.startEditCommit(fakeHash))
          .rejects.toThrow('Commit not found');
      });
    });
  });

  describe('finishEditCommit', () => {
    beforeEach(async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('EC-020: Finish edit with file modifications on middle commit', async () => {
      const middleHash = hashes[2]; // commit 3

      // Start edit mode
      await gitService.startEditCommit(middleHash);
      expect(gitService.isRebaseInProgress()).toBe(true);

      // Modify the file by adding a comment at the top (won't conflict with subsequent line additions)
      const filePath = path.join(repoPath, 'file.txt');
      fs.writeFileSync(filePath, '# header\nline1\nline2\nline3\n');

      // Finish edit
      await gitService.finishEditCommit();

      // Rebase should be complete
      expect(gitService.isRebaseInProgress()).toBe(false);

      // Assert final state - header should propagate through all subsequent commits
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': '# header\nline1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify the header propagated through history
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('# header\nline1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('# header\nline1\nline2\nline3\nline4\n');
      expect(history[2].content).toBe('# header\nline1\nline2\nline3\n'); // commit 3 now has header
      expect(history[3].content).toBe('line1\nline2\n'); // unchanged (before our edit)
      expect(history[4].content).toBe('line1\n'); // unchanged
    });

    test('EC-021: Finish edit with no changes (just continue rebase)', async () => {
      const middleHash = hashes[2]; // commit 3

      // Start edit mode
      await gitService.startEditCommit(middleHash);
      expect(gitService.isRebaseInProgress()).toBe(true);

      // Don't make any changes, just finish
      await gitService.finishEditCommit();

      // Rebase should be complete
      expect(gitService.isRebaseInProgress()).toBe(false);

      // Assert state is unchanged
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });
    });

    test('EC-022: Finish edit on HEAD commit with modifications', async () => {
      const headHash = hashes[0]; // commit 5 (HEAD)

      // Start edit mode on HEAD
      await gitService.startEditCommit(headHash);
      expect(gitService.isRebaseInProgress()).toBe(true);

      // Modify the file - adding a line at the end won't conflict since there are no subsequent commits
      const filePath = path.join(repoPath, 'file.txt');
      fs.writeFileSync(filePath, 'line1\nline2\nline3\nline4\nline5\nHEAD EXTRA\n');

      // Finish edit
      await gitService.finishEditCommit();

      // Rebase should be complete
      expect(gitService.isRebaseInProgress()).toBe(false);

      // Verify working directory has the modified content
      const content = getFileContent(repoPath, 'file.txt');
      expect(content).toBe('line1\nline2\nline3\nline4\nline5\nHEAD EXTRA\n');

      // Verify no in-progress operations
      const inProgress = checkInProgressOperations(repoPath);
      expect(inProgress.rebaseInProgress).toBe(false);
    });

    test('EC-023: Finish edit on base commit with modifications', async () => {
      const baseHash = hashes[4]; // commit 1 (oldest)

      // Start edit mode on base commit
      await gitService.startEditCommit(baseHash);
      expect(gitService.isRebaseInProgress()).toBe(true);

      // Modify the file at the base commit - add a header that won't conflict
      const filePath = path.join(repoPath, 'file.txt');
      fs.writeFileSync(filePath, '# base header\nline1\n');

      // Finish edit
      await gitService.finishEditCommit();

      // Rebase should be complete
      expect(gitService.isRebaseInProgress()).toBe(false);

      // Assert final state - header should appear in all commits after base
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        files: {
          'file.txt': '# base header\nline1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify the header propagated through entire history
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('# base header\nline1\nline2\nline3\nline4\nline5\n');
      expect(history[4].content).toBe('# base header\nline1\n'); // base commit now has header
    });

    test('EC-024: Error when no rebase in progress', async () => {
      // Don't start edit mode, just try to finish
      expect(gitService.isRebaseInProgress()).toBe(false);

      await expect(gitService.finishEditCommit())
        .rejects.toThrow('No rebase in progress');
    });
  });

  describe('cancelEditCommit', () => {
    beforeEach(async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('EC-030: Cancel edit and restore original state', async () => {
      const middleHash = hashes[2]; // commit 3

      // Start edit mode
      const result = await gitService.startEditCommit(middleHash);
      expect(gitService.isRebaseInProgress()).toBe(true);

      // Make some changes (that should be discarded)
      const filePath = path.join(repoPath, 'file.txt');
      fs.writeFileSync(filePath, 'MODIFIED CONTENT\n');

      // Cancel edit
      await gitService.cancelEditCommit(result.originalHead);

      // Rebase should be aborted
      expect(gitService.isRebaseInProgress()).toBe(false);

      // Assert original state is restored
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });
    });

    test('EC-031: Cancel when no rebase in progress (should be safe)', async () => {
      const originalHead = hashes[0];

      // No edit mode started
      expect(gitService.isRebaseInProgress()).toBe(false);

      // Cancel should not throw
      await gitService.cancelEditCommit(originalHead);

      // State should be unchanged
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });
    });

    test('EC-032: Cancel restores HEAD when it changed during failed operations', async () => {
      const middleHash = hashes[2];

      // Start edit mode
      const result = await gitService.startEditCommit(middleHash);
      const originalHead = result.originalHead;

      // Verify we're in a different state (at the edited commit)
      expect(gitService.isRebaseInProgress()).toBe(true);

      // Cancel and verify original HEAD is restored
      await gitService.cancelEditCommit(originalHead);

      expect(gitService.isRebaseInProgress()).toBe(false);

      // Should be back to original state
      const messages = await getCommitMessages(gitService);
      expect(messages[0]).toBe('commit 5: add line5');
    });
  });

  describe('Full Workflow', () => {
    beforeEach(async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('EC-040: Complete edit workflow - modify, finish, verify changes persisted', async () => {
      // 1. Start edit on middle commit
      const result = await gitService.startEditCommit(hashes[2]); // commit 3
      expect(result.originalHead).toBe(hashes[0]);

      // 2. Verify we're at the right state
      let content = getFileContent(repoPath, 'file.txt');
      expect(content).toBe('line1\nline2\nline3\n');

      // 3. Add a header to the file (won't conflict with subsequent line additions)
      const filePath = path.join(repoPath, 'file.txt');
      fs.writeFileSync(filePath, '# modified header\nline1\nline2\nline3\n');

      // 4. Finish edit
      await gitService.finishEditCommit();

      // 5. Verify final state - header should be in all subsequent commits
      content = getFileContent(repoPath, 'file.txt');
      expect(content).toBe('# modified header\nline1\nline2\nline3\nline4\nline5\n');

      // 6. Verify commit count unchanged
      const messages = await getCommitMessages(gitService);
      expect(messages.length).toBe(5);
    });

    test('EC-041: Complete workflow - start, cancel, verify original state', async () => {
      // 1. Start edit
      const result = await gitService.startEditCommit(hashes[2]);

      // 2. Modify file
      const filePath = path.join(repoPath, 'file.txt');
      fs.writeFileSync(filePath, 'COMPLETELY DIFFERENT\n');

      // 3. Cancel
      await gitService.cancelEditCommit(result.originalHead);

      // 4. Verify original state restored
      const content = getFileContent(repoPath, 'file.txt');
      expect(content).toBe('line1\nline2\nline3\nline4\nline5\n');

      // 5. Verify we can start a new edit after canceling
      const result2 = await gitService.startEditCommit(hashes[3]);
      expect(result2.originalHead).toBeTruthy();
      expect(gitService.isRebaseInProgress()).toBe(true);

      // Clean up
      await gitService.cancelEditCommit(result2.originalHead);
    });

    test('EC-042: Edit commit and add new file', async () => {
      // Start edit on middle commit
      await gitService.startEditCommit(hashes[2]);

      // Add a new file (adding a new file won't conflict with subsequent commits)
      const newFilePath = path.join(repoPath, 'newfile.txt');
      fs.writeFileSync(newFilePath, 'new file content\n');

      // Finish edit
      await gitService.finishEditCommit();

      // Verify new file exists in working directory
      const newFileContent = getFileContent(repoPath, 'newfile.txt');
      expect(newFileContent).toBe('new file content\n');

      // Verify main file still has all content
      const mainFileContent = getFileContent(repoPath, 'file.txt');
      expect(mainFileContent).toBe('line1\nline2\nline3\nline4\nline5\n');

      // Verify new file history - should appear starting from commit 3
      const history = await getFileHistoryContents(gitService, 'newfile.txt');
      expect(history[0].content).toBe('new file content\n'); // HEAD
      expect(history[1].content).toBe('new file content\n'); // commit 4
      expect(history[2].content).toBe('new file content\n'); // commit 3 (where we added it)
      expect(history[3].content).toBeNull(); // commit 2 (before our edit)
      expect(history[4].content).toBeNull(); // commit 1
    });

    test('EC-043: Edit HEAD commit and modify content', async () => {
      // Start edit on HEAD (commit 5) - no subsequent commits means no rebase conflicts
      await gitService.startEditCommit(hashes[0]); // commit 5 (HEAD)

      // Modify file
      const filePath = path.join(repoPath, 'file.txt');
      fs.writeFileSync(filePath, 'line1\nline2\nline3\nline4\nMODIFIED LINE5\n');

      // Finish edit
      await gitService.finishEditCommit();

      // Verify the change persisted
      const content = getFileContent(repoPath, 'file.txt');
      expect(content).toBe('line1\nline2\nline3\nline4\nMODIFIED LINE5\n');

      // Verify commit count unchanged
      const messages = await getCommitMessages(gitService);
      expect(messages.length).toBe(5);
    });
  });

  describe('Multi-file commits', () => {
    beforeEach(async () => {
      const fixture = await createFixtureC();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [commit3, commit2, commit1]
    });

    test('EC-050: Edit HEAD commit with multiple files', async () => {
      // Start edit on commit 3 (HEAD - which modifies both a.txt and b.txt)
      // Since this is HEAD, there are no subsequent commits to rebase
      await gitService.startEditCommit(hashes[0]); // commit 3

      // Verify working directory has commit 3's state
      expect(getFileContent(repoPath, 'a.txt')).toBe('file a content\nmore a content\n');
      expect(getFileContent(repoPath, 'b.txt')).toBe('file b content\nmore b content\n');

      // Modify only a.txt
      fs.writeFileSync(path.join(repoPath, 'a.txt'), 'file a content\nmore a content\nEXTRA A\n');

      // Finish edit
      await gitService.finishEditCommit();

      // Verify final state
      const aContent = getFileContent(repoPath, 'a.txt');
      const bContent = getFileContent(repoPath, 'b.txt');
      expect(aContent).toBe('file a content\nmore a content\nEXTRA A\n');
      expect(bContent).toBe('file b content\nmore b content\n');

      // Verify commit count unchanged
      const messages = await getCommitMessages(gitService);
      expect(messages.length).toBe(3);
    });
  });

  describe('Change propagation through intermediate commits', () => {
    // These tests verify that changes added to an earlier commit
    // correctly propagate through all intermediate commits to HEAD

    beforeEach(async () => {
      // Create a custom fixture where a later commit adds a specific line
      // Commit 1: line1
      // Commit 2: line1, line2
      // Commit 3: line1, line2, SPECIAL (adds SPECIAL)
      // Commit 4: line1, line2, SPECIAL, line4
      const fixture = await createTestRepo([
        { message: 'commit 1: create file', files: [{ path: 'file.txt', content: 'line1\n' }] },
        { message: 'commit 2: add line2', files: [{ path: 'file.txt', content: 'line1\nline2\n' }] },
        { message: 'commit 3: add SPECIAL', files: [{ path: 'file.txt', content: 'line1\nline2\nSPECIAL\n' }] },
        { message: 'commit 4: add line4', files: [{ path: 'file.txt', content: 'line1\nline2\nSPECIAL\nline4\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [commit4, commit3, commit2, commit1]
    });

    test('EC-060: Adding a change that exists in later commit may cause conflict', async () => {
      // Edit commit 2 to add SPECIAL (which commit 3 also adds)
      // This tests the conflict scenario
      await gitService.startEditCommit(hashes[2]); // commit 2

      // Verify we're at commit 2
      expect(getFileContent(repoPath, 'file.txt')).toBe('line1\nline2\n');

      // Add SPECIAL to commit 2 (same content that commit 3 adds)
      fs.writeFileSync(path.join(repoPath, 'file.txt'), 'line1\nline2\nSPECIAL\n');

      // Finish edit - this may conflict when rebasing commit 3
      // because commit 3 tries to add SPECIAL which already exists
      try {
        await gitService.finishEditCommit();

        // If no conflict, verify the changes propagated correctly
        // and SPECIAL appears only once (not duplicated)
        const content = getFileContent(repoPath, 'file.txt');

        // The content should have SPECIAL only once
        const specialCount = (content?.match(/SPECIAL/g) || []).length;
        expect(specialCount).toBe(1);

        // Verify through history that intermediate commits have the change
        const history = await getFileHistoryContents(gitService, 'file.txt');

        // All commits from 2 onwards should have SPECIAL
        expect(history[0].content).toContain('SPECIAL'); // commit 4 (HEAD)
        expect(history[1].content).toContain('SPECIAL'); // commit 3
        expect(history[2].content).toContain('SPECIAL'); // commit 2 (edited)
        expect(history[3].content).not.toContain('SPECIAL'); // commit 1 (unchanged)

      } catch (error) {
        // If there's a conflict, that's expected behavior
        // The error message should indicate a merge conflict
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain('conflict');

        // Clean up - cancel the edit
        const originalHead = hashes[0];
        await gitService.cancelEditCommit(originalHead);
      }
    });

    test('EC-061: Changes in earlier commit propagate to all intermediate commits', async () => {
      // Edit commit 1 (base) to add a header - this should propagate to ALL commits
      await gitService.startEditCommit(hashes[3]); // commit 1

      // Verify we're at commit 1
      expect(getFileContent(repoPath, 'file.txt')).toBe('line1\n');

      // Add a header that won't conflict with any subsequent changes
      fs.writeFileSync(path.join(repoPath, 'file.txt'), '# HEADER\nline1\n');

      // Finish edit
      await gitService.finishEditCommit();

      // Verify the header propagated to ALL commits
      const history = await getFileHistoryContents(gitService, 'file.txt');

      // All 4 commits should have the header
      expect(history[0].content).toBe('# HEADER\nline1\nline2\nSPECIAL\nline4\n'); // commit 4
      expect(history[1].content).toBe('# HEADER\nline1\nline2\nSPECIAL\n'); // commit 3
      expect(history[2].content).toBe('# HEADER\nline1\nline2\n'); // commit 2
      expect(history[3].content).toBe('# HEADER\nline1\n'); // commit 1

      // Verify commit count unchanged
      const messages = await getCommitMessages(gitService);
      expect(messages.length).toBe(4);
    });

    test('EC-062: Non-conflicting change in middle commit propagates forward only', async () => {
      // Edit commit 2 to add a comment that doesn't conflict
      await gitService.startEditCommit(hashes[2]); // commit 2

      // Add a comment at the top
      fs.writeFileSync(path.join(repoPath, 'file.txt'), '# added in commit 2\nline1\nline2\n');

      // Finish edit
      await gitService.finishEditCommit();

      // Verify the comment propagated forward but not backward
      const history = await getFileHistoryContents(gitService, 'file.txt');

      // Commits 2, 3, 4 should have the comment; commit 1 should not
      expect(history[0].content).toContain('# added in commit 2'); // commit 4
      expect(history[1].content).toContain('# added in commit 2'); // commit 3
      expect(history[2].content).toContain('# added in commit 2'); // commit 2
      expect(history[3].content).not.toContain('# added in commit 2'); // commit 1

      // Verify SPECIAL is still present in commits 3 and 4
      expect(history[0].content).toContain('SPECIAL');
      expect(history[1].content).toContain('SPECIAL');
    });
  });
});
