/**
 * Integration tests for squashCommits operation
 */

import {
  createFixtureA,
  createFixtureB,
  cleanupTempDir,
  assertRepoState,
  getFileHistoryContents,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';

describe('squashCommits', () => {
  let repoPath: string;
  let gitService: GitService;
  let hashes: string[];

  afterEach(() => {
    cleanupTempDir(repoPath);
  });

  describe('Position Variants', () => {
    beforeEach(async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [commit5, commit4, commit3, commit2, commit1]
    });

    test('SQ-001: Squash 2 commits at HEAD', async () => {
      const squashMessage = 'Squashed commits 4 and 5';
      await gitService.squashCommits([hashes[0], hashes[1]], squashMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          squashMessage,
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history - squashed commit has both line4 and line5
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\nline3\n');
      expect(history[2].content).toBe('line1\nline2\n');
      expect(history[3].content).toBe('line1\n');
    });

    test('SQ-002: Squash 2 commits in middle', async () => {
      const squashMessage = 'Squashed commits 3 and 4';
      await gitService.squashCommits([hashes[1], hashes[2]], squashMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          'commit 5: add line5',
          squashMessage,
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history - squashed commit has both line3 and line4
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\n');
      expect(history[2].content).toBe('line1\nline2\n');
      expect(history[3].content).toBe('line1\n');
    });

    test('SQ-003: Squash 2 commits at base', async () => {
      const squashMessage = 'Squashed commits 1 and 2';
      await gitService.squashCommits([hashes[3], hashes[4]], squashMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          squashMessage,
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history - squashed base has both line1 and line2
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\n');
      expect(history[2].content).toBe('line1\nline2\nline3\n');
      expect(history[3].content).toBe('line1\nline2\n');
    });

    test('SQ-004: Squash 3 consecutive commits', async () => {
      const squashMessage = 'Squashed commits 3, 4, and 5';
      await gitService.squashCommits([hashes[0], hashes[1], hashes[2]], squashMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          squashMessage,
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history - squashed commit has line3, line4, and line5
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\n');
      expect(history[2].content).toBe('line1\n');
    });

    test('SQ-005: Squash non-consecutive commits throws error', async () => {
      // Attempting to squash non-consecutive commits (2 and 4, skipping 3) should fail
      await expect(
        gitService.squashCommits([hashes[1], hashes[3]], 'Should fail')
      ).rejects.toThrow('Cannot squash non-consecutive commits');

      // Verify repository is unchanged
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
  });

  describe('Content Preservation', () => {
    test('SQ-010: Squash with deletions preserves all changes', async () => {
      const fixture = await createFixtureB();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Squash commits 4 and 5
      // Commit 4 adds lineD
      // Commit 5 adds lineE and deletes lineB
      await gitService.squashCommits([hashes[0], hashes[1]], 'Combined changes');

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          'Combined changes',
          'commit 3: delete lineA, add lineC',
          'commit 2: add lineB',
          'commit 1: create with lineA',
        ],
        files: {
          'file.txt': 'lineC\nlineD\nlineE\n',
        },
      });

      // Verify the squashed commit has the combined effect
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('lineC\nlineD\nlineE\n'); // squashed result
      expect(history[1].content).toBe('lineB\nlineC\n'); // commit 3
      expect(history[2].content).toBe('lineA\nlineB\n'); // commit 2
      expect(history[3].content).toBe('lineA\n'); // commit 1
    });
  });

  describe('Edge Cases', () => {
    test('SQ-020: Squash all commits except root', async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.squashCommits(
        [hashes[0], hashes[1], hashes[2], hashes[3]],
        'All but root'
      );

      await assertRepoState(gitService, repoPath, {
        commitCount: 2,
        commitMessages: [
          'All but root',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file history
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\n');
    });

    test('SQ-021: Squash single commit throws error', async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await expect(
        gitService.squashCommits([hashes[0]], 'Single')
      ).rejects.toThrow();
    });

    test('SQ-022: Custom message with special characters', async () => {
      const fixture = await createFixtureA();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      const customMessage = 'Fix #123: handle "quotes" & <special> chars';
      await gitService.squashCommits([hashes[0], hashes[1]], customMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          customMessage,
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });
    });
  });
});
