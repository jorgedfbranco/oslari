import React, { useCallback, useMemo, useRef, useState, useEffect, ReactNode } from 'react';
import { useApp } from '../context';
import { useGitAPI, useKeyboardShortcuts, createCommonShortcuts } from '../hooks';
import { ContextMenu, useContextMenu } from './ContextMenu';
import { EditMessageModal } from './EditMessageModal';
import { SquashModal } from './SquashModal';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyCommitModal } from './EmptyCommitModal';
import type { Commit } from '../../src/types';
import type { ContextMenuItem } from './ContextMenu';

// Helper to highlight matching text
function highlightText(
  text: string,
  filterText: string,
  caseSensitive: boolean,
  useRegex: boolean
): ReactNode {
  if (!filterText) return text;

  try {
    let pattern: RegExp;
    if (useRegex) {
      pattern = new RegExp(`(${filterText})`, caseSensitive ? 'g' : 'gi');
    } else {
      // Escape special regex characters for literal matching
      const escaped = filterText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      pattern = new RegExp(`(${escaped})`, caseSensitive ? 'g' : 'gi');
    }

    const parts = text.split(pattern);
    if (parts.length === 1) return text;

    return parts.map((part, i) => {
      if (pattern.test(part)) {
        return <mark key={i} className="filter-highlight">{part}</mark>;
      }
      return part;
    });
  } catch {
    return text;
  }
}

