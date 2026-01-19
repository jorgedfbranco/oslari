/**
 * Test helpers for creating and managing test git repositories
 */

import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import simpleGit, { SimpleGit, StatusResult } from 'simple-git';
import GitService from '../../src/git-service';
import type { Commit, FileChange } from '../../src/types';

interface CommitSpec {
  message: string;
  files: Array<{ path: string; content: string | null }>;
}

interface TestRepoResult {
  repoPath: string;
  gitService: GitService;
  hashes: string[];
}

interface RepoSnapshot {
  commitCount: number;
  commitMessages: string[];
  trackedFiles: string[];
  files: string[];
  fileContents: Record<string, string | null>;
  untrackedFiles: string[];
  stagedFiles: string[];
  modifiedFiles: string[];
  isClean: boolean;
  inProgressOps: InProgressOps;
}

interface InProgressOps {
  rebaseInProgress: boolean;
  cherryPickInProgress: boolean;
  mergeInProgress: boolean;
  bisectInProgress: boolean;
  revertInProgress: boolean;
}

interface ExpectedState {
  commitCount?: number;
  commitMessages?: string[];
  files?: Record<string, string>;
}

interface FileHistoryEntry {
  message: string;
  content: string | null;
}

/**
 * Creates a temporary directory for a test repository
 */
