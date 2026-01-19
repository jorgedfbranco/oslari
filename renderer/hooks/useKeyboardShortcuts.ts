import { useEffect, useCallback } from 'react';

export interface KeyboardShortcut {
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  action: () => void;
  description?: string;
}

export function useKeyboardShortcuts(shortcuts: KeyboardShortcut[], enabled: boolean = true) {
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (!enabled) return;

    // Don't trigger shortcuts when typing in input/textarea
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      // Allow Escape to work even in inputs
      if (e.key !== 'Escape') {
        return;
      }
    }

    for (const shortcut of shortcuts) {
      const keyMatch = e.key.toLowerCase() === shortcut.key.toLowerCase();
      const ctrlMatch = !!shortcut.ctrl === (e.ctrlKey || e.metaKey);
      const shiftMatch = !!shortcut.shift === e.shiftKey;
      const altMatch = !!shortcut.alt === e.altKey;

      if (keyMatch && ctrlMatch && shiftMatch && altMatch) {
        e.preventDefault();
        shortcut.action();
        return;
      }
    }
  }, [shortcuts, enabled]);

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}

// Common shortcuts that can be reused
export const createCommonShortcuts = (handlers: {
  onRefresh?: () => void;
  onOpenRepo?: () => void;
  onCloseRepo?: () => void;
  onSelectAll?: () => void;
  onEscape?: () => void;
  onDelete?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}): KeyboardShortcut[] => {
  const shortcuts: KeyboardShortcut[] = [];

  if (handlers.onRefresh) {
    shortcuts.push({
      key: 'r',
      ctrl: true,
      action: handlers.onRefresh,
      description: 'Refresh commits',
    });
    shortcuts.push({
      key: 'F5',
      action: handlers.onRefresh,
      description: 'Refresh commits',
    });
  }

  if (handlers.onOpenRepo) {
    shortcuts.push({
      key: 'o',
      ctrl: true,
      action: handlers.onOpenRepo,
      description: 'Open repository',
    });
  }

  if (handlers.onCloseRepo) {
    shortcuts.push({
      key: 'w',
      ctrl: true,
      action: handlers.onCloseRepo,
      description: 'Close repository',
    });
  }

  if (handlers.onSelectAll) {
    shortcuts.push({
      key: 'a',
      ctrl: true,
      action: handlers.onSelectAll,
      description: 'Select all commits',
    });
  }

  if (handlers.onEscape) {
    shortcuts.push({
      key: 'Escape',
      action: handlers.onEscape,
      description: 'Clear selection / Close dialog',
    });
  }

  if (handlers.onDelete) {
    shortcuts.push({
      key: 'Delete',
      action: handlers.onDelete,
      description: 'Delete selected commits',
    });
  }

  if (handlers.onUndo) {
    shortcuts.push({
      key: 'z',
      ctrl: true,
      action: handlers.onUndo,
      description: 'Undo last operation',
    });
  }

  if (handlers.onRedo) {
    shortcuts.push({
      key: 'z',
      ctrl: true,
      shift: true,
      action: handlers.onRedo,
      description: 'Redo last undone operation',
    });
  }

  return shortcuts;
};
