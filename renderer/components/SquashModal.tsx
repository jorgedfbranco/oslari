import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Modal } from './Modal';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';
import type { Commit } from '../../src/types';

interface SquashModalProps {
  isOpen: boolean;
  onClose: () => void;
  commits: Commit[];
  onSuccess: () => void;
}

export function SquashModal({ isOpen, onClose, commits, onSuccess }: SquashModalProps) {
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showToast } = useApp();
  const gitAPI = useGitAPI();

  // Generate default squash message from selected commits
  const defaultMessage = useMemo(() => {
    if (commits.length === 0) return '';
    return commits.map(c => c.message).join('\n\n');
  }, [commits]);

  // Initialize message when modal opens
  useEffect(() => {
    if (isOpen) {
      setMessage(defaultMessage);
    }
  }, [isOpen, defaultMessage]);

  const handleSquash = useCallback(async () => {
    if (commits.length < 2 || !message.trim()) return;

    setIsSubmitting(true);
    try {
      const hashes = commits.map(c => c.hash);
      await gitAPI.squashCommits(hashes, message.trim());
      showToast(`Squashed ${commits.length} commits`, 'success');
      onSuccess();
      onClose();
    } catch (error) {
      showToast(`Failed to squash commits: ${error}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  }, [commits, message, gitAPI, showToast, onSuccess, onClose]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && e.ctrlKey) {
      handleSquash();
    }
  }, [handleSquash]);

  const footer = (
    <>
      <button className="btn" onClick={onClose} disabled={isSubmitting}>
        Cancel
      </button>
      <button
        className="btn btn-primary"
        onClick={handleSquash}
        disabled={isSubmitting || commits.length < 2 || !message.trim()}
      >
        {isSubmitting ? 'Squashing...' : 'Squash'}
      </button>
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={handleSquash}
      title="Squash Commits"
      footer={footer}
    >
      <p id="squash-info">
        Squashing {commits.length} commits into one.
      </p>
      <textarea
        id="squash-message"
        rows={5}
        placeholder="Enter commit message for squashed commit"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={isSubmitting}
        autoFocus
      />
      <p className="modal-hint">Press Ctrl+Enter to squash</p>
    </Modal>
  );
}
