// Core types for Oslari Git Rewriter

export interface Commit {
  hash: string;
  message: string;
  body?: string;
  date: string;
  author: string;
  email: string;
  parentHash?: string | null;
  // Stats (optional, populated when available)
  shortHash?: string;
  filesChanged?: number;
  insertions?: number;
  deletions?: number;
}

export interface CommitMetadata {
  author: string;
  authorEmail: string;
  authorDate: string;
  committer: string;
  committerEmail: string;
  committerDate: string;
  message: string;
  parentHash: string | null;
}

export interface TreeEntry {
  mode: string;
  type: string;
  hash: string;
  path: string;
}

export interface FileChange {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'copied';
  oldPath?: string;
  additions: number;
  deletions: number;
}

export interface DiffLine {
  type: 'addition' | 'deletion' | 'context';
  content: string;
  lineNumber?: number;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiff {
  file: string;
  oldFile?: string;
  status: string;
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
  isBinary: boolean;
}

export interface ParsedDiff {
  additions: Array<{ content: string; contextBefore: string[]; contextAfter: string[] }>;
  deletions: Array<{ content: string; contextBefore: string[]; contextAfter: string[] }>;
}

export interface MoveChange {
  type: 'addition' | 'deletion';
  content: string;
  contextBefore?: string[];
  contextAfter?: string[];
}

export interface MoveChangesSpec {
  sourceCommit: string;
  targetCommit: string;
  file: string;
  branch: string;
  changes?: MoveChange[];
}

export interface HeadHistoryEntry {
  hash: string;
  description: string;
  timestamp: string;
}

export interface BranchInfo {
  name: string;
  current: boolean;
  remote?: boolean;
}

export interface Settings {
  preserveAuthor?: boolean;
  rewriteMethod?: string;
  showWhitespace?: boolean;
  diffWhiteText?: boolean;
  grayOutBaseBranchCommits?: boolean;
  [key: string]: unknown;
}

export interface GitLogEntry {
  command: string;
  output: string;
  isError: boolean;
  duration: number | null;
  timestamp: string;
}

export interface AppInfo {
  name: string;
  version: string;
}

export interface RewriteMethods {
  CHERRY_PICK: 'cherry-pick';
  FAST_IMPORT: 'fast-import';
  PLUMBING: 'plumbing';
}

export type RewriteMethod = 'cherry-pick' | 'fast-import' | 'plumbing';

// Highlight.js related types
export interface HighlightResult {
  html: string;
  debug?: {
    loaded?: boolean;
    error?: string | null;
    ext?: string;
    language?: string;
    hasLanguage?: boolean;
    sampleOutput?: string;
  };
}

// Electron IPC event callback types
export type IpcCallback<T = void> = (data: T) => void;

// Commit find result
export interface CommitFindResult {
  index: number;
  commit: Commit | null;
  fullHash: string | null;
}

// Move history tracking (session only)
export interface MoveHistoryEntry {
  id: string;
  sourceCommitMessage: string;
  targetCommitMessage: string;
  filePath: string;
  lineCount?: number; // For partial moves
  timestamp: number;
  // Actual content that was moved (for line-level highlighting)
  movedContent?: {
    additions: string[]; // Lines that were added (without +/- prefix)
    deletions: string[]; // Lines that were deleted (without +/- prefix)
  };
}
