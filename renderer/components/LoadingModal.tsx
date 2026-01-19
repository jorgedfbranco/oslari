import React from 'react';

interface LoadingModalProps {
  isOpen: boolean;
  message: string;
  progress?: number | null; // 0-100 for determinate, null for indeterminate
}

export function LoadingModal({ isOpen, message, progress }: LoadingModalProps) {
  if (!isOpen) return null;

  const isIndeterminate = progress === null || progress === undefined;
  const progressStyle = !isIndeterminate ? { '--progress': `${progress}%` } as React.CSSProperties : {};

  return (
    <div className="loading-modal-overlay">
      <div className="loading-modal">
        <div className="loading-modal-content">
          <div className="loading-modal-message">
            {message || 'Loading...'}
          </div>
          {!isIndeterminate && (
            <div className="loading-modal-progress-text">
              {Math.round(progress!)}%
            </div>
          )}
          <div
            className={`loading-modal-progress-bar ${isIndeterminate ? 'indeterminate' : ''}`}
            style={progressStyle}
          ></div>
        </div>
      </div>
    </div>
  );
}
