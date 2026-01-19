import React from 'react';

interface StatusBarProps {
  isLoading: boolean;
  loadingMessage: string;
  loadingProgress?: number | null; // 0-100 for determinate, null for indeterminate
  statusText?: string;
}

export function StatusBar({ isLoading, loadingMessage, loadingProgress, statusText = 'Ready' }: StatusBarProps) {
  const isIndeterminate = loadingProgress === null || loadingProgress === undefined;
  const progressStyle = !isIndeterminate ? { '--progress': `${loadingProgress}%` } as React.CSSProperties : {};

  return (
    <div id="status-bar" className="status-bar">
      <span id="status-text">{statusText}</span>
      {isLoading && (
        <div className="status-progress" id="progress-container">
          <span className="progress-text" id="progress-text">
            {loadingMessage || 'Loading...'}
            {!isIndeterminate && ` (${Math.round(loadingProgress!)}%)`}
          </span>
          <div
            className={`progress-bar ${isIndeterminate ? 'indeterminate' : ''}`}
            id="progress-bar"
            style={progressStyle}
          ></div>
        </div>
      )}
    </div>
  );
}
