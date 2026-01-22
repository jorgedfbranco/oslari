// Type definitions for Electron context bridge APIs

import type {
  Commit,
  FileChange,
  FileDiff,
  HeadHistoryEntry,
  BranchInfo,
  Settings,
  AppInfo,
  RewriteMethods,
  RewriteMethod,
  HighlightResult,
  MoveChangesSpec,
  GitLogEntry,
} from './index';

export interface HljsAPI {
  isLoaded: () => boolean;
  getError: () => string | null;
  getLanguages: () => string[];
  highlight: (code: string, filePath?: string) => HighlightResult;
}

export interface OpenRepositoryResult {
  success: boolean;
  canceled?: boolean;
  path?: string;
  branches?: BranchInfo[];
  currentBranch?: string;
  error?: string;
}

export interface GitAPI {
  // App info
  getAppInfo: () => Promise<AppInfo>;

  // Repository operations
  openRepository: () => Promise<OpenRepositoryResult>;
  openRepositoryPath: (path: string) => Promise<OpenRepositoryResult>;
  getRecentRepositories: () => Promise<string[]>;
  removeFromRecentRepositories: (path: string) => Promise<void>;
  setTitle: (title: string) => Promise<void>;
  openInExplorer: (filePath: string) => Promise<void>;
  openFile: (filePath: string) => Promise<void>;
  openFolderInExplorer: (filePath: string) => Promise<void>;
  openRepoInExplorer: () => Promise<void>;
  checkFileExists: (filePath: string) => Promise<boolean>;

  // Commit operations
  getCommits: (branch: string, baseBranch?: string | null) => Promise<Commit[]>;
  getDefaultBaseBranch: () => Promise<string | null>;
  getCommitFiles: (commitHash: string) => Promise<FileChange[]>;
  getFileDiff: (commitHash: string, filePath: string) => Promise<FileDiff>;
  getFileContents: (commitHash: string, filePath: string, fileStatus: string) => Promise<{ before: string; after: string }>;

  // Edit operations
  editCommitMessage: (commitHash: string, newMessage: string) => Promise<void>;
  squashCommits: (commitHashes: string[], message: string) => Promise<void>;
  reorderCommits: (commitOrder: string[]) => Promise<void>;
  checkoutBranch: (branch: string) => Promise<void>;
  insertEmptyCommit: (commitHash: string, position: 'before' | 'after', message: string) => Promise<void>;
  deleteCommits: (commitHashes: string[]) => Promise<void>;
  moveChanges: (spec: MoveChangesSpec) => Promise<void>;
  deleteEmptyCommits: () => Promise<{ deletedCount: number; deletedHashes: string[] }>;

  // Rebase operations
  isRebaseInProgress: () => Promise<boolean>;
  abortRebase: () => Promise<void>;

  // Edit commit mode
  startEditCommit: (commitHash: string) => Promise<{ originalHead: string; originalBranch: string }>;
  finishEditCommit: () => Promise<void>;
  cancelEditCommit: (originalHead: string) => Promise<void>;

  // Rewrite method settings
  getRewriteMethod: () => Promise<RewriteMethod>;
  setRewriteMethod: (method: RewriteMethod) => Promise<void>;
  getRewriteMethods: () => Promise<RewriteMethods>;

  // HEAD history (undo)
  getHeadHistory: (limit?: number) => Promise<HeadHistoryEntry[]>;
  restoreHead: (hash: string) => Promise<void>;

  // Redo stack
  getRedoStack: () => Promise<HeadHistoryEntry[]>;
  redo: () => Promise<void>;
  clearRedoStack: () => Promise<void>;

  // Settings
  getSettings: () => Promise<Settings>;
  onSettingsChanged: (callback: (settings: Settings) => void) => void;

  // Menu event listeners
  onMenuOpenRepository: (callback: () => void) => void;
  onMenuRefreshRepository: (callback: () => void) => void;
  onMenuCloseRepository: (callback: () => void) => void;
  onMenuUndo: (callback: () => void) => void;
  onMenuRedo: (callback: () => void) => void;
  onMenuShowHistory: (callback: () => void) => void;
  onRepositoryOpened: (callback: (data: {
    success?: boolean;
    path?: string;
    branches?: Array<{ name: string; current?: boolean }>;
    currentBranch?: string;
    error?: string;
  }) => void) => void;
  onRepositoryError: (callback: (error: string) => void) => void;

  // Diffs menu event listeners
  onMenuDiffUnified: (callback: () => void) => void;
  onMenuDiffInline: (callback: () => void) => void;
  onMenuDiffSideBySide: (callback: () => void) => void;
  onMenuDiffChangesOnly: (callback: () => void) => void;
  onMenuDiffFullFile: (callback: () => void) => void;
  onMenuDiffSyntaxHighlight: (callback: () => void) => void;
  onMenuDiffLinenumLeft: (callback: () => void) => void;
  onMenuDiffLinenumRight: (callback: () => void) => void;

  // View menu event listeners
  onMenuSetFilterPanel: (callback: (visible: boolean) => void) => void;
  onMenuSetConsolePanel: (callback: (visible: boolean) => void) => void;
  onMenuSetLeftPanel: (callback: (visible: boolean) => void) => void;
  setPanelVisibility: (panel: string, visible: boolean) => Promise<void>;

  // Help menu
  onMenuShowAbout: (callback: () => void) => void;
  openExternalLink: (url: string) => Promise<void>;
  openPathInExplorer: (path: string) => Promise<void>;

  // Git console logging
  onGitLog: (callback: (data: GitLogEntry) => void) => void;

  // Binary extensions
  getBinaryExtensions: () => Promise<string[]>;
  addBinaryExtension: (extension: string) => Promise<boolean>;
  removeBinaryExtension: (extension: string) => Promise<boolean>;
  openBinaryExtensionsFile: () => Promise<void>;

  // File icons
  getFileIcon: (extension: string) => Promise<string | null>;

  // Commits list gradient
  onSetCommitsGradient: (callback: (gradient: string) => void) => void;

  // Right panel gradient
  onSetRightPanelGradient: (callback: (gradient: string) => void) => void;

  // Diff viewer gradient
  onSetDiffGradient: (callback: (gradient: string) => void) => void;

  // Progress updates
  onProgressUpdate: (callback: (data: { message: string; progress: number | null }) => void) => void;
}

declare global {
  interface Window {
    hljs: HljsAPI;
    gitAPI: GitAPI;
  }
}

export {};