export function createTempDir(): string {
  const tempDir = path.join(os.tmpdir(), `git-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
  fs.mkdirSync(tempDir, { recursive: true });
  return tempDir;
}

/**
 * Removes a temporary directory and all its contents
 */
export function cleanupTempDir(dirPath: string | null): void {
  if (dirPath && dirPath.includes('git-test-') && fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }
}

/**
 * Creates a test repository with a specified commit structure
 */
export async function createTestRepo(commits: CommitSpec[]): Promise<TestRepoResult> {
  const repoPath = createTempDir();
  const git = simpleGit(repoPath);

  // Initialize repo
  await git.init();
  await git.addConfig('user.email', 'test@test.com');
  await git.addConfig('user.name', 'Test User');
  // Ensure consistent LF line endings on Windows
  await git.addConfig('core.autocrlf', 'false');
  await git.addConfig('core.eol', 'lf');

  const hashes: string[] = [];

  for (const commit of commits) {
    // Write files
    for (const file of commit.files) {
      const filePath = path.join(repoPath, file.path);
      const fileDir = path.dirname(filePath);

      if (!fs.existsSync(fileDir)) {
        fs.mkdirSync(fileDir, { recursive: true });
      }

      if (file.content === null) {
        // Delete the file
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } else {
        fs.writeFileSync(filePath, file.content);
      }
    }

    // Stage and commit
    await git.add('-A');
    if (commit.files.length === 0) {
      await git.raw(['commit', '--allow-empty', '-m', commit.message]);
    } else {
      await git.commit(commit.message);
    }

    // Get the commit hash
    const log = await git.log({ maxCount: 1 });
    if (log.latest) {
      hashes.push(log.latest.hash);
    }
  }

  const gitService = new GitService(repoPath);

  // Save initial HEAD snapshot (like the app does when opening a repository)
  await gitService.saveHeadSnapshot('Opened repository');

  // Return hashes in reverse order (newest first, like git log)
  return {
    repoPath,
    gitService,
    hashes: hashes.reverse()
  };
}

/**
 * Creates Fixture A: Linear history with 5 commits (additions only)
 */
export async function createFixtureA(): Promise<TestRepoResult> {
  return createTestRepo([
    { message: 'commit 1: create file', files: [{ path: 'file.txt', content: 'line1\n' }] },
    { message: 'commit 2: add line2', files: [{ path: 'file.txt', content: 'line1\nline2\n' }] },
    { message: 'commit 3: add line3', files: [{ path: 'file.txt', content: 'line1\nline2\nline3\n' }] },
    { message: 'commit 4: add line4', files: [{ path: 'file.txt', content: 'line1\nline2\nline3\nline4\n' }] },
    { message: 'commit 5: add line5', files: [{ path: 'file.txt', content: 'line1\nline2\nline3\nline4\nline5\n' }] },
  ]);
}

/**
 * Creates Fixture B: Linear history with mixed changes (additions and deletions)
 */
export async function createFixtureB(): Promise<TestRepoResult> {
  return createTestRepo([
    { message: 'commit 1: create with lineA', files: [{ path: 'file.txt', content: 'lineA\n' }] },
    { message: 'commit 2: add lineB', files: [{ path: 'file.txt', content: 'lineA\nlineB\n' }] },
    { message: 'commit 3: delete lineA, add lineC', files: [{ path: 'file.txt', content: 'lineB\nlineC\n' }] },
    { message: 'commit 4: add lineD', files: [{ path: 'file.txt', content: 'lineB\nlineC\nlineD\n' }] },
    { message: 'commit 5: add lineE, delete lineB', files: [{ path: 'file.txt', content: 'lineC\nlineD\nlineE\n' }] },
  ]);
}

/**
 * Creates Fixture C: Multi-file commits
 */
export async function createFixtureC(): Promise<TestRepoResult> {
  return createTestRepo([
    { message: 'commit 1: add a.txt', files: [{ path: 'a.txt', content: 'file a content\n' }] },
    { message: 'commit 2: add b.txt', files: [{ path: 'b.txt', content: 'file b content\n' }] },
    { message: 'commit 3: modify both', files: [
      { path: 'a.txt', content: 'file a content\nmore a content\n' },
      { path: 'b.txt', content: 'file b content\nmore b content\n' }
    ]},
  ]);
}

// ============ Assertion Helpers ============

/**
 * Gets the current commit count on the branch
 */
export async function getCommitCount(gitService: GitService): Promise<number> {
  const commits = await gitService.getCommits(null, 500);
  return commits.length;
}

/**
 * Gets the commit hashes in order (newest first)
 */
export async function getCommitHashes(gitService: GitService): Promise<string[]> {
  const commits = await gitService.getCommits(null, 500);
  return commits.map((c: Commit) => c.hash);
}

/**
 * Gets the commit messages in order (newest first)
 */
export async function getCommitMessages(gitService: GitService): Promise<string[]> {
  const commits = await gitService.getCommits(null, 500);
  return commits.map((c: Commit) => c.message);
}

/**
 * Gets the content of a file in the working directory
 */
export function getFileContent(repoPath: string, filePath: string): string | null {
  const fullPath = path.join(repoPath, filePath);
  if (!fs.existsSync(fullPath)) {
    return null;
  }
  return fs.readFileSync(fullPath, 'utf8');
}

/**
 * Gets the content of a file at a specific commit
 */
export async function getFileContentAtCommit(gitService: GitService, commitHash: string, filePath: string): Promise<string | null> {
  const git = simpleGit(gitService.repoPath);
  try {
    return await git.show([`${commitHash}:${filePath}`]);
  } catch {
    return null; // File doesn't exist at this commit
  }
}

/**
 * Checks if a rebase is in progress
 */
export function isRebaseInProgress(gitService: GitService): boolean {
  return gitService.isRebaseInProgress();
}

/**
 * Gets the diff stats for a commit (what files changed, additions/deletions)
 */
export async function getCommitChanges(gitService: GitService, commitHash: string): Promise<FileChange[]> {
  return gitService.getCommitFiles(commitHash);
}

/**
 * Verifies no rebase is in progress and working directory is clean
 */
export async function verifyCleanState(gitService: GitService): Promise<{ clean: boolean; rebaseInProgress: boolean }> {
  const git = simpleGit(gitService.repoPath);
  const status = await git.status();
  return {
    clean: status.isClean(),
    rebaseInProgress: gitService.isRebaseInProgress()
  };
}

/**
 * Checks for any in-progress git operations (rebase, cherry-pick, merge, bisect, etc.)
 */
export function checkInProgressOperations(repoPath: string): InProgressOps {
  const gitDir = path.join(repoPath, '.git');
  return {
    rebaseInProgress: fs.existsSync(path.join(gitDir, 'rebase-merge')) ||
                      fs.existsSync(path.join(gitDir, 'rebase-apply')),
    cherryPickInProgress: fs.existsSync(path.join(gitDir, 'CHERRY_PICK_HEAD')),
    mergeInProgress: fs.existsSync(path.join(gitDir, 'MERGE_HEAD')),
    bisectInProgress: fs.existsSync(path.join(gitDir, 'BISECT_LOG')),
    revertInProgress: fs.existsSync(path.join(gitDir, 'REVERT_HEAD')),
  };
}

/**
 * Lists all untracked files in the repository
 */
export async function listUntrackedFiles(repoPath: string): Promise<string[]> {
  const git = simpleGit(repoPath);
  const status: StatusResult = await git.status();
  return status.not_added.concat(status.files.filter(f => f.index === '?').map(f => f.path));
}

/**
 * Lists all tracked files in the repository
 */
export async function listTrackedFiles(repoPath: string): Promise<string[]> {
  const git = simpleGit(repoPath);
  const result = await git.raw(['ls-files']);
  return result.trim().split('\n').filter(f => f.length > 0).sort();
}

/**
 * Gets a complete snapshot of the repository state for assertions
 */
export async function getRepoSnapshot(gitService: GitService, repoPath: string): Promise<RepoSnapshot> {
  const git = simpleGit(repoPath);
  const commits = await gitService.getCommits(null, 500);
  const trackedFiles = await listTrackedFiles(repoPath);
  const status = await git.status();
  const inProgressOps = checkInProgressOperations(repoPath);

  const fileContents: Record<string, string | null> = {};
  for (const file of trackedFiles) {
    fileContents[file] = getFileContent(repoPath, file);
  }

  // Get untracked files (excluding .git directory)
  const untrackedFiles = status.not_added.filter(f => !f.startsWith('.git'));

  return {
    commitCount: commits.length,
    commitMessages: commits.map((c: Commit) => c.message),
    trackedFiles,
    files: trackedFiles, // alias for backwards compatibility
    fileContents,
    untrackedFiles,
    stagedFiles: status.staged,
    modifiedFiles: status.modified,
    isClean: status.isClean(),
    inProgressOps
  };
}

/**
 * Asserts the complete repository state matches expectations
 */
export async function assertRepoState(gitService: GitService, repoPath: string, expected: ExpectedState): Promise<void> {
  const snapshot = await getRepoSnapshot(gitService, repoPath);

  // ========== CLEANLINESS ASSERTIONS ==========

  // Assert working directory is clean (no uncommitted changes)
  expect(snapshot.isClean).toBe(true);

  // Assert no staged files waiting to be committed
  expect(snapshot.stagedFiles).toEqual([]);

  // Assert no modified files
  expect(snapshot.modifiedFiles).toEqual([]);

  // Assert no untracked files/artifacts left behind
  expect(snapshot.untrackedFiles).toEqual([]);

  // Assert no git operations in progress
  expect(snapshot.inProgressOps.rebaseInProgress).toBe(false);
  expect(snapshot.inProgressOps.cherryPickInProgress).toBe(false);
  expect(snapshot.inProgressOps.mergeInProgress).toBe(false);
  expect(snapshot.inProgressOps.bisectInProgress).toBe(false);
  expect(snapshot.inProgressOps.revertInProgress).toBe(false);

  // ========== CONTENT ASSERTIONS ==========

  // Assert commit count
  if (expected.commitCount !== undefined) {
    expect(snapshot.commitCount).toBe(expected.commitCount);
  }

  // Assert commit messages
  if (expected.commitMessages !== undefined) {
    expect(snapshot.commitMessages).toEqual(expected.commitMessages);
  }

  // Assert files and their contents
  if (expected.files !== undefined) {
    const expectedFiles = Object.keys(expected.files).sort();
    expect(snapshot.trackedFiles).toEqual(expectedFiles);

    for (const [file, content] of Object.entries(expected.files)) {
      expect(snapshot.fileContents[file]).toBe(content);
    }
  }
}

/**
 * Gets file content at each commit in history
 */
export async function getFileHistoryContents(gitService: GitService, filePath: string): Promise<FileHistoryEntry[]> {
  const commits = await gitService.getCommits(null, 500);
  const git = simpleGit(gitService.repoPath);
  const history: FileHistoryEntry[] = [];

  for (const commit of commits) {
    let content: string | null = null;
    try {
      content = await git.show([`${commit.hash}:${filePath}`]);
    } catch {
      // File doesn't exist at this commit
    }
    history.push({ message: commit.message, content });
  }

  return history;
}
