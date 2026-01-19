import React, { useEffect, useState } from 'react';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';
import { ContextMenu, useContextMenu } from './ContextMenu';

interface EmptyStateProps {
  onOpenRepository: () => void;
}

export function EmptyState({ onOpenRepository }: EmptyStateProps) {
  const [recentRepos, setRecentRepos] = useState<string[]>([]);
  const { dispatch, showToast } = useApp();
  const gitAPI = useGitAPI();
  const { menuState, openMenu, closeMenu } = useContextMenu();

  useEffect(() => {
    const loadRecentRepos = async () => {
      try {
        const repos = await gitAPI.getRecentRepositories();
        setRecentRepos(repos);
      } catch (error) {
        console.error('Failed to load recent repositories:', error);
      }
    };
    loadRecentRepos();
  }, [gitAPI]);

  const handleOpenRecent = async (path: string) => {
    try {
      console.log('[EmptyState] Opening recent repo:', path);
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Opening repository...' } });
      const result = await gitAPI.openRepositoryPath(path);
      console.log('[EmptyState] openRepositoryPath result:', result);

      if (!result.success) {
        showToast(result.error || 'Failed to open repository', 'error');
        return;
      }

      // Load default base branch
      const defaultBaseBranch = await gitAPI.getDefaultBaseBranch();
      dispatch({ type: 'SET_DEFAULT_BASE_BRANCH', payload: defaultBaseBranch });
      dispatch({ type: 'SET_BASE_BRANCH', payload: defaultBaseBranch });

      // Set repository state
      const branchNames = result.branches?.map(b => b.name) || [];
      dispatch({ type: 'SET_REPO', payload: {
        path: result.path!,
        branch: result.currentBranch || 'HEAD',
        branches: branchNames,
      }});

      // Set window title
      gitAPI.setTitle(`Oslari - ${result.path!}`);

      showToast('Repository opened', 'success');
    } catch (error) {
      console.error('[EmptyState] Failed to open repository:', error);
      showToast(`Failed to open repository: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  };

  const getRepoName = (path: string) => {
    return path.split(/[/\\]/).pop() || path;
  };

  const handleOpenInExplorer = async (path: string) => {
    try {
      await gitAPI.openFolderInExplorer(path);
    } catch (error) {
      console.error('Failed to open in explorer:', error);
      showToast('Failed to open in explorer', 'error');
    }
  };

  const handleRemoveFromRecent = async (path: string) => {
    try {
      await gitAPI.removeFromRecentRepositories(path);
      setRecentRepos(prev => prev.filter(p => p !== path));
    } catch (error) {
      console.error('Failed to remove from recent:', error);
      showToast('Failed to remove from recent', 'error');
    }
  };

  const contextMenuItems = menuState.data ? [
    {
      id: 'open-in-explorer',
      label: 'Open in Explorer',
      onClick: () => handleOpenInExplorer(menuState.data as string),
    },
    {
      id: 'separator',
      label: '',
      onClick: () => {},
      separator: true,
    },
    {
      id: 'remove-from-recent',
      label: 'Remove from list',
      onClick: () => handleRemoveFromRecent(menuState.data as string),
      danger: true,
    },
  ] : [];

  return (
    <div className="right-panel" style={{ width: '100%' }}>
      <div className="empty-state" id="empty-state">
        <div className="empty-state-content">
          <h2 className="empty-state-title">No repository open</h2>
          <p className="empty-state-subtitle">
            <a
              href="#"
              className="empty-state-link"
              onClick={(e) => {
                e.preventDefault();
                console.log('[EmptyState] Open Repository clicked');
                onOpenRepository();
              }}
            >
              Open a Git repository
            </a>
            {' '}to start viewing and editing commits
          </p>
          {recentRepos.length > 0 && (
            <div id="recent-repos-section" className="recent-repos-section">
              <div className="recent-repos-divider">
                <span>recently opened</span>
              </div>
              <ul id="recent-repos-list" className="recent-repos-list">
                {recentRepos.map((repo) => (
                  <li
                    key={repo}
                    className="recent-repo-item"
                    onClick={() => handleOpenRecent(repo)}
                    onContextMenu={(e) => openMenu(e, repo)}
                    title={repo}
                  >
                    <span className="recent-repo-name">{getRepoName(repo)}</span>
                    <span className="recent-repo-path">{repo}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
      <ContextMenu
        isOpen={menuState.isOpen}
        x={menuState.x}
        y={menuState.y}
        items={contextMenuItems}
        onClose={closeMenu}
      />
    </div>
  );
}
