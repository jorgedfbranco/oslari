/**
 * Integration tests for editCommitMessage operation
 */

import {
  createFixtureA,
  cleanupTempDir,
  assertRepoState,
  getFileHistoryContents,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';

describe('editCommitMessage', () => {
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

  describe('Position Variants', () => {
    test('EM-001: Edit HEAD commit message', async () => {
      const newMessage = 'Updated HEAD message';
      const headHash = hashes[0];

      await gitService.editCommitMessage(headHash, newMessage);

      // Assert complete final state
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          newMessage,
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file content at each commit unchanged
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\n');
      expect(history[2].content).toBe('line1\nline2\nline3\n');
      expect(history[3].content).toBe('line1\nline2\n');
      expect(history[4].content).toBe('line1\n');
    });

    test('EM-002: Edit middle commit message', async () => {
      const newMessage = 'Updated middle message';
      const middleHash = hashes[2]; // commit 3

      await gitService.editCommitMessage(middleHash, newMessage);

      // Assert complete final state
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          newMessage,
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file content at each commit unchanged
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\n');
      expect(history[2].content).toBe('line1\nline2\nline3\n');
      expect(history[3].content).toBe('line1\nline2\n');
      expect(history[4].content).toBe('line1\n');
    });

    test('EM-003: Edit base (first) commit message', async () => {
      const newMessage = 'Updated base message';
      const baseHash = hashes[4]; // commit 1 (oldest)

      await gitService.editCommitMessage(baseHash, newMessage);

      // Assert complete final state
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          newMessage,
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });

      // Verify file content at each commit unchanged
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nline3\nline4\nline5\n');
      expect(history[1].content).toBe('line1\nline2\nline3\nline4\n');
      expect(history[2].content).toBe('line1\nline2\nline3\n');
      expect(history[3].content).toBe('line1\nline2\n');
      expect(history[4].content).toBe('line1\n');
    });
  });

  describe('Message Variants', () => {
    test('EM-010: Simple single-line message', async () => {
      const newMessage = 'Simple message';
      await gitService.editCommitMessage(hashes[0], newMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          newMessage,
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

    test('EM-011: Message with special characters', async () => {
      const newMessage = 'Fix bug #123 - handle "quotes" & special <chars>';
      await gitService.editCommitMessage(hashes[0], newMessage);

      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          newMessage,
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
});
