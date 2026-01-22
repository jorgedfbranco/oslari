import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import type { HljsAPI, GitAPI, OpenRepositoryResult } from './src/types/electron';
import type {
  Commit,
  FileChange,
  FileDiff,
  HeadHistoryEntry,
  AppInfo,
  RewriteMethods,
  RewriteMethod,
  HighlightResult,
  MoveChangesSpec,
  Settings,
  GitLogEntry,
} from './src/types';

// Highlight.js types
interface HLJSApi {
  listLanguages: () => string[];
  getLanguage: (name: string) => unknown;
  highlight: (code: string, options: { language: string }) => { value: string };
  highlightAuto: (code: string) => { value: string };
}

// Load full highlight.js with common languages
let hljs: HLJSApi | null = null;
let hljsError: string | null = null;
try {
  // Use the full highlight.js bundle which includes common languages
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  hljs = require('highlight.js') as HLJSApi;
  console.log('highlight.js loaded successfully, languages:', hljs.listLanguages().length);
} catch (e) {
  hljsError = (e as Error).message;
  console.error('Failed to load highlight.js:', e);
}

// Map file extensions to languages
const extensionToLanguage: Record<string, string> = {
  // Kotlin/Java/JVM
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.api': 'kotlin',
  '.java': 'java',
  '.groovy': 'groovy',
  '.gradle': 'gradle',
  '.scala': 'scala',
  '.clj': 'clojure',
  '.cljs': 'clojure',
  // C/C++
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.cxx': 'cpp',
  '.hpp': 'cpp',
  '.hh': 'cpp',
  '.hxx': 'cpp',
  // C#/.NET
  '.cs': 'csharp',
  '.fs': 'fsharp',
  '.vb': 'vbnet',
  // Web
  '.html': 'xml',
  '.htm': 'xml',
  '.xhtml': 'xml',
  '.xml': 'xml',
  '.svg': 'xml',
  '.xsl': 'xml',
  '.xslt': 'xml',
  '.json': 'json',
  '.json5': 'json',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.vue': 'xml',
  '.svelte': 'xml',
  '.css': 'css',
  '.scss': 'scss',
  '.sass': 'scss',
  '.less': 'less',
  '.styl': 'stylus',
  // Python
  '.py': 'python',
  '.pyw': 'python',
  '.pyi': 'python',
  '.pyx': 'python',
  // Ruby
  '.rb': 'ruby',
  '.erb': 'erb',
  '.rake': 'ruby',
  '.gemspec': 'ruby',
  // PHP
  '.php': 'php',
  '.phtml': 'php',
  // Go
  '.go': 'go',
  '.mod': 'go',
  // Rust
  '.rs': 'rust',
  // Swift/Objective-C
  '.swift': 'swift',
  '.m': 'objectivec',
  '.mm': 'objectivec',
  // Shell
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.fish': 'bash',
  '.ps1': 'powershell',
  '.psm1': 'powershell',
  '.bat': 'dos',
  '.cmd': 'dos',
  // Config/Data
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.toml': 'ini',
  '.ini': 'ini',
  '.cfg': 'ini',
  '.conf': 'ini',
  '.env': 'ini',
  '.properties': 'properties',
  '.gitignore': 'plaintext',
  '.dockerignore': 'plaintext',
  '.editorconfig': 'ini',
  // Database
  '.sql': 'sql',
  '.pgsql': 'pgsql',
  '.plsql': 'sql',
  // Documentation
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.rst': 'plaintext',
  '.tex': 'latex',
  '.latex': 'latex',
  // Misc programming
  '.lua': 'lua',
  '.r': 'r',
  '.R': 'r',
  '.pl': 'perl',
  '.pm': 'perl',
  '.ex': 'elixir',
  '.exs': 'elixir',
  '.erl': 'erlang',
  '.hrl': 'erlang',
  '.hs': 'haskell',
  '.lhs': 'haskell',
  '.ml': 'ocaml',
  '.mli': 'ocaml',
  '.lisp': 'lisp',
  '.el': 'lisp',
  '.vim': 'vim',
  '.vimrc': 'vim',
  '.asm': 'x86asm',
  '.s': 'x86asm',
  // Build/DevOps
  '.dockerfile': 'dockerfile',
  '.tf': 'terraform',
  '.tfvars': 'terraform',
  '.hcl': 'terraform',
  '.cmake': 'cmake',
  '.make': 'makefile',
  '.makefile': 'makefile',
  // Other
  '.diff': 'diff',
  '.patch': 'diff',
  '.proto': 'protobuf',
  '.graphql': 'graphql',
  '.gql': 'graphql',
  '.wasm': 'wasm',
  '.wat': 'wasm'
};

