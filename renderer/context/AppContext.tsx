import React, { createContext, useContext, useReducer, useCallback, ReactNode } from 'react';
import type {
  Commit,
  FileChange,
  FileDiff,
  Settings,
  AppInfo,
  GitLogEntry,
  MoveHistoryEntry,
} from '../../src/types';

// State types
export type DiffViewMode = 'unified' | 'inline' | 'side-by-side';
export type DiffContextMode = 'changes' | 'full';

export interface AppState {
  // Repository state
  repoPath: string | null;
  currentBranch: string | null;
  branches: string[];
  baseBranch: string | null;
  defaultBaseBranch: string | null;

  // Commits state
  commits: Commit[];
  selectedCommits: Set<string>;
  currentCommit: Commit | null;
  branchCommitCount: number | null; // Number of commits belonging to branch (before loading base branch commits)
  loadedBaseBranch: string | null; // The base branch name when "Load commits from X" was clicked

  // Files state
  files: FileChange[];
  currentFile: string | null;
  currentDiff: FileDiff | null;
  fileContents: { oldContent: string; newContent: string; rawDiff: string } | null;

  // UI state
  diffViewMode: DiffViewMode;
  diffContextMode: DiffContextMode;
  syntaxHighlightingEnabled: boolean;
  newLineNumPosition: 'left' | 'right';
  leftPanelVisible: boolean;
  filterPanelVisible: boolean;
  consolePanelVisible: boolean;

  // Filter state
  filterText: string;
  filterCaseSensitive: boolean;
  filterUseRegex: boolean;
  filterSearchFiles: boolean;
  filterSearchDiffs: boolean;

  // Cached file paths per commit (for file path searching)
  commitFilePaths: Record<string, string[]>;
  filePathsLoading: boolean;

  // App info and settings
  appInfo: AppInfo;
  settings: Settings;

  // Git log
  gitLogs: GitLogEntry[];

  // Loading states
  isLoading: boolean;
  loadingMessage: string;
  loadingProgress: number | null; // 0-100 for determinate, null for indeterminate

  // Toasts
  toasts: Array<{ id: string; message: string; type: 'info' | 'success' | 'error' }>;

  // Binary extensions version (increments to trigger refresh)
  binaryExtensionsVersion: number;

  // Diff line selection (for moving changes)
  selectedDiffLines: Set<string>; // Format: "hunkIndex-lineIndex"

  // Edit commit mode
  editMode: {
    active: boolean;
    commitHash: string | null;
    commitMessage: string | null;
    originalHead: string | null;
    originalBranch: string | null;
  } | null;

  // Move history tracking (session only)
  moveHistory: MoveHistoryEntry[];
}

// Action types
type AppAction =
  | { type: 'SET_REPO'; payload: { path: string; branch: string; branches: string[] } }
  | { type: 'CLEAR_REPO' }
  | { type: 'SET_COMMITS'; payload: Commit[] }
  | { type: 'SET_CURRENT_COMMIT'; payload: Commit | null }
  | { type: 'SET_SELECTED_COMMITS'; payload: Set<string> }
  | { type: 'TOGGLE_COMMIT_SELECTION'; payload: string }
  | { type: 'SET_FILES'; payload: FileChange[] }
  | { type: 'SET_CURRENT_FILE'; payload: string | null }
  | { type: 'SET_CURRENT_DIFF'; payload: FileDiff | null }
  | { type: 'SET_FILE_CONTENTS'; payload: { oldContent: string; newContent: string; rawDiff: string } | null }
  | { type: 'SET_DIFF_VIEW_MODE'; payload: DiffViewMode }
  | { type: 'SET_DIFF_CONTEXT_MODE'; payload: DiffContextMode }
  | { type: 'TOGGLE_SYNTAX_HIGHLIGHTING' }
  | { type: 'SET_LINENUM_POSITION'; payload: 'left' | 'right' }
  | { type: 'SET_LEFT_PANEL_VISIBLE'; payload: boolean }
  | { type: 'SET_FILTER_PANEL_VISIBLE'; payload: boolean }
  | { type: 'SET_CONSOLE_PANEL_VISIBLE'; payload: boolean }
  | { type: 'SET_FILTER_TEXT'; payload: string }
  | { type: 'TOGGLE_FILTER_CASE_SENSITIVE' }
  | { type: 'TOGGLE_FILTER_REGEX' }
  | { type: 'TOGGLE_FILTER_SEARCH_FILES' }
  | { type: 'TOGGLE_FILTER_SEARCH_DIFFS' }
  | { type: 'SET_COMMIT_FILE_PATHS'; payload: { hash: string; paths: string[] } }
  | { type: 'SET_FILE_PATHS_LOADING'; payload: boolean }
  | { type: 'CLEAR_COMMIT_FILE_PATHS' }
  | { type: 'SET_APP_INFO'; payload: AppInfo }
  | { type: 'SET_SETTINGS'; payload: Settings }
  | { type: 'SET_BASE_BRANCH'; payload: string | null }
  | { type: 'SET_DEFAULT_BASE_BRANCH'; payload: string | null }
  | { type: 'SET_BRANCH_COMMIT_COUNT'; payload: number | null }
  | { type: 'SET_LOADED_BASE_BRANCH'; payload: string | null }
  | { type: 'SET_BRANCHES'; payload: string[] }
  | { type: 'SET_CURRENT_BRANCH'; payload: string }
  | { type: 'ADD_GIT_LOG'; payload: GitLogEntry }
  | { type: 'CLEAR_GIT_LOGS' }
  | { type: 'SET_LOADING'; payload: { isLoading: boolean; message?: string; progress?: number | null } }
  | { type: 'ADD_TOAST'; payload: { id: string; message: string; type: 'info' | 'success' | 'error' } }
  | { type: 'REMOVE_TOAST'; payload: string }
  | { type: 'BINARY_EXTENSIONS_CHANGED' }
  | { type: 'TOGGLE_DIFF_LINE_SELECTION'; payload: string }
  | { type: 'SELECT_DIFF_BLOCK'; payload: string[] }
  | { type: 'CLEAR_DIFF_SELECTION' }
  | { type: 'ENTER_EDIT_MODE'; payload: { commitHash: string; commitMessage: string; originalHead: string; originalBranch: string } }
  | { type: 'EXIT_EDIT_MODE' }
  | { type: 'RECORD_MOVE'; payload: MoveHistoryEntry }
  | { type: 'CLEAR_MOVE_HISTORY' };

