import { useEffect, useRef } from 'react';
import type { Settings, GitLogEntry } from '../../src/types';

export interface MenuEventHandlers {
  onOpenRepository?: () => void;
  onRefreshRepository?: () => void;
  onCloseRepository?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onShowHistory?: () => void;
  onRepositoryOpened?: (data: {
    success?: boolean;
    path?: string;
    branches?: Array<{ name: string; current?: boolean }>;
    currentBranch?: string;
    error?: string;
  }) => void;
  onRepositoryError?: (error: string) => void;
  onDiffUnified?: () => void;
  onDiffInline?: () => void;
  onDiffSideBySide?: () => void;
  onDiffChangesOnly?: () => void;
  onDiffFullFile?: () => void;
  onDiffSyntaxHighlight?: () => void;
  onDiffLinenumLeft?: () => void;
  onDiffLinenumRight?: () => void;
  onSetFilterPanel?: (visible: boolean) => void;
  onSetConsolePanel?: (visible: boolean) => void;
  onSetLeftPanel?: (visible: boolean) => void;
  onShowAbout?: () => void;
  onSettingsChanged?: (settings: Settings) => void;
  onGitLog?: (data: GitLogEntry) => void;
}

export function useMenuEvents(handlers: MenuEventHandlers) {
  // Use refs to always have access to latest handlers without re-registering listeners
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const { gitAPI } = window;

    // Create stable wrapper functions that reference the current handlers via ref
    const wrappedHandlers = {
      onOpenRepository: () => handlersRef.current.onOpenRepository?.(),
      onRefreshRepository: () => handlersRef.current.onRefreshRepository?.(),
      onCloseRepository: () => handlersRef.current.onCloseRepository?.(),
      onUndo: () => handlersRef.current.onUndo?.(),
      onRedo: () => handlersRef.current.onRedo?.(),
      onShowHistory: () => handlersRef.current.onShowHistory?.(),
      onRepositoryOpened: (data: Parameters<NonNullable<MenuEventHandlers['onRepositoryOpened']>>[0]) =>
        handlersRef.current.onRepositoryOpened?.(data),
      onRepositoryError: (error: string) => handlersRef.current.onRepositoryError?.(error),
      onDiffUnified: () => handlersRef.current.onDiffUnified?.(),
      onDiffInline: () => handlersRef.current.onDiffInline?.(),
      onDiffSideBySide: () => handlersRef.current.onDiffSideBySide?.(),
      onDiffChangesOnly: () => handlersRef.current.onDiffChangesOnly?.(),
      onDiffFullFile: () => handlersRef.current.onDiffFullFile?.(),
      onDiffSyntaxHighlight: () => handlersRef.current.onDiffSyntaxHighlight?.(),
      onDiffLinenumLeft: () => handlersRef.current.onDiffLinenumLeft?.(),
      onDiffLinenumRight: () => handlersRef.current.onDiffLinenumRight?.(),
      onSetFilterPanel: (visible: boolean) => handlersRef.current.onSetFilterPanel?.(visible),
      onSetConsolePanel: (visible: boolean) => handlersRef.current.onSetConsolePanel?.(visible),
      onSetLeftPanel: (visible: boolean) => handlersRef.current.onSetLeftPanel?.(visible),
      onShowAbout: () => handlersRef.current.onShowAbout?.(),
      onSettingsChanged: (settings: Settings) => handlersRef.current.onSettingsChanged?.(settings),
      onGitLog: (data: GitLogEntry) => handlersRef.current.onGitLog?.(data),
    };

    // Register all event listeners once
    gitAPI.onMenuOpenRepository(wrappedHandlers.onOpenRepository);
    gitAPI.onMenuRefreshRepository(wrappedHandlers.onRefreshRepository);
    gitAPI.onMenuCloseRepository(wrappedHandlers.onCloseRepository);
    gitAPI.onMenuUndo(wrappedHandlers.onUndo);
    gitAPI.onMenuRedo(wrappedHandlers.onRedo);
    gitAPI.onMenuShowHistory(wrappedHandlers.onShowHistory);
    gitAPI.onRepositoryOpened(wrappedHandlers.onRepositoryOpened);
    gitAPI.onRepositoryError(wrappedHandlers.onRepositoryError);
    gitAPI.onMenuDiffUnified(wrappedHandlers.onDiffUnified);
    gitAPI.onMenuDiffInline(wrappedHandlers.onDiffInline);
    gitAPI.onMenuDiffSideBySide(wrappedHandlers.onDiffSideBySide);
    gitAPI.onMenuDiffChangesOnly(wrappedHandlers.onDiffChangesOnly);
    gitAPI.onMenuDiffFullFile(wrappedHandlers.onDiffFullFile);
    gitAPI.onMenuDiffSyntaxHighlight(wrappedHandlers.onDiffSyntaxHighlight);
    gitAPI.onMenuDiffLinenumLeft(wrappedHandlers.onDiffLinenumLeft);
    gitAPI.onMenuDiffLinenumRight(wrappedHandlers.onDiffLinenumRight);
    gitAPI.onMenuSetFilterPanel(wrappedHandlers.onSetFilterPanel);
    gitAPI.onMenuSetConsolePanel(wrappedHandlers.onSetConsolePanel);
    gitAPI.onMenuSetLeftPanel(wrappedHandlers.onSetLeftPanel);
    gitAPI.onMenuShowAbout(wrappedHandlers.onShowAbout);
    gitAPI.onSettingsChanged(wrappedHandlers.onSettingsChanged);
    gitAPI.onGitLog(wrappedHandlers.onGitLog);

    // Note: Electron IPC listeners registered via preload can't be easily cleaned up
    // since preload doesn't expose removeListener. This is intentional - we register once
    // and the wrapped handlers always call the latest handler via ref.
  }, []); // Empty dependency array - register once on mount
}