// Helper to escape HTML in preload context
function escapeHtmlPreload(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const hljsAPI: HljsAPI = {
  // Debug info accessible from renderer
  isLoaded: (): boolean => !!hljs,
  getError: (): string | null => hljsError,
  getLanguages: (): string[] => hljs ? hljs.listLanguages() : [],

  highlight: (code: string, filePath?: string): HighlightResult => {
    if (!hljs || !code) {
      // Return object with debug info
      return { html: escapeHtmlPreload(code || ''), debug: { loaded: !!hljs, error: hljsError } };
    }

    try {
      const ext = filePath ? '.' + filePath.split('.').pop()!.toLowerCase() : '';
      const language = extensionToLanguage[ext];
      const hasLanguage = language ? !!hljs.getLanguage(language) : false;

      let result: string;
      if (language && hasLanguage) {
        result = hljs.highlight(code, { language }).value;
      } else {
        result = hljs.highlightAuto(code).value;
      }

      return {
        html: result,
        debug: { ext, language, hasLanguage, sampleOutput: result.substring(0, 100) }
      };
    } catch (e) {
      return { html: escapeHtmlPreload(code), debug: { error: (e as Error).message } };
    }
  }
};

contextBridge.exposeInMainWorld('hljs', hljsAPI);

const gitAPI: GitAPI = {
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke('get-app-info'),
  openRepository: (): Promise<OpenRepositoryResult> => ipcRenderer.invoke('open-repository'),
  openRepositoryPath: (path: string): Promise<OpenRepositoryResult> => ipcRenderer.invoke('open-repository-path', path),
  getRecentRepositories: (): Promise<string[]> => ipcRenderer.invoke('get-recent-repositories'),
  removeFromRecentRepositories: (path: string): Promise<void> => ipcRenderer.invoke('remove-from-recent-repositories', path),
  setTitle: (title: string): Promise<void> => ipcRenderer.invoke('set-title', title),
  openInExplorer: (filePath: string): Promise<void> => ipcRenderer.invoke('open-in-explorer', filePath),
  openFile: (filePath: string): Promise<void> => ipcRenderer.invoke('open-file', filePath),
  openFolderInExplorer: (filePath: string): Promise<void> => ipcRenderer.invoke('open-folder-in-explorer', filePath),
  openRepoInExplorer: (): Promise<void> => ipcRenderer.invoke('open-repo-in-explorer'),
  checkFileExists: (filePath: string): Promise<boolean> => ipcRenderer.invoke('check-file-exists', filePath),

  getCommits: async (branch: string, baseBranch?: string | null): Promise<Commit[]> => {
    const result = await ipcRenderer.invoke('get-commits', branch, baseBranch);
    if (!result.success) throw new Error(result.error);
    return result.commits;
  },
  getDefaultBaseBranch: async (): Promise<string | null> => {
    const result = await ipcRenderer.invoke('get-default-base-branch');
    if (!result.success) throw new Error(result.error);
    return result.baseBranch;
  },

  getCommitFiles: async (commitHash: string): Promise<FileChange[]> => {
    const result = await ipcRenderer.invoke('get-commit-files', commitHash);
    if (!result.success) throw new Error(result.error);
    return result.files;
  },

  getFileDiff: async (commitHash: string, filePath: string): Promise<FileDiff> => {
    const result = await ipcRenderer.invoke('get-file-diff', commitHash, filePath);
    if (!result.success) throw new Error(result.error);
    return result.diff;
  },

  getFileContents: async (commitHash: string, filePath: string, fileStatus: string): Promise<{ before: string; after: string }> => {
    const result = await ipcRenderer.invoke('get-file-contents', commitHash, filePath, fileStatus);
    if (!result.success) throw new Error(result.error);
    return { before: result.oldContent, after: result.newContent };
  },

  editCommitMessage: async (commitHash: string, newMessage: string): Promise<void> => {
    const result = await ipcRenderer.invoke('edit-commit-message', commitHash, newMessage);
    if (!result.success) throw new Error(result.error);
  },

  squashCommits: async (commitHashes: string[], message: string): Promise<void> => {
    const result = await ipcRenderer.invoke('squash-commits', commitHashes, message);
    if (!result.success) throw new Error(result.error);
  },

  reorderCommits: async (commitOrder: string[]): Promise<void> => {
    const result = await ipcRenderer.invoke('reorder-commits', commitOrder);
    if (!result.success) throw new Error(result.error);
  },

  checkoutBranch: async (branch: string): Promise<void> => {
    const result = await ipcRenderer.invoke('checkout-branch', branch);
    if (!result.success) throw new Error(result.error);
  },

  insertEmptyCommit: async (commitHash: string, position: 'before' | 'after', message: string): Promise<void> => {
    const result = await ipcRenderer.invoke('insert-empty-commit', commitHash, position, message);
    if (!result.success) throw new Error(result.error);
  },

  deleteCommits: async (commitHashes: string[]): Promise<void> => {
    const result = await ipcRenderer.invoke('delete-commits', commitHashes);
    if (!result.success) throw new Error(result.error);
  },

  isRebaseInProgress: async (): Promise<boolean> => {
    const result = await ipcRenderer.invoke('is-rebase-in-progress');
    if (!result.success) throw new Error(result.error);
    return result.inProgress;
  },

  abortRebase: async (): Promise<void> => {
    const result = await ipcRenderer.invoke('abort-rebase');
    if (!result.success) throw new Error(result.error);
  },

  // Edit commit mode
  startEditCommit: async (commitHash: string): Promise<{ originalHead: string; originalBranch: string }> => {
    const result = await ipcRenderer.invoke('start-edit-commit', commitHash);
    if (!result.success) throw new Error(result.error);
    return { originalHead: result.originalHead, originalBranch: result.originalBranch };
  },

  finishEditCommit: async (): Promise<void> => {
    const result = await ipcRenderer.invoke('finish-edit-commit');
    if (!result.success) throw new Error(result.error);
  },

  cancelEditCommit: async (originalHead: string): Promise<void> => {
    const result = await ipcRenderer.invoke('cancel-edit-commit', originalHead);
    if (!result.success) throw new Error(result.error);
  },

  moveChanges: async (spec: MoveChangesSpec): Promise<void> => {
    const result = await ipcRenderer.invoke('move-changes', spec);
    if (!result.success) throw new Error(result.error);
  },

  deleteEmptyCommits: async (): Promise<{ deletedCount: number; deletedHashes: string[] }> => {
    const result = await ipcRenderer.invoke('delete-empty-commits');
    if (!result.success) throw new Error(result.error);
    return { deletedCount: result.deletedCount, deletedHashes: result.deletedHashes };
  },

  // Rewrite method settings (these return directly, not wrapped)
  getRewriteMethod: (): Promise<RewriteMethod> =>
    ipcRenderer.invoke('get-rewrite-method'),
  setRewriteMethod: async (method: RewriteMethod): Promise<void> => {
    const result = await ipcRenderer.invoke('set-rewrite-method', method);
    if (result && !result.success) throw new Error(result.error);
  },
  getRewriteMethods: (): Promise<RewriteMethods> =>
    ipcRenderer.invoke('get-rewrite-methods'),

  // HEAD history (undo)
  getHeadHistory: async (limit: number = 20): Promise<HeadHistoryEntry[]> => {
    const result = await ipcRenderer.invoke('get-head-history', limit);
    if (!result.success) throw new Error(result.error);
    return result.history;
  },
  restoreHead: async (hash: string): Promise<void> => {
    const result = await ipcRenderer.invoke('restore-head', hash);
    if (!result.success) throw new Error(result.error);
  },

  // Redo stack
  getRedoStack: async (): Promise<HeadHistoryEntry[]> => {
    const result = await ipcRenderer.invoke('get-redo-stack');
    if (!result.success) throw new Error(result.error);
    return result.stack;
  },
  redo: async (): Promise<void> => {
    const result = await ipcRenderer.invoke('redo');
    if (!result.success) throw new Error(result.error);
  },
  clearRedoStack: async (): Promise<void> => {
    const result = await ipcRenderer.invoke('clear-redo-stack');
    if (!result.success) throw new Error(result.error);
  },

  // Settings
  getSettings: (): Promise<Settings> => ipcRenderer.invoke('get-settings'),
  onSettingsChanged: (callback: (settings: Settings) => void): void => {
    ipcRenderer.on('settings-changed', (_event: IpcRendererEvent, settings: Settings) => callback(settings));
  },

  // Menu event listeners
  onMenuOpenRepository: (callback: () => void): void => {
    ipcRenderer.on('menu-open-repository', callback);
  },
  onMenuRefreshRepository: (callback: () => void): void => {
    ipcRenderer.on('menu-refresh-repository', callback);
  },
  onMenuCloseRepository: (callback: () => void): void => {
    ipcRenderer.on('menu-close-repository', callback);
  },
  onMenuUndo: (callback: () => void): void => {
    ipcRenderer.on('menu-undo', callback);
  },
  onMenuRedo: (callback: () => void): void => {
    ipcRenderer.on('menu-redo', callback);
  },
  onMenuShowHistory: (callback: () => void): void => {
    ipcRenderer.on('menu-show-history', callback);
  },
  onRepositoryOpened: (callback: (data: {
    success?: boolean;
    path?: string;
    branches?: Array<{ name: string; current?: boolean }>;
    currentBranch?: string;
    error?: string;
  }) => void): void => {
    ipcRenderer.on('repository-opened', (_event: IpcRendererEvent, data) => callback(data));
  },
  onRepositoryError: (callback: (error: string) => void): void => {
    ipcRenderer.on('repository-error', (_event: IpcRendererEvent, error: string) => callback(error));
  },

  // Diffs menu event listeners
  onMenuDiffUnified: (callback: () => void): void => {
    ipcRenderer.on('menu-diff-unified', callback);
  },
  onMenuDiffInline: (callback: () => void): void => {
    ipcRenderer.on('menu-diff-inline', callback);
  },
  onMenuDiffSideBySide: (callback: () => void): void => {
    ipcRenderer.on('menu-diff-side-by-side', callback);
  },
  onMenuDiffChangesOnly: (callback: () => void): void => {
    ipcRenderer.on('menu-diff-changes-only', callback);
  },
  onMenuDiffFullFile: (callback: () => void): void => {
    ipcRenderer.on('menu-diff-full-file', callback);
  },
  onMenuDiffSyntaxHighlight: (callback: () => void): void => {
    ipcRenderer.on('menu-diff-syntax-highlight', callback);
  },
  onMenuDiffLinenumLeft: (callback: () => void): void => {
    ipcRenderer.on('menu-diff-linenum-left', callback);
  },
  onMenuDiffLinenumRight: (callback: () => void): void => {
    ipcRenderer.on('menu-diff-linenum-right', callback);
  },

  // View menu event listeners
  onMenuSetFilterPanel: (callback: (visible: boolean) => void): void => {
    ipcRenderer.on('menu-set-filter-panel', (_event: IpcRendererEvent, visible: boolean) => callback(visible));
  },
  onMenuSetConsolePanel: (callback: (visible: boolean) => void): void => {
    ipcRenderer.on('menu-set-console-panel', (_event: IpcRendererEvent, visible: boolean) => callback(visible));
  },
  onMenuSetLeftPanel: (callback: (visible: boolean) => void): void => {
    ipcRenderer.on('menu-set-left-panel', (_event: IpcRendererEvent, visible: boolean) => callback(visible));
  },
  setPanelVisibility: (panel: string, visible: boolean): Promise<void> =>
    ipcRenderer.invoke('set-panel-visibility', panel, visible),

  // Help menu
  onMenuShowAbout: (callback: () => void): void => {
    ipcRenderer.on('menu-show-about', callback);
  },
  openExternalLink: (url: string): Promise<void> => ipcRenderer.invoke('open-external-link', url),
  openPathInExplorer: (path: string): Promise<void> => ipcRenderer.invoke('open-path-in-explorer', path),

  // Git console logging
  onGitLog: (callback: (data: GitLogEntry) => void): void => {
    ipcRenderer.on('git-log', (_event: IpcRendererEvent, data: GitLogEntry) => callback(data));
  },

  // Binary extensions
  getBinaryExtensions: (): Promise<string[]> => ipcRenderer.invoke('get-binary-extensions'),
  addBinaryExtension: (extension: string): Promise<boolean> => ipcRenderer.invoke('add-binary-extension', extension),
  removeBinaryExtension: (extension: string): Promise<boolean> => ipcRenderer.invoke('remove-binary-extension', extension),
  openBinaryExtensionsFile: (): Promise<void> => ipcRenderer.invoke('open-binary-extensions-file'),

  // File icons
  getFileIcon: (extension: string): Promise<string | null> => ipcRenderer.invoke('get-file-icon', extension),

  // Commits list gradient
  onSetCommitsGradient: (callback: (gradient: string) => void): void => {
    ipcRenderer.on('set-commits-gradient', (_event: IpcRendererEvent, gradient: string) => callback(gradient));
  },

  // Right panel gradient
  onSetRightPanelGradient: (callback: (gradient: string) => void): void => {
    ipcRenderer.on('set-right-panel-gradient', (_event: IpcRendererEvent, gradient: string) => callback(gradient));
  },

  // Diff viewer gradient
  onSetDiffGradient: (callback: (gradient: string) => void): void => {
    ipcRenderer.on('set-diff-gradient', (_event: IpcRendererEvent, gradient: string) => callback(gradient));
  },

  // Progress updates
  onProgressUpdate: (callback: (data: { message: string; progress: number | null }) => void): void => {
    ipcRenderer.on('progress-update', (_event: IpcRendererEvent, data: { message: string; progress: number | null }) => callback(data));
  },
};

contextBridge.exposeInMainWorld('gitAPI', gitAPI);
