/**
 * Integration tests for reorderCommits operation
 */

import {
  createTestRepo,
  cleanupTempDir,
  assertRepoState,
  getFileHistoryContents,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';

describe('reorderCommits', () => {
  let repoPath: string;
  let gitService: GitService;
  let hashes: string[];

  afterEach(() => {
    cleanupTempDir(repoPath);
  });

  describe('Basic Reorder', () => {
    beforeEach(async () => {
      // Create a fixture with independent changes to different files
      // This makes reordering possible without conflicts
      const fixture = await createTestRepo([
        { message: 'commit 1: create file', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2: add file2', files: [{ path: 'file2.txt', content: 'content2\n' }] },
        { message: 'commit 3: add file3', files: [{ path: 'file3.txt', content: 'content3\n' }] },
        { message: 'commit 4: add file4', files: [{ path: 'file4.txt', content: 'content4\n' }] },
        { message: 'commit 5: add file5', files: [{ path: 'file5.txt', content: 'content5\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [commit5, commit4, commit3, commit2, commit1]
    });

    test('RO-001: Swap adjacent commits', async () => {
      // Swap commits 3 and 4: [5, 4, 3, 2, 1] -> [5, 3, 4, 2, 1]
      const newOrder = [hashes[0], hashes[2], hashes[1], hashes[3], hashes[4]];
      await gitService.reorderCommits(newOrder);

      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 5: add file5',
          'commit 3: add file3',
          'commit 4: add file4',
          'commit 2: add file2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'base\n',
          'file2.txt': 'content2\n',
          'file3.txt': 'content3\n',
          'file4.txt': 'content4\n',
          'file5.txt': 'content5\n',
        },
      });

      // Verify file3 appears before file4 in history
      const history3 = await getFileHistoryContents(gitService, 'file3.txt');
      const history4 = await getFileHistoryContents(gitService, 'file4.txt');

      // file3 should appear at index 1 (after HEAD)
      expect(history3[0].content).toBe('content3\n'); // HEAD still has it
      expect(history3[1].content).toBe('content3\n'); // commit 3 now at index 1

      // file4 should appear at index 2 now
      expect(history4[2].content).toBe('content4\n'); // commit 4 now at index 2
      expect(history4[3].content).toBe(null); // before commit 4
    });

    test('RO-002: Move HEAD commit to earlier position', async () => {
      // Move commit 5 between 2 and 1: [5, 4, 3, 2, 1] -> [4, 3, 2, 5, 1]
      const newOrder = [hashes[1], hashes[2], hashes[3], hashes[0], hashes[4]];
      await gitService.reorderCommits(newOrder);

      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 4: add file4',
          'commit 3: add file3',
          'commit 2: add file2',
          'commit 5: add file5',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'base\n',
          'file2.txt': 'content2\n',
          'file3.txt': 'content3\n',
          'file4.txt': 'content4\n',
          'file5.txt': 'content5\n',
        },
      });

      // Verify file5 appears earlier in history (at index 3)
      const history5 = await getFileHistoryContents(gitService, 'file5.txt');
      expect(history5[3].content).toBe('content5\n'); // commit 5 at index 3
      expect(history5[4].content).toBe(null); // before commit 5
    });

    test('RO-003: Move early commit to HEAD', async () => {
      // Move commit 2 to HEAD: [5, 4, 3, 2, 1] -> [2, 5, 4, 3, 1]
      const newOrder = [hashes[3], hashes[0], hashes[1], hashes[2], hashes[4]];
      await gitService.reorderCommits(newOrder);

      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 2: add file2',
          'commit 5: add file5',
          'commit 4: add file4',
          'commit 3: add file3',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'base\n',
          'file2.txt': 'content2\n',
          'file3.txt': 'content3\n',
          'file4.txt': 'content4\n',
          'file5.txt': 'content5\n',
        },
      });
    });
  });

  describe('Edge Cases', () => {
    test('RO-020: Reorder with same order is no-op', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'a.txt', content: 'a\n' }] },
        { message: 'commit 2', files: [{ path: 'b.txt', content: 'b\n' }] },
        { message: 'commit 3', files: [{ path: 'c.txt', content: 'c\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Keep same order
      await gitService.reorderCommits([hashes[0], hashes[1], hashes[2]]);

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'a.txt': 'a\n',
          'b.txt': 'b\n',
          'c.txt': 'c\n',
        },
      });
    });

    test('RO-021: Reorder only 2 commits', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'a.txt', content: 'a\n' }] },
        { message: 'commit 2', files: [{ path: 'b.txt', content: 'b\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Swap the two commits
      await gitService.reorderCommits([hashes[1], hashes[0]]);

      await assertRepoState(gitService, repoPath, {
        commitCount: 2,
        commitMessages: [
          'commit 1',
          'commit 2',
        ],
        files: {
          'a.txt': 'a\n',
          'b.txt': 'b\n',
        },
      });

      // Verify file history order changed
      const historyA = await getFileHistoryContents(gitService, 'a.txt');
      const historyB = await getFileHistoryContents(gitService, 'b.txt');

      // a.txt should now be created at HEAD (index 0)
      expect(historyA[0].content).toBe('a\n');
      expect(historyA[1].content).toBe(null); // doesn't exist before commit 1

      // b.txt should now be created at index 1
      expect(historyB[0].content).toBe('b\n'); // exists at HEAD
      expect(historyB[1].content).toBe('b\n'); // created here
    });
  });
});