export function CommitsList() {
  const { state, dispatch, showToast } = useApp();
  const gitAPI = useGitAPI();
  const lastClickedIndex = useRef(-1);
  const listRef = useRef<HTMLDivElement>(null);
  const { menuState, openMenu, closeMenu } = useContextMenu();

  // Modal states
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [squashModalOpen, setSquashModalOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingCommit, setEditingCommit] = useState<Commit | null>(null);

  // Drag and drop state
  const [dropTargetHash, setDropTargetHash] = useState<string | null>(null);
  const [isValidDropTarget, setIsValidDropTarget] = useState(false);

  // Empty commit insertion state
  const [emptyCommitModalOpen, setEmptyCommitModalOpen] = useState(false);
  const [insertTargetHash, setInsertTargetHash] = useState<string | null>(null);
  const [insertPosition, setInsertPosition] = useState<'before' | 'after'>('after');

  // Load file paths when filterSearchFiles is enabled
  useEffect(() => {
    if (!state.filterSearchFiles || state.commits.length === 0) return;

    const loadFilePaths = async () => {
      // Check which commits don't have file paths cached
      const commitsToLoad = state.commits.filter(
        c => !state.commitFilePaths[c.hash]
      );

      if (commitsToLoad.length === 0) return;

      dispatch({ type: 'SET_FILE_PATHS_LOADING', payload: true });

      try {
        // Load file paths for all commits that need it
        for (const commit of commitsToLoad) {
          const files = await gitAPI.getCommitFiles(commit.hash);
          dispatch({
            type: 'SET_COMMIT_FILE_PATHS',
            payload: { hash: commit.hash, paths: files.map(f => f.path) },
          });
        }
      } catch (error) {
        showToast(`Failed to load file paths: ${error}`, 'error');
      } finally {
        dispatch({ type: 'SET_FILE_PATHS_LOADING', payload: false });
      }
    };

    loadFilePaths();
  }, [state.filterSearchFiles, state.commits, state.commitFilePaths, gitAPI, dispatch, showToast]);

  // Scroll to top when branch changes
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [state.currentBranch]);

  // Keyboard shortcuts
  const handleSelectAll = useCallback(() => {
    const allHashes = new Set(state.commits.map(c => c.hash));
    dispatch({ type: 'SET_SELECTED_COMMITS', payload: allHashes });
  }, [state.commits, dispatch]);

  const handleClearSelection = useCallback(() => {
    dispatch({ type: 'SET_SELECTED_COMMITS', payload: new Set() });
  }, [dispatch]);

  const handleDeleteShortcut = useCallback(() => {
    if (state.selectedCommits.size > 0) {
      setDeleteDialogOpen(true);
    }
  }, [state.selectedCommits.size]);

  // Filter commits based on filter settings
  const filteredCommits = useMemo(() => {
    if (!state.filterText) return state.commits;

    const searchText = state.filterCaseSensitive
      ? state.filterText
      : state.filterText.toLowerCase();

    let pattern: RegExp | null = null;
    if (state.filterUseRegex) {
      try {
        pattern = new RegExp(state.filterText, state.filterCaseSensitive ? '' : 'i');
      } catch {
        // Invalid regex, fall back to string matching
      }
    }

    return state.commits.filter(commit => {
      const testString = (text: string) => {
        if (pattern) {
          return pattern.test(text);
        }
        const compareText = state.filterCaseSensitive ? text : text.toLowerCase();
        return compareText.includes(searchText);
      };

      // Search in hash and message
      if (testString(commit.hash) || testString(commit.message)) {
        return true;
      }

      // Search in file paths if enabled and paths are loaded
      if (state.filterSearchFiles) {
        const filePaths = state.commitFilePaths[commit.hash];
        if (filePaths) {
          for (const path of filePaths) {
            if (testString(path)) {
              return true;
            }
          }
        }
      }

      return false;
    });
  }, [state.commits, state.filterText, state.filterCaseSensitive, state.filterUseRegex, state.filterSearchFiles, state.commitFilePaths]);

  // Compute move info for commits (for visual indicators)
  const commitMoveInfo = useMemo(() => {
    const info: Record<string, {
      isSource: boolean;
      isTarget: boolean;
      relatedCommits: Array<{ message: string; isSource: boolean }>;
      files: Array<{ path: string; lineCount?: number }>;
    }> = {};

    for (const move of state.moveHistory) {
      const sourceSubject = move.sourceCommitMessage.split('\n')[0];
      const targetSubject = move.targetCommitMessage.split('\n')[0];

      // Find commits by matching first line of message
      for (const commit of state.commits) {
        const commitSubject = commit.message.split('\n')[0];

        if (commitSubject === sourceSubject) {
          if (!info[commit.hash]) {
            info[commit.hash] = { isSource: true, isTarget: false, relatedCommits: [], files: [] };
          }
          info[commit.hash].isSource = true;
          info[commit.hash].relatedCommits.push({ message: targetSubject, isSource: false });
          info[commit.hash].files.push({ path: move.filePath, lineCount: move.lineCount });
        }

        if (commitSubject === targetSubject) {
          if (!info[commit.hash]) {
            info[commit.hash] = { isSource: false, isTarget: true, relatedCommits: [], files: [] };
          }
          info[commit.hash].isTarget = true;
          info[commit.hash].relatedCommits.push({ message: sourceSubject, isSource: true });
          info[commit.hash].files.push({ path: move.filePath, lineCount: move.lineCount });
        }
      }
    }

    return info;
  }, [state.moveHistory, state.commits]);

  // Helper to select a commit and load its files
  const selectCommit = useCallback(async (commit: Commit, index: number) => {
    dispatch({ type: 'SET_SELECTED_COMMITS', payload: new Set([commit.hash]) });
    dispatch({ type: 'SET_CURRENT_COMMIT', payload: commit });
    lastClickedIndex.current = index;

    try {
      const files = await gitAPI.getCommitFiles(commit.hash);
      dispatch({ type: 'SET_FILES', payload: files });

      if (files.length > 0) {
        const firstFile = files[0];
        dispatch({ type: 'SET_CURRENT_FILE', payload: firstFile.path });

        const [diff, contents] = await Promise.all([
          gitAPI.getFileDiff(commit.hash, firstFile.path),
          gitAPI.getFileContents(commit.hash, firstFile.path, firstFile.status),
        ]);

        dispatch({ type: 'SET_CURRENT_DIFF', payload: diff });
        dispatch({
          type: 'SET_FILE_CONTENTS',
          payload: {
            oldContent: contents.before || '',
            newContent: contents.after || '',
            rawDiff: '',
          }
        });
      } else {
        dispatch({ type: 'SET_CURRENT_FILE', payload: null });
        dispatch({ type: 'SET_CURRENT_DIFF', payload: null });
      }
    } catch (error) {
      showToast(`Failed to load commit files: ${error}`, 'error');
    }

    // Scroll the commit into view
    setTimeout(() => {
      const element = listRef.current?.querySelector(`[data-hash="${commit.hash}"]`);
      element?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 0);
  }, [gitAPI, dispatch, showToast]);

  // Arrow key navigation
  const handleMoveUp = useCallback(() => {
    if (filteredCommits.length === 0) return;

    // Find current index
    let currentIndex = -1;
    if (state.currentCommit) {
      currentIndex = filteredCommits.findIndex(c => c.hash === state.currentCommit?.hash);
    }

    // Move up (or select first if nothing selected)
    const newIndex = currentIndex <= 0 ? 0 : currentIndex - 1;
    selectCommit(filteredCommits[newIndex], newIndex);
  }, [filteredCommits, state.currentCommit, selectCommit]);

  const handleMoveDown = useCallback(() => {
    if (filteredCommits.length === 0) return;

    // Find current index
    let currentIndex = -1;
    if (state.currentCommit) {
      currentIndex = filteredCommits.findIndex(c => c.hash === state.currentCommit?.hash);
    }

    // Move down (or select first if nothing selected)
    const newIndex = currentIndex < 0 ? 0 : Math.min(currentIndex + 1, filteredCommits.length - 1);
    selectCommit(filteredCommits[newIndex], newIndex);
  }, [filteredCommits, state.currentCommit, selectCommit]);

  // Setup keyboard shortcuts
  const shortcuts = useMemo(() => [
    ...createCommonShortcuts({
      onSelectAll: handleSelectAll,
      onEscape: handleClearSelection,
      onDelete: handleDeleteShortcut,
    }),
    { key: 'ArrowUp', action: handleMoveUp, description: 'Move selection up' },
    { key: 'ArrowDown', action: handleMoveDown, description: 'Move selection down' },
  ], [handleSelectAll, handleClearSelection, handleDeleteShortcut, handleMoveUp, handleMoveDown]);

  useKeyboardShortcuts(shortcuts);

  const renderHash = useCallback((commit: Commit & { shortHash?: string }) => {
    const highlight = (text: string) => highlightText(
      text,
      state.filterText,
      state.filterCaseSensitive,
      state.filterUseRegex
    );

    if (state.settings.showFullCommitHashes) {
      // Show full hash without expansion
      return <span className="commit-hash">{highlight(commit.hash)}</span>;
    }

    // Show expandable hash
    const shortHash = commit.shortHash || commit.hash.substring(0, 7);
    const extraHash = commit.hash.substring(shortHash.length);

    return (
      <span className="commit-hash expandable">
        <span className="hash-base">{highlight(shortHash)}</span>
        <span className="hash-extra">{highlight(extraHash)}</span>
      </span>
    );
  }, [state.settings.showFullCommitHashes, state.filterText, state.filterCaseSensitive, state.filterUseRegex]);

  const refreshCommits = useCallback(async (): Promise<Commit[]> => {
    if (!state.currentBranch) return [];
    try {
      const commits = await gitAPI.getCommits(state.currentBranch, state.baseBranch);
      dispatch({ type: 'SET_COMMITS', payload: commits });
      dispatch({ type: 'SET_SELECTED_COMMITS', payload: new Set() });
      dispatch({ type: 'SET_CURRENT_COMMIT', payload: null });
      return commits;
    } catch (error) {
      showToast(`Failed to refresh: ${error}`, 'error');
      return [];
    }
  }, [state.currentBranch, state.baseBranch, gitAPI, dispatch, showToast]);

  // Handle empty commit creation - refresh and select the new commit
  const handleEmptyCommitSuccess = useCallback(async (newCommitMessage: string) => {
    const newCommits = await refreshCommits();
    // Find the new commit by message (first line)
    const newCommit = newCommits.find(c => c.message.split('\n')[0] === newCommitMessage.split('\n')[0]);
    if (newCommit) {
      dispatch({ type: 'SET_SELECTED_COMMITS', payload: new Set([newCommit.hash]) });
      dispatch({ type: 'SET_CURRENT_COMMIT', payload: newCommit });
      // Load files for the new commit (will be empty)
      const files = await gitAPI.getCommitFiles(newCommit.hash);
      dispatch({ type: 'SET_FILES', payload: files });
      dispatch({ type: 'SET_CURRENT_FILE', payload: null });
      dispatch({ type: 'SET_CURRENT_DIFF', payload: null });
    }
  }, [refreshCommits, dispatch, gitAPI]);

  const handleCommitClick = useCallback(async (commit: Commit, index: number, e: React.MouseEvent) => {
    // Handle selection
    if (e.ctrlKey || e.metaKey) {
      dispatch({ type: 'TOGGLE_COMMIT_SELECTION', payload: commit.hash });
    } else if (e.shiftKey && lastClickedIndex.current >= 0) {
      const start = Math.min(lastClickedIndex.current, index);
      const end = Math.max(lastClickedIndex.current, index);
      const newSelection = new Set(state.selectedCommits);
      for (let i = start; i <= end; i++) {
        newSelection.add(filteredCommits[i].hash);
      }
      dispatch({ type: 'SET_SELECTED_COMMITS', payload: newSelection });
    } else {
      dispatch({ type: 'SET_SELECTED_COMMITS', payload: new Set([commit.hash]) });
    }

    lastClickedIndex.current = index;
    dispatch({ type: 'SET_CURRENT_COMMIT', payload: commit });

    try {
      const files = await gitAPI.getCommitFiles(commit.hash);
      dispatch({ type: 'SET_FILES', payload: files });

      // Automatically select the first file and load its diff
      if (files.length > 0) {
        const firstFile = files[0];
        dispatch({ type: 'SET_CURRENT_FILE', payload: firstFile.path });

        // Load diff and contents for the first file
        const [diff, contents] = await Promise.all([
          gitAPI.getFileDiff(commit.hash, firstFile.path),
          gitAPI.getFileContents(commit.hash, firstFile.path, firstFile.status),
        ]);

        dispatch({ type: 'SET_CURRENT_DIFF', payload: diff });
        dispatch({
          type: 'SET_FILE_CONTENTS',
          payload: {
            oldContent: contents.before || '',
            newContent: contents.after || '',
            rawDiff: '',
          }
        });
      } else {
        dispatch({ type: 'SET_CURRENT_FILE', payload: null });
        dispatch({ type: 'SET_CURRENT_DIFF', payload: null });
      }
    } catch (error) {
      showToast(`Failed to load commit files: ${error}`, 'error');
    }
  }, [filteredCommits, state.selectedCommits, gitAPI, dispatch, showToast]);

  const handleContextMenu = useCallback((commit: Commit, e: React.MouseEvent) => {
    // If right-clicked commit is not selected, select only it
    if (!state.selectedCommits.has(commit.hash)) {
      dispatch({ type: 'SET_SELECTED_COMMITS', payload: new Set([commit.hash]) });
      dispatch({ type: 'SET_CURRENT_COMMIT', payload: commit });
    }
    openMenu(e, commit);
  }, [state.selectedCommits, dispatch, openMenu]);

  // Get selected commits for operations
  const selectedCommitsList = useMemo(() => {
    return state.commits.filter(c => state.selectedCommits.has(c.hash));
  }, [state.commits, state.selectedCommits]);

  // Check if selected commits are contiguous and get their range
  const selectedRange = useMemo(() => {
    if (state.selectedCommits.size === 0) {
      return { contiguous: false, startIndex: -1, endIndex: -1 };
    }

    // Find indices of all selected commits
    const selectedIndices: number[] = [];
    state.commits.forEach((commit, index) => {
      if (state.selectedCommits.has(commit.hash)) {
        selectedIndices.push(index);
      }
    });

    if (selectedIndices.length === 0) {
      return { contiguous: false, startIndex: -1, endIndex: -1 };
    }

    // Sort indices
    selectedIndices.sort((a, b) => a - b);

    // Check if contiguous (each index differs by 1)
    const isContiguous = selectedIndices.every((idx, i) =>
      i === 0 || idx === selectedIndices[i - 1] + 1
    );

    return {
      contiguous: isContiguous,
      startIndex: selectedIndices[0],
      endIndex: selectedIndices[selectedIndices.length - 1],
    };
  }, [state.commits, state.selectedCommits]);

  // Handle moving selected commits up (towards HEAD)
  const handleMoveCommitsUp = useCallback(async () => {
    if (!selectedRange.contiguous || selectedRange.startIndex <= 0) return;

    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Reordering commits...' } });

      // Build new order: move selected block one position up
      const newOrder = [...state.commits.map(c => c.hash)];
      const { startIndex, endIndex } = selectedRange;

      // Extract the selected commits
      const selectedHashes = newOrder.splice(startIndex, endIndex - startIndex + 1);

      // Insert them one position earlier
      newOrder.splice(startIndex - 1, 0, ...selectedHashes);

      await gitAPI.reorderCommits(newOrder);
      showToast('Commits reordered', 'success');

      // Refresh and maintain selection
      const newCommits = await refreshCommits();

      // Re-select the moved commits (they're now at startIndex - 1)
      const newSelection = new Set<string>();
      for (let i = startIndex - 1; i <= endIndex - 1 && i < newCommits.length; i++) {
        newSelection.add(newCommits[i].hash);
      }
      dispatch({ type: 'SET_SELECTED_COMMITS', payload: newSelection });
      if (newCommits[startIndex - 1]) {
        dispatch({ type: 'SET_CURRENT_COMMIT', payload: newCommits[startIndex - 1] });
      }
    } catch (error) {
      showToast(`Failed to reorder commits: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [selectedRange, state.commits, gitAPI, dispatch, showToast, refreshCommits]);

  // Handle moving selected commits down (towards older commits)
  const handleMoveCommitsDown = useCallback(async () => {
    if (!selectedRange.contiguous || selectedRange.endIndex >= state.commits.length - 1) return;

    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Reordering commits...' } });

      // Build new order: move selected block one position down
      const newOrder = [...state.commits.map(c => c.hash)];
      const { startIndex, endIndex } = selectedRange;

      // Extract the selected commits
      const selectedHashes = newOrder.splice(startIndex, endIndex - startIndex + 1);

      // Insert them one position later
      newOrder.splice(startIndex + 1, 0, ...selectedHashes);

      await gitAPI.reorderCommits(newOrder);
      showToast('Commits reordered', 'success');

      // Refresh and maintain selection
      const newCommits = await refreshCommits();

      // Re-select the moved commits (they're now at startIndex + 1)
      const newSelection = new Set<string>();
      for (let i = startIndex + 1; i <= endIndex + 1 && i < newCommits.length; i++) {
        newSelection.add(newCommits[i].hash);
      }
      dispatch({ type: 'SET_SELECTED_COMMITS', payload: newSelection });
      if (newCommits[startIndex + 1]) {
        dispatch({ type: 'SET_CURRENT_COMMIT', payload: newCommits[startIndex + 1] });
      }
    } catch (error) {
      showToast(`Failed to reorder commits: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [selectedRange, state.commits, gitAPI, dispatch, showToast, refreshCommits]);

  // Handle starting edit mode on a commit
  const handleStartEditCommit = useCallback(async (commit: Commit) => {
    if (state.editMode?.active) {
      showToast('Already in edit mode. Finish or cancel first.', 'error');
      return;
    }

    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Starting edit mode...' } });
      const result = await gitAPI.startEditCommit(commit.hash);
      dispatch({
        type: 'ENTER_EDIT_MODE',
        payload: {
          commitHash: commit.hash,
          commitMessage: commit.message,
          originalHead: result.originalHead,
          originalBranch: result.originalBranch,
        },
      });
      showToast('Edit mode started. Make changes to files, then click Finish.', 'info');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to start edit mode';
      showToast(message, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [state.editMode, gitAPI, dispatch, showToast]);

  // Context menu items
  const contextMenuItems: ContextMenuItem[] = useMemo(() => {
    const canMoveUp = selectedRange.contiguous && selectedRange.startIndex > 0;
    const canMoveDown = selectedRange.contiguous && selectedRange.endIndex < state.commits.length - 1;
    const selectionCount = state.selectedCommits.size;
    const isInEditMode = state.editMode?.active === true;

    const items: ContextMenuItem[] = [
      {
        id: 'copy-hash',
        label: 'Copy Commit Hash',
        onClick: () => {
          const commit = menuState.data as Commit;
          navigator.clipboard.writeText(commit.hash);
          showToast('Hash copied to clipboard', 'info');
        },
      },
      {
        id: 'copy-message',
        label: 'Copy Commit Message',
        onClick: () => {
          const commit = menuState.data as Commit;
          navigator.clipboard.writeText(commit.message);
          showToast('Message copied to clipboard', 'info');
        },
      },
      { id: 'sep1', label: '', onClick: () => {}, separator: true },
      {
        id: 'move-up',
        label: selectionCount > 1 ? 'Move Up' : 'Move Up',
        onClick: handleMoveCommitsUp,
        disabled: !canMoveUp,
      },
      {
        id: 'move-down',
        label: selectionCount > 1 ? 'Move Down' : 'Move Down',
        onClick: handleMoveCommitsDown,
        disabled: !canMoveDown,
      },
      { id: 'sep-reorder', label: '', onClick: () => {}, separator: true },
      {
        id: 'edit-message',
        label: 'Edit Message',
        onClick: () => {
          setEditingCommit(menuState.data as Commit);
          setEditModalOpen(true);
        },
        disabled: state.selectedCommits.size > 1,
      },
      {
        id: 'squash',
        label: 'Squash Selected',
        onClick: () => {
          setSquashModalOpen(true);
        },
        disabled: state.selectedCommits.size < 2,
      },
      { id: 'sep2', label: '', onClick: () => {}, separator: true },
      {
        id: 'start-edit',
        label: 'Start Changes on This Commit',
        onClick: () => {
          const commit = menuState.data as Commit;
          handleStartEditCommit(commit);
        },
        disabled: selectionCount > 1 || isInEditMode,
      },
      { id: 'sep3', label: '', onClick: () => {}, separator: true },
      {
        id: 'delete',
        label: state.selectedCommits.size > 1 ? 'Delete Commits' : 'Delete Commit',
        onClick: () => {
          setDeleteDialogOpen(true);
        },
        danger: true,
      },
    ];
    return items;
  }, [menuState.data, state.selectedCommits.size, state.commits.length, selectedRange, showToast, handleMoveCommitsUp, handleMoveCommitsDown, state.editMode, handleStartEditCommit]);

  const handleDeleteConfirm = useCallback(async () => {
    if (selectedCommitsList.length === 0) return;

    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Deleting commits...' } });
      await gitAPI.deleteCommits(selectedCommitsList.map(c => c.hash));
      showToast(`Deleted ${selectedCommitsList.length} commit(s)`, 'success');
      await refreshCommits();
    } catch (error) {
      showToast(`Failed to delete commits: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [selectedCommitsList, gitAPI, dispatch, showToast, refreshCommits]);

  // File drag and drop handlers
  const handleDragOver = useCallback((commit: Commit, e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDragEnter = useCallback((commit: Commit, e: React.DragEvent) => {
    e.preventDefault();

    try {
      // Check if this is a file move drag
      const types = e.dataTransfer.types;
      if (!types.includes('application/json')) return;

      // Can't drop on the same commit
      const sourceCommit = state.currentCommit?.hash;
      const isValid = sourceCommit !== commit.hash;

      setDropTargetHash(commit.hash);
      setIsValidDropTarget(isValid);
    } catch {
      // DataTransfer might not be accessible during drag
    }
  }, [state.currentCommit]);

  const handleDragLeave = useCallback((commit: Commit, e: React.DragEvent) => {
    // Only clear if we're leaving the commit item itself
    const relatedTarget = e.relatedTarget as HTMLElement | null;
    const currentTarget = e.currentTarget as HTMLElement;

    if (!relatedTarget || !currentTarget.contains(relatedTarget)) {
      if (dropTargetHash === commit.hash) {
        setDropTargetHash(null);
        setIsValidDropTarget(false);
      }
    }
  }, [dropTargetHash]);

  const handleDrop = useCallback(async (commit: Commit, e: React.DragEvent) => {
    e.preventDefault();
    setDropTargetHash(null);
    setIsValidDropTarget(false);

    try {
      const jsonData = e.dataTransfer.getData('application/json');
      if (!jsonData) return;

      const data = JSON.parse(jsonData);

      // Handle file move
      if (data.type === 'file-move') {
        // Can't drop on the same commit
        if (data.sourceCommit === commit.hash) {
          showToast('Cannot move file to the same commit', 'error');
          return;
        }

        dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: 'Moving file...' } });

        // Save source commit message to find it after refresh (hash will change after rebase)
        const sourceCommitData = state.commits.find(c => c.hash === data.sourceCommit);
        const sourceMessage = sourceCommitData?.message;

        // Get the file diff before moving to capture moved content
        let movedContent: { additions: string[]; deletions: string[] } | undefined;
        try {
          const fileDiff = await gitAPI.getFileDiff(data.sourceCommit, data.file);
          if (fileDiff && fileDiff.hunks) {
            const additions: string[] = [];
            const deletions: string[] = [];
            for (const hunk of fileDiff.hunks) {
              for (const line of hunk.lines) {
                if (line.type === 'addition') {
                  additions.push(line.content);
                } else if (line.type === 'deletion') {
                  deletions.push(line.content);
                }
              }
            }
            movedContent = { additions, deletions };
          }
        } catch {
          // Ignore errors getting diff content
        }

        await gitAPI.moveChanges({
          sourceCommit: data.sourceCommit,
          targetCommit: commit.hash,
          file: data.file,
          branch: state.currentBranch || '',
        });

        showToast(`Moved ${data.file} to commit ${commit.hash.substring(0, 7)}`, 'success');

        // Record the move for visual tracking
        dispatch({
          type: 'RECORD_MOVE',
          payload: {
            id: Date.now().toString(),
            sourceCommitMessage: sourceMessage || '',
            targetCommitMessage: commit.message,
            filePath: data.file,
            timestamp: Date.now(),
            movedContent,
          },
        });

        const newCommits = await refreshCommits();

        // Stay on the source commit (find by message since hash changed after rebase)
        const sourceCommit = newCommits.find(c => c.message === sourceMessage);
        if (sourceCommit) {
          dispatch({ type: 'SET_SELECTED_COMMITS', payload: new Set([sourceCommit.hash]) });
          dispatch({ type: 'SET_CURRENT_COMMIT', payload: sourceCommit });
          // Load files for the source commit
          const files = await gitAPI.getCommitFiles(sourceCommit.hash);
          dispatch({ type: 'SET_FILES', payload: files });
          // File was moved entirely, so select another file if available
          if (files.length > 0) {
            const selectedFile = files[0];
            dispatch({ type: 'SET_CURRENT_FILE', payload: selectedFile.path });
            // Load diff for the selected file
            const [diff, contents] = await Promise.all([
              gitAPI.getFileDiff(sourceCommit.hash, selectedFile.path),
              gitAPI.getFileContents(sourceCommit.hash, selectedFile.path, selectedFile.status),
            ]);
            dispatch({ type: 'SET_CURRENT_DIFF', payload: diff });
            dispatch({
              type: 'SET_FILE_CONTENTS',
              payload: {
                oldContent: contents.before || '',
                newContent: contents.after || '',
                rawDiff: '',
              },
            });
          } else {
            dispatch({ type: 'SET_CURRENT_FILE', payload: null });
            dispatch({ type: 'SET_CURRENT_DIFF', payload: null });
          }
        }
        return;
      }

      // Handle diff lines move
      if (data.type === 'diff-lines-move') {
        // Can't drop on the same commit
        if (data.sourceCommit === commit.hash) {
          showToast('Cannot move changes to the same commit', 'error');
          return;
        }

        if (!data.changes || data.changes.length === 0) {
          showToast('No changes to move', 'error');
          return;
        }

        dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: `Moving ${data.lineCount} line${data.lineCount > 1 ? 's' : ''}...` } });

        // Save source commit message and file path to find them after refresh
        const sourceCommitData = state.commits.find(c => c.hash === data.sourceCommit);
        const sourceMessage = sourceCommitData?.message;
        const originalFilePath = data.filePath;

        await gitAPI.moveChanges({
          sourceCommit: data.sourceCommit,
          targetCommit: commit.hash,
          file: data.filePath,
          branch: data.branch || state.currentBranch || '',
          changes: data.changes,
        });

        // Clear the diff line selection after successful move
        dispatch({ type: 'CLEAR_DIFF_SELECTION' });

        showToast(`Moved ${data.lineCount} line${data.lineCount > 1 ? 's' : ''} to commit ${commit.hash.substring(0, 7)}`, 'success');

        // Extract moved content from changes for line-level highlighting
        const movedContent = {
          additions: data.changes
            .filter((c: { type: string }) => c.type === 'addition')
            .map((c: { content: string }) => c.content),
          deletions: data.changes
            .filter((c: { type: string }) => c.type === 'deletion')
            .map((c: { content: string }) => c.content),
        };

        // Record the move for visual tracking
        dispatch({
          type: 'RECORD_MOVE',
          payload: {
            id: Date.now().toString(),
            sourceCommitMessage: sourceMessage || '',
            targetCommitMessage: commit.message,
            filePath: data.filePath,
            lineCount: data.lineCount,
            timestamp: Date.now(),
            movedContent,
          },
        });

        const newCommits = await refreshCommits();

        // Stay on the source commit (find by message since hash changed after rebase)
        const sourceCommit = newCommits.find(c => c.message === sourceMessage);
        if (sourceCommit) {
          dispatch({ type: 'SET_SELECTED_COMMITS', payload: new Set([sourceCommit.hash]) });
          dispatch({ type: 'SET_CURRENT_COMMIT', payload: sourceCommit });
          // Load files for the source commit
          const files = await gitAPI.getCommitFiles(sourceCommit.hash);
          dispatch({ type: 'SET_FILES', payload: files });
          // Try to stay on the same file, or select another if it no longer exists
          const originalFile = files.find(f => f.path === originalFilePath);
          const selectedFile = originalFile || (files.length > 0 ? files[0] : null);

          if (selectedFile) {
            dispatch({ type: 'SET_CURRENT_FILE', payload: selectedFile.path });
            // Load diff for the selected file
            const [diff, contents] = await Promise.all([
              gitAPI.getFileDiff(sourceCommit.hash, selectedFile.path),
              gitAPI.getFileContents(sourceCommit.hash, selectedFile.path, selectedFile.status),
            ]);
            dispatch({ type: 'SET_CURRENT_DIFF', payload: diff });
            dispatch({
              type: 'SET_FILE_CONTENTS',
              payload: {
                oldContent: contents.before || '',
                newContent: contents.after || '',
                rawDiff: '',
              },
            });
          } else {
            dispatch({ type: 'SET_CURRENT_FILE', payload: null });
            dispatch({ type: 'SET_CURRENT_DIFF', payload: null });
          }
        }
        return;
      }
    } catch (error) {
      showToast(`Failed to move: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [gitAPI, state.currentBranch, state.commits, dispatch, showToast, refreshCommits]);

  // Handle loading base branch commits (show all commits)
  const handleLoadBaseBranchCommits = useCallback(() => {
    // Store the current commit count and base branch name before loading base branch commits
    dispatch({ type: 'SET_BRANCH_COMMIT_COUNT', payload: state.commits.length });
    dispatch({ type: 'SET_LOADED_BASE_BRANCH', payload: state.baseBranch });
    dispatch({ type: 'SET_BASE_BRANCH', payload: null });
  }, [dispatch, state.commits.length, state.baseBranch]);

  if (state.commits.length === 0) {
    return (
      <div id="commits-list" className="commits-list">
        <div className="empty-commits">No commits found</div>
        {state.baseBranch && (
          <div className="load-base-commits" onClick={handleLoadBaseBranchCommits}>
            Load commits from <span className="branch-name">{state.baseBranch}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <div id="commits-list" className="commits-list" ref={listRef}>
        {filteredCommits.map((commit, index) => {
          const isSelected = state.selectedCommits.has(commit.hash);
          const isCurrent = state.currentCommit?.hash === commit.hash;
          const [subject] = commit.message.split('\n');

          // Format date
          const date = new Date(commit.date);
          const dateStr = `${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

          // Format stats
          const renderStats = () => {
            if (commit.filesChanged && commit.filesChanged > 0) {
              const insertions = commit.insertions ?? 0;
              const deletions = commit.deletions ?? 0;
              return (
                <span className="commit-stats">
                  {commit.filesChanged} file{commit.filesChanged !== 1 ? 's' : ''}
                  {insertions > 0 && <span className="stat-add">+{insertions}</span>}
                  {deletions > 0 && <span className="stat-del">-{deletions}</span>}
                </span>
              );
            }
            return <span className="commit-stats commit-empty">empty</span>;
          };

          // Determine drop target state
          const isDropTarget = dropTargetHash === commit.hash;
          const dropTargetClass = isDropTarget
            ? (isValidDropTarget ? 'drop-target' : 'drop-target-invalid')
            : '';

          // Check if this commit is being edited
          const isEditing = state.editMode?.commitHash === commit.hash;

          // Check if this commit is from the base branch (loaded after clicking "Load commits from X")
          const isFromBaseBranch = state.branchCommitCount !== null && index >= state.branchCommitCount;
          const isBaseBranchCommit = state.settings.grayOutBaseBranchCommits && isFromBaseBranch;

          // Check if this commit was involved in a move
          const moveInfo = commitMoveInfo[commit.hash];
          const hasMoveIndicator = !!moveInfo;
          const moveClass = moveInfo
            ? (moveInfo.isSource && moveInfo.isTarget ? 'move-both' : moveInfo.isSource ? 'move-source' : 'move-target')
            : '';

          // Build tooltip for move indicator
          const getMoveTooltip = () => {
            if (!moveInfo) return '';
            const parts: string[] = [];
            if (moveInfo.isSource) {
              const targets = moveInfo.relatedCommits.filter(r => !r.isSource);
              if (targets.length > 0) {
                parts.push(`Moved to: ${targets.map(t => t.message).join(', ')}`);
              }
            }
            if (moveInfo.isTarget) {
              const sources = moveInfo.relatedCommits.filter(r => r.isSource);
              if (sources.length > 0) {
                parts.push(`Received from: ${sources.map(s => s.message).join(', ')}`);
              }
            }
            const files = [...new Set(moveInfo.files.map(f => f.path))];
            if (files.length > 0) {
              parts.push(`Files: ${files.join(', ')}`);
            }
            return parts.join('\n');
          };

          // Handler for clicking the insertion zone
          const handleInsertClick = (targetHash: string, pos: 'before' | 'after') => {
            setInsertTargetHash(targetHash);
            setInsertPosition(pos);
            setEmptyCommitModalOpen(true);
          };

          return (
            <React.Fragment key={commit.hash}>
              {/* Insertion zone before first commit (to add new HEAD) */}
              {index === 0 && (
                <div
                  className="commit-insert-zone"
                  onClick={() => handleInsertClick(commit.hash, 'after')}
                  title="Insert empty commit here"
                >
                  <div className="commit-insert-line">
                    <span className="commit-insert-icon">+</span>
                  </div>
                </div>
              )}
              <div
                className={`commit-item ${isSelected ? 'selected' : ''} ${isCurrent ? 'current' : ''} ${dropTargetClass} ${isEditing ? 'editing' : ''} ${isBaseBranchCommit ? 'base-branch-commit' : ''} ${moveClass}`}
                onClick={(e) => handleCommitClick(commit, index, e)}
                onContextMenu={(e) => handleContextMenu(commit, e)}
                onDragOver={(e) => handleDragOver(commit, e)}
                onDragEnter={(e) => handleDragEnter(commit, e)}
                onDragLeave={(e) => handleDragLeave(commit, e)}
                onDrop={(e) => handleDrop(commit, e)}
                data-hash={commit.hash}
                draggable
              >
                <div className="commit-hash-row">
                  {renderHash(commit)}
                  {isFromBaseBranch && state.loadedBaseBranch && (
                    <span className="base-branch-tag">{state.loadedBaseBranch}</span>
                  )}
                  {hasMoveIndicator && (
                    <span className="move-indicator" title={getMoveTooltip()}>
                      {moveInfo.isSource && moveInfo.isTarget ? '⇄' : moveInfo.isSource ? '↑' : '↓'}
                    </span>
                  )}
                </div>
                <div className="commit-message" title={commit.message}>
                  {highlightText(subject, state.filterText, state.filterCaseSensitive, state.filterUseRegex)}
                </div>
                <div className="commit-meta">
                  {commit.author} - {dateStr}
                  {renderStats()}
                </div>
              </div>
              {/* Insertion zone after each commit */}
              <div
                className="commit-insert-zone"
                onClick={() => handleInsertClick(commit.hash, 'before')}
                title="Insert empty commit here"
              >
                <div className="commit-insert-line">
                  <span className="commit-insert-icon">+</span>
                </div>
              </div>
            </React.Fragment>
          );
        })}
        {/* Load base branch commits label */}
        {state.baseBranch && (
          <div className="load-base-commits" onClick={handleLoadBaseBranchCommits}>
            Load commits from <span className="branch-name">{state.baseBranch}</span>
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

      {/* Edit Message Modal */}
      <EditMessageModal
        isOpen={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        commit={editingCommit}
        onSuccess={refreshCommits}
      />

      {/* Squash Modal */}
      <SquashModal
        isOpen={squashModalOpen}
        onClose={() => setSquashModalOpen(false)}
        commits={selectedCommitsList}
        onSuccess={refreshCommits}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title="Delete Commit(s)"
        message={<>Are you sure you want to delete {selectedCommitsList.length} commit(s)?<br /><br />This cannot be undone.</>}
        confirmLabel="Delete"
        onConfirm={handleDeleteConfirm}
        isDanger
      />

      {/* Empty Commit Modal */}
      <EmptyCommitModal
        isOpen={emptyCommitModalOpen}
        onClose={() => setEmptyCommitModalOpen(false)}
        commitHash={insertTargetHash}
        position={insertPosition}
        onSuccess={handleEmptyCommitSuccess}
      />
    </>
  );
}
