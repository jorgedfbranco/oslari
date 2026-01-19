import React, { useEffect, useState, useCallback } from 'react';
import { Modal } from './Modal';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';
import type { HeadHistoryEntry } from '../../src/types';

interface HistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function HistoryModal({ isOpen, onClose }: HistoryModalProps) {
  const { state, dispatch, showToast } = useApp();
  const gitAPI = useGitAPI();
  const [history, setHistory] = useState<HeadHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HeadHistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Load history when modal opens
  useEffect(() => {
    if (isOpen && state.repoPath) {
      loadHistory();
    }
  }, [isOpen, state.repoPath]);

  const loadHistory = async () => {
    try {
      setIsLoading(true);
      console.log('[HistoryModal] Loading history...');

      // Load history and redo stack separately to be resilient to errors
      let historyData: HeadHistoryEntry[] = [];
      let redoData: HeadHistoryEntry[] = [];

      try {
        historyData = await gitAPI.getHeadHistory(50);
        console.log('[HistoryModal] History loaded:', historyData);
      } catch (error) {
        console.error('[HistoryModal] Failed to load history:', error);
      }

      try {
        redoData = await gitAPI.getRedoStack();
        console.log('[HistoryModal] Redo stack:', redoData);
      } catch (error) {
        console.error('[HistoryModal] Failed to load redo stack:', error);
      }

      setHistory(historyData);
      setRedoStack(redoData);
    } catch (error) {
      console.error('[HistoryModal] Unexpected error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRestore = useCallback(async (hash: string, description: string) => {
    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Restoring...' } });
      await gitAPI.restoreHead(hash);
      showToast(`Restored to: ${description}`, 'success');

      // Refresh commits
      if (state.currentBranch) {
        const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
        dispatch({ type: 'SET_COMMITS', payload: commits });
      }

      // Reload history to reflect changes
      await loadHistory();
    } catch (error) {
      showToast(`Failed to restore: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [gitAPI, dispatch, showToast, state.currentBranch, state.baseBranch]);

  const handleRedo = useCallback(async (entry: HeadHistoryEntry) => {
    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Redoing...' } });
      await gitAPI.redo();
      showToast(`Restored to: ${entry.description}`, 'success');

      // Refresh commits
      if (state.currentBranch) {
        const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
        dispatch({ type: 'SET_COMMITS', payload: commits });
      }

      // Reload history to reflect changes
      await loadHistory();
    } catch (error) {
      showToast(`Failed to redo: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [gitAPI, dispatch, showToast, state.currentBranch, state.baseBranch]);

  const formatTimestamp = (timestamp: string) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;

    return date.toLocaleDateString();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={onClose}
      title="Operations History"
      className="history-modal-content"
    >
      <div className="history-modal-body">
        {isLoading ? (
          <div className="history-loading">Loading history...</div>
        ) : (
          <>
            {/* Redo stack (future states) */}
            {redoStack.length > 0 && (
              <div className="history-section">
                <div className="history-section-label">Redo Stack</div>
                {[...redoStack].reverse().map((entry, index) => (
                  <div
                    key={`redo-${entry.hash}-${index}`}
                    className="history-item history-item-redo"
                    onClick={() => handleRedo(entry)}
                    title={`Click to redo to this state\n${entry.hash}`}
                  >
                    <div className="history-item-content">
                      <span className="history-item-description">{entry.description}</span>
                      <span className="history-item-time">{formatTimestamp(entry.timestamp)}</span>
                    </div>
                    <span className="history-item-hash">{entry.hash.substring(0, 7)}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Current state indicator */}
            {history.length > 0 && (
              <div className="history-current-marker">
                <span className="history-current-dot"></span>
                Current State
              </div>
            )}

            {/* Undo history (past states) */}
            {history.length > 0 ? (
              <div className="history-section">
                {history.map((entry, index) => (
                  <div
                    key={`history-${entry.hash}-${index}`}
                    className={`history-item ${index === 0 ? 'history-item-current' : ''}`}
                    onClick={() => index > 0 && handleRestore(entry.hash, entry.description)}
                    title={index === 0 ? 'Current state' : `Click to restore to this state\n${entry.hash}`}
                    style={{ cursor: index === 0 ? 'default' : 'pointer' }}
                  >
                    <div className="history-item-content">
                      <span className="history-item-description">
                        {entry.description}
                        {index === 0 && <span className="history-current-badge">Current</span>}
                      </span>
                      <span className="history-item-time">{formatTimestamp(entry.timestamp)}</span>
                    </div>
                    <span className="history-item-hash">{entry.hash.substring(0, 7)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="history-empty">No operations history available</div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
