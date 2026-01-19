/**
 * Integration tests for read operations (getCommits, getBranches, getCommitFiles, etc.)
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import simpleGit from 'simple-git';
import {
  createTestRepo,
  cleanupTempDir,
} from '../helpers/repo-helper';
import GitService from '../../src/git-service';

describe('Read Operations', () => {
  let repoPath: string;
  let gitService: GitService;
  let hashes: string[];

  afterEach(() => {
    cleanupTempDir(repoPath);
  });

  describe('isGitRepository', () => {
    test('RO-001: Returns true for valid git repository', async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [{ path: 'file.txt', content: 'content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;

      const result = await gitService.isGitRepository();
      expect(result).toBe(true);
    });

    test('RO-002: Returns false for non-git directory', async () => {
      // Create a temp dir without git init
      repoPath = path.join(os.tmpdir(), `git-test-${Date.now()}`);
      fs.mkdirSync(repoPath, { recursive: true });
      gitService = new GitService(repoPath);

      const result = await gitService.isGitRepository();
      expect(result).toBe(false);
    });
  });

  describe('isRootCommit', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'root commit', files: [{ path: 'file.txt', content: 'initial\n' }] },
        { message: 'second commit', files: [{ path: 'file.txt', content: 'updated\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes; // [second, root]
    });

    test('RO-010: Returns true for root commit', async () => {
      const result = await gitService.isRootCommit(hashes[1]);
      expect(result).toBe(true);
    });

    test('RO-011: Returns false for non-root commit', async () => {
      const result = await gitService.isRootCommit(hashes[0]);
      expect(result).toBe(false);
    });
  });

  describe('getParentOrRoot', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'root commit', files: [{ path: 'file.txt', content: 'initial\n' }] },
        { message: 'second commit', files: [{ path: 'file.txt', content: 'updated\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('RO-020: Returns --root for root commit', async () => {
      const result = await gitService.getParentOrRoot(hashes[1]);
      expect(result).toBe('--root');
    });

    test('RO-021: Returns parent hash for non-root commit', async () => {
      const result = await gitService.getParentOrRoot(hashes[0]);
      expect(result).toBe(hashes[1]);
    });
  });

  describe('getBranches', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [{ path: 'file.txt', content: 'content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
    });

    test('RO-030: Returns list of branches including master/main', async () => {
      const branches = await gitService.getBranches();
      expect(branches.length).toBeGreaterThanOrEqual(1);
      expect(branches.some(b => b.current === true)).toBe(true);
    });

    test('RO-031: Detects multiple branches', async () => {
      // Create another branch
      const git = simpleGit(gitService.repoPath);
      await git.branch(['test-branch']);

      const branches = await gitService.getBranches();
      expect(branches.length).toBe(2);
      expect(branches.some(b => b.name === 'test-branch')).toBe(true);
    });
  });

  describe('getCurrentBranch', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [{ path: 'file.txt', content: 'content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
    });

    test('RO-040: Returns current branch name', async () => {
      const branch = await gitService.getCurrentBranch();
      expect(branch).not.toBeNull();
      expect(typeof branch).toBe('string');
      expect(branch!.length).toBeGreaterThan(0);
    });

    test('RO-041: Returns null or short hash in detached HEAD state', async () => {
      const commits = await gitService.getCommits();
      const git = simpleGit(gitService.repoPath);
      await git.checkout(['--detach', commits[0].hash]);

      const branch = await gitService.getCurrentBranch();
      // In detached HEAD state, simple-git may return null, a short hash, or a string starting with '('
      // The important thing is it's not a regular branch name
      const isDetachedIndicator = branch === null ||
        /^[0-9a-f]{7,}$/.test(branch) ||
        branch.startsWith('(');
      expect(isDetachedIndicator).toBe(true);
    });
  });

  describe('getCommits', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'v1\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'v2\n' }] },
        { message: 'commit 3', files: [{ path: 'file.txt', content: 'v3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('RO-050: Returns commits in newest-first order', async () => {
      const commits = await gitService.getCommits();

      expect(commits.length).toBe(3);
      expect(commits[0].message).toBe('commit 3');
      expect(commits[1].message).toBe('commit 2');
      expect(commits[2].message).toBe('commit 1');
    });

    test('RO-051: Includes file change stats', async () => {
      const commits = await gitService.getCommits();

      // Each commit modifies 1 file
      expect(commits[0].filesChanged).toBe(1);
      expect(commits[0].insertions).toBeGreaterThanOrEqual(0);
      expect(commits[0].deletions).toBeGreaterThanOrEqual(0);
    });

    test('RO-052: Respects maxCount parameter', async () => {
      const commits = await gitService.getCommits(null, 2);
      expect(commits.length).toBe(2);
    });

    test('RO-053: Empty commit has filesChanged = 0', async () => {
      // Create an empty commit
      const git = simpleGit(gitService.repoPath);
      await git.raw(['commit', '--allow-empty', '-m', 'empty commit']);

      const commits = await gitService.getCommits();
      expect(commits[0].message).toBe('empty commit');
      expect(commits[0].filesChanged).toBe(0);
    });
  });

  describe('getCommitFiles', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [
          { path: 'file1.txt', content: 'content1\n' },
          { path: 'file2.txt', content: 'content2\n' },
        ]},
        { message: 'modify one', files: [{ path: 'file1.txt', content: 'modified\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('RO-060: Returns files changed in commit', async () => {
      const files = await gitService.getCommitFiles(hashes[0]);

      expect(files.length).toBe(1);
      expect(files[0].path).toBe('file1.txt');
      expect(files[0].status).toBe('modified');
    });

    test('RO-061: Includes additions/deletions stats', async () => {
      const files = await gitService.getCommitFiles(hashes[0]);

      expect(files[0].additions).toBeGreaterThanOrEqual(0);
      expect(files[0].deletions).toBeGreaterThanOrEqual(0);
    });

    test('RO-062: Detects added files', async () => {
      const files = await gitService.getCommitFiles(hashes[1]);

      expect(files.length).toBe(2);
      expect(files.every(f => f.status === 'added')).toBe(true);
    });

    test('RO-063: Detects deleted files', async () => {
      // Delete a file
      fs.unlinkSync(path.join(repoPath, 'file2.txt'));
      const git = simpleGit(gitService.repoPath);
      await git.add('-A');
      await git.commit('delete file2');

      const commits = await gitService.getCommits();
      const files = await gitService.getCommitFiles(commits[0].hash);

      expect(files.length).toBe(1);
      expect(files[0].path).toBe('file2.txt');
      expect(files[0].status).toBe('deleted');
    });
  });

  describe('getFileDiff', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [{ path: 'file.txt', content: 'line1\nline2\n' }] },
        { message: 'modify', files: [{ path: 'file.txt', content: 'line1\nline2\nline3\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('RO-070: Returns diff for file', async () => {
      const diff = await gitService.getFileDiff(hashes[0], 'file.txt');

      expect(diff).toContain('line3');
      expect(diff).toContain('+');
    });
  });

  describe('getFileContents', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [{ path: 'file.txt', content: 'old content\n' }] },
        { message: 'modify', files: [{ path: 'file.txt', content: 'new content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;
    });

    test('RO-080: Returns old and new content for modified file', async () => {
      const { oldContent, newContent } = await gitService.getFileContents(hashes[0], 'file.txt', 'modified');

      expect(oldContent).toBe('old content\n');
      expect(newContent).toBe('new content\n');
    });

    test('RO-081: Returns empty oldContent for added file', async () => {
      const { oldContent, newContent } = await gitService.getFileContents(hashes[1], 'file.txt', 'added');

      expect(oldContent).toBe('');
      expect(newContent).toBe('old content\n');
    });
  });

  describe('checkoutBranch', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'initial', files: [{ path: 'file.txt', content: 'content\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;

      // Create a second branch
      const git = simpleGit(gitService.repoPath);
      await git.branch(['other-branch']);
    });

    test('RO-090: Switches to specified branch', async () => {
      await gitService.checkoutBranch('other-branch');

      const currentBranch = await gitService.getCurrentBranch();
      expect(currentBranch).toBe('other-branch');
    });
  });

  describe('abortRebase', () => {
    beforeEach(async () => {
      const fixture = await createTestRepo([
        { message: 'commit 1', files: [{ path: 'file.txt', content: 'v1\n' }] },
        { message: 'commit 2', files: [{ path: 'file.txt', content: 'v2\n' }] },
      ]);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
    });

    test('RO-100: isRebaseInProgress returns false when no rebase', () => {
      const result = gitService.isRebaseInProgress();
      expect(result).toBe(false);
    });
  });
});
