import React, { useState, useCallback } from 'react';
import { Modal } from './Modal';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';

interface EmptyCommitModalProps {
  isOpen: boolean;
  onClose: () => void;
  commitHash: string | null;
  position: 'before' | 'after';
  onSuccess: (message: string) => void;
}

export function EmptyCommitModal({ isOpen, onClose, commitHash, position, onSuccess }: EmptyCommitModalProps) {
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showToast } = useApp();
  const gitAPI = useGitAPI();

  const handleCreate = useCallback(async () => {
    if (!commitHash || !message.trim()) return;

    setIsSubmitting(true);
    const trimmedMessage = message.trim();
    try {
      await gitAPI.insertEmptyCommit(commitHash, position, trimmedMessage);
      showToast('Empty commit created', 'success');
      setMessage('');
      onSuccess(trimmedMessage);
      onClose();
    } catch (error) {
      showToast(`Failed to create empty commit: ${error}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  }, [commitHash, position, message, gitAPI, showToast, onSuccess, onClose]);

  const footer = (
    <>
      <button className="btn" onClick={onClose} disabled={isSubmitting}>
        Cancel
      </button>
      <button
        className="btn btn-primary"
        onClick={handleCreate}
        disabled={isSubmitting || !message.trim()}
      >
        {isSubmitting ? 'Creating...' : 'Create'}
      </button>
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={handleCreate}
      title="Create Empty Commit"
      footer={footer}
    >
      <p id="empty-commit-info">
        Creating empty commit {position} the selected commit.
      </p>
      <textarea
        id="empty-commit-message"
        rows={3}
        placeholder="Enter commit message"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        disabled={isSubmitting}
        autoFocus
      />
    </Modal>
  );
}
