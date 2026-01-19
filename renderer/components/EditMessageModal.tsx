import React, { useState, useEffect, useCallback } from 'react';
import { Modal } from './Modal';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';
import type { Commit } from '../../src/types';

interface EditMessageModalProps {
  isOpen: boolean;
  onClose: () => void;
  commit: Commit | null;
  onSuccess: () => void;
}

export function EditMessageModal({ isOpen, onClose, commit, onSuccess }: EditMessageModalProps) {
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showToast } = useApp();
  const gitAPI = useGitAPI();

  // Initialize message when modal opens
  useEffect(() => {
    if (isOpen && commit) {
      setMessage(commit.message);
    }
  }, [isOpen, commit]);

  const handleSave = useCallback(async () => {
    if (!commit || !message.trim()) return;

    setIsSubmitting(true);
    try {
      await gitAPI.editCommitMessage(commit.hash, message.trim());
      showToast('Commit message updated', 'success');
      onSuccess();
      onClose();
    } catch (error) {
      showToast(`Failed to edit message: ${error}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  }, [commit, message, gitAPI, showToast, onSuccess, onClose]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && e.ctrlKey) {
      handleSave();
    }
  }, [handleSave]);

  const footer = (
    <>
      <button className="btn" onClick={onClose} disabled={isSubmitting}>
        Cancel
      </button>
      <button
        className="btn btn-primary"
        onClick={handleSave}
        disabled={isSubmitting || !message.trim()}
      >
        {isSubmitting ? 'Saving...' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={handleSave}
      title="Edit Commit Message"
      footer={footer}
    >
      <textarea
        id="new-message"
        rows={5}
        placeholder="Enter new commit message"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={isSubmitting}
        autoFocus
      />
      <p className="modal-hint">Press Ctrl+Enter to save</p>
    </Modal>
  );
}
