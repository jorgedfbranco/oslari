import React, { useEffect, useCallback, useState, useMemo } from 'react';
import { AppProvider, useApp } from './context';
import { useGitAPI, useMenuEvents, useKeyboardShortcuts, createCommonShortcuts } from './hooks';
import { Layout } from './components/Layout';
import { EmptyState } from './components/EmptyState';
import { ToastContainer } from './components/ToastContainer';
import { StatusBar } from './components/StatusBar';
import { AboutModal } from './components/AboutModal';
import { HistoryModal } from './components/HistoryModal';
import { LoadingModal } from './components/LoadingModal';
import { ColorTester } from './components/ColorTester';

function AppContent() {
  const { state, dispatch, showToast } = useApp();
  const gitAPI = useGitAPI();
  const [aboutModalOpen, setAboutModalOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);

  // Load app info and settings on mount
  useEffect(() => {
    const loadInitialData = async () => {
      try {
        const [appInfo, settings] = await Promise.all([
          gitAPI.getAppInfo(),
          gitAPI.getSettings(),
        ]);
        dispatch({ type: 'SET_APP_INFO', payload: appInfo });
        dispatch({ type: 'SET_SETTINGS', payload: settings });
      } catch (error) {
        console.error('Failed to load initial data:', error);
      }
    };
    loadInitialData();
  }, [gitAPI, dispatch]);

  // Handler for opening repository
  const handleOpenRepository = useCallback(async () => {
    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Opening repository...' } });
      console.log('[App] Calling openRepository...');
      const result = await gitAPI.openRepository();
      console.log('[App] openRepository result:', result);

      if (result.canceled) {
        console.log('[App] User canceled');
        return;
      }

      if (!result.success) {
        console.log('[App] Open failed:', result.error);
        showToast(result.error || 'Failed to open repository', 'error');
        return;
      }

      console.log('[App] Loading default base branch...');
      // Load default base branch
      const defaultBaseBranch = await gitAPI.getDefaultBaseBranch();
      console.log('[App] Default base branch:', defaultBaseBranch);
      dispatch({ type: 'SET_DEFAULT_BASE_BRANCH', payload: defaultBaseBranch });
      dispatch({ type: 'SET_BASE_BRANCH', payload: defaultBaseBranch });

      // Set repository state (convert BranchInfo[] to string[])
      const branchNames = result.branches?.map(b => b.name) || [];
      console.log('[App] Setting repo state:', { path: result.path, branch: result.currentBranch, branchNames });
      dispatch({ type: 'SET_REPO', payload: {
        path: result.path!,
        branch: result.currentBranch || 'HEAD',
        branches: branchNames,
      }});

      // Set window title
      gitAPI.setTitle(`Oslari - ${result.path!}`);

      showToast('Repository opened', 'success');
      console.log('[App] Repository opened successfully');
    } catch (error) {
      console.error('[App] Error opening repository:', error);
      showToast(`Failed to open repository: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [gitAPI, dispatch, showToast]);

  // Handler for refreshing repository
  const handleRefresh = useCallback(async () => {
    if (!state.repoPath || !state.currentBranch) return;
    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Refreshing...' } });
      const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
      dispatch({ type: 'SET_COMMITS', payload: commits });
      showToast('Repository refreshed', 'success');
    } catch (error) {
      showToast(`Failed to refresh: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [state.repoPath, state.currentBranch, state.baseBranch, gitAPI, dispatch, showToast]);

  // Handler for closing repository
  const handleCloseRepository = useCallback(() => {
    dispatch({ type: 'CLEAR_REPO' });
    gitAPI.setTitle('Oslari');
  }, [dispatch, gitAPI]);

  // Handler for undo (restore to previous HEAD state)
  const handleUndo = useCallback(async () => {
    if (!state.repoPath) return;
    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Undoing...' } });
      const history = await gitAPI.getHeadHistory(5);
      // Skip the first entry (current state) and restore to the second entry
      if (history.length > 1) {
        await gitAPI.restoreHead(history[1].hash);
        showToast(`Restored to: ${history[1].description}`, 'success');
        // Refresh commits
        if (state.currentBranch) {
          const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
          dispatch({ type: 'SET_COMMITS', payload: commits });
        }
      } else {
        showToast('No previous state to restore', 'info');
      }
    } catch (error) {
      showToast(`Failed to undo: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [state.repoPath, state.currentBranch, state.baseBranch, gitAPI, dispatch, showToast]);

  // Handler for redo (restore to previously undone state)
  const handleRedo = useCallback(async () => {
    if (!state.repoPath) return;
    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Redoing...' } });
      await gitAPI.redo();
      showToast('Redo successful', 'success');
      // Refresh commits
      if (state.currentBranch) {
        const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
        dispatch({ type: 'SET_COMMITS', payload: commits });
      }
    } catch (error) {
      const errorMsg = String(error);
      if (errorMsg.includes('Nothing to redo')) {
        showToast('Nothing to redo', 'info');
      } else {
        showToast(`Failed to redo: ${error}`, 'error');
      }
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [state.repoPath, state.currentBranch, state.baseBranch, gitAPI, dispatch, showToast]);

  // Handler when repository is opened (from recent menu or command line)
  const handleRepositoryOpened = useCallback(async (data: {
    success?: boolean;
    path?: string;
    branches?: Array<{ name: string; current?: boolean }>;
    currentBranch?: string;
    error?: string;
  }) => {
    try {
      // Handle error case
      if (data.success === false) {
        showToast(data.error || 'Failed to open repository', 'error');
        return;
      }

      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Loading repository...' } });

      const repoPath = data.path;
      if (!repoPath) {
        showToast('No repository path provided', 'error');
        return;
      }

      // Load default base branch
      const defaultBaseBranch = await gitAPI.getDefaultBaseBranch();
      dispatch({ type: 'SET_DEFAULT_BASE_BRANCH', payload: defaultBaseBranch });
      dispatch({ type: 'SET_BASE_BRANCH', payload: defaultBaseBranch });

      // Set repository state with branches from event if available (convert to string[])
      const branchNames = data.branches?.map(b => b.name) || [];
      dispatch({ type: 'SET_REPO', payload: {
        path: repoPath,
        branch: data.currentBranch || 'HEAD',
        branches: branchNames,
      }});

      // Set window title
      gitAPI.setTitle(`Oslari - ${repoPath}`);

      showToast('Repository opened', 'success');
    } catch (error) {
      showToast(`Failed to load repository: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [gitAPI, dispatch, showToast]);

  // Global keyboard shortcuts
  const shortcuts = useMemo(() => createCommonShortcuts({
    onRefresh: handleRefresh,
    onOpenRepo: handleOpenRepository,
    onCloseRepo: handleCloseRepository,
    onUndo: handleUndo,
    onRedo: handleRedo,
  }), [handleRefresh, handleOpenRepository, handleCloseRepository, handleUndo, handleRedo]);

  useKeyboardShortcuts(shortcuts);

  // Menu event handlers
  useMenuEvents({
    onOpenRepository: handleOpenRepository,
    onRefreshRepository: handleRefresh,
    onCloseRepository: handleCloseRepository,
    onUndo: handleUndo,
    onRedo: handleRedo,
    onShowHistory: () => setHistoryModalOpen(true),
    onRepositoryOpened: handleRepositoryOpened,
    onRepositoryError: (error) => showToast(error, 'error'),
    onDiffUnified: () => dispatch({ type: 'SET_DIFF_VIEW_MODE', payload: 'unified' }),
    onDiffInline: () => dispatch({ type: 'SET_DIFF_VIEW_MODE', payload: 'inline' }),
    onDiffSideBySide: () => dispatch({ type: 'SET_DIFF_VIEW_MODE', payload: 'side-by-side' }),
    onDiffChangesOnly: () => dispatch({ type: 'SET_DIFF_CONTEXT_MODE', payload: 'changes' }),
    onDiffFullFile: () => dispatch({ type: 'SET_DIFF_CONTEXT_MODE', payload: 'full' }),
    onDiffSyntaxHighlight: () => dispatch({ type: 'TOGGLE_SYNTAX_HIGHLIGHTING' }),
    onDiffLinenumLeft: () => dispatch({ type: 'SET_LINENUM_POSITION', payload: 'left' }),
    onDiffLinenumRight: () => dispatch({ type: 'SET_LINENUM_POSITION', payload: 'right' }),
    onSetFilterPanel: (visible) => dispatch({ type: 'SET_FILTER_PANEL_VISIBLE', payload: visible }),
    onSetConsolePanel: (visible) => dispatch({ type: 'SET_CONSOLE_PANEL_VISIBLE', payload: visible }),
    onSetLeftPanel: (visible) => dispatch({ type: 'SET_LEFT_PANEL_VISIBLE', payload: visible }),
    onShowAbout: () => setAboutModalOpen(true),
    onSettingsChanged: (settings) => dispatch({ type: 'SET_SETTINGS', payload: settings }),
    onGitLog: (log) => dispatch({ type: 'ADD_GIT_LOG', payload: log }),
  });

  // Progress update handler
  useEffect(() => {
    window.gitAPI.onProgressUpdate((data) => {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: data.message, progress: data.progress } });
    });
  }, [dispatch]);

  // Apply diffWhiteText setting when settings change
  useEffect(() => {
    const styleId = 'diff-white-text-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;

    if (state.settings?.diffWhiteText) {
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `
        .diff-row.addition .diff-line-code,
        .diff-row.addition .diff-line-code span,
        .diff-line-code.addition,
        .diff-line-code.addition span,
        .diff-row.deletion .diff-line-code,
        .diff-row.deletion .diff-line-code span,
        .diff-line-code.deletion,
        .diff-line-code.deletion span {
          color: #ffffff !important;
        }
      `;
    } else if (styleEl) {
      styleEl.remove();
    }
  }, [state.settings?.diffWhiteText]);

  // Gradient preset handler
  useEffect(() => {
    const gradients: Record<string, string> = {
      'none': 'none',
      'subtle': 'linear-gradient(180deg, rgba(40, 50, 60, 0.3) 0%, rgba(26, 32, 38, 0.5) 100%)',
      'medium': 'linear-gradient(180deg, rgba(40, 50, 60, 0.6) 0%, rgba(26, 32, 38, 0.8) 50%, rgba(20, 26, 32, 0.9) 100%)',
      'strong': 'linear-gradient(180deg, rgba(50, 65, 80, 0.8) 0%, rgba(30, 40, 50, 0.9) 40%, rgba(20, 26, 32, 1) 100%)',
      'very-strong': 'linear-gradient(180deg, rgba(70, 90, 110, 0.9) 0%, rgba(40, 55, 70, 0.95) 30%, rgba(20, 26, 32, 1) 100%)',
      'blue': 'linear-gradient(180deg, rgba(40, 60, 90, 0.7) 0%, rgba(25, 35, 50, 0.85) 50%, rgba(20, 26, 32, 0.95) 100%)',
      'purple': 'linear-gradient(180deg, rgba(60, 40, 80, 0.7) 0%, rgba(40, 30, 55, 0.85) 50%, rgba(20, 26, 32, 0.95) 100%)',
      'green': 'linear-gradient(180deg, rgba(40, 70, 50, 0.7) 0%, rgba(28, 45, 35, 0.85) 50%, rgba(20, 26, 32, 0.95) 100%)',
      'radial': 'radial-gradient(ellipse at 50% 0%, rgba(60, 75, 90, 0.7) 0%, rgba(20, 26, 32, 0.95) 70%)',
      'diagonal': 'linear-gradient(135deg, rgba(50, 65, 80, 0.7) 0%, rgba(35, 45, 55, 0.8) 50%, rgba(20, 26, 32, 0.95) 100%)',
    };

    window.gitAPI.onSetCommitsGradient((preset: string) => {
      const commitsList = document.getElementById('commits-list');
      if (commitsList) {
        commitsList.style.background = gradients[preset] || gradients['medium'];
      }
    });

    // Right panel gradients
    const rightPanelGradients: Record<string, string> = {
      'none': 'var(--bg-secondary)',
      'subtle': 'linear-gradient(180deg, rgba(50, 62, 74, 0.7) 0%, rgba(26, 32, 38, 0.9) 100%)',
      'medium': 'linear-gradient(180deg, rgba(50, 62, 74, 0.9) 0%, rgba(35, 45, 55, 0.95) 50%, rgba(26, 32, 38, 1) 100%)',
      'strong': 'linear-gradient(180deg, rgba(60, 75, 90, 0.95) 0%, rgba(40, 52, 65, 0.97) 40%, rgba(26, 32, 38, 1) 100%)',
      'blue': 'linear-gradient(180deg, rgba(40, 55, 80, 0.9) 0%, rgba(30, 42, 58, 0.95) 50%, rgba(26, 32, 38, 1) 100%)',
      'purple': 'linear-gradient(180deg, rgba(55, 45, 75, 0.9) 0%, rgba(40, 35, 55, 0.95) 50%, rgba(26, 32, 38, 1) 100%)',
      'green': 'linear-gradient(180deg, rgba(40, 60, 50, 0.9) 0%, rgba(30, 45, 40, 0.95) 50%, rgba(26, 32, 38, 1) 100%)',
    };

    window.gitAPI.onSetRightPanelGradient((preset: string) => {
      const rightPanel = document.querySelector('.right-panel') as HTMLElement;
      if (rightPanel) {
        rightPanel.style.background = rightPanelGradients[preset] || rightPanelGradients['medium'];
      }
    });

    // Diff viewer gradients
    const diffGradients: Record<string, string> = {
      'none': 'var(--bg-primary)',
      'subtle': 'linear-gradient(180deg, rgba(30, 38, 45, 0.95) 0%, rgba(22, 28, 34, 1) 100%)',
      'medium': 'linear-gradient(180deg, rgba(35, 44, 52, 0.95) 0%, rgba(25, 32, 38, 0.98) 50%, rgba(20, 26, 32, 1) 100%)',
      'strong': 'linear-gradient(180deg, rgba(45, 55, 65, 0.95) 0%, rgba(30, 38, 46, 0.98) 40%, rgba(20, 26, 32, 1) 100%)',
      'blue': 'linear-gradient(180deg, rgba(30, 40, 55, 0.95) 0%, rgba(22, 30, 40, 0.98) 50%, rgba(20, 26, 32, 1) 100%)',
      'purple': 'linear-gradient(180deg, rgba(35, 30, 45, 0.95) 0%, rgba(28, 25, 38, 0.98) 50%, rgba(20, 26, 32, 1) 100%)',
    };

    window.gitAPI.onSetDiffGradient((preset: string) => {
      const diffSection = document.getElementById('diff-section');
      if (diffSection) {
        diffSection.style.background = diffGradients[preset] || diffGradients['subtle'];
      }
    });
  }, []);

  return (
    <>
      <ToastContainer toasts={state.toasts} />
      <div className="container">
        {state.repoPath ? (
          <Layout />
        ) : (
          <EmptyState onOpenRepository={handleOpenRepository} />
        )}
      </div>
      <StatusBar
        isLoading={state.isLoading}
        loadingMessage={state.loadingMessage}
        loadingProgress={state.loadingProgress}
      />
      <AboutModal
        isOpen={aboutModalOpen}
        onClose={() => setAboutModalOpen(false)}
      />
      <HistoryModal
        isOpen={historyModalOpen}
        onClose={() => setHistoryModalOpen(false)}
      />
      <LoadingModal
        isOpen={state.isLoading}
        message={state.loadingMessage}
        progress={state.loadingProgress}
      />
      <ColorTester />
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}
