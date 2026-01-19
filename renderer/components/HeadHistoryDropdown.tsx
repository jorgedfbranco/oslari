import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';
import { ContextMenu, useContextMenu } from './ContextMenu';
import type { HeadHistoryEntry } from '../../src/types';
import type { ContextMenuItem } from './ContextMenu';

interface HeadHistoryDropdownProps {
  onRestore: () => void;
}

export function HeadHistoryDropdown({ onRestore }: HeadHistoryDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [history, setHistory] = useState<HeadHistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const { showToast } = useApp();
  const gitAPI = useGitAPI();
  const { menuState, openMenu, closeMenu } = useContextMenu();

  // Use refs to avoid re-triggering useEffect when these change
  const gitAPIRef = useRef(gitAPI);
  const showToastRef = useRef(showToast);
  gitAPIRef.current = gitAPI;
  showToastRef.current = showToast;

  // Load history when dropdown opens
  useEffect(() => {
    if (!isOpen) return;

    const loadHistory = async () => {
      setIsLoading(true);
      try {
        const entries = await gitAPIRef.current.getHeadHistory(20);
        setHistory(entries);
      } catch (error) {
        showToastRef.current(`Failed to load HEAD history: ${error}`, 'error');
      } finally {
        setIsLoading(false);
      }
    };

    loadHistory();
  }, [isOpen]);

  // Close on click outside
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleToggle = useCallback(() => {
    setIsOpen(prev => !prev);
  }, []);

  const handleRestore = useCallback(async (entry: HeadHistoryEntry) => {
    try {
      await gitAPI.restoreHead(entry.hash);
      showToast(`Restored to: ${entry.description}`, 'success');
      setIsOpen(false);
      onRestore();
    } catch (error) {
      showToast(`Failed to restore HEAD: ${error}`, 'error');
    }
  }, [gitAPI, showToast, onRestore]);

  const handleContextMenu = useCallback((entry: HeadHistoryEntry, e: React.MouseEvent) => {
    openMenu(e, entry);
  }, [openMenu]);

  // Context menu items
  const contextMenuItems: ContextMenuItem[] = useMemo(() => {
    const entry = menuState.data as HeadHistoryEntry | null;
    if (!entry) return [];

    return [
      {
        id: 'restore',
        label: 'Restore to this point',
        onClick: () => handleRestore(entry),
      },
      { id: 'sep1', label: '', onClick: () => {}, separator: true },
      {
        id: 'copy-hash',
        label: 'Copy hash',
        onClick: () => {
          navigator.clipboard.writeText(entry.hash);
          showToast('Hash copied to clipboard', 'info');
        },
      },
    ];
  }, [menuState.data, handleRestore, showToast]);

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleString();
  };

  return (
    <>
      <div className="history-dropdown-container" ref={dropdownRef}>
        <button
          id="history-btn"
          className="header-btn"
          title="HEAD History (Undo)"
          onClick={handleToggle}
        >
          &#x1F504;
        </button>
        {isOpen && (
          <div id="history-dropdown" className="history-dropdown">
            <div className="history-dropdown-header">HEAD History</div>
            {isLoading ? (
              <div className="history-loading">Loading...</div>
            ) : history.length === 0 ? (
              <div className="history-empty">No history available</div>
            ) : (
              history.map((entry, index) => (
                <div
                  key={`${entry.hash}-${index}`}
                  className={`history-item ${index === 0 ? 'history-current' : ''}`}
                  onClick={() => handleRestore(entry)}
                  onContextMenu={(e) => handleContextMenu(entry, e)}
                  title={`${entry.hash}\n${formatTime(entry.timestamp)}`}
                >
                  <div className="history-item-subject">{entry.description}</div>
                  <div className="history-item-meta">
                    <span className="history-item-hash">{entry.hash.substring(0, 7)}</span>
                    <span className="history-item-date">{formatTime(entry.timestamp)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Context Menu */}
      <ContextMenu
        isOpen={menuState.isOpen}
        x={menuState.x}
        y={menuState.y}
        items={contextMenuItems}
        onClose={closeMenu}
      />
    </>
  );
}
