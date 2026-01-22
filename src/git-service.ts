import simpleGit, { SimpleGit, ResetMode } from 'simple-git';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import * as os from 'os';
import { execSync } from 'child_process';

import type {
  Commit,
  CommitMetadata,
  TreeEntry,
  FileChange,
  HeadHistoryEntry,
  BranchInfo,
  MoveChange,
  RewriteMethod,
  CommitFindResult,
} from './types';

// Available rewrite methods
export const REWRITE_METHODS = {
  CHERRY_PICK: 'cherry-pick' as const,
  FAST_IMPORT: 'fast-import' as const,
  PLUMBING: 'plumbing' as const,
};

type RewriteMethodsType = typeof REWRITE_METHODS;

// Internal types
interface CommitWithStats extends Commit {
  shortHash: string;
  body: string;
  filesChanged: number;
  insertions: number;
  deletions: number;
}

interface LineContext {
  before: string[];
  after: string[];
}

interface DiffChange {
  content: string;
  contextBefore: string[];
  contextAfter: string[];
  originalIndex?: number;
}

interface LineDiffResult {
  additions: DiffChange[];
  deletions: DiffChange[];
}

interface FileSpec {
  file: string;
  changes: MoveChange[] | null;
}

interface MovePlanItem {
  file: string;
  additions: DiffChange[];
  deletions: DiffChange[];
  isWholeFileAdd: boolean;
  isWholeFileDelete: boolean;
  isWholeFileModification: boolean;
  sourceContent: string | null;
  sourceParentContent: string | null;
}

interface ContentEdit {
  originalHash: string;
  position: number;
  files: Map<string, string | null>;
  type: 'source' | 'target' | 'intermediate';
}

interface SourceMovePlan {
  sourceCommit: string;
  sourceIndex: number;
  movePlan: MovePlanItem[];
}

interface MoveChangesParams {
  sourceCommit?: string;
  targetCommit: string;
  file?: string;
  files?: string[];
  fileChanges?: Array<{ file: string; changes?: MoveChange[] }>;
  branch: string;
  changes?: MoveChange[];
  sources?: Array<{ sourceCommit: string; fileChanges: Array<{ file: string; changes?: MoveChange[] }> }>;
  preserveOriginalAuthor?: boolean;
}

type LogCallback = (command: string, output: string, isError: boolean, duration: number | null) => void;

export type ProgressCallback = (message: string, progress: number | null) => void;

export class GitService {
  public readonly repoPath: string;
  private logCallback: LogCallback | null;
  private progressCallback: ProgressCallback | null;
  private appDataPath: string | null;
  private git: SimpleGit;
  private rewriteMethod: RewriteMethod;
  private headHistory: HeadHistoryEntry[];
  private headHistoryLoaded: boolean;
  private redoStack: HeadHistoryEntry[];

  constructor(repoPath: string, logCallback: LogCallback | null = null, appDataPath: string | null = null) {
    this.repoPath = repoPath;
    this.logCallback = logCallback;
    this.progressCallback = null;
    this.appDataPath = appDataPath;
    this.git = simpleGit(repoPath);
    this.rewriteMethod = REWRITE_METHODS.FAST_IMPORT;
    this.headHistory = [];
    this.headHistoryLoaded = false;
    this.redoStack = [];
  }

  /**
   * Set the progress callback for tracking operation progress
   */
  setProgressCallback(callback: ProgressCallback | null): void {
    this.progressCallback = callback;
  }

  /**
   * Report progress if callback is set
   */
  private reportProgress(message: string, progress: number | null): void {
    if (this.progressCallback) {
      this.progressCallback(message, progress);
    }
  }

  /**
   * Get the path to the HEAD history file for this repo
   */
  getHeadHistoryFilePath(): string | null {
    if (!this.appDataPath) return null;

    const repoHash = crypto.createHash('md5').update(this.repoPath).digest('hex');
    const appDataRoaming = path.dirname(this.appDataPath);
    const historyDir = path.join(appDataRoaming, '.oslari', 'head-history');

    if (!fs.existsSync(historyDir)) {
      fs.mkdirSync(historyDir, { recursive: true });
    }

    return path.join(historyDir, `${repoHash}.json`);
  }

  /**
   * Load HEAD history from file
   */
  loadHeadHistoryFromFile(): void {
    if (this.headHistoryLoaded) return;
    try {
      const filePath = this.getHeadHistoryFilePath();
      if (filePath && fs.existsSync(filePath)) {
        const data = fs.readFileSync(filePath, 'utf8');
        this.headHistory = JSON.parse(data) as HeadHistoryEntry[];
      }
      this.headHistoryLoaded = true;
    } catch (error) {
      console.error('Failed to load HEAD history from file:', error);
      this.headHistory = [];
      this.headHistoryLoaded = true;
    }
  }

  /**
   * Persist HEAD history to file
   */
  persistHeadHistory(): void {
    try {
      const filePath = this.getHeadHistoryFilePath();
      if (!filePath) return;
      fs.writeFileSync(filePath, JSON.stringify(this.headHistory, null, 2));
    } catch (error) {
      console.error('Failed to persist HEAD history:', error);
    }
  }

  /**
   * Save current HEAD to history with a description
   */
  async saveHeadSnapshot(description: string): Promise<void> {
    try {
      this.loadHeadHistoryFromFile();

      const hash = await this.git.revparse(['HEAD']);
      const timestamp = new Date().toISOString();

      if (this.headHistory.length > 0 && this.headHistory[0].hash === hash.trim()) {
        console.log('[GitService] saveHeadSnapshot: Skipping duplicate hash');
        return;
      }

      this.headHistory.unshift({
        hash: hash.trim(),
        description,
        timestamp,
      });

      if (this.headHistory.length > 50) {
        this.headHistory.pop();
      }

      this.persistHeadHistory();
      console.log('[GitService] saveHeadSnapshot: Saved', description, 'to history, now have', this.headHistory.length, 'entries');
    } catch (error) {
      console.error('Failed to save HEAD snapshot:', error);
    }
  }

  /**
   * Get the custom HEAD history
   */
  getHeadHistory(limit: number = 20): HeadHistoryEntry[] {
    this.loadHeadHistoryFromFile();
    console.log('[GitService] getHeadHistory: headHistory has', this.headHistory.length, 'entries');
    console.log('[GitService] getHeadHistory: headHistoryLoaded =', this.headHistoryLoaded);
    console.log('[GitService] getHeadHistory: filePath =', this.getHeadHistoryFilePath());
    return this.headHistory.slice(0, limit);
  }

  /**
   * Clear HEAD history
   */
  clearHeadHistory(): void {
    this.headHistory = [];
    this.headHistoryLoaded = true;
    this.persistHeadHistory();
  }

  /**
   * Get the redo stack (in-memory only, not persisted)
   */
  getRedoStack(): HeadHistoryEntry[] {
    return [...this.redoStack];
  }

  /**
   * Clear the redo stack
   */
  clearRedoStack(): void {
    this.redoStack = [];
  }

  /**
   * Push an entry to the redo stack
   */
  private pushToRedoStack(entry: HeadHistoryEntry): void {
    this.redoStack.push(entry);
  }

  /**
   * Perform redo operation - restore to the last undone state
   */
  async redo(): Promise<boolean> {
    if (this.redoStack.length === 0) {
      return false;
    }

    const entry = this.redoStack.pop()!;
    return this.execWithLog(`git reset --hard ${entry.hash.substring(0, 7)} (redo)`, async () => {
      await this.git.reset(['--hard', entry.hash]);
      await this.saveHeadSnapshot(`Redo: ${entry.description}`);
      return true;
    });
  }

  /**
   * Set the rewrite method to use for history operations
   */
  setRewriteMethod(method: RewriteMethod): void {
    if (!Object.values(REWRITE_METHODS).includes(method)) {
      throw new Error(`Invalid rewrite method: ${method}. Must be one of: ${Object.values(REWRITE_METHODS).join(', ')}`);
    }
    this.rewriteMethod = method;
  }

  /**
   * Get the current rewrite method
   */
  getRewriteMethod(): RewriteMethod {
    return this.rewriteMethod;
  }

  /**
   * Get available rewrite methods
   */
  static getRewriteMethods(): RewriteMethodsType {
    return REWRITE_METHODS;
  }

  /**
   * Log a git command execution
   */
  log(command: string, output: string = '', isError: boolean = false, duration: number | null = null): void {
    if (this.logCallback) {
      this.logCallback(command, output, isError, duration);
    }
  }

  /**
   * Execute a git command with logging
   */
  async execWithLog<T>(command: string, operation: () => Promise<T>): Promise<T> {
    const startTime = Date.now();
    try {
      const result = await operation();
      const duration = Date.now() - startTime;
      this.log(command, '', false, duration);
      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log(command, errorMessage, true, duration);
      throw error;
    }
  }

  async isGitRepository(): Promise<boolean> {
    try {
      const gitDir = path.join(this.repoPath, '.git');
      return fs.existsSync(gitDir);
    } catch {
      return false;
    }
  }

  /**
   * Find a commit in a list by hash
   */
  findCommitByHash(commits: CommitWithStats[], hash: string): CommitFindResult {
    const index = commits.findIndex(c => c.hash === hash || c.hash.startsWith(hash));
    if (index === -1) {
      return { index: -1, commit: null, fullHash: null };
    }
    return { index, commit: commits[index], fullHash: commits[index].hash };
  }

  /**
   * Find multiple commits by their hashes
   */
  findCommitsByHashes(commits: CommitWithStats[], hashes: string[]): CommitFindResult[] {
    return hashes.map(hash => this.findCommitByHash(commits, hash));
  }

  /**
   * Get full commit metadata for fast-import
   */
  async getCommitMetadata(commitHash: string): Promise<CommitMetadata> {
    const format = '%an|%ae|%at|%cn|%ce|%ct|%P';
    const result = await this.git.raw(['log', '-1', `--format=${format}`, commitHash]);
    const [author, authorEmail, authorDateUnix, committer, committerEmail, committerDateUnix, parentHash] = result.trim().split('|');

    const message = await this.git.raw(['log', '-1', '--format=%B', commitHash]);

    return {
      author,
      authorEmail,
      authorDate: authorDateUnix,
      committer,
      committerEmail,
      committerDate: committerDateUnix,
      message: message.trim(),
      parentHash: parentHash || null,
    };
  }

  /**
   * Get the current git user configuration
   */
  async getCurrentGitUser(): Promise<{ name: string; email: string }> {
    try {
      const name = (await this.git.raw(['config', 'user.name'])).trim();
      const email = (await this.git.raw(['config', 'user.email'])).trim();
      return { name, email };
    } catch {
      return { name: 'Unknown', email: 'unknown@example.com' };
    }
  }

