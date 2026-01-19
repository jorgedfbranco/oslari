/**
 * Integration tests for deleteCommits operation
 */

import {
  createFixtureA,
  createFixtureB,
  createTestRepo,
  cleanupTempDir,
  assertRepoState,
  getFileHistoryContents,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';

describe('deleteCommits', () => {
  let repoPath: string;
  let gitService: GitService;
  let hashes: string[];

  afterEach(() => {
    cleanupTempDir(repoPath);
  });

  describe('Position Variants - Single Delete', () => {
    // Use independent files to avoid merge conflicts when deleting middle commits
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1: base', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2: add file2', files: [{ path: 'file2.txt', content: 'content2\n' }] },
        { message: 'commit 3: add file3', files: [{ path: 'file3.txt', content: 'content3\n' }] },
        { message: 'commit 4: add file4', files: [{ path: 'file4.txt', content: 'content4\n' }] },
        { message: 'commit 5: add file5', files: [{ path: 'file5.txt', content: 'content5\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [commit5, commit4, commit3, commit2, commit1]
    });

    test('DE-001: Delete HEAD commit', async () => {
      await gitService.deleteCommits([hashes[0]]); // Delete commit 5

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          'commit 4: add file4',
          'commit 3: add file3',
          'commit 2: add file2',
          'commit 1: base',
        ],
        files: {
          'base.txt': 'base\n',
          'file2.txt': 'content2\n',
          'file3.txt': 'content3\n',
          'file4.txt': 'content4\n',
        },
      });
    });

    test('DE-002: Delete middle commit', async () => {
      await gitService.deleteCommits([hashes[2]]); // Delete commit 3

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          'commit 5: add file5',
          'commit 4: add file4',
          'commit 2: add file2',
          'commit 1: base',
        ],
        files: {
          'base.txt': 'base\n',
          'file2.txt': 'content2\n',
          'file4.txt': 'content4\n',
          'file5.txt': 'content5\n',
        },
      });

      // Verify file3.txt no longer exists
      const history = await getFileHistoryContents(gitService, 'file3.txt');
      expect(history.every(h => h.content === null)).toBe(true);
    });

    test('DE-004: Delete second commit (near base)', async () => {
      await gitService.deleteCommits([hashes[3]]); // Delete commit 2

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          'commit 5: add file5',
          'commit 4: add file4',
          'commit 3: add file3',
          'commit 1: base',
        ],
        files: {
          'base.txt': 'base\n',
          'file3.txt': 'content3\n',
          'file4.txt': 'content4\n',
          'file5.txt': 'content5\n',
        },
      });

      // Verify file2.txt no longer exists
      const history = await getFileHistoryContents(gitService, 'file2.txt');
      expect(history.every(h => h.content === null)).toBe(true);
    });
  });

  describe('Position Variants - Multiple Delete', () => {
    // Use independent files to avoid merge conflicts
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1: base', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2: add file2', files: [{ path: 'file2.txt', content: 'content2\n' }] },
        { message: 'commit 3: add file3', files: [{ path: 'file3.txt', content: 'content3\n' }] },
        { message: 'commit 4: add file4', files: [{ path: 'file4.txt', content: 'content4\n' }] },
        { message: 'commit 5: add file5', files: [{ path: 'file5.txt', content: 'content5\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('DE-005: Delete 2 consecutive commits from HEAD', async () => {
      await gitService.deleteCommits([hashes[0], hashes[1]]); // Delete commits 5 and 4

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3: add file3',
          'commit 2: add file2',
          'commit 1: base',
        ],
        files: {
          'base.txt': 'base\n',
          'file2.txt': 'content2\n',
          'file3.txt': 'content3\n',
        },
      });
    });

    test('DE-006: Delete 2 consecutive commits in middle', async () => {
      await gitService.deleteCommits([hashes[2], hashes[3]]); // Delete commits 3 and 2

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 5: add file5',
          'commit 4: add file4',
          'commit 1: base',
        ],
        files: {
          'base.txt': 'base\n',
          'file4.txt': 'content4\n',
          'file5.txt': 'content5\n',
        },
      });
    });

    test('DE-007: Delete non-consecutive commits', async () => {
      await gitService.deleteCommits([hashes[1], hashes[3]]); // Delete commits 4 and 2

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 5: add file5',
          'commit 3: add file3',
          'commit 1: base',
        ],
        files: {
          'base.txt': 'base\n',
          'file3.txt': 'content3\n',
          'file5.txt': 'content5\n',
        },
      });
    });
  });

  describe('Content Impact with Deletions', () => {
    test('DE-011: Delete commit with deletion restores that content', async () => {
      const fixture = await createFixtureB();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Fixture B: commit 5 deletes lineB and adds lineE
      // After deleting commit 5, lineB should be back, lineE should be gone
      await gitService.deleteCommits([hashes[0]]);

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          'commit 4: add lineD',
          'commit 3: delete lineA, add lineC',
          'commit 2: add lineB',
          'commit 1: create with lineA',
        ],
        files: {
          'file.txt': 'lineB\nlineC\nlineD\n',
        },
      });

      // Verify lineB is back and lineE is gone
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toContain('lineB');
      expect(history[0].content).not.toContain('lineE');
    });
  });

  describe('Edge Cases', () => {
    test('DE-020: Delete multiple commits leaving only one', async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.deleteCommits([hashes[0], hashes[1], hashes[2], hashes[3]]);

      await assertRepoState(gitService, repoPath, {
        commitCount: 1,
        commitMessages: [
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\n',
        },
      });
    });

    test('DE-021: Empty commit deletion', async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [{ path: 'file.txt', content: 'content\n' }] },
        { message: 'empty commit', files: [] },
        { message: 'final', files: [{ path: 'file.txt', content: 'content\nmore\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Delete the empty commit
      await gitService.deleteCommits([hashes[1]]);

      await assertRepoState(gitService, repoPath, {
        commitCount: 2,
        commitMessages: [
          'final',
          'initial',
        ],
        files: {
          'file.txt': 'content\nmore\n',
        },
      });

      // Verify file history
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('content\nmore\n');
      expect(history[1].content).toBe('content\n');
    });

    test('DE-030: Throws error when no commits provided', async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;

      await expect(gitService.deleteCommits([])).rejects.toThrow();
    });
  });
});