// Initial state
const initialState: AppState = {
  repoPath: null,
  currentBranch: null,
  branches: [],
  baseBranch: null,
  defaultBaseBranch: null,
  commits: [],
  selectedCommits: new Set(),
  currentCommit: null,
  branchCommitCount: null,
  loadedBaseBranch: null,
  files: [],
  currentFile: null,
  currentDiff: null,
  fileContents: null,
  diffViewMode: 'unified',
  diffContextMode: 'changes',
  syntaxHighlightingEnabled: true,
  newLineNumPosition: 'left',
  leftPanelVisible: true,
  filterPanelVisible: true,
  consolePanelVisible: false,
  filterText: '',
  filterCaseSensitive: false,
  filterUseRegex: false,
  filterSearchFiles: false,
  filterSearchDiffs: false,
  commitFilePaths: {},
  filePathsLoading: false,
  appInfo: { name: 'Oslari', version: '1.0.0' },
  settings: { showFullCommitHashes: false, grayOutBaseBranchCommits: true },
  gitLogs: [],
  isLoading: false,
  loadingMessage: '',
  loadingProgress: null,
  toasts: [],
  binaryExtensionsVersion: 0,
  selectedDiffLines: new Set(),
  editMode: null,
  moveHistory: [],
};

// Reducer
function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_REPO':
      return {
        ...state,
        repoPath: action.payload.path,
        currentBranch: action.payload.branch,
        branches: action.payload.branches,
      };
    case 'CLEAR_REPO':
      return {
        ...state,
        repoPath: null,
        currentBranch: null,
        branches: [],
        commits: [],
        selectedCommits: new Set(),
        currentCommit: null,
        files: [],
        currentFile: null,
        currentDiff: null,
        fileContents: null,
      };
    case 'SET_COMMITS':
      return { ...state, commits: action.payload };
    case 'SET_CURRENT_COMMIT':
      return { ...state, currentCommit: action.payload };
    case 'SET_SELECTED_COMMITS':
      return { ...state, selectedCommits: action.payload };
    case 'TOGGLE_COMMIT_SELECTION': {
      const newSelected = new Set(state.selectedCommits);
      if (newSelected.has(action.payload)) {
        newSelected.delete(action.payload);
      } else {
        newSelected.add(action.payload);
      }
      return { ...state, selectedCommits: newSelected };
    }
    case 'SET_FILES':
      return { ...state, files: action.payload };
    case 'SET_CURRENT_FILE':
      return { ...state, currentFile: action.payload };
    case 'SET_CURRENT_DIFF':
      return { ...state, currentDiff: action.payload, selectedDiffLines: new Set() };
    case 'SET_FILE_CONTENTS':
      return { ...state, fileContents: action.payload };
    case 'SET_DIFF_VIEW_MODE':
      return { ...state, diffViewMode: action.payload };
    case 'SET_DIFF_CONTEXT_MODE':
      return { ...state, diffContextMode: action.payload };
    case 'TOGGLE_SYNTAX_HIGHLIGHTING':
      return { ...state, syntaxHighlightingEnabled: !state.syntaxHighlightingEnabled };
    case 'SET_LINENUM_POSITION':
      return { ...state, newLineNumPosition: action.payload };
    case 'SET_LEFT_PANEL_VISIBLE':
      return { ...state, leftPanelVisible: action.payload };
    case 'SET_FILTER_PANEL_VISIBLE':
      return { ...state, filterPanelVisible: action.payload };
    case 'SET_CONSOLE_PANEL_VISIBLE':
      return { ...state, consolePanelVisible: action.payload };
    case 'SET_FILTER_TEXT':
      return { ...state, filterText: action.payload };
    case 'TOGGLE_FILTER_CASE_SENSITIVE':
      return { ...state, filterCaseSensitive: !state.filterCaseSensitive };
    case 'TOGGLE_FILTER_REGEX':
      return { ...state, filterUseRegex: !state.filterUseRegex };
    case 'TOGGLE_FILTER_SEARCH_FILES':
      return { ...state, filterSearchFiles: !state.filterSearchFiles };
    case 'TOGGLE_FILTER_SEARCH_DIFFS':
      return { ...state, filterSearchDiffs: !state.filterSearchDiffs };
    case 'SET_COMMIT_FILE_PATHS':
      return {
        ...state,
        commitFilePaths: {
          ...state.commitFilePaths,
          [action.payload.hash]: action.payload.paths,
        },
      };
    case 'SET_FILE_PATHS_LOADING':
      return { ...state, filePathsLoading: action.payload };
    case 'CLEAR_COMMIT_FILE_PATHS':
      return { ...state, commitFilePaths: {} };
    case 'SET_APP_INFO':
      return { ...state, appInfo: action.payload };
    case 'SET_SETTINGS':
      return { ...state, settings: action.payload };
    case 'SET_BASE_BRANCH':
      return { ...state, baseBranch: action.payload };
    case 'SET_DEFAULT_BASE_BRANCH':
      return { ...state, defaultBaseBranch: action.payload };
    case 'SET_BRANCH_COMMIT_COUNT':
      return { ...state, branchCommitCount: action.payload };
    case 'SET_LOADED_BASE_BRANCH':
      return { ...state, loadedBaseBranch: action.payload };
    case 'SET_BRANCHES':
      return { ...state, branches: action.payload };
    case 'SET_CURRENT_BRANCH':
      return { ...state, currentBranch: action.payload, moveHistory: [] };
    case 'ADD_GIT_LOG':
      return { ...state, gitLogs: [...state.gitLogs, action.payload] };
    case 'CLEAR_GIT_LOGS':
      return { ...state, gitLogs: [] };
    case 'SET_LOADING':
      return {
        ...state,
        isLoading: action.payload.isLoading,
        loadingMessage: action.payload.message || '',
        loadingProgress: action.payload.progress !== undefined ? action.payload.progress : (action.payload.isLoading ? state.loadingProgress : null)
      };
    case 'ADD_TOAST':
      return { ...state, toasts: [...state.toasts, action.payload] };
    case 'REMOVE_TOAST':
      return { ...state, toasts: state.toasts.filter(t => t.id !== action.payload) };
    case 'BINARY_EXTENSIONS_CHANGED':
      return { ...state, binaryExtensionsVersion: state.binaryExtensionsVersion + 1 };
    case 'TOGGLE_DIFF_LINE_SELECTION': {
      const newSelected = new Set(state.selectedDiffLines);
      if (newSelected.has(action.payload)) {
        newSelected.delete(action.payload);
      } else {
        newSelected.add(action.payload);
      }
      return { ...state, selectedDiffLines: newSelected };
    }
    case 'SELECT_DIFF_BLOCK': {
      const newSelected = new Set(state.selectedDiffLines);
      for (const lineKey of action.payload) {
        newSelected.add(lineKey);
      }
      return { ...state, selectedDiffLines: newSelected };
    }
    case 'CLEAR_DIFF_SELECTION':
      return { ...state, selectedDiffLines: new Set() };
    case 'ENTER_EDIT_MODE':
      return {
        ...state,
        editMode: {
          active: true,
          commitHash: action.payload.commitHash,
          commitMessage: action.payload.commitMessage,
          originalHead: action.payload.originalHead,
          originalBranch: action.payload.originalBranch,
        },
      };
    case 'EXIT_EDIT_MODE':
      return { ...state, editMode: null };
    case 'RECORD_MOVE':
      return { ...state, moveHistory: [...state.moveHistory, action.payload] };
    case 'CLEAR_MOVE_HISTORY':
      return { ...state, moveHistory: [] };
    default:
      return state;
  }
}

// Context
interface AppContextType {
  state: AppState;
  dispatch: React.Dispatch<AppAction>;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

const AppContext = createContext<AppContextType | null>(null);

// Provider
export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(appReducer, initialState);

  const showToast = useCallback((message: string, type: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now().toString();
    dispatch({ type: 'ADD_TOAST', payload: { id, message, type } });
    setTimeout(() => {
      dispatch({ type: 'REMOVE_TOAST', payload: id });
    }, 3000);
  }, []);

  return (
    <AppContext.Provider value={{ state, dispatch, showToast }}>
      {children}
    </AppContext.Provider>
  );
}

// Hook
export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
