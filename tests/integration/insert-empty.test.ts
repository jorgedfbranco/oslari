/**
 * Integration tests for insertEmptyCommit operation
 */

import {
  createFixtureA,
  cleanupTempDir,
  assertRepoState,
  getFileHistoryContents,
  getCommitChanges,
  getCommitHashes,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';

describe('insertEmptyCommit', () => {
  let repoPath: string;
  let gitService: GitService;
  let hashes: string[];

  beforeEach(async () => {
    const fixture = await createFixtureA();
    repoPath = fixture.repoPath;
    gitService = fixture.gitService;
    hashes = fixture.hashes; // [commit5, commit4, commit3, commit2, commit1] (newest first)
  });

  afterEach(() => {
    cleanupTempDir(repoPath);
  });

  describe('Position Variants - Before', () => {
    test('IE-001: Insert before HEAD', async () => {
      const emptyMessage = 'Empty commit before HEAD';
      const headHash = hashes[0];

      await gitService.insertEmptyCommit(headHash, 'before', emptyMessage);

      // Assert complete final state
      await assertRepoState(gitService, repoPath, {
        commitCount: 6,
        commitMessages: [
          'commit 5: add line5',
          emptyMessage,
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history - empty commit should not change file state
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n'); // HEAD
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\n'); // empty (inherits from commit 4)
      expect(history[2].content).toBe('line1\nline2\nline3\nline4\n'); // commit 4
      expect(history[3].content).toBe('line1\nline2\nline3\n'); // commit 3
      expect(history[4].content).toBe('line1\nline2\n'); // commit 2
      expect(history[5].content).toBe('line1\n'); // commit 1

      // Verify empty commit has no file changes
      const newHashes = await getCommitHashes(gitService);
      const emptyCommitChanges = await getCommitChanges(gitService, newHashes[1]);
      expect(emptyCommitChanges.length).toBe(0);
    });

    test('IE-003: Insert before middle commit', async () => {
      const emptyMessage = 'Empty before middle';
      const middleHash = hashes[2]; // commit 3

      await gitService.insertEmptyCommit(middleHash, 'before', emptyMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 6,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          emptyMessage,
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\n');
      expect(history[2].content).toBe('line1\nline2\nline3\n');
      expect(history[3].content).toBe('line1\nline2\n'); // empty inherits from commit 2
      expect(history[4].content).toBe('line1\nline2\n');
      expect(history[5].content).toBe('line1\n');
    });

    test('IE-005: Insert before base commit', async () => {
      const emptyMessage = 'Empty at the very beginning';
      const baseHash = hashes[4]; // commit 1 (oldest)

      await gitService.insertEmptyCommit(baseHash, 'before', emptyMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 6,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
          emptyMessage,
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify the new root (empty) has no file
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[5].content).toBe(null); // empty commit at root has no file
    });
  });

  describe('Position Variants - After', () => {
    test('IE-002: Insert after HEAD', async () => {
      const emptyMessage = 'Empty commit after HEAD';
      const headHash = hashes[0];

      await gitService.insertEmptyCommit(headHash, 'after', emptyMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 6,
        commitMessages: [
          emptyMessage,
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

      // Verify empty commit is now HEAD and has same file state as previous HEAD
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n'); // new empty HEAD
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\nline5\n'); // old HEAD

      // Verify new HEAD has no file changes
      const newHashes = await getCommitHashes(gitService);
      const emptyCommitChanges = await getCommitChanges(gitService, newHashes[0]);
      expect(emptyCommitChanges.length).toBe(0);
    });

    test('IE-004: Insert after middle commit', async () => {
      const emptyMessage = 'Empty after middle';
      const middleHash = hashes[2]; // commit 3

      await gitService.insertEmptyCommit(middleHash, 'after', emptyMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 6,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          emptyMessage,
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\n');
      expect(history[2].content).toBe('line1\nline2\nline3\n'); // empty inherits from commit 3
      expect(history[3].content).toBe('line1\nline2\nline3\n');
      expect(history[4].content).toBe('line1\nline2\n');
      expect(history[5].content).toBe('line1\n');
    });

    test('IE-006: Insert after base commit', async () => {
      const emptyMessage = 'Empty after base';
      const baseHash = hashes[4]; // commit 1 (oldest)

      await gitService.insertEmptyCommit(baseHash, 'after', emptyMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 6,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          emptyMessage,
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[4].content).toBe('line1\n'); // empty inherits from commit 1
      expect(history[5].content).toBe('line1\n'); // commit 1
    });
  });
});
