import React, { useEffect, useCallback, useRef, useState } from 'react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm?: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Modal({ isOpen, onClose, onConfirm, title, children, footer, className = '' }: ModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });

  // Reset position when modal opens
  useEffect(() => {
    if (isOpen) {
      setPosition(null);
    }
  }, [isOpen]);

  // Handle keyboard events
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'Enter' && onConfirm) {
        const activeElement = document.activeElement;
        const isTextarea = activeElement?.tagName === 'TEXTAREA';
        const isButton = activeElement?.tagName === 'BUTTON';

        // Ctrl+Enter always triggers confirm (even in textarea)
        if (e.ctrlKey) {
          e.preventDefault();
          onConfirm();
        } else if (!isTextarea && !isButton) {
          // Regular Enter only triggers if not in textarea/button
          e.preventDefault();
          onConfirm();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onConfirm]);

  // Drag handlers
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (!modalRef.current) return;

    const rect = modalRef.current.getBoundingClientRect();
    dragOffset.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
    setIsDragging(true);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newX = e.clientX - dragOffset.current.x;
      const newY = e.clientY - dragOffset.current.y;
      setPosition({ x: newX, y: newY });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // Close when clicking outside
  const handleBackdropClick = useCallback((e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  }, [onClose]);

  // Focus the confirm button (last button in footer) when modal opens
  useEffect(() => {
    if (isOpen && modalRef.current) {
      // Try to focus the primary/danger button first (confirm button)
      const confirmButton = modalRef.current.querySelector('.btn-primary, .btn-danger') as HTMLElement;
      if (confirmButton) {
        confirmButton.focus();
        return;
      }
      // Fallback to first focusable element
      const focusableElements = modalRef.current.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusableElements.length > 0) {
        (focusableElements[0] as HTMLElement).focus();
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const modalStyle: React.CSSProperties = position ? {
    position: 'absolute',
    left: position.x,
    top: position.y,
    margin: 0,
  } : {};

  return (
    <div className="modal" style={{ display: 'flex' }} onClick={handleBackdropClick}>
      <div ref={modalRef} className={`modal-content ${className}`} style={modalStyle}>
        <div
          ref={headerRef}
          className={`modal-header ${isDragging ? 'dragging' : ''}`}
          onMouseDown={handleMouseDown}
          style={{ cursor: 'move' }}
        >
          <h3>{title}</h3>
          <button className="modal-close" onClick={onClose} onMouseDown={e => e.stopPropagation()}>&times;</button>
        </div>
        <div className="modal-body">
          {children}
        </div>
        {footer && (
          <div className="modal-footer">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
