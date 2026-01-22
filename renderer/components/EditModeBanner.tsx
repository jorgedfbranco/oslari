import React, { useCallback, useState } from 'react';
import { useApp } from '../context';
import { useGitAPI } from '../hooks/useGitAPI';

export function EditModeBanner() {
  const { state, dispatch, showToast } = useApp();
  const gitAPI = useGitAPI();
  const [isProcessing, setIsProcessing] = useState(false);

  const handleFinish = useCallback(async () => {
    if (!state.editMode || isProcessing) return;

    setIsProcessing(true);
    try {
      await gitAPI.finishEditCommit();
      dispatch({ type: 'EXIT_EDIT_MODE' });
      showToast('Changes applied successfully', 'success');

      // Refresh commits
      if (state.currentBranch) {
        const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
        dispatch({ type: 'SET_COMMITS', payload: commits });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to finish edit';
      showToast(message, 'error');
    } finally {
      setIsProcessing(false);
    }
  }, [state.editMode, state.currentBranch, state.baseBranch, gitAPI, dispatch, showToast, isProcessing]);

  const handleCancel = useCallback(async () => {
    if (!state.editMode || isProcessing) return;

    setIsProcessing(true);
    try {
      await gitAPI.cancelEditCommit(state.editMode.originalHead!);
      dispatch({ type: 'EXIT_EDIT_MODE' });
      showToast('Edit cancelled', 'info');

      // Refresh commits
      if (state.currentBranch) {
        const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
        dispatch({ type: 'SET_COMMITS', payload: commits });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to cancel edit';
      showToast(message, 'error');
    } finally {
      setIsProcessing(false);
    }
  }, [state.editMode, state.currentBranch, state.baseBranch, gitAPI, dispatch, showToast, isProcessing]);

  if (!state.editMode?.active) {
    return null;
  }

  const shortHash = state.editMode.commitHash?.substring(0, 7) || '';
  const messagePreview = state.editMode.commitMessage?.split('\n')[0].substring(0, 50) || '';

  return (
    <div className="edit-mode-banner">
      <div className="edit-mode-banner-content">
        <div className="edit-mode-banner-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M11.013 1.427a1.75 1.75 0 012.474 0l1.086 1.086a1.75 1.75 0 010 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 01-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61zm1.414 1.06a.25.25 0 00-.354 0L10.811 3.75l1.439 1.44 1.263-1.263a.25.25 0 000-.354l-1.086-1.086zM11.189 6.25L9.75 4.81l-6.286 6.287a.253.253 0 00-.064.108l-.558 1.953 1.953-.558a.253.253 0 00.108-.064l6.286-6.286z"/>
          </svg>
        </div>
        <div className="edit-mode-banner-text">
          <span className="edit-mode-banner-label">Editing commit:</span>
          <span className="edit-mode-banner-hash">{shortHash}</span>
          {messagePreview && (
            <span className="edit-mode-banner-message">"{messagePreview}..."</span>
          )}
        </div>
        <div className="edit-mode-banner-hint">
          Make changes to files, then click Finish
        </div>
      </div>
      <div className="edit-mode-banner-actions">
        <button
          className="edit-mode-btn edit-mode-btn-cancel"
          onClick={handleCancel}
          disabled={isProcessing}
        >
          Cancel
        </button>
        <button
          className="edit-mode-btn edit-mode-btn-finish"
          onClick={handleFinish}
          disabled={isProcessing}
        >
          {isProcessing ? 'Processing...' : 'Finish Changes'}
        </button>
      </div>
    </div>
  );
}
