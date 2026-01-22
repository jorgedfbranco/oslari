import { useCallback } from 'react';
import type {
  Commit,
  FileChange,
  FileDiff,
  HeadHistoryEntry,
  AppInfo,
  RewriteMethods,
  RewriteMethod,
  MoveChangesSpec,
  Settings,
} from '../../src/types';
import type { OpenRepositoryResult } from '../../src/types/electron';

export function useGitAPI() {
  const getAppInfo = useCallback((): Promise<AppInfo> => {
    return window.gitAPI.getAppInfo();
  }, []);

  const openRepository = useCallback((): Promise<OpenRepositoryResult> => {
    return window.gitAPI.openRepository();
  }, []);

  const openRepositoryPath = useCallback((path: string): Promise<OpenRepositoryResult> => {
    return window.gitAPI.openRepositoryPath(path);
  }, []);

  const getRecentRepositories = useCallback((): Promise<string[]> => {
    return window.gitAPI.getRecentRepositories();
  }, []);

  const removeFromRecentRepositories = useCallback((path: string): Promise<void> => {
    return window.gitAPI.removeFromRecentRepositories(path);
  }, []);

  const setTitle = useCallback((title: string): Promise<void> => {
    return window.gitAPI.setTitle(title);
  }, []);

  const openInExplorer = useCallback((filePath: string): Promise<void> => {
    return window.gitAPI.openInExplorer(filePath);
  }, []);

  const openFile = useCallback((filePath: string): Promise<void> => {
    return window.gitAPI.openFile(filePath);
  }, []);

  const openFolderInExplorer = useCallback((filePath: string): Promise<void> => {
    return window.gitAPI.openFolderInExplorer(filePath);
  }, []);

  const openRepoInExplorer = useCallback((): Promise<void> => {
    return window.gitAPI.openRepoInExplorer();
  }, []);

  const checkFileExists = useCallback((filePath: string): Promise<boolean> => {
    return window.gitAPI.checkFileExists(filePath);
  }, []);

  const getCommits = useCallback((branch: string, baseBranch?: string | null): Promise<Commit[]> => {
    return window.gitAPI.getCommits(branch, baseBranch);
  }, []);

  const getDefaultBaseBranch = useCallback((): Promise<string | null> => {
    return window.gitAPI.getDefaultBaseBranch();
  }, []);

  const getCommitFiles = useCallback((commitHash: string): Promise<FileChange[]> => {
    return window.gitAPI.getCommitFiles(commitHash);
  }, []);

  const getFileDiff = useCallback((commitHash: string, filePath: string): Promise<FileDiff> => {
    return window.gitAPI.getFileDiff(commitHash, filePath);
  }, []);

  const getFileContents = useCallback((commitHash: string, filePath: string, fileStatus: string): Promise<{ before: string; after: string }> => {
    return window.gitAPI.getFileContents(commitHash, filePath, fileStatus);
  }, []);

  const editCommitMessage = useCallback((commitHash: string, newMessage: string): Promise<void> => {
    return window.gitAPI.editCommitMessage(commitHash, newMessage);
  }, []);

  const squashCommits = useCallback((commitHashes: string[], message: string): Promise<void> => {
    return window.gitAPI.squashCommits(commitHashes, message);
  }, []);

  const reorderCommits = useCallback((commitOrder: string[]): Promise<void> => {
    return window.gitAPI.reorderCommits(commitOrder);
  }, []);

  const checkoutBranch = useCallback((branch: string): Promise<void> => {
    return window.gitAPI.checkoutBranch(branch);
  }, []);

  const insertEmptyCommit = useCallback((commitHash: string, position: 'before' | 'after', message: string): Promise<void> => {
    return window.gitAPI.insertEmptyCommit(commitHash, position, message);
  }, []);

  const deleteCommits = useCallback((commitHashes: string[]): Promise<void> => {
    return window.gitAPI.deleteCommits(commitHashes);
  }, []);

  const isRebaseInProgress = useCallback((): Promise<boolean> => {
    return window.gitAPI.isRebaseInProgress();
  }, []);

  const abortRebase = useCallback((): Promise<void> => {
    return window.gitAPI.abortRebase();
  }, []);

  // Edit commit mode
  const startEditCommit = useCallback((commitHash: string): Promise<{ originalHead: string; originalBranch: string }> => {
    return window.gitAPI.startEditCommit(commitHash);
  }, []);

  const finishEditCommit = useCallback((): Promise<void> => {
    return window.gitAPI.finishEditCommit();
  }, []);

  const cancelEditCommit = useCallback((originalHead: string): Promise<void> => {
    return window.gitAPI.cancelEditCommit(originalHead);
  }, []);

  const moveChanges = useCallback((spec: MoveChangesSpec): Promise<void> => {
    return window.gitAPI.moveChanges(spec);
  }, []);

  const deleteEmptyCommits = useCallback((): Promise<{ deletedCount: number; deletedHashes: string[] }> => {
    return window.gitAPI.deleteEmptyCommits();
  }, []);

  const getRewriteMethod = useCallback((): Promise<RewriteMethod> => {
    return window.gitAPI.getRewriteMethod();
  }, []);

  const setRewriteMethod = useCallback((method: RewriteMethod): Promise<void> => {
    return window.gitAPI.setRewriteMethod(method);
  }, []);

  const getRewriteMethods = useCallback((): Promise<RewriteMethods> => {
    return window.gitAPI.getRewriteMethods();
  }, []);

  const getHeadHistory = useCallback((limit: number = 20): Promise<HeadHistoryEntry[]> => {
    return window.gitAPI.getHeadHistory(limit);
  }, []);

  const restoreHead = useCallback((hash: string): Promise<void> => {
    return window.gitAPI.restoreHead(hash);
  }, []);

  // Redo stack
  const getRedoStack = useCallback((): Promise<HeadHistoryEntry[]> => {
    return window.gitAPI.getRedoStack();
  }, []);

  const redo = useCallback((): Promise<void> => {
    return window.gitAPI.redo();
  }, []);

  const clearRedoStack = useCallback((): Promise<void> => {
    return window.gitAPI.clearRedoStack();
  }, []);

  const getSettings = useCallback((): Promise<Settings> => {
    return window.gitAPI.getSettings();
  }, []);

  const openExternalLink = useCallback((url: string): Promise<void> => {
    return window.gitAPI.openExternalLink(url);
  }, []);

  const openPathInExplorer = useCallback((path: string): Promise<void> => {
    return window.gitAPI.openPathInExplorer(path);
  }, []);

  const setPanelVisibility = useCallback((panel: string, visible: boolean): Promise<void> => {
    return window.gitAPI.setPanelVisibility(panel, visible);
  }, []);

  // Binary extensions
  const getBinaryExtensions = useCallback((): Promise<string[]> => {
    return window.gitAPI.getBinaryExtensions();
  }, []);

  const addBinaryExtension = useCallback((extension: string): Promise<boolean> => {
    return window.gitAPI.addBinaryExtension(extension);
  }, []);

  const removeBinaryExtension = useCallback((extension: string): Promise<boolean> => {
    return window.gitAPI.removeBinaryExtension(extension);
  }, []);

  const openBinaryExtensionsFile = useCallback((): Promise<void> => {
    return window.gitAPI.openBinaryExtensionsFile();
  }, []);

  // File icons
  const getFileIcon = useCallback((extension: string): Promise<string | null> => {
    return window.gitAPI.getFileIcon(extension);
  }, []);

  return {
    getAppInfo,
    openRepository,
    openRepositoryPath,
    getRecentRepositories,
    removeFromRecentRepositories,
    setTitle,
    openInExplorer,
    openFile,
    openFolderInExplorer,
    openRepoInExplorer,
    checkFileExists,
    getCommits,
    getDefaultBaseBranch,
    getCommitFiles,
    getFileDiff,
    getFileContents,
    editCommitMessage,
    squashCommits,
    reorderCommits,
    checkoutBranch,
    insertEmptyCommit,
    deleteCommits,
    isRebaseInProgress,
    abortRebase,
    startEditCommit,
    finishEditCommit,
    cancelEditCommit,
    moveChanges,
    deleteEmptyCommits,
    getRewriteMethod,
    setRewriteMethod,
    getRewriteMethods,
    getHeadHistory,
    restoreHead,
    getRedoStack,
    redo,
    clearRedoStack,
    getSettings,
    openExternalLink,
    openPathInExplorer,
    setPanelVisibility,
    getBinaryExtensions,
    addBinaryExtension,
    removeBinaryExtension,
    openBinaryExtensionsFile,
    getFileIcon,
  };
}
