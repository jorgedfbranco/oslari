import React, { useCallback, useEffect, useRef } from 'react';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';
import { BranchSelector } from './BranchSelector';
import { CommitsList } from './CommitsList';
import { CommitsFilter } from './CommitsFilter';
import { HeadHistoryDropdown } from './HeadHistoryDropdown';

interface LeftPanelProps {
  width: number;
  onCollapse: () => void;
}

export function LeftPanel({ width, onCollapse }: LeftPanelProps) {
  const { state, dispatch, showToast } = useApp();
  const gitAPI = useGitAPI();

  // Use refs to avoid re-triggering useEffect when these change
  const gitAPIRef = useRef(gitAPI);
  const dispatchRef = useRef(dispatch);
  const showToastRef = useRef(showToast);
  gitAPIRef.current = gitAPI;
  dispatchRef.current = dispatch;
  showToastRef.current = showToast;

  // Load commits when branch changes
  useEffect(() => {
    if (!state.currentBranch) return;

    const loadCommits = async () => {
      try {
        dispatchRef.current({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Loading commits...' } });
        // Reset branch commit count and loaded base branch when baseBranch changes (unless it's being set to null to load more commits)
        if (state.baseBranch !== null) {
          dispatchRef.current({ type: 'SET_BRANCH_COMMIT_COUNT', payload: null });
          dispatchRef.current({ type: 'SET_LOADED_BASE_BRANCH', payload: null });
        }
        const commits = await gitAPIRef.current.getCommits(state.currentBranch!, state.baseBranch);
        dispatchRef.current({ type: 'SET_COMMITS', payload: commits });
        // Auto-select the first commit and load its files
        if (commits.length > 0) {
          dispatchRef.current({ type: 'SET_CURRENT_COMMIT', payload: commits[0] });
          dispatchRef.current({ type: 'SET_SELECTED_COMMITS', payload: new Set([commits[0].hash]) });
          // Fetch files for the auto-selected commit
          const files = await gitAPIRef.current.getCommitFiles(commits[0].hash);
          dispatchRef.current({ type: 'SET_FILES', payload: files });
        }
      } catch (error) {
        console.error('[LeftPanel] Failed to load commits:', error);
        showToastRef.current(`Failed to load commits: ${error}`, 'error');
      } finally {
        dispatchRef.current({ type: 'SET_LOADING', payload: { isLoading: false } });
      }
    };

    loadCommits();
  }, [state.currentBranch, state.baseBranch]);

  const handleRefresh = useCallback(async () => {
    if (!state.currentBranch) return;
    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Refreshing...' } });
      const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
      dispatch({ type: 'SET_COMMITS', payload: commits });
      showToast('Commits refreshed', 'success');
    } catch (error) {
      showToast(`Failed to refresh: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [state.currentBranch, state.baseBranch, gitAPI, dispatch, showToast]);

  const handleRepoPathClick = useCallback(() => {
    if (state.repoPath) {
      gitAPI.openInExplorer(state.repoPath);
    }
  }, [state.repoPath, gitAPI]);

  return (
    <div className="left-panel" id="left-panel" style={{ width }}>
      <button
        className="panel-collapse-btn"
        id="collapse-left-panel"
        title="Hide commits panel"
        onClick={onCollapse}
      >
        &#x276E;
      </button>

      <div className="repo-section">
        <div
          id="repo-path"
          className="repo-path"
          title="Click to open in explorer"
          onClick={handleRepoPathClick}
        >
          {state.repoPath || 'No repository opened'}
        </div>
      </div>

      <BranchSelector />

      <div className="commits-section" id="commits-section">
        <div className="commits-header">
          <h3>Commits</h3>
          <div className="header-buttons">
            <HeadHistoryDropdown onRestore={handleRefresh} />
            <button
              id="refresh-btn"
              className="header-btn"
              title="Refresh"
              onClick={handleRefresh}
            >
              &#x21BB;
            </button>
          </div>
        </div>

        <CommitsList />

        {state.filterPanelVisible && <CommitsFilter />}
      </div>
    </div>
  );
}