  /**
   * Get all tree entries (files) for a commit
   */
  async getTreeEntries(commitHash: string): Promise<TreeEntry[]> {
    const result = await this.git.raw(['ls-tree', '-r', commitHash]);
    const entries: TreeEntry[] = [];

    for (const line of result.split('\n')) {
      if (!line.trim()) continue;
      const match = line.match(/^(\d+)\s+(\w+)\s+([a-f0-9]+)\t(.+)$/);
      if (match) {
        entries.push({
          mode: match[1],
          type: match[2],
          hash: match[3],
          path: match[4],
        });
      }
    }

    return entries;
  }

  /**
   * Create a blob object from content and return its hash
   */
  async createBlob(content: string): Promise<string> {
    const tempFile = path.join(os.tmpdir(), `git-blob-${Date.now()}-${Math.random().toString(36).substring(7)}`);
    try {
      fs.writeFileSync(tempFile, content);
      const result = await this.git.raw(['hash-object', '-w', tempFile]);
      return result.trim();
    } finally {
      try {
        fs.unlinkSync(tempFile);
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  /**
   * Execute manual rewrite using git fast-import
   */
  async executeManualRewriteFastImport(
    commitsToRewrite: CommitWithStats[],
    edits: ContentEdit[],
    parentOrRoot: string,
    preserveOriginalAuthor: boolean = false
  ): Promise<void> {
    const editMap = new Map<string, Map<string, string | null>>();
    for (const edit of edits) {
      editMap.set(edit.originalHash, edit.files);
    }

    const currentBranch = (await this.getCurrentBranch()) || 'master';
    const currentUser = preserveOriginalAuthor ? null : await this.getCurrentGitUser();
    const currentTimestamp = Math.floor(Date.now() / 1000);

    const blobCache = new Map<string, string>();

    for (const edit of edits) {
      for (const [, newContent] of edit.files) {
        if (newContent !== null && !blobCache.has(newContent)) {
          const blobHash = await this.createBlob(newContent);
          blobCache.set(newContent, blobHash);
        }
      }
    }

    let stream = '';
    let markNum = 1;
    const commitMarks = new Map<string, number>();
    const total = commitsToRewrite.length;

    for (let i = 0; i < commitsToRewrite.length; i++) {
      const commit = commitsToRewrite[i];
      const isFirst = i === 0;

      // Report progress
      const progress = Math.round(((i + 1) / total) * 100);
      this.reportProgress(`Rewriting commits... (${i + 1}/${total})`, progress);

      const metadata = await this.getCommitMetadata(commit.hash);
      const treeEntries = await this.getTreeEntries(commit.hash);
      const fileModifications = editMap.get(commit.hash);

      const modifiedEntries = new Map<string, { mode: string; hash: string }>();
      for (const entry of treeEntries) {
        modifiedEntries.set(entry.path, { mode: entry.mode, hash: entry.hash });
      }

      if (fileModifications) {
        for (const [filePath, newContent] of fileModifications) {
          if (newContent === null) {
            modifiedEntries.delete(filePath);
          } else {
            const blobHash = blobCache.get(newContent)!;
            const existingEntry = modifiedEntries.get(filePath);
            const mode = existingEntry ? existingEntry.mode : '100644';
            modifiedEntries.set(filePath, { mode, hash: blobHash });
          }
        }
      }

      const commitMark = markNum++;
      commitMarks.set(commit.hash, commitMark);

      const messageBytes = Buffer.byteLength(metadata.message, 'utf8');

      const authorName = preserveOriginalAuthor ? metadata.author : currentUser!.name;
      const authorEmail = preserveOriginalAuthor ? metadata.authorEmail : currentUser!.email;
      const authorDate = preserveOriginalAuthor ? metadata.authorDate : currentTimestamp;
      const committerName = preserveOriginalAuthor ? metadata.committer : currentUser!.name;
      const committerEmail = preserveOriginalAuthor ? metadata.committerEmail : currentUser!.email;
      const committerDate = preserveOriginalAuthor ? metadata.committerDate : currentTimestamp;

      stream += `commit refs/heads/${currentBranch}\n`;
      stream += `mark :${commitMark}\n`;
      stream += `author ${authorName} <${authorEmail}> ${authorDate} +0000\n`;
      stream += `committer ${committerName} <${committerEmail}> ${committerDate} +0000\n`;
      stream += `data ${messageBytes}\n`;
      stream += `${metadata.message}\n`;

      if (isFirst && parentOrRoot !== '--root') {
        stream += `from ${parentOrRoot}\n`;
      } else if (!isFirst) {
        const prevCommit = commitsToRewrite[i - 1];
        const prevMark = commitMarks.get(prevCommit.hash);
        stream += `from :${prevMark}\n`;
      }

      stream += `deleteall\n`;

      for (const [filePath, entry] of modifiedEntries) {
        stream += `M ${entry.mode} ${entry.hash} ${filePath}\n`;
      }

      stream += `\n`;
    }

    const streamFile = path.join(os.tmpdir(), `git-fast-import-${Date.now()}`);
    fs.writeFileSync(streamFile, stream, 'utf8');

    try {
      execSync(`git fast-import --force --quiet`, {
        cwd: this.repoPath,
        input: stream,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      await this.git.reset(['--hard', 'HEAD']);
    } finally {
      try {
        fs.unlinkSync(streamFile);
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  /**
   * Execute manual rewrite using git plumbing commands
   */
  async executeManualRewritePlumbing(
    commitsToRewrite: CommitWithStats[],
    edits: ContentEdit[],
    parentOrRoot: string,
    preserveOriginalAuthor: boolean = false
  ): Promise<void> {
    const editMap = new Map<string, Map<string, string | null>>();
    for (const edit of edits) {
      editMap.set(edit.originalHash, edit.files);
    }

    const currentBranch = (await this.getCurrentBranch()) || 'master';
    const currentUser = preserveOriginalAuthor ? null : await this.getCurrentGitUser();
    const currentTimestamp = Math.floor(Date.now() / 1000);

    const blobCache = new Map<string, string>();

    for (const edit of edits) {
      for (const [, newContent] of edit.files) {
        if (newContent !== null && !blobCache.has(newContent)) {
          const blobHash = await this.createBlob(newContent);
          blobCache.set(newContent, blobHash);
        }
      }
    }

    let currentParentHash: string | null = parentOrRoot === '--root' ? null : parentOrRoot;
    const total = commitsToRewrite.length;

    for (let i = 0; i < commitsToRewrite.length; i++) {
      const commit = commitsToRewrite[i];

      // Report progress
      const progress = Math.round(((i + 1) / total) * 100);
      this.reportProgress(`Rewriting commits... (${i + 1}/${total})`, progress);

      const metadata = await this.getCommitMetadata(commit.hash);
      const treeEntries = await this.getTreeEntries(commit.hash);
      const fileModifications = editMap.get(commit.hash);

      const modifiedEntries = new Map<string, { mode: string; hash: string }>();
      for (const entry of treeEntries) {
        modifiedEntries.set(entry.path, { mode: entry.mode, hash: entry.hash });
      }

      if (fileModifications) {
        for (const [filePath, newContent] of fileModifications) {
          if (newContent === null) {
            modifiedEntries.delete(filePath);
          } else {
            const blobHash = blobCache.get(newContent)!;
            const existingEntry = modifiedEntries.get(filePath);
            const mode = existingEntry ? existingEntry.mode : '100644';
            modifiedEntries.set(filePath, { mode, hash: blobHash });
          }
        }
      }

      const treeHash = await this.createTreeFromEntries(modifiedEntries);

      const authorName = preserveOriginalAuthor ? metadata.author : currentUser!.name;
      const authorEmail = preserveOriginalAuthor ? metadata.authorEmail : currentUser!.email;
      const authorDate = preserveOriginalAuthor ? metadata.authorDate : currentTimestamp;
      const committerName = preserveOriginalAuthor ? metadata.committer : currentUser!.name;
      const committerEmail = preserveOriginalAuthor ? metadata.committerEmail : currentUser!.email;
      const committerDate = preserveOriginalAuthor ? metadata.committerDate : currentTimestamp;

      const newCommitHash = await this.createCommit(
        treeHash,
        currentParentHash,
        metadata.message,
        authorName,
        authorEmail,
        String(authorDate),
        committerName,
        committerEmail,
        String(committerDate)
      );

      currentParentHash = newCommitHash;
    }

    await this.git.raw(['update-ref', `refs/heads/${currentBranch}`, currentParentHash!]);
    await this.git.reset(['--hard', 'HEAD']);
  }

  /**
   * Create a tree object from a map of file entries
   */
  async createTreeFromEntries(entries: Map<string, { mode: string; hash: string }>): Promise<string> {
    const rootEntries: Array<{ mode: string; type: string; hash: string; name: string }> = [];
    const subdirs = new Map<string, Map<string, { mode: string; hash: string }>>();

    for (const [filePath, entry] of entries) {
      const parts = filePath.split('/');
      if (parts.length === 1) {
        rootEntries.push({ mode: entry.mode, type: 'blob', hash: entry.hash, name: filePath });
      } else {
        const topDir = parts[0];
        const restPath = parts.slice(1).join('/');
        if (!subdirs.has(topDir)) {
          subdirs.set(topDir, new Map());
        }
        subdirs.get(topDir)!.set(restPath, entry);
      }
    }

    for (const [dirName, subEntries] of subdirs) {
      const subtreeHash = await this.createTreeFromEntries(subEntries);
      rootEntries.push({ mode: '040000', type: 'tree', hash: subtreeHash, name: dirName });
    }

    rootEntries.sort((a, b) => a.name.localeCompare(b.name));

    const mktreeInput = rootEntries
      .map(e => `${e.mode} ${e.type} ${e.hash}\t${e.name}`)
      .join('\n');

    const result = execSync('git mktree', {
      cwd: this.repoPath,
      input: mktreeInput + '\n',
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024,
    });
    return result.trim();
  }

  /**
   * Create a commit object using commit-tree
   */
  async createCommit(
    treeHash: string,
    parentHash: string | null,
    message: string,
    authorName: string,
    authorEmail: string,
    authorDate: string,
    committerName: string,
    committerEmail: string,
    committerDate: string
  ): Promise<string> {
    const env = {
      GIT_AUTHOR_NAME: authorName,
      GIT_AUTHOR_EMAIL: authorEmail,
      GIT_AUTHOR_DATE: `${authorDate} +0000`,
      GIT_COMMITTER_NAME: committerName,
      GIT_COMMITTER_EMAIL: committerEmail,
      GIT_COMMITTER_DATE: `${committerDate} +0000`,
    };

    const args = ['commit-tree', treeHash];
    if (parentHash) {
      args.push('-p', parentHash);
    }
    args.push('-m', message);

    const result = await this.git.env(env).raw(args);
    return result.trim();
  }

  /**
   * Check if a commit is the root commit
   */
  async isRootCommit(commitHash: string): Promise<boolean> {
    try {
      await this.git.revparse([`${commitHash}^`]);
      return false;
    } catch {
      return true;
    }
  }

  /**
   * Get the parent commit or '--root' if the commit is the root
   */
  async getParentOrRoot(commitHash: string): Promise<string> {
    if (await this.isRootCommit(commitHash)) {
      return '--root';
    }
    const parent = await this.git.revparse([`${commitHash}^`]);
    return parent.trim();
  }

  /**
   * Check if there's a rebase operation in progress
   */
  isRebaseInProgress(): boolean {
    try {
      const rebaseMergeDir = path.join(this.repoPath, '.git', 'rebase-merge');
      const rebaseApplyDir = path.join(this.repoPath, '.git', 'rebase-apply');
      return fs.existsSync(rebaseMergeDir) || fs.existsSync(rebaseApplyDir);
    } catch {
      return false;
    }
  }

  /**
   * Abort any in-progress rebase
   */
  async abortRebase(): Promise<void> {
    return this.execWithLog('git rebase --abort', async () => {
      await this.git.rebase(['--abort']);
    });
  }

  /**
   * Start editing a commit by initiating an interactive rebase with 'edit' action.
   * The rebase will stop at the target commit, allowing the user to modify files.
   * @returns The original HEAD and branch name for recovery purposes
   */
  async startEditCommit(commitHash: string): Promise<{ originalHead: string; originalBranch: string }> {
    const shortHash = commitHash.substring(0, 7);
    return this.execWithLog(`git rebase -i (edit commit ${shortHash})`, async () => {
      // Check if rebase is already in progress
      if (this.isRebaseInProgress()) {
        throw new Error('A rebase is already in progress. Please finish or cancel it first.');
      }

      const originalHead = (await this.git.revparse(['HEAD'])).trim();
      const originalBranch = (await this.getCurrentBranch()) || 'HEAD';

      const allCommits = await this.getCommits();

      const { index: targetIndex, fullHash } = this.findCommitByHash(allCommits, commitHash);
      if (targetIndex === -1) {
        throw new Error('Commit not found');
      }

      const parentOrRoot = await this.getParentOrRoot(fullHash!);

      // Build todo list: 'edit' for target commit, 'pick' for others
      const commitsToRebase = allCommits.slice(0, targetIndex + 1).reverse();
      const todoLines = commitsToRebase.map(c => {
        if (c.hash === fullHash) {
          return `edit ${c.hash}`;
        }
        return `pick ${c.hash}`;
      });

      // Setup rebase files
      const tmpDir = os.tmpdir();
      const timestamp = Date.now();
      const todoFile = path.join(tmpDir, `git-rebase-todo-${timestamp}`);
      const todoScriptFile = path.join(tmpDir, `git-seq-editor-${timestamp}.sh`);

      fs.writeFileSync(todoFile, todoLines.join('\n'));

      const env: NodeJS.ProcessEnv = { ...process.env };
      const todoFileUnix = todoFile.replace(/\\/g, '/');
      const todoScriptContent = `#!/bin/sh\ncp "${todoFileUnix}" "$1"`;
      fs.writeFileSync(todoScriptFile, todoScriptContent);
      const todoScriptUnix = todoScriptFile.replace(/\\/g, '/');
      env.GIT_SEQUENCE_EDITOR = `sh "${todoScriptUnix}"`;

      const rebaseArgs = ['rebase', '-i', parentOrRoot];

      try {
        await this.git.env(env).raw(rebaseArgs);
      } catch (e) {
        // Interactive rebase with 'edit' will "fail" because it stops at the commit
        // This is expected behavior - we just need to verify we're in rebase state
        if (!this.isRebaseInProgress()) {
          const errorMessage = e instanceof Error ? e.message : String(e);
          throw new Error(`Failed to start edit mode: ${errorMessage}`);
        }
      }

      // Verify we're now in a rebase-edit state
      if (!this.isRebaseInProgress()) {
        throw new Error('Failed to enter edit mode - rebase did not start');
      }

      // Cleanup temp files
      try {
        fs.unlinkSync(todoFile);
        fs.unlinkSync(todoScriptFile);
      } catch {
        // Ignore cleanup errors
      }

      return { originalHead, originalBranch };
    });
  }

  /**
   * Finish editing the current commit by amending it and continuing the rebase.
   */
  async finishEditCommit(): Promise<void> {
    return this.execWithLog('git commit --amend && git rebase --continue', async () => {
      if (!this.isRebaseInProgress()) {
        throw new Error('No rebase in progress. Cannot finish edit mode.');
      }

      // Stage all changes
      await this.git.add(['-A']);

      // Check if there are any staged changes
      const status = await this.git.status();
      const hasChanges = status.staged.length > 0 || status.modified.length > 0 || status.not_added.length > 0;

      if (hasChanges) {
        // Amend the commit with the new changes
        // Use raw command because simple-git's commit() method treats array as message
        await this.git.raw(['commit', '--amend', '--no-edit']);
      }

      // Continue the rebase
      try {
        await this.git.rebase(['--continue']);
      } catch (e) {
        // Check if we finished the rebase
        if (this.isRebaseInProgress()) {
          const status = await this.git.status();
          if (status.conflicted.length > 0) {
            throw new Error(`Merge conflict during rebase. Conflicted files: ${status.conflicted.join(', ')}`);
          }
          const errorMessage = e instanceof Error ? e.message : String(e);
          throw new Error(`Failed to continue rebase: ${errorMessage}`);
        }
        // If rebase is no longer in progress, it completed successfully
      }

      // Save snapshot after successful completion
      await this.saveHeadSnapshot('Edited commit contents');
    });
  }

  /**
   * Cancel the edit mode by aborting the rebase and restoring original state.
   */
  async cancelEditCommit(originalHead: string): Promise<void> {
    return this.execWithLog('git rebase --abort (cancel edit)', async () => {
      if (this.isRebaseInProgress()) {
        await this.git.rebase(['--abort']);
      }

      // Ensure we're back to the original state
      const currentHead = (await this.git.revparse(['HEAD'])).trim();
      if (currentHead !== originalHead) {
        await this.git.reset(['--hard', originalHead]);
      }

      await this.saveHeadSnapshot('Cancelled edit mode');
    });
  }

  async getBranches(): Promise<BranchInfo[]> {
    return this.execWithLog('git branch', async () => {
      // Use raw git command to get only local branches
      const result = await this.git.raw(['branch']);
      const branches: BranchInfo[] = [];

      for (const line of result.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('(')) {
          continue;
        }

        const isCurrent = trimmed.startsWith('* ');
        const branchName = isCurrent ? trimmed.substring(2) : trimmed;

        // Skip any remote-tracking branches (shouldn't appear, but just in case)
        if (branchName.includes('/')) {
          continue;
        }

        branches.push({
          name: branchName,
          current: isCurrent,
          remote: false,
        });
      }

      return branches;
    });
  }

  async getCurrentBranch(): Promise<string | null> {
    return this.execWithLog('git branch', async () => {
      const branchSummary = await this.git.branch();
      const current = branchSummary.current;
      return current && !current.startsWith('(') ? current : null;
    });
  }

  async getDefaultBaseBranch(): Promise<string | null> {
    return this.execWithLog('git branch (find default base)', async () => {
      const branchSummary = await this.git.branch(['-a']);
      const branchNames = Object.keys(branchSummary.branches);

      const candidates = ['master', 'main', 'develop', 'dev'];

      for (const candidate of candidates) {
        if (branchNames.includes(candidate)) {
          return candidate;
        }
        if (branchNames.includes(`remotes/origin/${candidate}`)) {
          return candidate;
        }
      }

      return null;
    });
  }

  async getCommits(branch: string | null = null, maxCount: number = 100, baseBranch: string | null = null): Promise<CommitWithStats[]> {
    const validBranch = branch && !branch.startsWith('(') ? branch : null;
    const ref = validBranch || 'HEAD';

    let refArg = ref;
    if (baseBranch && baseBranch !== ref) {
      refArg = `${baseBranch}..${ref}`;
    }

    return this.execWithLog(`git log --max-count=${maxCount} ${refArg}`, async () => {
      const result = await this.git.raw([
        'log',
        refArg,
        `--max-count=${maxCount}`,
        '--shortstat',
        '--format=%H|%h|%an|%ae|%ai|%s%x00%b%x00COMMIT_END',
      ]);

      const statsPattern = /(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/;

      const blocks = result.split('\x00COMMIT_END').filter(block => block.trim());
      const commits: CommitWithStats[] = [];

      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i].trim();
        const lines = block.split(/\r?\n/);

        let headerLineIndex = -1;
        for (let j = 0; j < lines.length; j++) {
          if (/^[0-9a-f]{40}\|/.test(lines[j])) {
            headerLineIndex = j;
            break;
          }
        }

        if (headerLineIndex > 0 && commits.length > 0) {
          const preHeaderText = lines.slice(0, headerLineIndex).join(' ');
          const prevStatsMatch = preHeaderText.match(statsPattern);
          if (prevStatsMatch) {
            const prevCommit = commits[commits.length - 1];
            prevCommit.filesChanged = parseInt(prevStatsMatch[1], 10) || 0;
            prevCommit.insertions = parseInt(prevStatsMatch[2], 10) || 0;
            prevCommit.deletions = parseInt(prevStatsMatch[3], 10) || 0;
          }
        }

        if (headerLineIndex === -1) {
          continue;
        }

        const headerAndBody = lines.slice(headerLineIndex).join('\n');
        const parts = headerAndBody.split('\x00');
        const headerLine = parts[0];
        const body = (parts[1] || '').trim();

        const [hash, shortHash, author, email, date, ...messageParts] = headerLine.split('|');
        const message = messageParts.join('|');

        if (!hash || !/^[0-9a-f]{40}$/.test(hash)) {
          continue;
        }

        commits.push({
          hash,
          shortHash,
          author,
          email,
          date,
          message,
          body,
          filesChanged: 0,
          insertions: 0,
          deletions: 0,
        });
      }

      const lastMarkerPos = result.lastIndexOf('\x00COMMIT_END');
      if (lastMarkerPos !== -1 && commits.length > 0) {
        const afterLastMarker = result.substring(lastMarkerPos + '\x00COMMIT_END'.length);
        const lastStatsMatch = afterLastMarker.match(statsPattern);
        if (lastStatsMatch) {
          const lastCommit = commits[commits.length - 1];
          lastCommit.filesChanged = parseInt(lastStatsMatch[1], 10) || 0;
          lastCommit.insertions = parseInt(lastStatsMatch[2], 10) || 0;
          lastCommit.deletions = parseInt(lastStatsMatch[3], 10) || 0;
        }
      }

      return commits;
    });
  }

  async getCommitFiles(commitHash: string): Promise<FileChange[]> {
    const shortHash = commitHash.substring(0, 7);
    return this.execWithLog(`git show ${shortHash} --name-status --numstat`, async () => {
      const statusResult = await this.git.show([
        commitHash,
        '--name-status',
        '--pretty=format:',
      ]);

      const statsResult = await this.git.show([
        commitHash,
        '--numstat',
        '--pretty=format:',
      ]);

      const statsMap = new Map<string, { additions: number; deletions: number }>();
      const statsLines = statsResult.split(/\r?\n/).filter(line => line.trim());
      for (const line of statsLines) {
        const statsMatch = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
        if (statsMatch) {
          const [, added, deleted, filePath] = statsMatch;
          statsMap.set(filePath, {
            additions: added === '-' ? 0 : parseInt(added, 10),
            deletions: deleted === '-' ? 0 : parseInt(deleted, 10),
          });
        }
      }

      const files: FileChange[] = [];
      const lines = statusResult.split(/\r?\n/).filter(line => line.trim());

      for (const line of lines) {
        const match = line.match(/^([AMD])\t(.+)$/);
        if (match) {
          const [, status, filePath] = match;
          const stats = statsMap.get(filePath) || { additions: 0, deletions: 0 };
          files.push({
            path: filePath,
            status: this.getFileStatus(status),
            additions: stats.additions,
            deletions: stats.deletions,
          });
        } else {
          const renameMatch = line.match(/^R\d*\t(.+)\t(.+)$/);
          if (renameMatch) {
            const [, oldPath, newPath] = renameMatch;
            const stats = statsMap.get(newPath) || statsMap.get(oldPath) || { additions: 0, deletions: 0 };
            files.push({
              path: newPath,
              oldPath: oldPath,
              status: 'renamed',
              additions: stats.additions,
              deletions: stats.deletions,
            });
          }
        }
      }

      return files;
    });
  }

  getFileStatus(statusCode: string): FileChange['status'] {
    const statusMap: Record<string, FileChange['status']> = {
      A: 'added',
      M: 'modified',
      D: 'deleted',
      R: 'renamed',
    };
    return statusMap[statusCode] || 'modified';
  }

  async getFileDiff(commitHash: string, filePath: string): Promise<string> {
    const shortHash = commitHash.substring(0, 7);
    return this.execWithLog(`git show ${shortHash} -- ${filePath}`, async () => {
      try {
        const diff = await this.git.show([
          commitHash,
          '--',
          filePath,
          '--format=',
        ]);
        return diff;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage.includes('fatal')) {
          const diff = await this.git.diff([
            '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
            commitHash,
            '--',
            filePath,
          ]);
          return diff;
        }
        throw error;
      }
    });
  }

  async getFileContents(commitHash: string, filePath: string, fileStatus: string): Promise<{ oldContent: string; newContent: string }> {
    const shortHash = commitHash.substring(0, 7);
    return this.execWithLog(`git show ${shortHash}:${filePath}`, async () => {
      let oldContent = '';
      let newContent = '';

      try {
        if (fileStatus !== 'added') {
          try {
            oldContent = await this.git.show([`${commitHash}^:${filePath}`]);
          } catch {
            oldContent = '';
          }
        }

        if (fileStatus !== 'deleted') {
          try {
            newContent = await this.git.show([`${commitHash}:${filePath}`]);
          } catch {
            newContent = '';
          }
        }
      } catch (error) {
        console.error('Error getting file contents:', error);
      }

      return { oldContent, newContent };
    });
  }

  async checkoutBranch(branch: string): Promise<void> {
    let targetBranch = branch;
    if (branch.startsWith('remotes/origin/')) {
      targetBranch = branch.replace('remotes/origin/', '');
    }
    return this.execWithLog(`git checkout ${targetBranch}`, async () => {
      await this.git.checkout(targetBranch);
    });
  }

  async editCommitMessage(commitHash: string, newMessage: string): Promise<void> {
    const shortHash = commitHash.substring(0, 7);
    return this.execWithLog(`git rebase -i (reword ${shortHash})`, async () => {
      const originalHead = (await this.git.revparse(['HEAD'])).trim();

      try {
        if (originalHead === commitHash || originalHead.startsWith(commitHash) || commitHash.startsWith(originalHead.substring(0, 7))) {
          await this.git.commit(newMessage, [], { '--amend': null });
        } else {
          await this.interactiveRebase(commitHash, 'reword', newMessage);
        }
        const msgPreview = newMessage.split('\n')[0].substring(0, 180);
        this.clearRedoStack();
        await this.saveHeadSnapshot(`Edited message: ${shortHash} "${msgPreview}"`);
      } catch (error) {
        if (this.isRebaseInProgress()) {
          try {
            await this.git.rebase(['--abort']);
          } catch {
            // Ignore
          }
        }
        try {
          await this.git.reset(['--hard', originalHead]);
        } catch {
          // Ignore
        }
        const errorMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to edit commit message: ${errorMessage}. Repository has been restored.`);
      }
    });
  }

  async squashCommits(commitHashes: string[], message: string): Promise<void> {
    if (commitHashes.length < 2) {
      throw new Error('Need at least 2 commits to squash');
    }

    const shortHashes = commitHashes.map(h => h.substring(0, 7)).join(', ');
    return this.execWithLog(`git rebase -i (squash ${shortHashes})`, async () => {
      const originalHead = (await this.git.revparse(['HEAD'])).trim();

      try {
        const commits = await this.getCommits(null, 500);

        const results = this.findCommitsByHashes(commits, commitHashes);

        if (results.some(r => r.index === -1)) {
          throw new Error('One or more commits not found');
        }

        const fullHashes = results.map(r => r.fullHash!);
        const hashSet = new Set(fullHashes);
        const indices = results.map(r => r.index);

        const sortedIndices = [...indices].sort((a, b) => a - b);
        for (let i = 1; i < sortedIndices.length; i++) {
          if (sortedIndices[i] - sortedIndices[i - 1] !== 1) {
            throw new Error('Cannot squash non-consecutive commits. Please select a continuous range of commits.');
          }
        }

        const oldestIndex = Math.max(...indices);

        const oldestCommit = commits[oldestIndex];
        const parentOrRoot = await this.getParentOrRoot(oldestCommit.hash);

        const commitsToRebase = commits.slice(0, oldestIndex + 1).reverse();

        let firstSelectedSeen = false;
        const todoLines: string[] = [];

        for (const commit of commitsToRebase) {
          if (hashSet.has(commit.hash)) {
            if (!firstSelectedSeen) {
              todoLines.push(`pick ${commit.hash}`);
              firstSelectedSeen = true;
            } else {
              todoLines.push(`squash ${commit.hash}`);
            }
          } else {
            todoLines.push(`pick ${commit.hash}`);
          }
        }

        await this.runInteractiveRebase(parentOrRoot, todoLines.join('\n'), message);
        const msgPreview = message.split('\n')[0].substring(0, 180);
        await this.saveHeadSnapshot(`Squashed ${commitHashes.length} commits → "${msgPreview}"`);
      } catch (error) {
        if (this.isRebaseInProgress()) {
          try {
            await this.git.rebase(['--abort']);
          } catch {
            // Ignore
          }
        }
        try {
          await this.git.reset(['--hard', originalHead]);
        } catch {
          // Ignore
        }
        const errorMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to squash commits: ${errorMessage}. Repository has been restored.`);
      }
    });
  }

  async reorderCommits(commitOrder: string[]): Promise<void> {
    if (commitOrder.length < 2) {
      return;
    }

    return this.execWithLog(`git rebase -i (reorder ${commitOrder.length} commits)`, async () => {
      const originalHead = (await this.git.revparse(['HEAD'])).trim();

      try {
        const commits = await this.getCommits();

        const results = this.findCommitsByHashes(commits, commitOrder);
        const orderIndices = results.map(r => r.index);
        const fullHashes = results.map(r => r.fullHash!);

        const maxIndex = Math.max(...orderIndices);
        const oldestCommit = commits[maxIndex];

        const parentOrRoot = await this.getParentOrRoot(oldestCommit.hash);

        const todoContent = [...fullHashes].reverse().map(hash => `pick ${hash}`).join('\n');

        await this.runInteractiveRebase(parentOrRoot, todoContent);
        await this.saveHeadSnapshot('Reordered commits');
      } catch (error) {
        if (this.isRebaseInProgress()) {
          try {
            await this.git.rebase(['--abort']);
          } catch {
            // Ignore
          }
        }
        try {
          await this.git.reset(['--hard', originalHead]);
        } catch {
          // Ignore
        }
        const errorMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to reorder commits: ${errorMessage}. Repository has been restored.`);
      }
    });
  }

  async runInteractiveRebase(baseCommitOrRoot: string, todoContent: string, squashMessage: string | null = null): Promise<void> {
    const tmpDir = os.tmpdir();
    const timestamp = Date.now();
    const todoFile = path.join(tmpDir, `git-rebase-todo-${timestamp}`);
    const msgFile = path.join(tmpDir, `git-squash-msg-${timestamp}`);
    const todoScriptFile = path.join(tmpDir, `git-seq-editor-${timestamp}.sh`);
    let msgScriptFile: string | null = null;

    fs.writeFileSync(todoFile, todoContent);

    const env: NodeJS.ProcessEnv = { ...process.env };

    const todoFileUnix = todoFile.replace(/\\/g, '/');
    const todoScriptContent = `#!/bin/sh\ncp "${todoFileUnix}" "$1"`;
    fs.writeFileSync(todoScriptFile, todoScriptContent);
    const todoScriptUnix = todoScriptFile.replace(/\\/g, '/');
    env.GIT_SEQUENCE_EDITOR = `sh "${todoScriptUnix}"`;

    if (squashMessage) {
      fs.writeFileSync(msgFile, squashMessage);
      msgScriptFile = path.join(tmpDir, `git-editor-${timestamp}.sh`);
      const msgFileUnix = msgFile.replace(/\\/g, '/');
      const msgScriptContent = `#!/bin/sh\ncp "${msgFileUnix}" "$1"`;
      fs.writeFileSync(msgScriptFile, msgScriptContent);
      const msgScriptUnix = msgScriptFile.replace(/\\/g, '/');
      env.GIT_EDITOR = `sh "${msgScriptUnix}"`;
    }

    try {
      if (baseCommitOrRoot === '--root') {
        await this.git.env(env).rebase(['-i', '--root']);
      } else {
        await this.git.env(env).rebase(['-i', baseCommitOrRoot]);
      }
    } finally {
      try {
        fs.unlinkSync(todoFile);
        fs.unlinkSync(todoScriptFile);
        if (squashMessage) fs.unlinkSync(msgFile);
        if (msgScriptFile) fs.unlinkSync(msgScriptFile);
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  async interactiveRebase(commitHash: string, action: string, message: string | null = null): Promise<void> {
    const allCommits = await this.getCommits(null, 500);

    const { index: targetIndex, fullHash } = this.findCommitByHash(allCommits, commitHash);
    if (targetIndex === -1) {
      throw new Error('Commit not found');
    }

    const parentOrRoot = await this.getParentOrRoot(fullHash!);

    const commitsToRebase = allCommits.slice(0, targetIndex + 1).reverse();
    const todoLines = commitsToRebase.map(c => {
      if (c.hash === fullHash) {
        return `${action} ${c.hash}`;
      }
      return `pick ${c.hash}`;
    });

    await this.runInteractiveRebase(parentOrRoot, todoLines.join('\n'), message);
  }

  async insertEmptyCommit(commitHash: string, position: 'before' | 'after', message: string): Promise<void> {
    const shortHash = commitHash.substring(0, 7);
    return this.execWithLog(`git rebase -i (insert empty commit ${position} ${shortHash})`, async () => {
      const originalHead = (await this.git.revparse(['HEAD'])).trim();
      const currentBranch = (await this.getCurrentBranch()) || 'master';

      const tmpDir = os.tmpdir();
      const msgFile = path.join(tmpDir, 'git-empty-commit-msg-' + Date.now());

      try {
        const allCommits = await this.getCommits();

        const { index: targetIndex, fullHash } = this.findCommitByHash(allCommits, commitHash);
        if (targetIndex === -1) {
          throw new Error('Commit not found');
        }

        const isRootCommit = await this.isRootCommit(fullHash!);

        if (isRootCommit && position === 'before') {
          await this.git.checkout(['--orphan', 'temp-empty-root']);
          await this.git.raw(['reset', '--hard']);
          await this.git.commit(message, { '--allow-empty': null });

          const originalCommits = [...allCommits].reverse();
          for (const commit of originalCommits) {
            await this.git.raw(['cherry-pick', commit.hash]);
          }

          await this.git.branch(['-f', currentBranch, 'HEAD']);
          await this.git.checkout([currentBranch]);
          try {
            await this.git.branch(['-D', 'temp-empty-root']);
          } catch {
            // Ignore
          }
          const msgPreview = message.split('\n')[0].substring(0, 180);
          await this.saveHeadSnapshot(`Inserted empty commit: "${msgPreview}"`);
          return;
        }

        const parentOrRoot = await this.getParentOrRoot(fullHash!);

        const commitsToRebase = allCommits.slice(0, targetIndex + 1).reverse();

        fs.writeFileSync(msgFile, message);

        const msgFilePath = msgFile.replace(/\\/g, '/');
        const execCommand = `exec git commit --allow-empty -F "${msgFilePath}"`;

        const todoLines: string[] = [];
        for (const commit of commitsToRebase) {
          if (commit.hash === fullHash && position === 'before') {
            todoLines.push(execCommand);
          }
          todoLines.push(`pick ${commit.hash}`);
          if (commit.hash === fullHash && position === 'after') {
            todoLines.push(execCommand);
          }
        }

        await this.runInteractiveRebase(parentOrRoot, todoLines.join('\n'));
        const msgPreview = message.split('\n')[0].substring(0, 180);
        await this.saveHeadSnapshot(`Inserted empty commit: "${msgPreview}"`);
      } catch (error) {
        if (this.isRebaseInProgress()) {
          try {
            await this.git.rebase(['--abort']);
          } catch {
            // Ignore
          }
        }
        try {
          await this.git.checkout([currentBranch]);
        } catch {
          // Ignore
        }
        try {
          await this.git.branch(['-D', 'temp-empty-root']);
        } catch {
          // Ignore
        }
        try {
          await this.git.reset(['--hard', originalHead]);
        } catch {
          // Ignore
        }
        const errorMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to insert empty commit: ${errorMessage}. Repository has been restored.`);
      } finally {
        try {
          fs.unlinkSync(msgFile);
        } catch {
          // Ignore
        }
      }
    });
  }

  async deleteCommits(commitHashes: string[]): Promise<void> {
    if (commitHashes.length === 0) {
      throw new Error('No commits selected for deletion');
    }

    const shortHashes = commitHashes.map(h => h.substring(0, 7)).join(', ');
    return this.execWithLog(`git (delete commits ${shortHashes})`, async () => {
      const originalHead = (await this.git.revparse(['HEAD'])).trim();

      try {
        const allCommits = await this.getCommits();

        const results = this.findCommitsByHashes(allCommits, commitHashes);

        if (results.some(r => r.index === -1)) {
          throw new Error('One or more commits not found');
        }

        const fullHashes = results.map(r => r.fullHash!);
        const hashSet = new Set(fullHashes);
        const indices = results.map(r => r.index);

        let consecutiveFromHead = 0;
        while (consecutiveFromHead < allCommits.length && hashSet.has(allCommits[consecutiveFromHead].hash)) {
          consecutiveFromHead++;
        }

        const deletedDescriptions = results.map(r => {
          const commit = allCommits[r.index];
          const shortHash = r.fullHash!.substring(0, 7);
          const msg = commit?.message?.split('\n')[0]?.substring(0, 180) || '';
          return `${shortHash} "${msg}"`;
        });
        const deletedDesc =
          deletedDescriptions.length <= 2
            ? deletedDescriptions.join(', ')
            : `${deletedDescriptions[0]} and ${deletedDescriptions.length - 1} more`;

        if (consecutiveFromHead > 0 && consecutiveFromHead === fullHashes.length) {
          const newHead = allCommits[consecutiveFromHead];
          if (!newHead) {
            throw new Error('Cannot delete all commits');
          }
          await this.git.reset(['--hard', newHead.hash]);
          await this.saveHeadSnapshot(`Deleted: ${deletedDesc}`);
          return;
        }

        const maxIndex = Math.max(...indices);
        const oldestCommit = allCommits[maxIndex];

        const parentOrRoot = await this.getParentOrRoot(oldestCommit.hash);

        const commitsToRebase = allCommits.slice(0, maxIndex + 1).reverse();

        const todoLines = commitsToRebase
          .filter(commit => !hashSet.has(commit.hash))
          .map(commit => `pick ${commit.hash}`);

        if (todoLines.length === 0) {
          throw new Error('Cannot delete all commits in the range');
        }

        await this.runInteractiveRebase(parentOrRoot, todoLines.join('\n'));
        await this.saveHeadSnapshot(`Deleted: ${deletedDesc}`);
      } catch (error) {
        if (this.isRebaseInProgress()) {
          try {
            await this.git.rebase(['--abort']);
          } catch {
            // Ignore
          }
        }
        try {
          await this.git.reset(['--hard', originalHead]);
        } catch {
          // Ignore
        }
        const errorMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to delete commits: ${errorMessage}. Repository has been restored.`);
      }
    });
  }

  /**
   * Find all empty commits
   */
  async findEmptyCommits(): Promise<string[]> {
    const commits = await this.getCommits();
    return commits.filter(c => c.filesChanged === 0).map(c => c.hash);
  }

  /**
   * Delete all empty commits
   */
  async deleteEmptyCommits(): Promise<{ deleted: number; hashes: string[] }> {
    return this.execWithLog('git (delete empty commits)', async () => {
      const emptyHashes = await this.findEmptyCommits();

      if (emptyHashes.length === 0) {
        return { deleted: 0, hashes: [] };
      }

      await this.deleteCommits(emptyHashes);

      return { deleted: emptyHashes.length, hashes: emptyHashes };
    });
  }

  async moveChanges(patchData: MoveChangesParams): Promise<void> {
    const { sourceCommit, targetCommit, file, files, fileChanges, branch, changes, sources, preserveOriginalAuthor } = patchData;

    if (sources && sources.length > 0) {
      return this.moveChangesMultiSource(targetCommit, sources, branch, preserveOriginalAuthor);
    }

    const shortSource = sourceCommit!.substring(0, 7);
    const shortTarget = targetCommit.substring(0, 7);

    return this.execWithLog(`git (move changes from ${shortSource} to ${shortTarget})`, async () => {
      if (!file && !files && !fileChanges) {
        throw new Error('No file specification provided. Use file, files, or fileChanges parameter.');
      }

      const originalHead = (await this.git.revparse(['HEAD'])).trim();

      try {
        const allCommits = await this.getCommits(branch, 500);
        const sourceIndex = allCommits.findIndex(c => c.hash === sourceCommit || c.hash.startsWith(sourceCommit!));
        const targetIndex = allCommits.findIndex(c => c.hash === targetCommit || c.hash.startsWith(targetCommit));

        if (sourceIndex === -1 || targetIndex === -1) {
          throw new Error('Source or target commit not found.');
        }

        const fullSourceCommit = allCommits[sourceIndex].hash;
        const fullTargetCommit = allCommits[targetIndex].hash;

        const fileSpecs = this.normalizeFileSpecs({ file, files, fileChanges, changes });

        const movePlan = await this.computeMovePlan(fullSourceCommit, fullTargetCommit, fileSpecs);

        if (movePlan.length === 0) {
          throw new Error('No changes to move.');
        }

        const sourceIsNewer = sourceIndex < targetIndex;
        const oldestIndex = Math.max(sourceIndex, targetIndex);
        const oldestCommit = allCommits[oldestIndex];

        const parentOrRoot = await this.getParentOrRoot(oldestCommit.hash);

        const commitsToRebase = allCommits.slice(0, oldestIndex + 1).reverse();

        const contentPlan = await this.computeContentPlan(commitsToRebase, fullSourceCommit, fullTargetCommit, movePlan, sourceIsNewer);

        await this.executeManualRewrite(commitsToRebase, contentPlan, parentOrRoot, preserveOriginalAuthor);
        await this.saveHeadSnapshot(`Moved changes: ${fullSourceCommit.substring(0, 7)} → ${fullTargetCommit.substring(0, 7)}`);
      } catch (error) {
        if (this.isRebaseInProgress()) {
          try {
            await this.git.rebase(['--abort']);
          } catch {
            // Ignore
          }
        }
        try {
          await this.git.reset(['--hard', originalHead]);
        } catch {
          // Ignore
        }

        const errorMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to move changes: ${errorMessage}. Repository has been restored to original state.`);
      }
    });
  }

  /**
   * Move changes from multiple source commits to a single target
   */
  async moveChangesMultiSource(
    targetCommit: string,
    sources: Array<{ sourceCommit: string; fileChanges: Array<{ file: string; changes?: MoveChange[] }> }>,
    branch: string,
    preserveOriginalAuthor?: boolean
  ): Promise<void> {
    const shortTarget = targetCommit.substring(0, 7);
    const sourceCount = sources.length;

    return this.execWithLog(`git (move changes from ${sourceCount} commits to ${shortTarget})`, async () => {
      const originalHead = (await this.git.revparse(['HEAD'])).trim();

      try {
        const allCommits = await this.getCommits(branch, 500);

        const targetIndex = allCommits.findIndex(c => c.hash === targetCommit || c.hash.startsWith(targetCommit));
        if (targetIndex === -1) {
          throw new Error('Target commit not found.');
        }
        const fullTargetCommit = allCommits[targetIndex].hash;

        const allMovePlans: SourceMovePlan[] = [];
        const allSourceIndices: number[] = [];
        const allFullSourceHashes: string[] = [];

        for (const source of sources) {
          const { sourceCommit, fileChanges } = source;

          const sourceIndex = allCommits.findIndex(c => c.hash === sourceCommit || c.hash.startsWith(sourceCommit));
          if (sourceIndex === -1) {
            throw new Error(`Source commit ${sourceCommit.substring(0, 7)} not found.`);
          }

          const fullSourceCommit = allCommits[sourceIndex].hash;
          allSourceIndices.push(sourceIndex);
          allFullSourceHashes.push(fullSourceCommit);

          const fileSpecs = this.normalizeFileSpecs({ fileChanges });

          const movePlan = await this.computeMovePlan(fullSourceCommit, fullTargetCommit, fileSpecs);

          if (movePlan.length > 0) {
            allMovePlans.push({
              sourceCommit: fullSourceCommit,
              sourceIndex,
              movePlan,
            });
          }
        }

        if (allMovePlans.length === 0) {
          throw new Error('No changes to move from any source.');
        }

        const oldestIndex = Math.max(targetIndex, ...allSourceIndices);
        const oldestCommit = allCommits[oldestIndex];

        const parentOrRoot = await this.getParentOrRoot(oldestCommit.hash);

        const commitsToRebase = allCommits.slice(0, oldestIndex + 1).reverse();

        const contentPlan = await this.computeMultiSourceContentPlan(commitsToRebase, fullTargetCommit, allMovePlans, targetIndex);

        await this.executeManualRewrite(commitsToRebase, contentPlan, parentOrRoot, preserveOriginalAuthor);
        const count = allFullSourceHashes.length;
        await this.saveHeadSnapshot(`Moved changes from ${count} commit${count > 1 ? 's' : ''} → ${fullTargetCommit.substring(0, 7)}`);
      } catch (error) {
        if (this.isRebaseInProgress()) {
          try {
            await this.git.rebase(['--abort']);
          } catch {
            // Ignore
          }
        }
        try {
          await this.git.reset(['--hard', originalHead]);
        } catch {
          // Ignore
        }

        const errorMessage = error instanceof Error ? error.message : String(error);
        throw new Error(`Failed to move changes: ${errorMessage}. Repository has been restored to original state.`);
      }
    });
  }

  /**
   * Compute content plan for multiple source commits
   */
  async computeMultiSourceContentPlan(
    commitsToRebase: CommitWithStats[],
    targetCommit: string,
    allMovePlans: SourceMovePlan[],
    targetIndex: number
  ): Promise<ContentEdit[]> {
    const editsByCommit = new Map<string, Map<string, string | null>>();

    const targetPos = commitsToRebase.findIndex(c => c.hash === targetCommit);

    if (!editsByCommit.has(targetCommit)) {
      editsByCommit.set(targetCommit, new Map());
    }

    for (const { sourceCommit, sourceIndex, movePlan } of allMovePlans) {
      if (!editsByCommit.has(sourceCommit)) {
        editsByCommit.set(sourceCommit, new Map());
      }

      const sourcePos = commitsToRebase.findIndex(c => c.hash === sourceCommit);
      const sourceIsOlder = sourcePos < targetPos;

      for (const moveItem of movePlan) {
        const { file, additions, deletions, isWholeFileAdd, isWholeFileDelete, isWholeFileModification, sourceContent, sourceParentContent } = moveItem;

        let targetContent: string | null = null;
        try {
          targetContent = await this.git.show([`${targetCommit}:${file}`]);
        } catch {
          targetContent = null;
        }

        let newTargetContent: string | null;
        let newSourceContent: string | null;
        let propagatedContent: string | null = null;

        if (isWholeFileAdd) {
          if (sourceIsOlder) {
            newSourceContent = null;
            newTargetContent = sourceContent;
            propagatedContent = null;
          } else {
            newTargetContent = sourceContent;
            newSourceContent = sourceContent;
            propagatedContent = sourceContent;
          }
        } else if (isWholeFileDelete) {
          if (sourceIsOlder) {
            newSourceContent = sourceParentContent;
            newTargetContent = null;
            propagatedContent = sourceParentContent;
          } else {
            newTargetContent = null;
            newSourceContent = null;
            propagatedContent = null;
          }
        } else if (isWholeFileModification) {
          if (sourceIsOlder) {
            newSourceContent = sourceParentContent;
            newTargetContent = targetContent;
            propagatedContent = sourceParentContent;
          } else {
            newTargetContent = sourceContent;
            newSourceContent = sourceContent;
            propagatedContent = sourceContent;
          }
        } else if (sourceIsOlder) {
          newSourceContent = this.applyChangesToContent(sourceContent, deletions, additions);

          const currentTargetEdits = editsByCommit.get(targetCommit)!;
          const existingTargetContent = currentTargetEdits.has(file) ? currentTargetEdits.get(file)! : targetContent;
          newTargetContent = this.applyChangesToContent(existingTargetContent, additions, deletions);

          propagatedContent = newSourceContent;
        } else {
          const currentTargetEdits = editsByCommit.get(targetCommit)!;
          const existingTargetContent = currentTargetEdits.has(file) ? currentTargetEdits.get(file)! : targetContent;
          newTargetContent = this.applyChangesToContent(existingTargetContent, additions, deletions);
          newSourceContent = sourceContent;
          propagatedContent = newTargetContent;
        }

        editsByCommit.get(targetCommit)!.set(file, newTargetContent);
        editsByCommit.get(sourceCommit)!.set(file, newSourceContent);

        const [earlierPos, laterPos] = sourceIsOlder ? [sourcePos, targetPos] : [targetPos, sourcePos];

        for (let i = earlierPos + 1; i < laterPos; i++) {
          const intermediateCommit = commitsToRebase[i];
          if (!editsByCommit.has(intermediateCommit.hash)) {
            editsByCommit.set(intermediateCommit.hash, new Map());
          }
          editsByCommit.get(intermediateCommit.hash)!.set(file, propagatedContent);
        }
      }
    }

    const edits: ContentEdit[] = [];
    for (const [commitHash, files] of editsByCommit) {
      const position = commitsToRebase.findIndex(c => c.hash === commitHash);
      if (position !== -1 && files.size > 0) {
        const commitType: ContentEdit['type'] =
          commitHash === targetCommit
            ? 'target'
            : allMovePlans.some(p => p.sourceCommit === commitHash)
            ? 'source'
            : 'intermediate';
        edits.push({
          originalHash: commitHash,
          position,
          files,
          type: commitType,
        });
      }
    }

    edits.sort((a, b) => a.position - b.position);

    return edits;
  }

  /**
   * Normalize various file specification formats
   */
  normalizeFileSpecs(params: {
    file?: string;
    files?: string[];
    fileChanges?: Array<{ file: string; changes?: MoveChange[] }>;
    changes?: MoveChange[];
  }): FileSpec[] {
    const { file, files, fileChanges, changes } = params;
    const specs: FileSpec[] = [];

    if (fileChanges) {
      for (const fc of fileChanges) {
        specs.push({ file: fc.file, changes: fc.changes || null });
      }
    } else if (files) {
      for (const f of files) {
        specs.push({ file: f, changes: null });
      }
    } else if (file) {
      specs.push({ file, changes: changes || null });
    }

    return specs;
  }

  /**
   * Compute what changes need to be moved for each file
   */
  async computeMovePlan(sourceCommit: string, targetCommit: string, fileSpecs: FileSpec[]): Promise<MovePlanItem[]> {
    const plan: MovePlanItem[] = [];

    for (const spec of fileSpecs) {
      const filePath = spec.file;

      let sourceContent: string | null = '';
      let sourceParentContent: string | null = '';

      try {
        sourceContent = await this.git.show([`${sourceCommit}:${filePath}`]);
      } catch {
        sourceContent = null;
      }

      try {
        sourceParentContent = await this.git.show([`${sourceCommit}^:${filePath}`]);
      } catch {
        sourceParentContent = null;
      }

      const sourceDiff = this.computeLineDiff(sourceParentContent, sourceContent);

      let additions: DiffChange[] = [];
      let deletions: DiffChange[] = [];
      let isWholeFileAdd = false;
      let isWholeFileDelete = false;
      let isWholeFileModification = false;

      if (spec.changes) {
        for (const change of spec.changes) {
          if (change.type === 'addition') {
            const matchingAdd = sourceDiff.additions.find(a => a.content === change.content);
            if (matchingAdd) {
              additions.push(matchingAdd);
            } else {
              additions.push({ content: change.content, contextBefore: [], contextAfter: [] });
            }
          } else if (change.type === 'deletion') {
            const matchingDel = sourceDiff.deletions.find(d => d.content === change.content);
            if (matchingDel) {
              deletions.push(matchingDel);
            } else {
              deletions.push({ content: change.content, contextBefore: [], contextAfter: [] });
            }
          }
        }
      } else {
        additions = sourceDiff.additions;
        deletions = sourceDiff.deletions;
        isWholeFileAdd = sourceParentContent === null && sourceContent !== null;
        isWholeFileDelete = sourceParentContent !== null && sourceContent === null;

        if (
          additions.length === 0 &&
          deletions.length === 0 &&
          !isWholeFileAdd &&
          !isWholeFileDelete &&
          sourceContent !== null &&
          sourceParentContent !== null &&
          sourceContent !== sourceParentContent
        ) {
          isWholeFileModification = true;
        }
      }

      if (additions.length > 0 || deletions.length > 0 || isWholeFileAdd || isWholeFileDelete || isWholeFileModification) {
        plan.push({
          file: filePath,
          additions,
          deletions,
          isWholeFileAdd,
          isWholeFileDelete,
          isWholeFileModification,
          sourceContent,
          sourceParentContent,
        });
      }
    }

    return plan;
  }

  /**
   * Compute line-by-line diff between two file contents
   */
  computeLineDiff(oldContent: string | null, newContent: string | null): LineDiffResult {
    const oldLines = oldContent ? oldContent.split(/\r?\n/) : [];
    const newLines = newContent ? newContent.split(/\r?\n/) : [];

    if (oldLines.length > 0 && oldLines[oldLines.length - 1] === '') oldLines.pop();
    if (newLines.length > 0 && newLines[newLines.length - 1] === '') newLines.pop();

    const oldOccurrences = new Map<string, number[]>();
    for (let i = 0; i < oldLines.length; i++) {
      const line = oldLines[i];
      if (!oldOccurrences.has(line)) {
        oldOccurrences.set(line, []);
      }
      oldOccurrences.get(line)!.push(i);
    }

    const newOccurrences = new Map<string, number[]>();
    for (let i = 0; i < newLines.length; i++) {
      const line = newLines[i];
      if (!newOccurrences.has(line)) {
        newOccurrences.set(line, []);
      }
      newOccurrences.get(line)!.push(i);
    }

    const additions: DiffChange[] = [];
    const deletions: DiffChange[] = [];

    for (const [line, oldIndices] of oldOccurrences) {
      const newIndices = newOccurrences.get(line) || [];
      const deletedCount = oldIndices.length - newIndices.length;

      if (deletedCount > 0) {
        const matchedOldIndices = new Set<number>();
        const matchedNewIndices = new Set<number>();

        for (const oldIdx of oldIndices) {
          for (const newIdx of newIndices) {
            if (matchedNewIndices.has(newIdx)) continue;

            const oldContext = this.getLineContext(oldLines, oldIdx, 2);
            const newContext = this.getLineContext(newLines, newIdx, 2);

            if (this.contextMatches(oldContext, newContext)) {
              matchedOldIndices.add(oldIdx);
              matchedNewIndices.add(newIdx);
              break;
            }
          }
        }

        for (const oldIdx of oldIndices) {
          if (!matchedOldIndices.has(oldIdx)) {
            const context = this.getLineContext(oldLines, oldIdx, 2);
            deletions.push({
              content: line,
              contextBefore: context.before,
              contextAfter: context.after,
              originalIndex: oldIdx,
            });
          }
        }
      }
    }

    for (const [line, newIndices] of newOccurrences) {
      const oldIndices = oldOccurrences.get(line) || [];
      const addedCount = newIndices.length - oldIndices.length;

      if (addedCount > 0) {
        const matchedOldIndices = new Set<number>();
        const matchedNewIndices = new Set<number>();

        for (const newIdx of newIndices) {
          for (const oldIdx of oldIndices) {
            if (matchedOldIndices.has(oldIdx)) continue;

            const oldContext = this.getLineContext(oldLines, oldIdx, 2);
            const newContext = this.getLineContext(newLines, newIdx, 2);

            if (this.contextMatches(oldContext, newContext)) {
              matchedOldIndices.add(oldIdx);
              matchedNewIndices.add(newIdx);
              break;
            }
          }
        }

        for (const newIdx of newIndices) {
          if (!matchedNewIndices.has(newIdx)) {
            const context = this.getLineContext(newLines, newIdx, 2);
            additions.push({
              content: line,
              contextBefore: context.before,
              contextAfter: context.after,
              originalIndex: newIdx,
            });
          }
        }
      }
    }

    return { additions, deletions };
  }

  /**
   * Get surrounding context lines for a given line index
   */
  getLineContext(lines: string[], index: number, contextSize: number): LineContext {
    const before: string[] = [];
    const after: string[] = [];

    for (let i = Math.max(0, index - contextSize); i < index; i++) {
      before.push(lines[i]);
    }

    for (let i = index + 1; i <= Math.min(lines.length - 1, index + contextSize); i++) {
      after.push(lines[i]);
    }

    return { before, after };
  }

  /**
   * Check if two contexts match
   */
  contextMatches(ctx1: LineContext, ctx2: LineContext): boolean {
    const beforeMatch =
      (ctx1.before.length === 0 && ctx2.before.length === 0) || ctx1.before.some(line => ctx2.before.includes(line));

    const afterMatch =
      (ctx1.after.length === 0 && ctx2.after.length === 0) || ctx1.after.some(line => ctx2.after.includes(line));

    return beforeMatch && afterMatch;
  }

  /**
   * Compute what the file content should be at each edited commit
   */
  async computeContentPlan(
    commitsToRebase: CommitWithStats[],
    sourceCommit: string,
    targetCommit: string,
    movePlan: MovePlanItem[],
    sourceIsNewer: boolean
  ): Promise<ContentEdit[]> {
    const editsByCommit = new Map<string, Map<string, string | null>>();

    const sourcePos = commitsToRebase.findIndex(c => c.hash === sourceCommit);
    const targetPos = commitsToRebase.findIndex(c => c.hash === targetCommit);
    const sourceIsOlder = sourcePos < targetPos;

    if (!editsByCommit.has(sourceCommit)) editsByCommit.set(sourceCommit, new Map());
    if (!editsByCommit.has(targetCommit)) editsByCommit.set(targetCommit, new Map());

    for (const moveItem of movePlan) {
      const { file, additions, deletions, isWholeFileAdd, isWholeFileDelete, isWholeFileModification, sourceContent, sourceParentContent } = moveItem;

      let targetContent: string | null = null;
      let targetParentContent: string | null = null;
      try {
        targetContent = await this.git.show([`${targetCommit}:${file}`]);
      } catch {
        targetContent = null;
      }
      try {
        targetParentContent = await this.git.show([`${targetCommit}^:${file}`]);
      } catch {
        targetParentContent = null;
      }

      let newTargetContent: string | null;
      let newSourceContent: string | null;
      let propagatedContent: string | null = null;

      if (isWholeFileAdd) {
        if (sourceIsOlder) {
          newSourceContent = null;
          newTargetContent = sourceContent;
          propagatedContent = null;
        } else {
          newTargetContent = sourceContent;
          newSourceContent = sourceContent;
          propagatedContent = sourceContent;
        }
      } else if (isWholeFileDelete) {
        if (sourceIsOlder) {
          newSourceContent = sourceParentContent;
          newTargetContent = null;
          propagatedContent = sourceParentContent;
        } else {
          newTargetContent = null;
          newSourceContent = null;
          propagatedContent = null;
        }
      } else if (isWholeFileModification) {
        if (sourceIsOlder) {
          newSourceContent = sourceParentContent;
          newTargetContent = targetContent;
          propagatedContent = sourceParentContent;
        } else {
          newTargetContent = sourceContent;
          newSourceContent = sourceContent;
          propagatedContent = sourceContent;
        }
      } else if (sourceIsOlder) {
        newSourceContent = this.applyChangesToContent(sourceContent, deletions, additions);
        newTargetContent = targetContent;
        propagatedContent = null;
      } else {
        newTargetContent = this.applyChangesToContent(targetContent, additions, deletions);
        newSourceContent = sourceContent;
        propagatedContent = newTargetContent;
      }

      editsByCommit.get(targetCommit)!.set(file, newTargetContent);
      editsByCommit.get(sourceCommit)!.set(file, newSourceContent);

      const [earlierPos, laterPos] = sourceIsOlder ? [sourcePos, targetPos] : [targetPos, sourcePos];

      for (let i = earlierPos + 1; i < laterPos; i++) {
        const intermediateCommit = commitsToRebase[i];
        if (!editsByCommit.has(intermediateCommit.hash)) {
          editsByCommit.set(intermediateCommit.hash, new Map());
        }

        if (propagatedContent !== null) {
          editsByCommit.get(intermediateCommit.hash)!.set(file, propagatedContent);
        } else {
          let intermediateContent: string | null;
          try {
            intermediateContent = await this.git.show([`${intermediateCommit.hash}:${file}`]);
          } catch {
            intermediateContent = null;
          }
          const newIntermediateContent = this.applyChangesToContent(intermediateContent, deletions, additions);
          editsByCommit.get(intermediateCommit.hash)!.set(file, newIntermediateContent);
        }
      }
    }

    const edits: ContentEdit[] = [];
    for (const [commitHash, files] of editsByCommit) {
      const position = commitsToRebase.findIndex(c => c.hash === commitHash);
      if (position !== -1 && files.size > 0) {
        const commitType: ContentEdit['type'] =
          commitHash === targetCommit ? 'target' : commitHash === sourceCommit ? 'source' : 'intermediate';
        edits.push({
          originalHash: commitHash,
          position,
          files,
          type: commitType,
        });
      }
    }

    edits.sort((a, b) => a.position - b.position);

    return edits;
  }

  /**
   * Apply additions and deletions to file content
   */
  applyChangesToContent(content: string | null, additions: DiffChange[], deletions: DiffChange[]): string | null {
    if (content === null) {
      if (additions.length > 0) {
        const addContents = additions.map(a => a.content);
        return addContents.join('\n') + '\n';
      }
      return null;
    }

    let lines = content.split(/\r?\n/);
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

    const lineEnding = content.includes('\r\n') ? '\r\n' : '\n';

    const usedAdditions = new Set<number>();
    const deletionPairs: Array<{ deletion: DiffChange; addition: DiffChange | null }> = [];

    for (const deletion of deletions) {
      const delContextBefore = deletion.contextBefore;
      const delContextAfter = deletion.contextAfter;

      let bestAddition: { index: number; addition: DiffChange } | null = null;
      let bestScore = 0;

      for (let i = 0; i < additions.length; i++) {
        if (usedAdditions.has(i)) continue;

        const addition = additions[i];
        const addContextBefore = addition.contextBefore;
        const addContextAfter = addition.contextAfter;

        let score = 0;
        for (const line of addContextBefore) {
          if (delContextBefore.includes(line)) score += 2;
        }
        for (const line of addContextAfter) {
          if (delContextAfter.includes(line)) score += 2;
        }

        if (score > bestScore) {
          bestScore = score;
          bestAddition = { index: i, addition };
        }
      }

      if (bestAddition && bestScore >= 2) {
        usedAdditions.add(bestAddition.index);
        deletionPairs.push({ deletion, addition: bestAddition.addition });
      } else {
        deletionPairs.push({ deletion, addition: null });
      }
    }

    const unpairedAdditions = additions.filter((_, i) => !usedAdditions.has(i));

    const indicesToDelete = new Map<number, string | null>();
    const usedIndices = new Set<number>();

    for (const pair of deletionPairs) {
      const delContent = pair.deletion.content;
      const delContextBefore = pair.deletion.contextBefore;
      const delContextAfter = pair.deletion.contextAfter;

      const matchingIndices: number[] = [];
      for (let i = 0; i < lines.length; i++) {
        if (lines[i] === delContent && !usedIndices.has(i)) {
          matchingIndices.push(i);
        }
      }

      if (matchingIndices.length === 0) continue;

      let bestMatch = matchingIndices[0];
      if (matchingIndices.length > 1 && delContextBefore) {
        let bestScore = -1;
        for (const idx of matchingIndices) {
          const targetContext = this.getLineContext(lines, idx, 2);
          let score = 0;
          if (delContextBefore) {
            for (const ctxLine of delContextBefore) {
              if (targetContext.before.includes(ctxLine)) score++;
            }
          }
          if (delContextAfter) {
            for (const ctxLine of delContextAfter) {
              if (targetContext.after.includes(ctxLine)) score++;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            bestMatch = idx;
          }
        }
      }

      usedIndices.add(bestMatch);
      const replacementContent = pair.addition ? pair.addition.content : null;
      indicesToDelete.set(bestMatch, replacementContent);
    }

    const newLines: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (indicesToDelete.has(i)) {
        const replacement = indicesToDelete.get(i)!;
        if (replacement !== null) {
          newLines.push(replacement);
        }
      } else {
        newLines.push(lines[i]);
      }
    }

    const insertions: Array<{ index: number; content: string; originalOrder: number }> = [];

    for (const addition of unpairedAdditions) {
      const addContent = addition.content;
      const addContextBefore = addition.contextBefore;
      const addContextAfter = addition.contextAfter;

      let insertIndex = -1;

      if (addContextBefore && addContextBefore.length > 0) {
        for (let i = 0; i < newLines.length; i++) {
          let matchScore = 0;
          for (let j = 0; j < addContextBefore.length && i - j >= 0; j++) {
            if (newLines[i - j] === addContextBefore[addContextBefore.length - 1 - j]) {
              matchScore++;
            }
          }
          if (addContextAfter && addContextAfter.length > 0) {
            for (let j = 0; j < addContextAfter.length && i + 1 + j < newLines.length; j++) {
              if (newLines[i + 1 + j] === addContextAfter[j]) {
                matchScore++;
              }
            }
          }
          if (matchScore >= Math.max(1, (addContextBefore?.length || 0) + (addContextAfter?.length || 0) - 1)) {
            insertIndex = i + 1;
            break;
          }
        }
      }

      if (insertIndex === -1 && addContextAfter && addContextAfter.length > 0) {
        for (let i = 0; i < newLines.length; i++) {
          let matchScore = 0;
          for (let j = 0; j < addContextAfter.length && i + j < newLines.length; j++) {
            if (newLines[i + j] === addContextAfter[j]) {
              matchScore++;
            }
          }
          if (matchScore >= Math.max(1, addContextAfter.length - 1)) {
            insertIndex = i;
            break;
          }
        }
      }

      if (insertIndex === -1) {
        insertIndex = newLines.length;
      }

      insertions.push({ index: insertIndex, content: addContent, originalOrder: insertions.length });
    }

    insertions.sort((a, b) => {
      if (b.index !== a.index) return b.index - a.index;
      return b.originalOrder - a.originalOrder;
    });

    for (const ins of insertions) {
      newLines.splice(ins.index, 0, ins.content);
    }

    return newLines.join(lineEnding) + lineEnding;
  }

  /**
   * Execute manual rewrite
   */
  async executeManualRewrite(
    commitsToRewrite: CommitWithStats[],
    edits: ContentEdit[],
    parentOrRoot: string,
    preserveOriginalAuthor: boolean = false
  ): Promise<void> {
    switch (this.rewriteMethod) {
      case 'cherry-pick':
        return this.executeManualRewriteCherryPick(commitsToRewrite, edits, parentOrRoot, preserveOriginalAuthor);
      case 'fast-import':
        return this.executeManualRewriteFastImport(commitsToRewrite, edits, parentOrRoot, preserveOriginalAuthor);
      case 'plumbing':
        return this.executeManualRewritePlumbing(commitsToRewrite, edits, parentOrRoot, preserveOriginalAuthor);
      default:
        return this.executeManualRewriteFastImport(commitsToRewrite, edits, parentOrRoot, preserveOriginalAuthor);
    }
  }

  /**
   * Execute manual rewrite using cherry-pick
   */
  async executeManualRewriteCherryPick(
    commitsToRewrite: CommitWithStats[],
    edits: ContentEdit[],
    parentOrRoot: string,
    preserveOriginalAuthor: boolean = false
  ): Promise<void> {
    const editMap = new Map<string, Map<string, string | null>>();
    for (const edit of edits) {
      editMap.set(edit.originalHash, edit.files);
    }

    const currentBranch = (await this.getCurrentBranch()) || 'master';

    if (parentOrRoot === '--root') {
      await this.git.checkout(['--orphan', 'temp-rewrite-branch']);
      await this.git.raw(['reset', '--hard']);
    } else {
      await this.git.checkout(['--detach', parentOrRoot]);
    }

    const total = commitsToRewrite.length;
    for (let i = 0; i < commitsToRewrite.length; i++) {
      const commit = commitsToRewrite[i];

      // Report progress
      const progress = Math.round(((i + 1) / total) * 100);
      this.reportProgress(`Rewriting commits... (${i + 1}/${total})`, progress);

      const message = commit.message + (commit.body ? '\n\n' + commit.body : '');

      let authorOption: string | null = null;
      if (preserveOriginalAuthor) {
        const metadata = await this.getCommitMetadata(commit.hash);
        authorOption = `${metadata.author} <${metadata.authorEmail}>`;
      }

      const fileModifications = editMap.get(commit.hash);

      if (fileModifications) {
        try {
          await this.git.raw(['cherry-pick', '--no-commit', commit.hash]);
        } catch {
          try {
            await this.git.raw(['cherry-pick', '--abort']);
          } catch {
            // Ignore
          }
          await this.git.raw(['reset', '--hard', 'HEAD']);
        }

        for (const [filePath, newContent] of fileModifications) {
          const fullPath = path.join(this.repoPath, filePath);

          if (newContent === null) {
            if (fs.existsSync(fullPath)) {
              fs.unlinkSync(fullPath);
            }
          } else {
            const dir = path.dirname(fullPath);
            if (!fs.existsSync(dir)) {
              fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(fullPath, newContent);
          }
        }

        await this.git.add(['-A']);

        const commitOptions: Record<string, string | null> = { '--allow-empty': null };
        if (authorOption) {
          commitOptions['--author'] = authorOption;
        }
        await this.git.commit(message, commitOptions);
      } else {
        try {
          await this.git.raw(['cherry-pick', commit.hash]);
        } catch (e) {
          const status = await this.git.status();
          const errorMsg = e instanceof Error ? e.message : '';

          if (status.conflicted.length > 0) {
            for (const conflictedFile of status.conflicted) {
              try {
                const originalContent = await this.git.show([`${commit.hash}:${conflictedFile}`]);
                const fullPath = path.join(this.repoPath, conflictedFile);
                fs.writeFileSync(fullPath, originalContent);
              } catch {
                const fullPath = path.join(this.repoPath, conflictedFile);
                if (fs.existsSync(fullPath)) {
                  fs.unlinkSync(fullPath);
                }
              }
            }
            await this.git.add(['-A']);
            await this.git.raw(['cherry-pick', '--continue']);
          } else if (
            errorMsg.includes('nothing to commit') ||
            errorMsg.includes('cherry-pick is now empty') ||
            errorMsg.includes('working tree clean')
          ) {
            try {
              await this.git.raw(['cherry-pick', '--abort']);
            } catch {
              // Ignore
            }
            const emptyMessage = commit.message + (commit.body ? '\n\n' + commit.body : '');
            const emptyCommitOptions: Record<string, string | null> = { '--allow-empty': null };
            if (authorOption) {
              emptyCommitOptions['--author'] = authorOption;
            }
            await this.git.commit(emptyMessage, emptyCommitOptions);
          } else {
            throw e;
          }
        }
      }
    }

    const newHead = (await this.git.revparse(['HEAD'])).trim();
    await this.git.branch(['-f', currentBranch, newHead]);
    await this.git.checkout([currentBranch]);

    try {
      await this.git.branch(['-D', 'temp-rewrite-branch']);
    } catch {
      // Ignore
    }
  }

  /**
   * Execute interactive rebase with edit stops
   */
  async executeRebaseWithEdits(parentOrRoot: string, todoLines: string[], edits: ContentEdit[]): Promise<void> {
    const timestamp = Date.now();
    const todoFile = path.join(os.tmpdir(), `git-rebase-todo-${timestamp}`);
    const scriptFile = path.join(os.tmpdir(), `git-seq-editor-${timestamp}.sh`);

    fs.writeFileSync(todoFile, todoLines.join('\n'));

    const todoFileUnix = todoFile.replace(/\\/g, '/');
    fs.writeFileSync(scriptFile, `#!/bin/sh\ncp "${todoFileUnix}" "$1"`);

    const env: NodeJS.ProcessEnv = { ...process.env };
    env.GIT_SEQUENCE_EDITOR = `sh "${scriptFile.replace(/\\/g, '/')}"`;

    try {
      const rebaseArgs = parentOrRoot === '--root' ? ['-i', '--root'] : ['-i', parentOrRoot];
      try {
        await this.git.env(env).rebase(rebaseArgs);
      } catch (e) {
        if (!this.isRebaseInProgress()) {
          const errorMessage = e instanceof Error ? e.message : String(e);
          throw new Error(`Rebase failed to start: ${errorMessage}`);
        }
      }

      for (let i = 0; i < edits.length; i++) {
        const edit = edits[i];

        if (!this.isRebaseInProgress()) {
          throw new Error(`Expected to be at edit stop ${i + 1}, but rebase is not in progress.`);
        }

        for (const [filePath, newContent] of edit.files) {
          const fullPath = path.join(this.repoPath, filePath);

          if (newContent === null) {
            if (fs.existsSync(fullPath)) {
              fs.unlinkSync(fullPath);
            }
          } else {
            const dir = path.dirname(fullPath);
            if (!fs.existsSync(dir)) {
              fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(fullPath, newContent);
          }
        }

        await this.git.add(['-A']);

        try {
          await this.git.commit([], { '--amend': null, '--no-edit': null, '--allow-empty': null });
        } catch (e) {
          const errorMessage = e instanceof Error ? e.message : String(e);
          throw new Error(`Failed to amend commit at edit ${i + 1}: ${errorMessage}`);
        }

        try {
          await this.git.rebase(['--continue']);
        } catch (e) {
          if (!this.isRebaseInProgress() && i < edits.length - 1) {
            const errorMessage = e instanceof Error ? e.message : String(e);
            throw new Error(`Rebase stopped unexpectedly after edit ${i + 1}: ${errorMessage}`);
          }
          if (this.isRebaseInProgress()) {
            const status = await this.git.status();
            if (status.conflicted.length > 0) {
              throw new Error('Merge conflict occurred during rebase.');
            }
          }
        }
      }

      if (this.isRebaseInProgress()) {
        try {
          await this.git.rebase(['--continue']);
        } catch {
          if (this.isRebaseInProgress()) {
            throw new Error('Rebase did not complete properly.');
          }
        }
      }
    } finally {
      try {
        fs.unlinkSync(todoFile);
      } catch {
        // Ignore
      }
      try {
        fs.unlinkSync(scriptFile);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Restore HEAD to a specific commit (used for undo)
   * Saves current HEAD to redo stack before restoring
   */
  async restoreHead(hash: string): Promise<void> {
    return this.execWithLog(`git reset --hard ${hash.substring(0, 7)}`, async () => {
      // Save current HEAD to redo stack before restoring
      const currentHead = await this.git.revparse(['HEAD']);
      const currentHeadTrimmed = currentHead.trim();

      // Get the description of the current HEAD from history
      this.loadHeadHistoryFromFile();
      const currentEntry = this.headHistory.find(e => e.hash === currentHeadTrimmed);
      const description = currentEntry?.description || 'Unknown state';

      this.pushToRedoStack({
        hash: currentHeadTrimmed,
        description,
        timestamp: new Date().toISOString(),
      });

      await this.git.reset(['--hard', hash]);
      await this.saveHeadSnapshot('Restored HEAD');
    });
  }
}

export default GitService;
