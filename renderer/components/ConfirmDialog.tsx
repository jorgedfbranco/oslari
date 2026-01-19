import React, { useCallback, ReactNode } from 'react';
import { Modal } from './Modal';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  isDanger?: boolean;
}

export function ConfirmDialog({
  isOpen,
  onClose,
  title,
  message,
  confirmLabel = 'OK',
  cancelLabel = 'Cancel',
  onConfirm,
  isDanger = false,
}: ConfirmDialogProps) {
  const handleConfirm = useCallback(() => {
    onConfirm();
    onClose();
  }, [onConfirm, onClose]);

  const footer = (
    <>
      <button className="btn" onClick={onClose}>
        {cancelLabel}
      </button>
      <button
        className={`btn ${isDanger ? 'btn-danger' : 'btn-primary'}`}
        onClick={handleConfirm}
      >
        {confirmLabel}
      </button>
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={handleConfirm}
      title={title}
      footer={footer}
      className="dialog-content"
    >
      <p id="dialog-message">{message}</p>
    </Modal>
  );
}
