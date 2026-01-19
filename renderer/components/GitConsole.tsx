import React, { useCallback, useRef, useEffect } from 'react';
import { useApp } from '../context';
import type { GitLogEntry } from '../../src/types';

interface GitConsoleProps {
  height: number;
}

export function GitConsole({ height }: GitConsoleProps) {
  const { state, dispatch } = useApp();
  const contentRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new logs arrive
  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = contentRef.current.scrollHeight;
    }
  }, [state.gitLogs]);

  const handleClear = useCallback(() => {
    dispatch({ type: 'CLEAR_GIT_LOGS' });
  }, [dispatch]);

  const handleToggle = useCallback(() => {
    dispatch({ type: 'SET_CONSOLE_PANEL_VISIBLE', payload: false });
    window.gitAPI.setPanelVisibility('console', false);
  }, [dispatch]);

  const formatLogEntry = (log: GitLogEntry) => {
    const time = new Date(log.timestamp).toLocaleTimeString();
    const entryType = log.isError ? 'error' : 'info';
    return (
      <div key={log.timestamp} className={`console-entry console-${entryType}`}>
        <span className="console-time">[{time}]</span>
        <span className="console-command">{log.command}</span>
        {log.duration !== null && <span className="console-duration">({log.duration}ms)</span>}
        {log.output && <pre className="console-output">{log.output}</pre>}
      </div>
    );
  };

  return (
    <div className="console-panel" id="console-panel" style={{ height }}>
      <div className="console-header">
        <span className="console-title">Git Log</span>
        <div className="console-actions">
          <button
            id="console-clear"
            className="console-btn"
            title="Clear console"
            onClick={handleClear}
          >
            Clear
          </button>
          <button
            id="console-toggle"
            className="console-btn"
            title="Toggle console"
            onClick={handleToggle}
          >
            &#x25BC;
          </button>
        </div>
      </div>
      <div className="console-content" id="console-content" ref={contentRef}>
        {state.gitLogs.map(formatLogEntry)}
      </div>
    </div>
  );
}
