/**
 * Integration tests for moveChanges operation
 *
 * Tests cover:
 * - Moving additions/deletions between commits (newer↔older)
 * - Multi-file and multi-source operations
 * - Edge cases: unicode, whitespace, paths with spaces, deeply nested dirs
 * - Error handling and rollback on failure
 */

import {
  createTestRepo,
  cleanupTempDir,
  assertRepoState,
  getFileHistoryContents,
  createFixtureA,
  createFixtureB,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';
import type { Commit } from '../../src/types';

describe('moveChanges', () => {
  let repoPath: string;
  let gitService: GitService;
  let hashes: string[];

  afterEach(() => {
    cleanupTempDir(repoPath);
  });

  describe('Direction Variants - Move Addition Newer to Older', () => {
    test('MC-001: Move addition from newer commit to older commit', async () => {
      // Setup: 3 commits, commit 3 adds "newline"
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\nline2\nnewline\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [commit3, commit2, commit1]

      // Move the "newline" addition from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3 (has the addition)
        targetCommit: hashes[1], // commit 2 (should receive the addition)
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'newline' }],
      });

      // Final state: same files, same final content, but different commit history
      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': 'line1\nline2\nnewline\n',
        },
      });

      // Verify "newline" now appears in commit 2, not commit 3
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('line1\nline2\nnewline\n'); // HEAD
      expect(history[1].content).toBe('line1\nline2\nnewline\n'); // commit 2 now has newline
      expect(history[2].content).toBe('line1\n'); // commit 1
    });
  });

  describe('Direction Variants - Move Addition Older to Newer', () => {
    test('MC-002: Move addition from older commit to newer commit', async () => {
      // Setup: commit 2 adds "moveme", commit 3 adds "line3"
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\nmoveme\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\nmoveme\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move "moveme" from commit 2 to commit 3
      await gitService.moveChanges({
        sourceCommit: hashes[1], // commit 2
        targetCommit: hashes[0], // commit 3
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'moveme' }],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': 'line1\nmoveme\nline3\n',
        },
      });

      // Verify "moveme" now only appears starting from commit 3
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toContain('moveme'); // HEAD has moveme
      expect(history[1].content).not.toContain('moveme'); // commit 2 no longer has moveme
      expect(history[2].content).toBe('line1\n'); // commit 1
    });
  });

  describe('Direction Variants - Move Deletion Newer to Older', () => {
    test('MC-003: Move deletion from newer commit to older commit', async () => {
      // Setup: commit 2 adds "deleteme", commit 3 deletes it
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\ndeleteme\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the deletion from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3 (has the deletion)
        targetCommit: hashes[1], // commit 2
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'deletion', content: 'deleteme' }],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': 'line1\n',
        },
      });

      // Verify "deleteme" never appears in history after commit 1
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).not.toContain('deleteme'); // HEAD
      expect(history[1].content).not.toContain('deleteme'); // commit 2 no longer adds it
      expect(history[2].content).toBe('line1\n'); // commit 1
    });
  });

  describe('Direction Variants - Move Deletion Older to Newer', () => {
    test('MC-004: Move deletion from older commit to newer commit', async () => {
      // Setup: commit 2 deletes "oldline" from commit 1, commit 3 adds "newline"
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\noldline\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\nnewline\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the deletion of "oldline" from commit 2 to commit 3
      await gitService.moveChanges({
        sourceCommit: hashes[1], // commit 2 (has the deletion)
        targetCommit: hashes[0], // commit 3
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'deletion', content: 'oldline' }],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': 'line1\nnewline\n',
        },
      });

      // Verify "oldline" still exists at commit 2 but is deleted by commit 3
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).not.toContain('oldline'); // HEAD - deleted
      expect(history[1].content).toContain('oldline'); // commit 2 still has it
      expect(history[2].content).toContain('oldline'); // commit 1 has it
    });
  });

  describe('Position Variants', () => {
    test('MC-010: Move between adjacent commits (HEAD and HEAD~1)', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nfromtwo\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nfromtwo\nfromthree\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move "fromthree" from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'fromthree' }],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': 'base\nfromtwo\nfromthree\n',
        },
      });

      // Verify "fromthree" now appears starting from commit 2
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('fromthree'); // commit 2 now has it
    });

    test('MC-012: Move between non-adjacent commits (skip 1)', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nline2\nline3\n' }] },
        { message: 'commit 4', files: [{ path: 'file.txt', content: 'base\nline2\nline3\nline4\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [4, 3, 2, 1]

      // Move "line4" from commit 4 to commit 2 (skipping commit 3)
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 4
        targetCommit: hashes[2], // commit 2
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'line4' }],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: [
          'commit 4',
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': 'base\nline2\nline3\nline4\n',
        },
      });

      // Verify "line4" now appears starting from commit 2
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[2].content).toContain('line4'); // commit 2 now has it
      expect(history[3].content).not.toContain('line4'); // commit 1 doesn't have it
    });
  });

  describe('Multiple Changes', () => {
    test('MC-022: Move multiple additions at once', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nstays\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nstays\nmove1\nmove2\nmove3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move all 3 lines from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [
          { type: 'addition', content: 'move1' },
          { type: 'addition', content: 'move2' },
          { type: 'addition', content: 'move3' },
        ],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': 'base\nstays\nmove1\nmove2\nmove3\n',
        },
      });

      // Verify all 3 lines now appear starting from commit 2
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('move1');
      expect(history[1].content).toContain('move2');
      expect(history[1].content).toContain('move3');
    });
  });

  describe('Whole File Operations', () => {
    test('MC-050: Move all changes of a single file (omit changes param)', async () => {
      // Commit 3 modifies file.txt - move ALL those changes to commit 2
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nline2\nline3\nline4\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move ALL changes from commit 3's file.txt to commit 2
      // By omitting 'changes', we indicate "move everything for this file"
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3
        targetCommit: hashes[1], // commit 2
        file: 'file.txt',
        branch: 'master',
        // changes omitted = move all changes for this file
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: { 'file.txt': 'base\nline2\nline3\nline4\n' },
      });

      // Verify: commit 2 now has line3 and line4, commit 3 has no file changes
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('base\nline2\nline3\nline4\n'); // HEAD unchanged
      expect(history[1].content).toBe('base\nline2\nline3\nline4\n'); // commit 2 has all
      expect(history[2].content).toBe('base\n'); // commit 1
    });

    test('MC-051: Move entire newly added file to earlier commit', async () => {
      // Commit 3 adds a new file - move the entire file creation to commit 2
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nmore\n' }] },
        { message: 'commit 3', files: [{ path: 'newfile.txt', content: 'new content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the entire newfile.txt creation from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3
        targetCommit: hashes[1], // commit 2
        file: 'newfile.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\nmore\n',
          'newfile.txt': 'new content\n',
        },
      });

      // Verify newfile.txt now appears starting from commit 2
      const history = await getFileHistoryContents(gitService, 'newfile.txt');
      expect(history[1].content).toBe('new content\n'); // commit 2 now has it
      expect(history[2].content).toBe(null); // commit 1 doesn't have it
    });

    test('MC-052: Move entire deleted file to earlier commit', async () => {
      // Commit 3 deletes a file - move that deletion to commit 2
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'content\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'content\nmore\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: null }] }, // delete
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the deletion from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3
        targetCommit: hashes[1], // commit 2
        file: 'file.txt',
        branch: 'master',
      });

      // After move: commit 2 should delete the file, commit 3 should have no changes
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe(null); // HEAD - file is deleted
      expect(history[1].content).toBe(null); // commit 2 - now deletes the file
      expect(history[2].content).toBe('content\n'); // commit 1 - file still exists
    });
  });

  describe('Multi-File Operations', () => {
    test('MC-060: Move all changes of multiple files at once', async () => {
      // Commit 3 modifies two files - move both to commit 2
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [
          { path: 'a.txt', content: 'a1\n' },
          { path: 'b.txt', content: 'b1\n' },
        ]},
        { message: 'commit 2', files: [
          { path: 'a.txt', content: 'a1\na2\n' },
          { path: 'b.txt', content: 'b1\nb2\n' },
        ]},
        { message: 'commit 3', files: [
          { path: 'a.txt', content: 'a1\na2\na3\n' },
          { path: 'b.txt', content: 'b1\nb2\nb3\n' },
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move ALL changes for both files from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3
        targetCommit: hashes[1], // commit 2
        files: ['a.txt', 'b.txt'], // multiple files
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: {
          'a.txt': 'a1\na2\na3\n',
          'b.txt': 'b1\nb2\nb3\n',
        },
      });

      // Both files should have their additions in commit 2 now
      const historyA = await getFileHistoryContents(gitService, 'a.txt');
      const historyB = await getFileHistoryContents(gitService, 'b.txt');
      expect(historyA[1].content).toBe('a1\na2\na3\n'); // commit 2 has a3
      expect(historyB[1].content).toBe('b1\nb2\nb3\n'); // commit 2 has b3
    });

    test('MC-061: Move subset of files from commit (leave others)', async () => {
      // Commit 3 modifies three files - move only two of them
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [
          { path: 'a.txt', content: 'a\n' },
          { path: 'b.txt', content: 'b\n' },
          { path: 'c.txt', content: 'c\n' },
        ]},
        { message: 'commit 2', files: [
          { path: 'a.txt', content: 'a\na2\n' },
        ]},
        { message: 'commit 3', files: [
          { path: 'a.txt', content: 'a\na2\na3\n' },
          { path: 'b.txt', content: 'b\nb3\n' },
          { path: 'c.txt', content: 'c\nc3\n' },
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move only a.txt and b.txt changes, leave c.txt in commit 3
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3
        targetCommit: hashes[1], // commit 2
        files: ['a.txt', 'b.txt'], // only these two
        branch: 'master',
      });

      // c.txt changes should still be in commit 3
      const historyC = await getFileHistoryContents(gitService, 'c.txt');
      expect(historyC[0].content).toBe('c\nc3\n'); // HEAD has c3
      expect(historyC[1].content).not.toContain('c3'); // commit 2 doesn't have c3 yet
    });

    test('MC-062: Mixed - specific lines from one file, all changes from another', async () => {
      // Move specific lines from a.txt but ALL changes from b.txt
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [
          { path: 'a.txt', content: 'a1\n' },
          { path: 'b.txt', content: 'b1\n' },
        ]},
        { message: 'commit 2', files: [
          { path: 'a.txt', content: 'a1\na2\n' },
          { path: 'b.txt', content: 'b1\nb2\n' },
        ]},
        { message: 'commit 3', files: [
          { path: 'a.txt', content: 'a1\na2\na3\na4\n' }, // adds a3 and a4
          { path: 'b.txt', content: 'b1\nb2\nb3\nb4\n' }, // adds b3 and b4
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move only 'a3' from a.txt, but ALL of b.txt's changes
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        branch: 'master',
        fileChanges: [
          { file: 'a.txt', changes: [{ type: 'addition', content: 'a3' }] }, // specific line
          { file: 'b.txt' }, // all changes (no 'changes' specified)
        ],
      });

      // a.txt: a3 moved to commit 2, a4 stays in commit 3
      // b.txt: both b3 and b4 moved to commit 2
      const historyA = await getFileHistoryContents(gitService, 'a.txt');
      const historyB = await getFileHistoryContents(gitService, 'b.txt');

      expect(historyA[1].content).toContain('a3'); // commit 2 has a3
      expect(historyA[0].content).toContain('a4'); // HEAD still has a4
      expect(historyB[1].content).toContain('b3'); // commit 2 has b3
      expect(historyB[1].content).toContain('b4'); // commit 2 has b4
    });
  });

  describe('Multi-Source Commit Operations', () => {
    test('MC-070: Move files from two source commits to one target (newer to older)', async () => {
      // Scenario: commits 3 and 4 each add a file, move both to commit 2
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file-from-3.txt', content: 'content from 3\n' }] },
        { message: 'commit 4', files: [{ path: 'file-from-4.txt', content: 'content from 4\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [4, 3, 2, 1]

      // Move file from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[1], // commit 3
        targetCommit: hashes[2], // commit 2
        file: 'file-from-3.txt',
        branch: 'master',
      });

      // After first move, we need fresh hashes
      const newCommits = await gitService.getCommits('master', 10);
      const newHashes = newCommits.map((c: Commit) => c.hash);

      // Move file from (old) commit 4 to commit 2
      // NOTE: commit 4's hash has changed, need to find it by message
      const commit4 = newCommits.find((c: Commit) => c.message === 'commit 4');
      const commit2 = newCommits.find((c: Commit) => c.message === 'commit 2');

      await gitService.moveChanges({
        sourceCommit: commit4!.hash,
        targetCommit: commit2!.hash,
        file: 'file-from-4.txt',
        branch: 'master',
      });

      // Verify final state
      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: ['commit 4', 'commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\nline2\n',
          'file-from-3.txt': 'content from 3\n',
          'file-from-4.txt': 'content from 4\n',
        },
      });

      // Verify both files appear starting from commit 2
      const history3 = await getFileHistoryContents(gitService, 'file-from-3.txt');
      const history4 = await getFileHistoryContents(gitService, 'file-from-4.txt');
      expect(history3[2].content).toBe('content from 3\n'); // commit 2 has file-from-3
      expect(history4[2].content).toBe('content from 4\n'); // commit 2 has file-from-4
    });

    test('MC-071: Move files from three commits to oldest commit', async () => {
      // Complex scenario: move files from commits 5, 4, and 3 all to commit 2
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'a.txt', content: 'a\n' }] },
        { message: 'commit 4', files: [{ path: 'b.txt', content: 'b\n' }] },
        { message: 'commit 5', files: [{ path: 'c.txt', content: 'c\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [5, 4, 3, 2, 1]

      // Move from commit 5 first
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 5
        targetCommit: hashes[3], // commit 2
        file: 'c.txt',
        branch: 'master',
      });

      // Get fresh commits
      let currentCommits = await gitService.getCommits('master', 10);

      // Move from commit 4
      const commit4 = currentCommits.find((c: Commit) => c.message === 'commit 4');
      const commit2 = currentCommits.find((c: Commit) => c.message === 'commit 2');
      await gitService.moveChanges({
        sourceCommit: commit4!.hash,
        targetCommit: commit2!.hash,
        file: 'b.txt',
        branch: 'master',
      });

      // Get fresh commits again
      currentCommits = await gitService.getCommits('master', 10);

      // Move from commit 3
      const commit3 = currentCommits.find((c: Commit) => c.message === 'commit 3');
      const commit2New = currentCommits.find((c: Commit) => c.message === 'commit 2');
      await gitService.moveChanges({
        sourceCommit: commit3!.hash,
        targetCommit: commit2New!.hash,
        file: 'a.txt',
        branch: 'master',
      });

      // Verify final state - all files should exist and be in commit 2
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: ['commit 5', 'commit 4', 'commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\nline2\n',
          'a.txt': 'a\n',
          'b.txt': 'b\n',
          'c.txt': 'c\n',
        },
      });

      // All three files should appear starting from commit 2
      const historyA = await getFileHistoryContents(gitService, 'a.txt');
      const historyB = await getFileHistoryContents(gitService, 'b.txt');
      const historyC = await getFileHistoryContents(gitService, 'c.txt');
      expect(historyA[3].content).toBe('a\n'); // commit 2 has a.txt
      expect(historyB[3].content).toBe('b\n'); // commit 2 has b.txt
      expect(historyC[3].content).toBe('c\n'); // commit 2 has c.txt
    });

    test('MC-072: Move changes from older commit to newest - order matters', async () => {
      // Moving from older to newer should process oldest first
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\nfrom2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\nfrom2\nfrom3\n' }] },
        { message: 'commit 4', files: [] }, // empty commit - no changes to file.txt
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [4, 3, 2, 1]

      // Move "from2" from commit 2 to commit 4 (older to newer)
      await gitService.moveChanges({
        sourceCommit: hashes[2], // commit 2
        targetCommit: hashes[0], // commit 4
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'from2' }],
      });

      // Get fresh commits
      let currentCommits = await gitService.getCommits('master', 10);
      const commit3 = currentCommits.find((c: Commit) => c.message === 'commit 3');
      const commit4 = currentCommits.find((c: Commit) => c.message === 'commit 4');

      // Move "from3" from commit 3 to commit 4
      await gitService.moveChanges({
        sourceCommit: commit3!.hash,
        targetCommit: commit4!.hash,
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'from3' }],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: ['commit 4', 'commit 3', 'commit 2', 'commit 1'],
        files: {
          'file.txt': 'line1\nfrom2\nfrom3\n',
        },
      });

      // Verify the lines now only appear in commit 4
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toContain('from2'); // commit 4 has from2
      expect(history[0].content).toContain('from3'); // commit 4 has from3
      expect(history[1].content).not.toContain('from3'); // commit 3 no longer has from3
      expect(history[2].content).not.toContain('from2'); // commit 2 no longer has from2
    });

    test('MC-073: Move files from non-adjacent commits in mixed order', async () => {
      // Test moving from commits that aren't next to each other
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'x.txt', content: 'x\n' }] },
        { message: 'commit 4', files: [{ path: 'base.txt', content: 'base\nline2\nline4\n' }] },
        { message: 'commit 5', files: [{ path: 'y.txt', content: 'y\n' }] },
        { message: 'commit 6', files: [{ path: 'base.txt', content: 'base\nline2\nline4\nline6\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [6, 5, 4, 3, 2, 1]

      // Move x.txt from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[3], // commit 3
        targetCommit: hashes[4], // commit 2
        file: 'x.txt',
        branch: 'master',
      });

      // Get fresh hashes
      let currentCommits = await gitService.getCommits('master', 10);
      const commit5 = currentCommits.find((c: Commit) => c.message === 'commit 5');
      const commit2 = currentCommits.find((c: Commit) => c.message === 'commit 2');

      // Move y.txt from commit 5 to commit 2
      await gitService.moveChanges({
        sourceCommit: commit5!.hash,
        targetCommit: commit2!.hash,
        file: 'y.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 6,
        commitMessages: ['commit 6', 'commit 5', 'commit 4', 'commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\nline2\nline4\nline6\n',
          'x.txt': 'x\n',
          'y.txt': 'y\n',
        },
      });

      // Both x.txt and y.txt should appear starting from commit 2
      const historyX = await getFileHistoryContents(gitService, 'x.txt');
      const historyY = await getFileHistoryContents(gitService, 'y.txt');
      expect(historyX[4].content).toBe('x\n'); // commit 2 has x.txt
      expect(historyY[4].content).toBe('y\n'); // commit 2 has y.txt
    });

    test('MC-074: Move entire file (whole commit content) from multiple sources', async () => {
      // Each commit adds a different file, move all to the earliest commit
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'a.txt', content: 'aaa\n' }] },
        { message: 'commit 3', files: [{ path: 'b.txt', content: 'bbb\n' }] },
        { message: 'commit 4', files: [{ path: 'c.txt', content: 'ccc\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [4, 3, 2, 1]

      // Move c.txt from commit 4 to commit 1
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 4
        targetCommit: hashes[3], // commit 1
        file: 'c.txt',
        branch: 'master',
      });

      // Get fresh commits
      let currentCommits = await gitService.getCommits('master', 10);
      const commit3 = currentCommits.find((c: Commit) => c.message === 'commit 3');
      const commit1 = currentCommits.find((c: Commit) => c.message === 'commit 1');

      // Move b.txt from commit 3 to commit 1
      await gitService.moveChanges({
        sourceCommit: commit3!.hash,
        targetCommit: commit1!.hash,
        file: 'b.txt',
        branch: 'master',
      });

      // Get fresh commits again
      currentCommits = await gitService.getCommits('master', 10);
      const commit2 = currentCommits.find((c: Commit) => c.message === 'commit 2');
      const commit1New = currentCommits.find((c: Commit) => c.message === 'commit 1');

      // Move a.txt from commit 2 to commit 1
      await gitService.moveChanges({
        sourceCommit: commit2!.hash,
        targetCommit: commit1New!.hash,
        file: 'a.txt',
        branch: 'master',
      });

      // All files should be in commit 1 now
      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: ['commit 4', 'commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\n',
          'a.txt': 'aaa\n',
          'b.txt': 'bbb\n',
          'c.txt': 'ccc\n',
        },
      });

      // All three files should appear starting from commit 1
      const historyA = await getFileHistoryContents(gitService, 'a.txt');
      const historyB = await getFileHistoryContents(gitService, 'b.txt');
      const historyC = await getFileHistoryContents(gitService, 'c.txt');
      expect(historyA[3].content).toBe('aaa\n'); // commit 1 has a.txt
      expect(historyB[3].content).toBe('bbb\n'); // commit 1 has b.txt
      expect(historyC[3].content).toBe('ccc\n'); // commit 1 has c.txt
    });

    test('MC-075: Verify source commits become empty or lose changes after move', async () => {
      // When we move all changes from a commit, that commit should have no diff
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'newfile.txt', content: 'new content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [3, 2, 1]

      // Move the entire newfile.txt creation from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3
        targetCommit: hashes[1], // commit 2
        file: 'newfile.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: {
          'file.txt': 'base\nline2\n',
          'newfile.txt': 'new content\n',
        },
      });

      // Commit 3 should now be empty (no file changes)
      const currentCommits = await gitService.getCommits('master', 10);
      const commit3 = currentCommits.find((c: Commit) => c.message === 'commit 3');
      const commit3Files = await gitService.getCommitFiles(commit3!.hash);
      expect(commit3Files.length).toBe(0); // commit 3 should have no file changes

      // Commit 2 should have both file.txt changes AND newfile.txt
      const commit2 = currentCommits.find((c: Commit) => c.message === 'commit 2');
      const commit2Files = await gitService.getCommitFiles(commit2!.hash);
      expect(commit2Files.length).toBe(2);
      expect(commit2Files.map((f: { path: string }) => f.path).sort()).toEqual(['file.txt', 'newfile.txt']);
    });

    test('MC-076: Batched multi-source move using sources parameter', async () => {
      // This test uses the batched `sources` parameter to move from multiple source commits
      // in a single API call - this avoids hash invalidation issues between sequential calls
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file-a.txt', content: 'content A\n' }] },
        { message: 'commit 4', files: [{ path: 'file-b.txt', content: 'content B\n' }] },
        { message: 'commit 5', files: [{ path: 'file-c.txt', content: 'content C\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [5, 4, 3, 2, 1]

      // Move files from commits 5, 4, and 3 to commit 2 in a SINGLE batched call
      await gitService.moveChanges({
        targetCommit: hashes[3], // commit 2
        sources: [
          { sourceCommit: hashes[0], fileChanges: [{ file: 'file-c.txt' }] }, // from commit 5
          { sourceCommit: hashes[1], fileChanges: [{ file: 'file-b.txt' }] }, // from commit 4
          { sourceCommit: hashes[2], fileChanges: [{ file: 'file-a.txt' }] }, // from commit 3
        ],
        branch: 'master',
      });

      // Verify final state
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: ['commit 5', 'commit 4', 'commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\nline2\n',
          'file-a.txt': 'content A\n',
          'file-b.txt': 'content B\n',
          'file-c.txt': 'content C\n',
        },
      });

      // Verify all files appear starting from commit 2
      const historyA = await getFileHistoryContents(gitService, 'file-a.txt');
      const historyB = await getFileHistoryContents(gitService, 'file-b.txt');
      const historyC = await getFileHistoryContents(gitService, 'file-c.txt');
      expect(historyA[3].content).toBe('content A\n'); // commit 2 has file-a
      expect(historyB[3].content).toBe('content B\n'); // commit 2 has file-b
      expect(historyC[3].content).toBe('content C\n'); // commit 2 has file-c
      expect(historyA[4].content).toBe(null); // commit 1 doesn't have file-a
    });

    test('MC-077: Batched move with short hashes', async () => {
      // Verify that batched moves work with short hashes (as sent by UI)
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file-x.txt', content: 'X content\n' }] },
        { message: 'commit 4', files: [{ path: 'file-y.txt', content: 'Y content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [4, 3, 2, 1]

      // Use short hashes (9 chars, like UI sends)
      const shortTarget = hashes[2].substring(0, 9);
      const shortSource3 = hashes[1].substring(0, 9);
      const shortSource4 = hashes[0].substring(0, 9);

      await gitService.moveChanges({
        targetCommit: shortTarget, // commit 2 (short hash)
        sources: [
          { sourceCommit: shortSource4, fileChanges: [{ file: 'file-y.txt' }] },
          { sourceCommit: shortSource3, fileChanges: [{ file: 'file-x.txt' }] },
        ],
        branch: 'master',
      });

      // Verify final state
      await assertRepoState(gitService, repoPath, {
        commitCount: 4,
        commitMessages: ['commit 4', 'commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\nline2\n',
          'file-x.txt': 'X content\n',
          'file-y.txt': 'Y content\n',
        },
      });

      // Verify both files appear starting from commit 2
      const historyX = await getFileHistoryContents(gitService, 'file-x.txt');
      const historyY = await getFileHistoryContents(gitService, 'file-y.txt');
      expect(historyX[2].content).toBe('X content\n'); // commit 2 has file-x
      expect(historyY[2].content).toBe('Y content\n'); // commit 2 has file-y
    });
  });

  describe('HEAD to Parent Operations', () => {
    test('MC-080: Move single file from HEAD to immediate parent', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'base.txt', content: 'base\nline2\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [3, 2, 1]

      // Move line3 addition from HEAD to parent
      await gitService.moveChanges({
        sourceCommit: hashes[0], // HEAD (commit 3)
        targetCommit: hashes[1], // HEAD~1 (commit 2)
        file: 'base.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: { 'base.txt': 'base\nline2\nline3\n' },
      });

      const history = await getFileHistoryContents(gitService, 'base.txt');
      expect(history[0].content).toBe('base\nline2\nline3\n'); // HEAD unchanged
      expect(history[1].content).toBe('base\nline2\nline3\n'); // commit 2 now has line3
      expect(history[2].content).toBe('base\n'); // commit 1 unchanged
    });

    test('MC-081: Move new file creation from HEAD to parent', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'newfile.txt', content: 'new content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0], // HEAD
        targetCommit: hashes[1], // parent
        file: 'newfile.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\nline2\n',
          'newfile.txt': 'new content\n',
        },
      });

      const history = await getFileHistoryContents(gitService, 'newfile.txt');
      expect(history[1].content).toBe('new content\n'); // commit 2 now has newfile
      expect(history[2].content).toBe(null); // commit 1 doesn't have it
    });

    test('MC-082: Move ALL files from HEAD to parent (simulates Ctrl+click)', async () => {
      // This simulates what happens when user Ctrl+clicks on HEAD commit
      // and drags all files to the parent commit
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [
          { path: 'a.txt', content: 'a1\n' },
          { path: 'b.txt', content: 'b1\n' },
        ]},
        { message: 'commit 2', files: [
          { path: 'a.txt', content: 'a1\na2\n' },
        ]},
        { message: 'commit 3', files: [
          { path: 'a.txt', content: 'a1\na2\na3\n' },
          { path: 'b.txt', content: 'b1\nb3\n' },
          { path: 'c.txt', content: 'c new\n' }, // new file
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Get all files in HEAD commit
      const headFiles = await gitService.getCommitFiles(hashes[0]);
      const filePaths = headFiles.map((f: { path: string }) => f.path);

      // Move ALL files from HEAD to parent
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        files: filePaths,
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: {
          'a.txt': 'a1\na2\na3\n',
          'b.txt': 'b1\nb3\n',
          'c.txt': 'c new\n',
        },
      });

      // HEAD commit should now be empty
      const currentCommits = await gitService.getCommits('master', 10);
      const headCommit = currentCommits[0];
      const headCommitFiles = await gitService.getCommitFiles(headCommit.hash);
      expect(headCommitFiles.length).toBe(0);

      // Parent commit should have all the files
      const parentCommit = currentCommits[1];
      const parentFiles = await gitService.getCommitFiles(parentCommit.hash);
      expect(parentFiles.map((f: { path: string }) => f.path).sort()).toEqual(['a.txt', 'b.txt', 'c.txt']);
    });

    test('MC-083: Move from HEAD to root commit (only 2 commits)', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'newfile.txt', content: 'new\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0], // HEAD
        targetCommit: hashes[1], // root commit
        file: 'newfile.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 2,
        commitMessages: ['commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\n',
          'newfile.txt': 'new\n',
        },
      });

      // newfile should now be in commit 1
      const history = await getFileHistoryContents(gitService, 'newfile.txt');
      expect(history[1].content).toBe('new\n'); // root commit has newfile
    });

    test('MC-084: Move file with only line reordering (no net additions/deletions)', async () => {
      // This tests the case where a commit only reorders lines without adding/removing content
      // Our line-counting diff doesn't detect this, so we need isWholeFileModification
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'aaa\nbbb\nccc\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'aaa\nbbb\nccc\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'ccc\naaa\nbbb\nline2\n' }] }, // reordered: ccc moved to top
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the reordering from HEAD to parent
      await gitService.moveChanges({
        sourceCommit: hashes[0], // HEAD (commit 3 - has reordering)
        targetCommit: hashes[1], // parent (commit 2)
        file: 'file.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: { 'file.txt': 'ccc\naaa\nbbb\nline2\n' },
      });

      // Commit 2 should now have the reordered content
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toBe('ccc\naaa\nbbb\nline2\n'); // commit 2 has reordered content
      expect(history[2].content).toBe('aaa\nbbb\nccc\n'); // commit 1 original
    });

    test('MC-085: Move deletion from HEAD to parent', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'content\nkeep\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'content\nkeep\ntemp\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'content\nkeep\n' }] }, // deletes 'temp'
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the deletion from HEAD to parent
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'deletion', content: 'temp' }],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toBe('content\nkeep\n'); // HEAD
      expect(history[1].content).toBe('content\nkeep\n'); // commit 2 - temp never added
      expect(history[2].content).toBe('content\nkeep\n'); // commit 1
    });
  });

  // ============================================================================
  // NEW COMPREHENSIVE TEST SECTIONS
  // ============================================================================

  describe('Content Edge Cases', () => {
    test('MC-100: Move empty file creation to earlier commit', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'empty.txt', content: '' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'empty.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', 'commit 2', 'commit 1'],
        files: {
          'base.txt': 'base\nline2\n',
          'empty.txt': '',
        },
      });

      const history = await getFileHistoryContents(gitService, 'empty.txt');
      expect(history[1].content).toBe(''); // commit 2 now has empty file
      expect(history[2].content).toBe(null); // commit 1 doesn't have it
    });

    test('MC-101: Move file without trailing newline', async () => {
      // Note: Git may normalize files to add trailing newlines
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1' }] }, // no trailing newline
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\nline2' }] }, // still no trailing newline
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\nline2\nline3' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'line3' }],
      });

      // Git may add trailing newline, so just verify the content contains all lines
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('line1');
      expect(history[1].content).toContain('line2');
      expect(history[1].content).toContain('line3');
    });

    test('MC-102: Move file with unicode content', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: '你好\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: '你好\nこんにちは\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: '你好\nこんにちは\n🎉emoji🎊\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: '🎉emoji🎊' }],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        files: { 'file.txt': '你好\nこんにちは\n🎉emoji🎊\n' },
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('🎉emoji🎊'); // commit 2 now has emoji line
    });

    test('MC-103: Move whitespace-only changes', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\nline2\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\nline2\ncode\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\nline2\n  code\n' }] }, // added indentation
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the whitespace change from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        files: { 'file.txt': 'line1\nline2\n  code\n' },
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toBe('line1\nline2\n  code\n'); // commit 2 now has indented code
    });

    test('MC-104: Move changes with tabs and mixed whitespace', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\n\tindented\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\n\tindented\n\t\tdouble\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: '\t\tdouble' }],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('\t\tdouble'); // commit 2 now has double-indented line
    });

    test('MC-105: Move file with very long lines (10KB line)', async () => {
      const longLine = 'x'.repeat(10000);
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'short\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'short\nmedium\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: `short\nmedium\n${longLine}\n` }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: longLine }],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain(longLine);
    });

    test('MC-106: Move file with special regex characters in content', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nnormal\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nnormal\n^$.+*?()[]{}|\\\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: '^$.+*?()[]{}|\\' }],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('^$.+*?()[]{}|\\');
    });

    test('MC-107: Move file with CRLF line endings', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\r\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\r\nline2\r\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\r\nline2\r\nline3\r\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
      });

      // Just verify it doesn't crash and final state is correct
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toContain('line3');
    });

    test('MC-108: Move JSON file content preserving structure', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'config.json', content: '{\n  "name": "test"\n}\n' }] },
        { message: 'commit 2', files: [{ path: 'config.json', content: '{\n  "name": "test",\n  "version": "1.0"\n}\n' }] },
        { message: 'commit 3', files: [{ path: 'config.json', content: '{\n  "name": "test",\n  "version": "1.0",\n  "author": "me"\n}\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'config.json',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'config.json');
      expect(history[1].content).toContain('"author": "me"');
    });

    test('MC-109: Move file with only blank lines added', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\nline2\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\nline2\ncode\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\nline2\n\n\ncode\n' }] }, // added blank lines
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
      });

      // Verify the content has the blank lines (position may vary due to diff application)
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('line1');
      expect(history[1].content).toContain('line2');
      expect(history[1].content).toContain('code');
      // Count newlines to verify blank lines are present (original has 2 blank lines = at least 4 newlines in total)
      const newlineCount = (history[1].content!.match(/\n/g) || []).length;
      expect(newlineCount).toBeGreaterThanOrEqual(4);
    });
  });

  describe('Line-Level Edge Cases', () => {
    test('MC-110: Move when same content appears on multiple lines', async () => {
      // When "duplicate" appears on multiple lines, what happens?
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'duplicate\nother\nduplicate\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'duplicate\nother\nduplicate\nmiddle\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'duplicate\nother\nduplicate\nmiddle\nduplicate\n' }] }, // adds third "duplicate"
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the addition of "duplicate" from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'duplicate' }],
      });

      // Verify final state has 3 "duplicate" lines
      const history = await getFileHistoryContents(gitService, 'file.txt');
      const finalContent = history[0].content!;
      const duplicateCount = (finalContent.match(/duplicate/g) || []).length;
      expect(duplicateCount).toBe(3);
    });

    test('MC-111: Move mixed additions AND deletions in same operation', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'keep\nremove\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'keep\nremove\nbase\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'keep\nbase\nadded\n' }] }, // removes "remove", adds "added"
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move BOTH the deletion and addition from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [
          { type: 'deletion', content: 'remove' },
          { type: 'addition', content: 'added' },
        ],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).not.toContain('remove'); // commit 2 shouldn't have "remove"
      expect(history[1].content).toContain('added'); // commit 2 should have "added"
    });

    test('MC-112: Move when line is substring of another line', async () => {
      // Test matching substring vs full line
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\npartial\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\npartial\npartial content here\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Try to move using full line content
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'partial content here' }],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('partial content here');
    });

    test('MC-113: Move when line appears as both addition and deletion in history', async () => {
      // Tricky: line "moveme" is deleted then re-added in different position
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'top\nmoveme\nbottom\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'top\nbottom\n' }] }, // deleted moveme
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'top\nbottom\nmoveme\n' }] }, // re-added at end
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the addition from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'moveme' }],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[0].content).toContain('moveme');
    });

    test('MC-114: Move consecutive added lines (hunk)', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'start\nend\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'start\nmiddle\nend\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'start\nmiddle\nline1\nline2\nline3\nend\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move all three consecutive lines
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [
          { type: 'addition', content: 'line1' },
          { type: 'addition', content: 'line2' },
          { type: 'addition', content: 'line3' },
        ],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('line1');
      expect(history[1].content).toContain('line2');
      expect(history[1].content).toContain('line3');
    });

    test('MC-115: Move non-consecutive added lines (scattered)', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'a\nb\nc\nd\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'a\nb\nc\nd\nbase\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'a\nX\nb\nc\nY\nd\nbase\nZ\n' }] }, // adds X, Y, Z in different spots
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move only X and Z (not Y)
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [
          { type: 'addition', content: 'X' },
          { type: 'addition', content: 'Z' },
        ],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toContain('X'); // commit 2 has X
      expect(history[1].content).not.toContain('Y'); // commit 2 should NOT have Y
      expect(history[1].content).toContain('Z'); // commit 2 has Z
    });

    test('MC-116: Move only deletions, leaving additions in place', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'keep\ndelete1\ndelete2\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'keep\ndelete1\ndelete2\nbase\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'keep\nbase\nnewline\n' }] }, // deletes delete1, delete2, adds newline
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move only the deletions, leave the addition
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [
          { type: 'deletion', content: 'delete1' },
          { type: 'deletion', content: 'delete2' },
        ],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      // commit 2 should not have delete1/delete2
      expect(history[1].content).not.toContain('delete1');
      expect(history[1].content).not.toContain('delete2');
      // newline should still only be in HEAD (commit 3)
      expect(history[0].content).toContain('newline');
    });
  });

  describe('Path Edge Cases', () => {
    test('MC-120: Move file in deeply nested directory (5+ levels)', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'src/components/ui/buttons/primary/Button.tsx', content: 'v1\n' }] },
        { message: 'commit 2', files: [{ path: 'src/components/ui/buttons/primary/Button.tsx', content: 'v1\nv2\n' }] },
        { message: 'commit 3', files: [{ path: 'src/components/ui/buttons/primary/Button.tsx', content: 'v1\nv2\nv3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'src/components/ui/buttons/primary/Button.tsx',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'src/components/ui/buttons/primary/Button.tsx');
      expect(history[1].content).toBe('v1\nv2\nv3\n');
    });

    test('MC-121: Move file with spaces in path', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'my folder/my file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'my folder/my file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'my folder/my file.txt', content: 'base\nline2\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'my folder/my file.txt',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'my folder/my file.txt');
      expect(history[1].content).toBe('base\nline2\nline3\n');
    });

    test('MC-122: Move file with special characters in filename', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file-with_special.chars.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file-with_special.chars.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file-with_special.chars.txt', content: 'base\nline2\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file-with_special.chars.txt',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'file-with_special.chars.txt');
      expect(history[1].content).toBe('base\nline2\nline3\n');
    });

    test('MC-123: Move files from multiple nested directories at once', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [
          { path: 'src/a/file.txt', content: 'a1\n' },
          { path: 'src/b/file.txt', content: 'b1\n' },
          { path: 'lib/c/file.txt', content: 'c1\n' },
        ]},
        { message: 'commit 2', files: [
          { path: 'src/a/file.txt', content: 'a1\na2\n' },
        ]},
        { message: 'commit 3', files: [
          { path: 'src/a/file.txt', content: 'a1\na2\na3\n' },
          { path: 'src/b/file.txt', content: 'b1\nb3\n' },
          { path: 'lib/c/file.txt', content: 'c1\nc3\n' },
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        files: ['src/a/file.txt', 'src/b/file.txt', 'lib/c/file.txt'],
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        files: {
          'src/a/file.txt': 'a1\na2\na3\n',
          'src/b/file.txt': 'b1\nb3\n',
          'lib/c/file.txt': 'c1\nc3\n',
        },
      });
    });

    test('MC-124: Move dotfiles (.gitignore, .env, etc)', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: '.gitignore', content: 'node_modules\n' }] },
        { message: 'commit 2', files: [{ path: '.gitignore', content: 'node_modules\n.env\n' }] },
        { message: 'commit 3', files: [{ path: '.gitignore', content: 'node_modules\n.env\n*.log\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: '.gitignore',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, '.gitignore');
      expect(history[1].content).toContain('*.log');
    });

    test('MC-125: Move file with unicode in path', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'データ/ファイル.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'データ/ファイル.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'データ/ファイル.txt', content: 'base\nline2\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'データ/ファイル.txt',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'データ/ファイル.txt');
      expect(history[1].content).toBe('base\nline2\nline3\n');
    });

    test('MC-126: Move file creation that creates new directory structure', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'new/deep/nested/dir/file.txt', content: 'nested\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'new/deep/nested/dir/file.txt',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'new/deep/nested/dir/file.txt');
      expect(history[1].content).toBe('nested\n');
    });
  });

  describe('Structural Edge Cases', () => {
    test('MC-130: Move to the absolute root commit with many commits in between', async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [{ path: 'README.md', content: '# Project\n' }] },
        { message: 'commit 2', files: [{ path: 'src/index.js', content: 'v1\n' }] },
        { message: 'commit 3', files: [{ path: 'src/index.js', content: 'v1\nv2\n' }] },
        { message: 'commit 4', files: [{ path: 'src/index.js', content: 'v1\nv2\nv3\n' }] },
        { message: 'commit 5', files: [{ path: 'src/util.js', content: 'util\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [5, 4, 3, 2, initial]

      // Move util.js from commit 5 all the way to initial commit
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 5
        targetCommit: hashes[4], // initial
        file: 'src/util.js',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'src/util.js');
      expect(history[4].content).toBe('util\n'); // root commit now has util.js
    });

    test('MC-131: Move with many commits in between (15 commits)', async () => {
      const commits: Array<{ message: string; files: Array<{ path: string; content: string }> }> = [
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\n' }] },
      ];
      for (let i = 2; i <= 15; i++) {
        const prevContent = commits[i - 2].files[0].content;
        commits.push({
          message: `commit ${i}`,
          files: [{ path: 'file.txt', content: `${prevContent}line${i}\n` }],
        });
      }

      const fixture = await createTestRepo(commits);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [15, 14, ..., 1]

      // Move line15 from commit 15 all the way to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 15
        targetCommit: hashes[13], // commit 2
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'line15' }],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[13].content).toContain('line15'); // commit 2 now has line15
    });

    test('MC-132: Move from commit with no changes for specific file', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [
          { path: 'a.txt', content: 'a\n' },
          { path: 'b.txt', content: 'b\n' },
        ]},
        { message: 'commit 2', files: [{ path: 'a.txt', content: 'a\na2\n' }] }, // only changes a.txt
        { message: 'commit 3', files: [{ path: 'b.txt', content: 'b\nb3\n' }] }, // only changes b.txt
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move b.txt changes from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 3
        targetCommit: hashes[1], // commit 2
        file: 'b.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        files: {
          'a.txt': 'a\na2\n',
          'b.txt': 'b\nb3\n',
        },
      });
    });

    test('MC-133: Move that makes source commit completely empty', async () => {
      // Source commit ONLY has changes to the moved file, so it becomes empty
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'only-file.txt', content: 'only content\n' }] }, // ONLY this file
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'only-file.txt',
        branch: 'master',
      });

      // Commit 3 should now have no file changes
      const commits = await gitService.getCommits('master', 10);
      const commit3 = commits.find((c: Commit) => c.message === 'commit 3');
      const commit3Files = await gitService.getCommitFiles(commit3!.hash);
      expect(commit3Files.length).toBe(0);
    });

    test('MC-134: Move involving first child of root (only 2 commits total)', async () => {
      const fixture = await createTestRepo([
        { message: 'root', files: [{ path: 'file.txt', content: 'root\n' }] },
        { message: 'second', files: [{ path: 'file.txt', content: 'root\nsecond\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move from second to root
      await gitService.moveChanges({
        sourceCommit: hashes[0], // second
        targetCommit: hashes[1], // root
        file: 'file.txt',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toBe('root\nsecond\n'); // root now has both lines
    });

    test('MC-135: Move file with only line reordering (no net additions/deletions)', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'aaa\nbbb\nccc\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'aaa\nbbb\nccc\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'ccc\naaa\nbbb\nline2\n' }] }, // reordered: ccc moved to top
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[1].content).toBe('ccc\naaa\nbbb\nline2\n');
    });

    test('MC-136: Move when source has multiple files but only moving one', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [
          { path: 'file.txt', content: 'base\nline2\nline3\n' },
          { path: 'other.txt', content: 'other content\n' },
          { path: 'another.txt', content: 'another content\n' },
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move only file.txt, leave other.txt and another.txt
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
      });

      const commits = await gitService.getCommits('master', 10);
      const commit3 = commits.find((c: Commit) => c.message === 'commit 3');
      const commit3Files = await gitService.getCommitFiles(commit3!.hash);

      // commit 3 should still have other.txt and another.txt
      expect(commit3Files.map((f: { path: string }) => f.path).sort()).toEqual(['another.txt', 'other.txt']);
    });
  });

  describe('Error Handling Edge Cases', () => {
    test('MC-140: Move when source and target are the same commit (no-op)', async () => {
      // When source and target are the same, it should be a no-op or handle gracefully
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // This should either succeed as a no-op or throw - we verify state is preserved
      try {
        await gitService.moveChanges({
          sourceCommit: hashes[0],
          targetCommit: hashes[0], // same as source
          file: 'file.txt',
          branch: 'master',
        });
      } catch (e) {
        // It's ok if it throws
      }

      // Either way, the repository state should be unchanged
      await assertRepoState(gitService, repoPath, {
        commitCount: 2,
        commitMessages: ['commit 2', 'commit 1'],
        files: { 'file.txt': 'base\nline2\n' },
      });
    });

    test('MC-141: Error when file does not exist in source commit', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await expect(
        gitService.moveChanges({
          sourceCommit: hashes[0],
          targetCommit: hashes[1],
          file: 'nonexistent.txt',
          branch: 'master',
        })
      ).rejects.toThrow();
    });

    test('MC-142: Error with completely invalid source hash', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await expect(
        gitService.moveChanges({
          sourceCommit: 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', // invalid
          targetCommit: hashes[1],
          file: 'file.txt',
          branch: 'master',
        })
      ).rejects.toThrow();
    });

    test('MC-143: Error with completely invalid target hash', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await expect(
        gitService.moveChanges({
          sourceCommit: hashes[0],
          targetCommit: 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', // invalid
          file: 'file.txt',
          branch: 'master',
        })
      ).rejects.toThrow();
    });

    test('MC-144: Rollback preserves state on mid-operation failure', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nline2\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      const originalMessages = ['commit 3', 'commit 2', 'commit 1'];
      const originalContent = 'base\nline2\nline3\n';

      // Try an operation that will fail
      try {
        await gitService.moveChanges({
          sourceCommit: hashes[0],
          targetCommit: 'definitely-not-a-valid-hash',
          file: 'file.txt',
          branch: 'master',
        });
      } catch (e) {
        // Expected
      }

      // Verify state is unchanged
      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: originalMessages,
        files: { 'file.txt': originalContent },
      });
    });

    test('MC-145: Move with non-existent changes (graceful handling)', async () => {
      // When trying to move changes that don't exist, the operation may succeed (no-op) or throw
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Try to move a line that doesn't exist in the diff
      try {
        await gitService.moveChanges({
          sourceCommit: hashes[0],
          targetCommit: hashes[1],
          file: 'file.txt',
          branch: 'master',
          changes: [{ type: 'addition', content: 'this-line-does-not-exist' }],
        });
      } catch (e) {
        // It's ok if it throws
      }

      // Verify repository state is preserved
      await assertRepoState(gitService, repoPath, {
        commitCount: 2,
        commitMessages: ['commit 2', 'commit 1'],
        files: { 'file.txt': 'base\nline2\n' },
      });
    });

    test('MC-146: Error when branch does not exist', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await expect(
        gitService.moveChanges({
          sourceCommit: hashes[0],
          targetCommit: hashes[1],
          file: 'file.txt',
          branch: 'nonexistent-branch',
        })
      ).rejects.toThrow();
    });
  });

  // ============================================================================
  // LARGE STRESS TEST SCENARIOS
  // ============================================================================

  describe('Large Stress Test Scenarios', () => {
    test('MC-200: Complex multi-file move across many commits', async () => {
      // Create a realistic scenario with many files and commits
      const fixture = await createTestRepo([
        { message: 'initial', files: [
          { path: 'src/index.js', content: 'export default {};\n' },
          { path: 'src/utils.js', content: 'export const util = () => {};\n' },
          { path: 'package.json', content: '{"name": "test"}\n' },
        ]},
        { message: 'add config', files: [
          { path: 'src/config.js', content: 'export const config = {};\n' },
        ]},
        { message: 'update index', files: [
          { path: 'src/index.js', content: 'import { config } from "./config";\nexport default {};\n' },
        ]},
        { message: 'add api module', files: [
          { path: 'src/api/client.js', content: 'export class Client {}\n' },
          { path: 'src/api/index.js', content: 'export * from "./client";\n' },
        ]},
        { message: 'update utils', files: [
          { path: 'src/utils.js', content: 'export const util = () => {};\nexport const helper = () => {};\n' },
        ]},
        { message: 'add tests', files: [
          { path: 'tests/index.test.js', content: 'describe("tests", () => {});\n' },
          { path: 'tests/utils.test.js', content: 'describe("utils", () => {});\n' },
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [6, 5, 4, 3, 2, 1]

      // Move both test files from commit 6 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0], // add tests
        targetCommit: hashes[4], // add config
        files: ['tests/index.test.js', 'tests/utils.test.js'],
        branch: 'master',
      });

      // Verify tests now appear at commit 2
      const historyIndexTest = await getFileHistoryContents(gitService, 'tests/index.test.js');
      const historyUtilsTest = await getFileHistoryContents(gitService, 'tests/utils.test.js');

      expect(historyIndexTest[4].content).toBe('describe("tests", () => {});\n');
      expect(historyUtilsTest[4].content).toBe('describe("utils", () => {});\n');
    });

    test('MC-201: Cascade of moves - move same file multiple times', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'v1\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'v1\nv2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'v1\nv2\nv3\n' }] },
        { message: 'commit 4', files: [{ path: 'file.txt', content: 'v1\nv2\nv3\nv4\n' }] },
        { message: 'commit 5', files: [{ path: 'file.txt', content: 'v1\nv2\nv3\nv4\nv5\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move v5 from commit 5 to commit 4
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'v5' }],
      });

      // Get fresh commits
      let commits = await gitService.getCommits('master', 10);
      let commit4 = commits.find((c: Commit) => c.message === 'commit 4');
      let commit3 = commits.find((c: Commit) => c.message === 'commit 3');

      // Move v4 and v5 from commit 4 to commit 3
      await gitService.moveChanges({
        sourceCommit: commit4!.hash,
        targetCommit: commit3!.hash,
        file: 'file.txt',
        branch: 'master',
        changes: [
          { type: 'addition', content: 'v4' },
          { type: 'addition', content: 'v5' },
        ],
      });

      // Verify v4 and v5 are now in commit 3
      const history = await getFileHistoryContents(gitService, 'file.txt');
      expect(history[2].content).toContain('v4');
      expect(history[2].content).toContain('v5');
    });

    test('MC-202: Move all files from all commits to first commit', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'a.txt', content: 'a\n' }] },
        { message: 'commit 2', files: [{ path: 'b.txt', content: 'b\n' }] },
        { message: 'commit 3', files: [{ path: 'c.txt', content: 'c\n' }] },
        { message: 'commit 4', files: [{ path: 'd.txt', content: 'd\n' }] },
        { message: 'commit 5', files: [{ path: 'e.txt', content: 'e\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move e.txt from commit 5 to commit 1
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[4],
        file: 'e.txt',
        branch: 'master',
      });

      let commits = await gitService.getCommits('master', 10);
      let commit1 = commits.find((c: Commit) => c.message === 'commit 1');
      let commit4 = commits.find((c: Commit) => c.message === 'commit 4');

      // Move d.txt from commit 4 to commit 1
      await gitService.moveChanges({
        sourceCommit: commit4!.hash,
        targetCommit: commit1!.hash,
        file: 'd.txt',
        branch: 'master',
      });

      commits = await gitService.getCommits('master', 10);
      commit1 = commits.find((c: Commit) => c.message === 'commit 1');
      let commit3 = commits.find((c: Commit) => c.message === 'commit 3');

      // Move c.txt from commit 3 to commit 1
      await gitService.moveChanges({
        sourceCommit: commit3!.hash,
        targetCommit: commit1!.hash,
        file: 'c.txt',
        branch: 'master',
      });

      commits = await gitService.getCommits('master', 10);
      commit1 = commits.find((c: Commit) => c.message === 'commit 1');
      let commit2 = commits.find((c: Commit) => c.message === 'commit 2');

      // Move b.txt from commit 2 to commit 1
      await gitService.moveChanges({
        sourceCommit: commit2!.hash,
        targetCommit: commit1!.hash,
        file: 'b.txt',
        branch: 'master',
      });

      // All files should now be in commit 1
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        files: {
          'a.txt': 'a\n',
          'b.txt': 'b\n',
          'c.txt': 'c\n',
          'd.txt': 'd\n',
          'e.txt': 'e\n',
        },
      });

      // Verify all files appear in commit 1
      commits = await gitService.getCommits('master', 10);
      commit1 = commits.find((c: Commit) => c.message === 'commit 1');
      const commit1Files = await gitService.getCommitFiles(commit1!.hash);
      expect(commit1Files.map((f: { path: string }) => f.path).sort()).toEqual(['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt']);
    });

    test('MC-203: Large file with many lines - move specific lines', async () => {
      // Create a file with 100 lines
      const lines: string[] = [];
      for (let i = 1; i <= 100; i++) {
        lines.push(`line${i}`);
      }
      const baseContent = lines.join('\n') + '\n';

      // Add 5 more lines in commit 2
      const newLines = ['newA', 'newB', 'newC', 'newD', 'newE'];
      const newContent = baseContent + newLines.join('\n') + '\n';

      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'large.txt', content: baseContent }] },
        { message: 'commit 2', files: [{ path: 'large.txt', content: baseContent + 'intermediate\n' }] },
        { message: 'commit 3', files: [{ path: 'large.txt', content: baseContent + 'intermediate\n' + newLines.join('\n') + '\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move just newB and newD from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'large.txt',
        branch: 'master',
        changes: [
          { type: 'addition', content: 'newB' },
          { type: 'addition', content: 'newD' },
        ],
      });

      const history = await getFileHistoryContents(gitService, 'large.txt');
      expect(history[1].content).toContain('newB');
      expect(history[1].content).toContain('newD');
      expect(history[1].content).not.toContain('newA');
      expect(history[1].content).not.toContain('newC');
      expect(history[1].content).not.toContain('newE');
    });

    test('MC-204: Move creates then moves file in same session', async () => {
      // Simulate a scenario where user creates a file then immediately moves it
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'base.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'new.txt', content: 'created\n' }] },
        { message: 'commit 4', files: [{ path: 'new.txt', content: 'created\nmodified\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the file creation from commit 3 to commit 2
      await gitService.moveChanges({
        sourceCommit: hashes[1], // commit 3
        targetCommit: hashes[2], // commit 2
        file: 'new.txt',
        branch: 'master',
      });

      // Now the modification in commit 4 should still work
      const history = await getFileHistoryContents(gitService, 'new.txt');
      expect(history[2].content).toBe('created\n'); // commit 2 now has the file
      expect(history[0].content).toBe('created\nmodified\n'); // HEAD still has modification
    });

    test('MC-205: Interleaved changes to multiple files', async () => {
      // Complex scenario: two files with interleaved changes
      const fixture = await createTestRepo([
        { message: 'initial', files: [
          { path: 'a.txt', content: 'a1\n' },
          { path: 'b.txt', content: 'b1\n' },
        ]},
        { message: 'update a', files: [{ path: 'a.txt', content: 'a1\na2\n' }] },
        { message: 'update b', files: [{ path: 'b.txt', content: 'b1\nb2\n' }] },
        { message: 'update a again', files: [{ path: 'a.txt', content: 'a1\na2\na3\n' }] },
        { message: 'update b again', files: [{ path: 'b.txt', content: 'b1\nb2\nb3\n' }] },
        { message: 'update both', files: [
          { path: 'a.txt', content: 'a1\na2\na3\na4\n' },
          { path: 'b.txt', content: 'b1\nb2\nb3\nb4\n' },
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move a4 and b4 from the last commit to the initial commit
      await gitService.moveChanges({
        sourceCommit: hashes[0], // update both
        targetCommit: hashes[5], // initial
        files: ['a.txt', 'b.txt'],
        branch: 'master',
      });

      // Verify both files' changes are now in initial commit
      const historyA = await getFileHistoryContents(gitService, 'a.txt');
      const historyB = await getFileHistoryContents(gitService, 'b.txt');

      expect(historyA[5].content).toContain('a4'); // initial now has a4
      expect(historyB[5].content).toContain('b4'); // initial now has b4
    });

    test('MC-206: Move deletion of file that was just created', async () => {
      // Create and delete a file in consecutive commits
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'base.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'temp.txt', content: 'temporary\n' }] },
        { message: 'commit 3', files: [{ path: 'temp.txt', content: null }] }, // delete
        { message: 'commit 4', files: [{ path: 'base.txt', content: 'base\nline4\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the deletion from commit 3 to commit 2 (effectively, the file never exists)
      await gitService.moveChanges({
        sourceCommit: hashes[1], // commit 3 (deletion)
        targetCommit: hashes[2], // commit 2 (creation)
        file: 'temp.txt',
        branch: 'master',
      });

      // The file should effectively never have existed
      const history = await getFileHistoryContents(gitService, 'temp.txt');
      // temp.txt should be null in all commits
      history.forEach(h => {
        expect(h.content).toBe(null);
      });
    });

    test('MC-207: Move with very short commit messages', async () => {
      const fixture = await createTestRepo([
        { message: 'a', files: [{ path: 'file.txt', content: 'a\n' }] },
        { message: 'b', files: [{ path: 'file.txt', content: 'a\nb\n' }] },
        { message: 'c', files: [{ path: 'file.txt', content: 'a\nb\nc\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['c', 'b', 'a'],
        files: { 'file.txt': 'a\nb\nc\n' },
      });
    });

    test('MC-208: Move with very long commit messages', async () => {
      const longMessage = 'This is a very long commit message that describes in great detail what changes were made to the codebase including all the files that were modified and why those changes were necessary for the overall functionality of the application to work correctly';

      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'a\n' }] },
        { message: longMessage, files: [{ path: 'file.txt', content: 'a\nb\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'a\nb\nc\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: ['commit 3', longMessage, 'commit 1'],
        files: { 'file.txt': 'a\nb\nc\n' },
      });
    });

    test('MC-209: Rapid successive moves without waiting', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'a.txt', content: 'a\n' }] },
        { message: 'commit 4', files: [{ path: 'b.txt', content: 'b\n' }] },
        { message: 'commit 5', files: [{ path: 'c.txt', content: 'c\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Perform moves sequentially (can't do parallel as hashes change)
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 5
        targetCommit: hashes[3], // commit 2
        file: 'c.txt',
        branch: 'master',
      });

      let commits = await gitService.getCommits('master', 10);
      let commit4 = commits.find((c: Commit) => c.message === 'commit 4');
      let commit2 = commits.find((c: Commit) => c.message === 'commit 2');

      await gitService.moveChanges({
        sourceCommit: commit4!.hash,
        targetCommit: commit2!.hash,
        file: 'b.txt',
        branch: 'master',
      });

      commits = await gitService.getCommits('master', 10);
      let commit3 = commits.find((c: Commit) => c.message === 'commit 3');
      commit2 = commits.find((c: Commit) => c.message === 'commit 2');

      await gitService.moveChanges({
        sourceCommit: commit3!.hash,
        targetCommit: commit2!.hash,
        file: 'a.txt',
        branch: 'master',
      });

      // All three files should now be in commit 2
      commits = await gitService.getCommits('master', 10);
      commit2 = commits.find((c: Commit) => c.message === 'commit 2');
      const commit2Files = await gitService.getCommitFiles(commit2!.hash);

      expect(commit2Files.map((f: { path: string }) => f.path).sort()).toEqual(['a.txt', 'b.txt', 'c.txt', 'file.txt']);
    });

    test('MC-210: Move with binary-like content (base64 encoded)', async () => {
      // Simulate binary content by using base64-like strings
      const binaryLike = 'SGVsbG8gV29ybGQhIFRoaXMgaXMgYSBiYXNlNjQgZW5jb2RlZCBzdHJpbmc=\n';

      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'data.b64', content: 'initial\n' }] },
        { message: 'commit 2', files: [{ path: 'data.b64', content: 'initial\nmore\n' }] },
        { message: 'commit 3', files: [{ path: 'data.b64', content: `initial\nmore\n${binaryLike}` }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'data.b64',
        branch: 'master',
      });

      const history = await getFileHistoryContents(gitService, 'data.b64');
      expect(history[1].content).toContain(binaryLike.trim());
    });

    test('MC-211: Move file with exact same content added in different commits', async () => {
      // What if the EXACT same line is added in multiple commits?
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nsame-line\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nsame-line\nother\n' }] },
        { message: 'commit 4', files: [{ path: 'file.txt', content: 'base\nsame-line\nother\nsame-line\n' }] }, // same-line added again!
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Move the second "same-line" addition from commit 4 to commit 3
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 4
        targetCommit: hashes[1], // commit 3
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'same-line' }],
      });

      const history = await getFileHistoryContents(gitService, 'file.txt');
      // Final content should have 2 "same-line" occurrences
      const finalContent = history[0].content!;
      const count = (finalContent.match(/same-line/g) || []).length;
      expect(count).toBe(2);
    });

    test('MC-212: Move entire commit worth of changes using fileChanges API', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [
          { path: 'a.txt', content: 'a1\n' },
          { path: 'b.txt', content: 'b1\n' },
        ]},
        { message: 'commit 2', files: [
          { path: 'a.txt', content: 'a1\na2\n' },
          { path: 'b.txt', content: 'b1\nb2\n' },
        ]},
        { message: 'commit 3', files: [
          { path: 'a.txt', content: 'a1\na2\na3\n' },
          { path: 'b.txt', content: 'b1\nb2\nb3\n' },
          { path: 'c.txt', content: 'c1\n' },
        ]},
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Use fileChanges API to move all files from commit 3
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        branch: 'master',
        fileChanges: [
          { file: 'a.txt' },
          { file: 'b.txt' },
          { file: 'c.txt' },
        ],
      });

      // All changes should now be in commit 2
      const commits = await gitService.getCommits('master', 10);
      const commit2 = commits.find((c: Commit) => c.message === 'commit 2');
      const commit2Files = await gitService.getCommitFiles(commit2!.hash);

      expect(commit2Files.map((f: { path: string }) => f.path).sort()).toEqual(['a.txt', 'b.txt', 'c.txt']);
    });
  });

  describe('Edge Cases', () => {
    test('MC-031: Commit count unchanged after move', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nline2\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[1],
        file: 'file.txt',
        branch: 'master',
        changes: [{ type: 'addition', content: 'line3' }],
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        commitMessages: [
          'commit 3',
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': 'base\nline2\nline3\n',
        },
      });
    });

    test('MC-040: Throws error when no file or files specified', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // No file or files specified - should throw
      await expect(
        gitService.moveChanges({
          sourceCommit: hashes[0],
          targetCommit: hashes[1],
          branch: 'master',
          // missing: file, files, or fileChanges
        })
      ).rejects.toThrow();
    });

    test('MC-041: Support short commit hashes', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'base\nline2\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      // Use short hashes (7 characters)
      const shortSource = hashes[0].substring(0, 7);
      const shortTarget = hashes[1].substring(0, 7);

      await gitService.moveChanges({
        sourceCommit: shortSource,
        targetCommit: shortTarget,
        file: 'file.txt',
        branch: 'master',
      });

      await assertRepoState(gitService, repoPath, {
        commitCount: 3,
        files: { 'file.txt': 'base\nline2\nline3\n' },
      });
    });

    test('MC-042: Rollback on failure restores original state', async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'base\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'base\nline2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      const originalContent = 'base\nline2\n';

      // Try to move with an invalid source commit
      try {
        await gitService.moveChanges({
          sourceCommit: 'invalid-hash-that-does-not-exist',
          targetCommit: hashes[1],
          file: 'file.txt',
          branch: 'master',
          changes: [{ type: 'addition', content: 'nonexistent' }],
        });
      } catch (e) {
        // Expected to fail
      }

      // Repository should be restored to original state
      await assertRepoState(gitService, repoPath, {
        commitCount: 2,
        commitMessages: [
          'commit 2',
          'commit 1',
        ],
        files: {
          'file.txt': originalContent,
        },
      });
    });
  });
});
