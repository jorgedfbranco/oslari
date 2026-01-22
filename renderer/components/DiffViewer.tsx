import React, { useCallback, useMemo, useState, useEffect } from 'react';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';
import { ContextMenu, useContextMenu } from './ContextMenu';
import type { FileDiff, DiffHunk, DiffLine } from '../../src/types';

const DIFF_EXPAND_LINES = 20; // Lines to expand when clicking expand

export function DiffViewer() {
  const { state, dispatch } = useApp();
  const gitAPI = useGitAPI();
  const [isBinaryFile, setIsBinaryFile] = useState(false);
  const { menuState, openMenu, closeMenu } = useContextMenu();

  // Open file with default application
  const handleOpenFile = useCallback(async () => {
    if (!state.currentFile) return;
    try {
      // openFile already joins with repoPath in main process
      await gitAPI.openFile(state.currentFile);
    } catch (error) {
      console.error('Failed to open file:', error);
    }
  }, [state.currentFile, gitAPI]);

  // Open folder containing the file
  const handleOpenFolder = useCallback(async () => {
    if (!state.currentFile) return;
    try {
      await gitAPI.openFolderInExplorer(state.currentFile);
    } catch (error) {
      console.error('Failed to open folder:', error);
    }
  }, [state.currentFile, gitAPI]);

  const fileContextMenuItems = [
    {
      id: 'open-file',
      label: 'Open file',
      onClick: handleOpenFile,
    },
    {
      id: 'open-folder',
      label: 'Open folder',
      onClick: handleOpenFolder,
    },
  ];

  // Handler for Escape key to clear selection
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && state.selectedDiffLines.size > 0) {
        dispatch({ type: 'CLEAR_DIFF_SELECTION' });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [state.selectedDiffLines.size, dispatch]);

  // Handler for CTRL+click to toggle single line selection
  const handleLineClick = useCallback((lineKey: string) => {
    dispatch({ type: 'TOGGLE_DIFF_LINE_SELECTION', payload: lineKey });
  }, [dispatch]);

  // Handler for CTRL+SHIFT+click to select entire block
  const handleBlockSelect = useCallback((hunkIndex: number, lineIndex: number) => {
    if (!state.currentDiff) return;

    const hunk = state.currentDiff.hunks[hunkIndex];
    if (!hunk) return;

    // Find all lines in the same block (contiguous additions or deletions)
    const clickedLine = hunk.lines[lineIndex];
    if (!clickedLine || clickedLine.type === 'context') return;

    const blockType = clickedLine.type;
    const blockLineKeys: string[] = [];

    // Find the start of the block
    let startIndex = lineIndex;
    while (startIndex > 0 && hunk.lines[startIndex - 1].type === blockType) {
      startIndex--;
    }

    // Find all lines in the block
    for (let i = startIndex; i < hunk.lines.length && hunk.lines[i].type === blockType; i++) {
      blockLineKeys.push(`${hunkIndex}-${i}`);
    }

    dispatch({ type: 'SELECT_DIFF_BLOCK', payload: blockLineKeys });
  }, [state.currentDiff, dispatch]);

  // Check if current file is binary whenever file changes or binary extensions change
  useEffect(() => {
    let cancelled = false;

    async function checkBinary() {
      if (!state.currentFile) {
        setIsBinaryFile(false);
        return;
      }

      const lastDot = state.currentFile.lastIndexOf('.');
      if (lastDot === -1) {
        setIsBinaryFile(false);
        return;
      }

      const extension = state.currentFile.substring(lastDot).toLowerCase();
      const binaryExtensions = await gitAPI.getBinaryExtensions();

      if (!cancelled) {
        setIsBinaryFile(binaryExtensions.includes(extension));
      }
    }

    checkBinary();

    return () => {
      cancelled = true;
    };
  }, [state.currentFile, state.binaryExtensionsVersion, gitAPI]);

  const handleDiffModeChange = useCallback((mode: 'unified' | 'inline' | 'side-by-side') => {
    dispatch({ type: 'SET_DIFF_VIEW_MODE', payload: mode });
  }, [dispatch]);

  const handleContextModeChange = useCallback((mode: 'changes' | 'full') => {
    dispatch({ type: 'SET_DIFF_CONTEXT_MODE', payload: mode });
  }, [dispatch]);

  const handleToggleSyntaxHighlight = useCallback(() => {
    dispatch({ type: 'TOGGLE_SYNTAX_HIGHLIGHTING' });
  }, [dispatch]);

  // Compute moved lines for the current commit/file based on move history
  const movedLines = useMemo(() => {
    const result = {
      // Lines that were moved TO this commit (received) - these appear as additions
      receivedAdditions: new Set<string>(),
      // Lines that were moved FROM this commit (sent) - these appear as deletions
      sentDeletions: new Set<string>(),
    };

    if (!state.currentCommit || !state.currentFile) return result;

    const currentSubject = state.currentCommit.message.split('\n')[0];

    for (const move of state.moveHistory) {
      // Only consider moves for the current file
      if (move.filePath !== state.currentFile) continue;
      if (!move.movedContent) continue;

      const sourceSubject = move.sourceCommitMessage.split('\n')[0];
      const targetSubject = move.targetCommitMessage.split('\n')[0];

      // If this commit is the target, additions here came from the source
      if (targetSubject === currentSubject) {
        for (const line of move.movedContent.additions) {
          result.receivedAdditions.add(line);
        }
      }

      // If this commit is the source, deletions here went to the target
      if (sourceSubject === currentSubject) {
        for (const line of move.movedContent.deletions) {
          result.sentDeletions.add(line);
        }
      }
    }

    return result;
  }, [state.moveHistory, state.currentCommit, state.currentFile]);

  if (!state.currentDiff) {
    return (
      <>
        <div className="diff-header">
          <h4 id="diff-title">Diff</h4>
        </div>
        <div id="diff-content" className="diff-content">
          <div className="empty-diff">Select a file to view diff</div>
        </div>
      </>
    );
  }

  // Show binary file message
  if (isBinaryFile) {
    return (
      <>
        <div className="diff-header">
          <h4
            id="diff-title"
            onClick={handleOpenFile}
            onContextMenu={openMenu}
            style={{ cursor: 'pointer' }}
          >
            {state.currentFile || 'Diff'}
          </h4>
        </div>
        <div id="diff-content" className="diff-content">
          <div className="binary-file-message">Binary file - diff not available</div>
        </div>
        <ContextMenu
          isOpen={menuState.isOpen}
          x={menuState.x}
          y={menuState.y}
          items={fileContextMenuItems}
          onClose={closeMenu}
        />
      </>
    );
  }

  return (
    <>
      <div className="diff-header">
        <h4
          id="diff-title"
          onClick={handleOpenFile}
          onContextMenu={openMenu}
          style={{ cursor: 'pointer' }}
        >
          {state.currentFile || 'Diff'}
        </h4>
        {state.selectedDiffLines.size > 0 && (
          <div className="diff-selection-indicator">
            <span className="selection-count">{state.selectedDiffLines.size} line{state.selectedDiffLines.size > 1 ? 's' : ''} selected</span>
            <span className="selection-hint">Drag to another commit or press Esc to clear</span>
          </div>
        )}
        <div className="diff-toggles">
          <div className="diff-toggle diff-context-toggle">
            <button
              id="changes-only-btn"
              className={`filter-option-btn ${state.diffContextMode === 'changes' ? 'active' : ''}`}
              onClick={() => handleContextModeChange('changes')}
            >
              Changes
            </button>
            <button
              id="full-file-btn"
              className={`filter-option-btn ${state.diffContextMode === 'full' ? 'active' : ''}`}
              onClick={() => handleContextModeChange('full')}
            >
              Full File
            </button>
          </div>
          <div className="diff-toggle">
            <button
              id="unified-btn"
              className={`filter-option-btn ${state.diffViewMode === 'unified' ? 'active' : ''}`}
              onClick={() => handleDiffModeChange('unified')}
            >
              Unified
            </button>
            <button
              id="inline-btn"
              className={`filter-option-btn ${state.diffViewMode === 'inline' ? 'active' : ''}`}
              onClick={() => handleDiffModeChange('inline')}
            >
              Inline
            </button>
            <button
              id="side-by-side-btn"
              className={`filter-option-btn ${state.diffViewMode === 'side-by-side' ? 'active' : ''}`}
              onClick={() => handleDiffModeChange('side-by-side')}
            >
              Side by Side
            </button>
          </div>
          <div className="diff-toggle">
            <button
              id="syntax-highlight-btn"
              className={`filter-option-btn ${state.syntaxHighlightingEnabled ? 'active' : ''}`}
              onClick={handleToggleSyntaxHighlight}
            >
              Syntax Highlighting
            </button>
          </div>
        </div>
      </div>
      <div id="diff-content" className="diff-content">
        <DiffDragContext.Provider value={{
          selectedLines: state.selectedDiffLines,
          currentCommitHash: state.currentCommit?.hash || null,
          currentFilePath: state.currentFile,
          currentDiff: state.currentDiff,
          currentBranch: state.currentBranch,
        }}>
          <DiffContent
            diff={state.currentDiff}
            fileContents={state.fileContents}
            viewMode={state.diffViewMode}
            contextMode={state.diffContextMode}
            syntaxHighlight={state.syntaxHighlightingEnabled}
            showWhitespace={(state.settings?.showWhitespace as boolean | undefined) ?? true}
            filePath={state.currentFile || ''}
            newLineNumPosition={state.newLineNumPosition}
            selectedLines={state.selectedDiffLines}
            onLineClick={handleLineClick}
            onBlockSelect={handleBlockSelect}
            movedLines={movedLines}
          />
        </DiffDragContext.Provider>
      </div>
      <ContextMenu
        isOpen={menuState.isOpen}
        x={menuState.x}
        y={menuState.y}
        items={fileContextMenuItems}
        onClose={closeMenu}
      />
    </>
  );
}

interface MovedLinesInfo {
  receivedAdditions: Set<string>;
  sentDeletions: Set<string>;
}

interface DiffContentProps {
  diff: FileDiff;
  fileContents: { oldContent: string; newContent: string; rawDiff: string } | null;
  viewMode: 'unified' | 'inline' | 'side-by-side';
  contextMode: 'changes' | 'full';
  syntaxHighlight: boolean;
  showWhitespace: boolean;
  filePath: string;
  newLineNumPosition: 'left' | 'right';
  selectedLines: Set<string>;
  onLineClick: (lineKey: string) => void;
  onBlockSelect: (hunkIndex: number, lineIndex: number) => void;
  movedLines?: MovedLinesInfo;
}

// Drag context for diff lines
interface DiffDragContextType {
  selectedLines: Set<string>;
  currentCommitHash: string | null;
  currentFilePath: string | null;
  currentDiff: FileDiff | null;
  currentBranch: string | null;
}

const DiffDragContext = React.createContext<DiffDragContextType>({
  selectedLines: new Set(),
  currentCommitHash: null,
  currentFilePath: null,
  currentDiff: null,
  currentBranch: null,
});

// Helper component to render a diff row with correct column order
function DiffRow({
  oldNum,
  newNum,
  codeHtml,
  rowClass = '',
  newLineNumPosition,
  oldNumClass = '',
  newNumClass = '',
  codeClass = '',
  isSelected = false,
  isSelectable = false,
  lineKey,
  onLineClick,
  onBlockSelect,
  isMoved = false,
}: {
  oldNum: number | string | null;
  newNum: number | string | null;
  codeHtml: string;
  rowClass?: string;
  newLineNumPosition: 'left' | 'right';
  oldNumClass?: string;
  newNumClass?: string;
  codeClass?: string;
  isSelected?: boolean;
  isSelectable?: boolean;
  lineKey?: string;
  onLineClick?: (lineKey: string, event: React.MouseEvent) => void;
  onBlockSelect?: (lineKey: string) => void;
  isMoved?: boolean;
}) {
  const dragContext = React.useContext(DiffDragContext);

  const handleClick = useCallback((e: React.MouseEvent) => {
    if (!isSelectable || !lineKey) return;

    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      // Clear any text selection that might have occurred
      window.getSelection()?.removeAllRanges();

      if (e.shiftKey && onBlockSelect) {
        // CTRL+SHIFT+click: select entire block
        onBlockSelect(lineKey);
      } else if (onLineClick) {
        // CTRL+click: toggle single line
        onLineClick(lineKey, e);
      }
    }
  }, [isSelectable, lineKey, onLineClick, onBlockSelect]);

  const handleDragStart = useCallback((e: React.DragEvent) => {
    if (!isSelected || dragContext.selectedLines.size === 0 || !dragContext.currentDiff) {
      e.preventDefault();
      return;
    }

    // Build MoveChange objects from selected lines
    const changes: Array<{
      type: 'addition' | 'deletion';
      content: string;
      contextBefore: string[];
      contextAfter: string[];
    }> = [];

    // Group selected lines by hunk for context extraction
    const selectedByHunk = new Map<number, number[]>();
    for (const lineKey of dragContext.selectedLines) {
      const [hunkIdx, lineIdx] = lineKey.split('-').map(Number);
      if (!selectedByHunk.has(hunkIdx)) {
        selectedByHunk.set(hunkIdx, []);
      }
      selectedByHunk.get(hunkIdx)!.push(lineIdx);
    }

    // Extract changes with context
    for (const [hunkIdx, lineIndices] of selectedByHunk) {
      const hunk = dragContext.currentDiff.hunks[hunkIdx];
      if (!hunk) continue;

      // Sort line indices
      lineIndices.sort((a, b) => a - b);

      for (const lineIdx of lineIndices) {
        const line = hunk.lines[lineIdx];
        if (!line || line.type === 'context') continue;

        // Get context before (up to 3 lines)
        const contextBefore: string[] = [];
        for (let i = lineIdx - 1; i >= Math.max(0, lineIdx - 3); i--) {
          const ctxLine = hunk.lines[i];
          if (ctxLine && ctxLine.type === 'context') {
            contextBefore.unshift(ctxLine.content);
          }
        }

        // Get context after (up to 3 lines)
        const contextAfter: string[] = [];
        for (let i = lineIdx + 1; i < Math.min(hunk.lines.length, lineIdx + 4); i++) {
          const ctxLine = hunk.lines[i];
          if (ctxLine && ctxLine.type === 'context') {
            contextAfter.push(ctxLine.content);
          }
        }

        changes.push({
          type: line.type as 'addition' | 'deletion',
          content: line.content,
          contextBefore,
          contextAfter,
        });
      }
    }

    if (changes.length === 0) {
      e.preventDefault();
      return;
    }

    // Set drag data with selected line info and actual changes
    const dragData = {
      type: 'diff-lines-move',
      sourceCommit: dragContext.currentCommitHash,
      filePath: dragContext.currentFilePath,
      branch: dragContext.currentBranch,
      changes,
      lineCount: changes.length,
    };
    e.dataTransfer.setData('application/json', JSON.stringify(dragData));
    e.dataTransfer.effectAllowed = 'move';

    // Create drag ghost
    const dragGhost = document.createElement('div');
    dragGhost.className = 'diff-drag-ghost';
    dragGhost.textContent = `${changes.length} line${changes.length > 1 ? 's' : ''} selected`;
    document.body.appendChild(dragGhost);
    e.dataTransfer.setDragImage(dragGhost, 0, 0);

    // Remove ghost after a short delay
    setTimeout(() => {
      if (dragGhost.parentNode) {
        document.body.removeChild(dragGhost);
      }
    }, 0);
  }, [isSelected, dragContext]);

  const selectedClass = isSelected ? 'diff-line-selected' : '';
  const selectableClass = isSelectable ? 'diff-line-selectable' : '';
  const isDraggable = isSelected && dragContext.selectedLines.size > 0;

  const oldCell = <td className={`diff-line-num ${oldNumClass} ${selectedClass}`}>{oldNum ?? ''}</td>;
  const newCell = <td className={`diff-line-num ${newNumClass} ${selectedClass}`}>{newNum ?? ''}</td>;
  const codeCell = (
    <td className={`diff-line-code ${codeClass} ${selectedClass}`}>
      <span dangerouslySetInnerHTML={{ __html: codeHtml || ' ' }} />
      {isMoved && <span className="moved-line-tag">Added</span>}
    </td>
  );

  if (newLineNumPosition === 'right') {
    return (
      <tr
        className={`diff-row ${rowClass} ${selectableClass} ${selectedClass}`}
        onClick={handleClick}
        draggable={isDraggable}
        onDragStart={handleDragStart}
      >
        {oldCell}{codeCell}{newCell}
      </tr>
    );
  }
  return (
    <tr
      className={`diff-row ${rowClass} ${selectableClass} ${selectedClass}`}
      onClick={handleClick}
      draggable={isDraggable}
      onDragStart={handleDragStart}
    >
      {oldCell}{newCell}{codeCell}
    </tr>
  );
}

function DiffContent({ diff, fileContents, viewMode, contextMode, syntaxHighlight, showWhitespace, filePath, newLineNumPosition, selectedLines, onLineClick, onBlockSelect, movedLines }: DiffContentProps) {
  if (contextMode === 'full' && fileContents) {
    // Full file mode - show entire file with changes highlighted
    if (viewMode === 'side-by-side') {
      return <SideBySideFullFile fileContents={fileContents} diff={diff} syntaxHighlight={syntaxHighlight} showWhitespace={showWhitespace} filePath={filePath} selectedLines={selectedLines} onLineClick={onLineClick} onBlockSelect={onBlockSelect} movedLines={movedLines} />;
    }
    return <UnifiedFullFile fileContents={fileContents} diff={diff} syntaxHighlight={syntaxHighlight} showWhitespace={showWhitespace} filePath={filePath} newLineNumPosition={newLineNumPosition} selectedLines={selectedLines} onLineClick={onLineClick} onBlockSelect={onBlockSelect} movedLines={movedLines} />;
  }

  // Changes mode - show only hunks with expandable context
  if (viewMode === 'unified') {
    return <UnifiedDiffView diff={diff} fileContents={fileContents} syntaxHighlight={syntaxHighlight} showWhitespace={showWhitespace} filePath={filePath} newLineNumPosition={newLineNumPosition} selectedLines={selectedLines} onLineClick={onLineClick} onBlockSelect={onBlockSelect} movedLines={movedLines} />;
  }
  if (viewMode === 'inline') {
    return <InlineDiffView diff={diff} fileContents={fileContents} syntaxHighlight={syntaxHighlight} showWhitespace={showWhitespace} filePath={filePath} newLineNumPosition={newLineNumPosition} selectedLines={selectedLines} onLineClick={onLineClick} onBlockSelect={onBlockSelect} movedLines={movedLines} />;
  }
  return <SideBySideDiffView diff={diff} fileContents={fileContents} syntaxHighlight={syntaxHighlight} showWhitespace={showWhitespace} filePath={filePath} selectedLines={selectedLines} onLineClick={onLineClick} onBlockSelect={onBlockSelect} movedLines={movedLines} />;
}

// Helper to visualize whitespace characters in HTML
function visualizeWhitespace(html: string): string {
  // Process text content between HTML tags to show whitespace
  // Split by HTML tags, process text parts, rejoin
  const parts = html.split(/(<[^>]*>)/);
  return parts.map(part => {
    // Skip HTML tags
    if (part.startsWith('<')) return part;
    // Replace spaces and tabs in text content
    return part
      .replace(/ /g, '<span class="ws-space">·</span>')
      .replace(/\t/g, '<span class="ws-tab">→</span>');
  }).join('');
}

// Helper to highlight code
function useHighlightCode(syntaxHighlight: boolean, showWhitespace: boolean) {
  return useCallback((code: string, filePath?: string) => {
    let html: string;
    if (!syntaxHighlight || !window.hljs?.isLoaded()) {
      html = escapeHtml(code);
    } else {
      const result = window.hljs.highlight(code, filePath);
      html = result.html;
    }

    if (showWhitespace) {
      html = visualizeWhitespace(html);
    }

    return html;
  }, [syntaxHighlight, showWhitespace]);
}

// Parse diff to get changed line numbers
function parseChangedLines(diff: FileDiff): { added: Set<number>; deleted: Map<number, string[]> } {
  const added = new Set<number>();
  const deleted = new Map<number, string[]>(); // Maps afterNewLineNum -> array of deleted lines

  diff.hunks.forEach(hunk => {
    let deletedBuffer: string[] = [];
    let lastNewLine = hunk.newStart - 1;

    hunk.lines.forEach(line => {
      if (line.type === 'addition' && line.newLineNumber) {
        added.add(line.newLineNumber);
        lastNewLine = line.newLineNumber;
      } else if (line.type === 'deletion') {
        deletedBuffer.push(line.content);
      } else if (line.type === 'context' && line.newLineNumber) {
        // Flush deleted buffer before this context line
        if (deletedBuffer.length > 0) {
          const existing = deleted.get(lastNewLine) || [];
          deleted.set(lastNewLine, [...existing, ...deletedBuffer]);
          deletedBuffer = [];
        }
        lastNewLine = line.newLineNumber;
      }
    });

    // Flush remaining deleted buffer
    if (deletedBuffer.length > 0) {
      const existing = deleted.get(lastNewLine) || [];
      deleted.set(lastNewLine, [...existing, ...deletedBuffer]);
    }
  });

  return { added, deleted };
}

// Types for expand state
interface ExpandedRange {
  hunkIndex: number;
  showStart: number;
  showEnd: number;
}

// Expand row component
function ExpandRow({
  direction,
  count,
  onClick
}: {
  direction: 'up' | 'down' | 'both';
  count: number;
  onClick: () => void;
}) {
  const icon = direction === 'up' ? '↑' : direction === 'down' ? '↓' : '⋯';
  const label = direction === 'both' ? `${count} lines hidden` : `${count} more lines`;

  return (
    <tr className="diff-expand-row" onClick={onClick}>
      <td colSpan={3}>
        <span className="diff-expand-btn">
          <span className="diff-expand-icon">{icon}</span>
          <span>{label}</span>
        </span>
      </td>
    </tr>
  );
}

// Unified view for Changes mode
function UnifiedDiffView({ diff, fileContents, syntaxHighlight, showWhitespace, filePath, newLineNumPosition, selectedLines, onLineClick, onBlockSelect, movedLines }: {
  diff: FileDiff;
  fileContents: { oldContent: string; newContent: string } | null;
  syntaxHighlight: boolean;
  showWhitespace: boolean;
  filePath: string;
  newLineNumPosition: 'left' | 'right';
  selectedLines: Set<string>;
  onLineClick: (lineKey: string) => void;
  onBlockSelect: (hunkIndex: number, lineIndex: number) => void;
  movedLines?: MovedLinesInfo;
}) {
  const highlightCode = useHighlightCode(syntaxHighlight, showWhitespace);
  const [expandedRanges, setExpandedRanges] = useState<ExpandedRange[]>([]);

  const oldLines = useMemo(() => splitLines(fileContents?.oldContent || ''), [fileContents?.oldContent]);
  const newLines = useMemo(() => splitLines(fileContents?.newContent || ''), [fileContents?.newContent]);

  const handleExpand = useCallback((hunkIndex: number, direction: 'up' | 'down' | 'both', rangeStart: number, rangeEnd: number) => {
    setExpandedRanges(prev => {
      const existing = prev.find(r => r.hunkIndex === hunkIndex);
      const gapSize = rangeEnd - rangeStart + 1;

      if (!existing) {
        // First expansion - if gap is small enough, show all at once
        if (gapSize <= DIFF_EXPAND_LINES) {
          return [...prev, {
            hunkIndex,
            showStart: rangeStart,
            showEnd: rangeEnd
          }];
        }

        // Large gap - expand based on direction
        if (direction === 'both') {
          const middle = Math.floor((rangeStart + rangeEnd) / 2);
          const halfExpand = DIFF_EXPAND_LINES / 2;
          return [...prev, {
            hunkIndex,
            showStart: Math.max(rangeStart, middle - halfExpand),
            showEnd: Math.min(rangeEnd, middle + halfExpand)
          }];
        } else if (direction === 'up') {
          return [...prev, {
            hunkIndex,
            showStart: Math.max(rangeStart, rangeEnd - DIFF_EXPAND_LINES + 1),
            showEnd: rangeEnd
          }];
        } else {
          return [...prev, {
            hunkIndex,
            showStart: rangeStart,
            showEnd: Math.min(rangeEnd, rangeStart + DIFF_EXPAND_LINES - 1)
          }];
        }
      } else {
        // Expand existing
        return prev.map(r => {
          if (r.hunkIndex !== hunkIndex) return r;
          if (direction === 'up') {
            return { ...r, showStart: Math.max(rangeStart, r.showStart - DIFF_EXPAND_LINES) };
          } else if (direction === 'down') {
            return { ...r, showEnd: Math.min(rangeEnd, r.showEnd + DIFF_EXPAND_LINES) };
          }
          return r;
        });
      }
    });
  }, []);

  // Calculate gaps between hunks
  // Note: gap.start and gap.end are 0-indexed array positions
  const gaps = useMemo(() => {
    const result: Array<{ before: number; start: number; end: number }> = [];
    let lastEndIndex = 0; // 0-indexed: first index NOT shown yet

    diff.hunks.forEach((hunk, index) => {
      // Find the actual first line number in this hunk (from the lines, not just metadata)
      const firstLineInHunk = hunk.lines.find(l => l.newLineNumber)?.newLineNumber || hunk.newStart;

      // Gap before this hunk: from lastEndIndex to the line before hunk starts
      const gapStart = lastEndIndex;
      const gapEnd = firstLineInHunk - 1; // 0-indexed position before first line in hunk
      if (gapEnd > gapStart) {
        result.push({ before: index, start: gapStart, end: gapEnd });
      }

      // Find the actual last line number in this hunk (from the lines, not just metadata)
      // This handles cases where git provides more context than the header indicates
      let maxLineNum = hunk.newStart + hunk.newLines - 1;
      for (const line of hunk.lines) {
        if (line.newLineNumber && line.newLineNumber > maxLineNum) {
          maxLineNum = line.newLineNumber;
        }
      }
      // Next unshown index is maxLineNum (since lines are 1-indexed, this is the 0-indexed position)
      lastEndIndex = maxLineNum;
    });

    // Gap after last hunk
    if (lastEndIndex < newLines.length) {
      result.push({ before: diff.hunks.length, start: lastEndIndex, end: newLines.length });
    }

    return result;
  }, [diff.hunks, newLines.length]);

  const renderHunk = (hunk: DiffHunk, hunkIndex: number) => {
    const rows: JSX.Element[] = [];
    const expanded = expandedRanges.find(r => r.hunkIndex === hunkIndex);
    const gap = gaps.find(g => g.before === hunkIndex);

    // Add expand row for gap before this hunk
    if (gap) {
      const hiddenCount = gap.end - gap.start;
      if (expanded) {
        // Show expand up button if there are more lines above
        if (expanded.showStart > gap.start) {
          const moreAbove = expanded.showStart - gap.start;
          rows.push(
            <ExpandRow
              key={`expand-up-${hunkIndex}`}
              direction="up"
              count={moreAbove}
              onClick={() => handleExpand(hunkIndex, 'up', gap.start, gap.end - 1)}
            />
          );
        }

        // Show expanded context lines - ensure we stay within bounds
        const maxIndex = Math.min(expanded.showEnd, newLines.length - 1);
        for (let i = expanded.showStart; i <= maxIndex; i++) {
          const lineNum = i + 1;
          rows.push(
            <DiffRow
              key={`expanded-${hunkIndex}-${i}`}
              oldNum={lineNum}
              newNum={lineNum}
              codeHtml={highlightCode(newLines[i] || '', filePath)}
              newLineNumPosition={newLineNumPosition}
            />
          );
        }

        // Show expand down button if there are more lines below
        if (expanded.showEnd < gap.end - 1) {
          const moreBelow = gap.end - 1 - expanded.showEnd;
          rows.push(
            <ExpandRow
              key={`expand-down-${hunkIndex}`}
              direction="down"
              count={moreBelow}
              onClick={() => handleExpand(hunkIndex, 'down', gap.start, gap.end - 1)}
            />
          );
        }
      } else if (hiddenCount > 0) {
        // Show initial expand button
        // Arrow direction should be relative to the hunk:
        // - First gap (before hunk 0): ↑ points toward content above the hunk
        // - Other gaps: ↓ points toward content below the previous hunk
        // Using 'up' for first gap expands from BOTTOM of gap (lines leading into hunk)
        // Using 'down' for other gaps expands from TOP of gap (lines right after previous hunk)
        const direction = hunkIndex === 0 ? 'up' : 'down';
        rows.push(
          <ExpandRow
            key={`expand-${hunkIndex}`}
            direction={direction}
            count={hiddenCount}
            onClick={() => handleExpand(hunkIndex, direction, gap.start, gap.end - 1)}
          />
        );
      }
    }

    // Add hunk lines
    hunk.lines.forEach((line, lineIndex) => {
      const lineKey = `${hunkIndex}-${lineIndex}`;
      const isSelectable = line.type === 'addition' || line.type === 'deletion';

      // Check if this line was moved
      const isMoved = movedLines && (
        (line.type === 'addition' && movedLines.receivedAdditions.has(line.content)) ||
        (line.type === 'deletion' && movedLines.sentDeletions.has(line.content))
      );

      const rowClass = [
        line.type === 'addition' ? 'addition' : line.type === 'deletion' ? 'deletion' : '',
        isMoved ? 'moved-line' : '',
      ].filter(Boolean).join(' ');

      rows.push(
        <DiffRow
          key={`line-${hunkIndex}-${lineIndex}`}
          oldNum={line.oldLineNumber || null}
          newNum={line.newLineNumber || null}
          codeHtml={highlightCode(line.content, filePath)}
          rowClass={rowClass}
          newLineNumPosition={newLineNumPosition}
          oldNumClass={line.type === 'deletion' ? 'deletion' : ''}
          newNumClass={line.type === 'addition' ? 'addition' : ''}
          codeClass={rowClass}
          isSelected={selectedLines.has(lineKey)}
          isSelectable={isSelectable}
          lineKey={lineKey}
          onLineClick={onLineClick}
          onBlockSelect={() => onBlockSelect(hunkIndex, lineIndex)}
          isMoved={isMoved && line.type === 'addition'}
        />
      );
    });

    return rows;
  };

  // Handle gap after last hunk
  const renderFinalGap = () => {
    const gap = gaps.find(g => g.before === diff.hunks.length);
    if (!gap) return null;

    const hunkIndex = diff.hunks.length; // Use length as pseudo-index for final gap
    const expanded = expandedRanges.find(r => r.hunkIndex === hunkIndex);
    const hiddenCount = gap.end - gap.start;

    if (hiddenCount <= 0) return null;

    const rows: JSX.Element[] = [];

    if (expanded) {
      if (expanded.showStart > gap.start) {
        const moreAbove = expanded.showStart - gap.start;
        rows.push(
          <ExpandRow
            key="expand-up-final"
            direction="up"
            count={moreAbove}
            onClick={() => handleExpand(hunkIndex, 'up', gap.start, gap.end - 1)}
          />
        );
      }

      // Ensure we stay within bounds
      const maxIndex = Math.min(expanded.showEnd, newLines.length - 1);
      for (let i = expanded.showStart; i <= maxIndex; i++) {
        const lineNum = i + 1;
        rows.push(
          <DiffRow
            key={`expanded-final-${i}`}
            oldNum={lineNum}
            newNum={lineNum}
            codeHtml={highlightCode(newLines[i] || '', filePath)}
            newLineNumPosition={newLineNumPosition}
          />
        );
      }

      if (expanded.showEnd < gap.end - 1) {
        const moreBelow = gap.end - 1 - expanded.showEnd;
        rows.push(
          <ExpandRow
            key="expand-down-final"
            direction="down"
            count={moreBelow}
            onClick={() => handleExpand(hunkIndex, 'down', gap.start, gap.end - 1)}
          />
        );
      }
    } else {
      // Final gap should expand from the top (down direction), not from the middle
      rows.push(
        <ExpandRow
          key="expand-final"
          direction="down"
          count={hiddenCount}
          onClick={() => handleExpand(hunkIndex, 'down', gap.start, gap.end - 1)}
        />
      );
    }

    return rows;
  };

  return (
    <div className="diff-table-wrapper">
      <table className="diff-table">
        <tbody>
          {diff.hunks.map((hunk, hunkIndex) => (
            <React.Fragment key={hunkIndex}>
              {renderHunk(hunk, hunkIndex)}
            </React.Fragment>
          ))}
          {renderFinalGap()}
        </tbody>
      </table>
    </div>
  );
}

// Unified view for Full File mode
function UnifiedFullFile({ fileContents, diff, syntaxHighlight, showWhitespace, filePath, newLineNumPosition, selectedLines, onLineClick, onBlockSelect, movedLines }: {
  fileContents: { oldContent: string; newContent: string };
  diff: FileDiff;
  syntaxHighlight: boolean;
  showWhitespace: boolean;
  filePath: string;
  newLineNumPosition: 'left' | 'right';
  selectedLines: Set<string>;
  onLineClick: (lineKey: string) => void;
  onBlockSelect: (hunkIndex: number, lineIndex: number) => void;
  movedLines?: MovedLinesInfo;
}) {
  // Note: Selection in Full File mode is not yet implemented - would require mapping rows back to hunks
  const highlightCode = useHighlightCode(syntaxHighlight, showWhitespace);
  const newLines = splitLines(fileContents.newContent);
  const { added, deleted } = useMemo(() => parseChangedLines(diff), [diff]);

  // Also highlight old lines for deletions
  const oldLines = splitLines(fileContents.oldContent);
  const highlightedOldLines = useMemo(() =>
    oldLines.map(line => highlightCode(line, filePath)),
    [oldLines, highlightCode, filePath]
  );

  // Build rows: show file with additions highlighted, insert deletions where they occurred
  const rows: Array<{ oldNum: number | null; newNum: number | null; content: string; type: 'addition' | 'deletion' | 'context' }> = [];

  // Track which old lines have been shown as deletions
  let oldLineIdx = 0;

  // Show deleted lines at the start if any
  if (deleted.has(0)) {
    for (const delContent of deleted.get(0)!) {
      rows.push({ oldNum: ++oldLineIdx, newNum: null, content: delContent, type: 'deletion' });
    }
  }

  newLines.forEach((line, index) => {
    const lineNum = index + 1;
    const isAdded = added.has(lineNum);

    if (!isAdded) {
      oldLineIdx++;
    }

    rows.push({
      oldNum: isAdded ? null : oldLineIdx,
      newNum: lineNum,
      content: line,
      type: isAdded ? 'addition' : 'context'
    });

    // Show deleted lines after this line
    if (deleted.has(lineNum)) {
      for (const delContent of deleted.get(lineNum)!) {
        rows.push({ oldNum: ++oldLineIdx, newNum: null, content: delContent, type: 'deletion' });
      }
    }
  });

  return (
    <div className="diff-table-wrapper">
      <table className="diff-table">
        <tbody>
          {rows.map((row, index) => {
            // Check if this line was moved
            const isMoved = movedLines && (
              (row.type === 'addition' && movedLines.receivedAdditions.has(row.content)) ||
              (row.type === 'deletion' && movedLines.sentDeletions.has(row.content))
            );
            const rowClass = [
              row.type === 'addition' ? 'addition' : row.type === 'deletion' ? 'deletion' : '',
              isMoved ? 'moved-line' : '',
            ].filter(Boolean).join(' ');

            return (
              <DiffRow
                key={index}
                oldNum={row.oldNum}
                newNum={row.newNum}
                codeHtml={row.type === 'deletion'
                  ? highlightedOldLines[row.oldNum! - 1] || escapeHtml(row.content) || ' '
                  : highlightCode(row.content, filePath) || ' '}
                rowClass={rowClass}
                newLineNumPosition={newLineNumPosition}
                oldNumClass={row.type === 'deletion' ? 'deletion' : ''}
                newNumClass={row.type === 'addition' ? 'addition' : ''}
                codeClass={rowClass}
                isMoved={isMoved && row.type === 'addition'}
              />
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Inline diff view - shows character-level changes
function InlineDiffView({ diff, fileContents, syntaxHighlight, showWhitespace, filePath, newLineNumPosition, selectedLines, onLineClick, onBlockSelect, movedLines }: {
  diff: FileDiff;
  fileContents: { oldContent: string; newContent: string } | null;
  syntaxHighlight: boolean;
  showWhitespace: boolean;
  filePath: string;
  newLineNumPosition: 'left' | 'right';
  selectedLines: Set<string>;
  onLineClick: (lineKey: string) => void;
  onBlockSelect: (hunkIndex: number, lineIndex: number) => void;
  movedLines?: MovedLinesInfo;
}) {
  const highlightCode = useHighlightCode(syntaxHighlight, showWhitespace);

  // Group additions and deletions to show inline character differences
  const processedHunks = useMemo(() => {
    return diff.hunks.map(hunk => {
      const processedLines: Array<{
        type: 'addition' | 'deletion' | 'context' | 'modified';
        oldLineNumber?: number;
        newLineNumber?: number;
        content: string;
        inlineHtml?: string;
        originalLineIndices: number[]; // Track original hunk line indices for selection
      }> = [];

      let i = 0;
      while (i < hunk.lines.length) {
        const line = hunk.lines[i];

        if (line.type === 'deletion') {
          // Look ahead for a paired addition
          const deletions: { line: DiffLine; idx: number }[] = [];
          while (i < hunk.lines.length && hunk.lines[i].type === 'deletion') {
            deletions.push({ line: hunk.lines[i], idx: i });
            i++;
          }

          const additions: { line: DiffLine; idx: number }[] = [];
          while (i < hunk.lines.length && hunk.lines[i].type === 'addition') {
            additions.push({ line: hunk.lines[i], idx: i });
            i++;
          }

          // Match deletions with additions for inline diff
          const maxLen = Math.max(deletions.length, additions.length);
          for (let j = 0; j < maxLen; j++) {
            if (j < deletions.length) {
              const del = deletions[j];
              const add = j < additions.length ? additions[j] : null;

              if (add) {
                // Show inline diff
                const inlineHtml = computeInlineDiff(del.line.content, add.line.content);
                processedLines.push({
                  type: 'modified',
                  oldLineNumber: del.line.oldLineNumber,
                  newLineNumber: add.line.newLineNumber,
                  content: add.line.content,
                  inlineHtml,
                  originalLineIndices: [del.idx, add.idx],
                });
              } else {
                processedLines.push({
                  type: 'deletion',
                  oldLineNumber: del.line.oldLineNumber,
                  content: del.line.content,
                  originalLineIndices: [del.idx],
                });
              }
            } else if (j < additions.length) {
              const add = additions[j];
              processedLines.push({
                type: 'addition',
                newLineNumber: add.line.newLineNumber,
                content: add.line.content,
                originalLineIndices: [add.idx],
              });
            }
          }
        } else if (line.type === 'addition') {
          processedLines.push({
            type: 'addition',
            newLineNumber: line.newLineNumber,
            content: line.content,
            originalLineIndices: [i],
          });
          i++;
        } else {
          processedLines.push({
            type: 'context',
            oldLineNumber: line.oldLineNumber,
            newLineNumber: line.newLineNumber,
            content: line.content,
            originalLineIndices: [i],
          });
          i++;
        }
      }

      return { ...hunk, processedLines };
    });
  }, [diff.hunks]);

  const [expandedRanges, setExpandedRanges] = useState<ExpandedRange[]>([]);
  const newLines = useMemo(() => splitLines(fileContents?.newContent || ''), [fileContents?.newContent]);

  const handleExpand = useCallback((hunkIndex: number, direction: 'up' | 'down' | 'both', rangeStart: number, rangeEnd: number) => {
    setExpandedRanges(prev => {
      const existing = prev.find(r => r.hunkIndex === hunkIndex);
      const gapSize = rangeEnd - rangeStart + 1;

      if (!existing) {
        // First expansion - if gap is small enough, show all at once
        if (gapSize <= DIFF_EXPAND_LINES) {
          return [...prev, { hunkIndex, showStart: rangeStart, showEnd: rangeEnd }];
        }

        // Large gap - expand based on direction
        if (direction === 'both') {
          const middle = Math.floor((rangeStart + rangeEnd) / 2);
          const halfExpand = DIFF_EXPAND_LINES / 2;
          return [...prev, { hunkIndex, showStart: Math.max(rangeStart, middle - halfExpand), showEnd: Math.min(rangeEnd, middle + halfExpand) }];
        } else if (direction === 'up') {
          return [...prev, { hunkIndex, showStart: Math.max(rangeStart, rangeEnd - DIFF_EXPAND_LINES + 1), showEnd: rangeEnd }];
        } else {
          return [...prev, { hunkIndex, showStart: rangeStart, showEnd: Math.min(rangeEnd, rangeStart + DIFF_EXPAND_LINES - 1) }];
        }
      } else {
        return prev.map(r => {
          if (r.hunkIndex !== hunkIndex) return r;
          if (direction === 'up') return { ...r, showStart: Math.max(rangeStart, r.showStart - DIFF_EXPAND_LINES) };
          if (direction === 'down') return { ...r, showEnd: Math.min(rangeEnd, r.showEnd + DIFF_EXPAND_LINES) };
          return r;
        });
      }
    });
  }, []);

  // Calculate gaps - using actual line numbers from hunk lines, not just metadata
  const gaps = useMemo(() => {
    const result: Array<{ before: number; start: number; end: number }> = [];
    let lastEndIndex = 0;
    diff.hunks.forEach((hunk, index) => {
      // Find the actual first line number in this hunk
      const firstLineInHunk = hunk.lines.find(l => l.newLineNumber)?.newLineNumber || hunk.newStart;
      const gapEnd = firstLineInHunk - 1;
      if (gapEnd > lastEndIndex) result.push({ before: index, start: lastEndIndex, end: gapEnd });

      // Find the actual last line number in this hunk
      let maxLineNum = hunk.newStart + hunk.newLines - 1;
      for (const line of hunk.lines) {
        if (line.newLineNumber && line.newLineNumber > maxLineNum) {
          maxLineNum = line.newLineNumber;
        }
      }
      lastEndIndex = maxLineNum;
    });
    if (lastEndIndex < newLines.length) result.push({ before: diff.hunks.length, start: lastEndIndex, end: newLines.length });
    return result;
  }, [diff.hunks, newLines.length]);

  const renderExpandSection = (hunkIndex: number) => {
    const gap = gaps.find(g => g.before === hunkIndex);
    if (!gap) return null;

    const expanded = expandedRanges.find(r => r.hunkIndex === hunkIndex);
    const hiddenCount = gap.end - gap.start;
    if (hiddenCount <= 0) return null;

    const rows: JSX.Element[] = [];
    if (expanded) {
      if (expanded.showStart > gap.start) {
        rows.push(<ExpandRow key={`expand-up-${hunkIndex}`} direction="up" count={expanded.showStart - gap.start} onClick={() => handleExpand(hunkIndex, 'up', gap.start, gap.end - 1)} />);
      }
      // Ensure we stay within bounds
      const maxIndex = Math.min(expanded.showEnd, newLines.length - 1);
      for (let i = expanded.showStart; i <= maxIndex; i++) {
        const lineNum = i + 1;
        rows.push(
          <DiffRow
            key={`expanded-${hunkIndex}-${i}`}
            oldNum={lineNum}
            newNum={lineNum}
            codeHtml={highlightCode(newLines[i] || '', filePath) || ' '}
            newLineNumPosition={newLineNumPosition}
          />
        );
      }
      if (expanded.showEnd < gap.end - 1) {
        rows.push(<ExpandRow key={`expand-down-${hunkIndex}`} direction="down" count={gap.end - 1 - expanded.showEnd} onClick={() => handleExpand(hunkIndex, 'down', gap.start, gap.end - 1)} />);
      }
    } else {
      // Arrow direction should be relative to the hunk:
      // - First gap (before hunk 0): ↑ points toward content above the hunk
      // - Other gaps: ↓ points toward content below the previous hunk
      const direction = hunkIndex === 0 ? 'up' : 'down';
      rows.push(<ExpandRow key={`expand-${hunkIndex}`} direction={direction} count={hiddenCount} onClick={() => handleExpand(hunkIndex, direction, gap.start, gap.end - 1)} />);
    }
    return rows;
  };

  return (
    <div className="diff-table-wrapper">
      <table className="diff-table">
        <tbody>
          {processedHunks.map((hunk, hunkIndex) => (
            <React.Fragment key={hunkIndex}>
              {renderExpandSection(hunkIndex)}
              {hunk.processedLines.map((line, lineIndex) => {
                const isSelectable = line.type !== 'context';
                // For selection, use the first original line index
                const primaryLineIndex = line.originalLineIndices[0];
                const lineKey = `${hunkIndex}-${primaryLineIndex}`;
                // Check if any of the original lines are selected
                const isSelected = line.originalLineIndices.some(idx => selectedLines.has(`${hunkIndex}-${idx}`));

                // Check if this line was moved
                const isMoved = movedLines && (
                  (line.type === 'addition' && movedLines.receivedAdditions.has(line.content)) ||
                  (line.type === 'deletion' && movedLines.sentDeletions.has(line.content))
                );

                const rowClass = [
                  line.type === 'addition' ? 'addition inline-diff-row' :
                  line.type === 'deletion' ? 'deletion inline-diff-row' :
                  line.type === 'modified' ? 'inline-modified inline-diff-row' : '',
                  isMoved ? 'moved-line' : '',
                ].filter(Boolean).join(' ');

                return (
                  <DiffRow
                    key={lineIndex}
                    oldNum={line.oldLineNumber || null}
                    newNum={line.newLineNumber || null}
                    codeHtml={line.inlineHtml || highlightCode(line.content, filePath) || ' '}
                    rowClass={rowClass}
                    newLineNumPosition={newLineNumPosition}
                    codeClass={line.type === 'addition' ? 'addition' : line.type === 'deletion' ? 'deletion' : ''}
                    isSelected={isSelected}
                    isSelectable={isSelectable}
                    lineKey={lineKey}
                    onLineClick={(key) => {
                      // Select all original line indices when clicking a modified line
                      line.originalLineIndices.forEach(idx => onLineClick(`${hunkIndex}-${idx}`));
                    }}
                    onBlockSelect={() => onBlockSelect(hunkIndex, primaryLineIndex)}
                    isMoved={isMoved && line.type === 'addition'}
                  />
                );
              })}
            </React.Fragment>
          ))}
          {renderExpandSection(diff.hunks.length)}
        </tbody>
      </table>
    </div>
  );
}

// Compute inline character-level diff
function computeInlineDiff(oldStr: string, newStr: string): string {
  // Simple character diff using LCS
  const lcs = longestCommonSubsequence(oldStr, newStr);
  let result = '';
  let oldIdx = 0;
  let newIdx = 0;

  for (const char of lcs) {
    // Add deleted characters
    while (oldIdx < oldStr.length && oldStr[oldIdx] !== char) {
      result += `<span class="inline-delete">${escapeHtml(oldStr[oldIdx])}</span>`;
      oldIdx++;
    }
    // Add inserted characters
    while (newIdx < newStr.length && newStr[newIdx] !== char) {
      result += `<span class="inline-insert">${escapeHtml(newStr[newIdx])}</span>`;
      newIdx++;
    }
    // Add common character
    result += escapeHtml(char);
    oldIdx++;
    newIdx++;
  }

  // Add remaining deleted characters
  while (oldIdx < oldStr.length) {
    result += `<span class="inline-delete">${escapeHtml(oldStr[oldIdx])}</span>`;
    oldIdx++;
  }
  // Add remaining inserted characters
  while (newIdx < newStr.length) {
    result += `<span class="inline-insert">${escapeHtml(newStr[newIdx])}</span>`;
    newIdx++;
  }

  return result || ' ';
}

// Longest Common Subsequence
function longestCommonSubsequence(a: string, b: string): string {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array(m + 1).fill(null).map(() => Array(n + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack to find LCS
  let i = m, j = n;
  let lcs = '';
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      lcs = a[i - 1] + lcs;
      i--;
      j--;
    } else if (dp[i - 1][j] > dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }

  return lcs;
}

// Side-by-side view for Changes mode
function SideBySideDiffView({ diff, fileContents, syntaxHighlight, showWhitespace, filePath, selectedLines, onLineClick, onBlockSelect, movedLines }: {
  diff: FileDiff;
  fileContents: { oldContent: string; newContent: string } | null;
  syntaxHighlight: boolean;
  showWhitespace: boolean;
  filePath: string;
  selectedLines: Set<string>;
  onLineClick: (lineKey: string) => void;
  onBlockSelect: (hunkIndex: number, lineIndex: number) => void;
  movedLines?: MovedLinesInfo;
}) {
  // Note: Selection in side-by-side mode would require tracking original hunk/line indices
  const highlightCode = useHighlightCode(syntaxHighlight, showWhitespace);

  // Group lines for side-by-side view
  const groupedLines = useMemo(() => {
    const groups: Array<{ left: DiffLine | null; right: DiffLine | null }> = [];

    diff.hunks.forEach(hunk => {
      let leftBuffer: DiffLine[] = [];
      let rightBuffer: DiffLine[] = [];

      hunk.lines.forEach(line => {
        if (line.type === 'deletion') {
          leftBuffer.push(line);
        } else if (line.type === 'addition') {
          rightBuffer.push(line);
        } else {
          // Context line - flush buffers first
          while (leftBuffer.length || rightBuffer.length) {
            groups.push({
              left: leftBuffer.shift() || null,
              right: rightBuffer.shift() || null,
            });
          }
          groups.push({ left: line, right: line });
        }
      });

      // Flush remaining
      while (leftBuffer.length || rightBuffer.length) {
        groups.push({
          left: leftBuffer.shift() || null,
          right: rightBuffer.shift() || null,
        });
      }
    });

    return groups;
  }, [diff.hunks]);

  return (
    <div className="diff-side-by-side-container">
      <div className="diff-side-wrapper">
        <div className="diff-side-scroll" id="diff-left-scroll">
          <table className="diff-table">
            <tbody>
              {groupedLines.map((group, index) => {
                const isDeletion = group.left?.type === 'deletion';
                const isMoved = isDeletion && movedLines && group.left && movedLines.sentDeletions.has(group.left.content);
                const rowClass = [isDeletion ? 'deletion' : '', isMoved ? 'moved-line' : ''].filter(Boolean).join(' ');
                return (
                  <tr key={index} className={`diff-row ${rowClass}`}>
                    <td className={`diff-line-num ${isDeletion ? 'deletion' : ''}`}>{group.left?.oldLineNumber || ''}</td>
                    <td
                      className={`diff-line-code ${rowClass}`}
                      dangerouslySetInnerHTML={{
                        __html: group.left ? highlightCode(group.left.content, filePath) || ' ' : ' '
                      }}
                    />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="diff-side-wrapper">
        <div className="diff-side-scroll" id="diff-right-scroll">
          <table className="diff-table">
            <tbody>
              {groupedLines.map((group, index) => {
                const isAddition = group.right?.type === 'addition';
                const isMoved = isAddition && movedLines && group.right && movedLines.receivedAdditions.has(group.right.content);
                const rowClass = [isAddition ? 'addition' : '', isMoved ? 'moved-line' : ''].filter(Boolean).join(' ');
                return (
                  <tr key={index} className={`diff-row ${rowClass}`}>
                    <td className={`diff-line-num ${isAddition ? 'addition' : ''}`}>{group.right?.newLineNumber || ''}</td>
                    <td className={`diff-line-code ${rowClass}`}>
                      <span dangerouslySetInnerHTML={{
                        __html: group.right ? highlightCode(group.right.content, filePath) || ' ' : ' '
                      }} />
                      {isMoved && <span className="moved-line-tag">Added</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// Side-by-side view for Full File mode
function SideBySideFullFile({ fileContents, diff, syntaxHighlight, showWhitespace, filePath, selectedLines, onLineClick, onBlockSelect, movedLines }: {
  fileContents: { oldContent: string; newContent: string };
  diff: FileDiff;
  syntaxHighlight: boolean;
  showWhitespace: boolean;
  filePath: string;
  selectedLines: Set<string>;
  onLineClick: (lineKey: string) => void;
  onBlockSelect: (hunkIndex: number, lineIndex: number) => void;
  movedLines?: MovedLinesInfo;
}) {
  // Note: Selection in Full File mode is not yet implemented
  const highlightCode = useHighlightCode(syntaxHighlight, showWhitespace);
  const oldLines = splitLines(fileContents.oldContent);
  const newLines = splitLines(fileContents.newContent);
  const { added, deleted } = useMemo(() => parseChangedLines(diff), [diff]);

  // Build deletion set from diff
  const deletedLineNums = new Set<number>();
  diff.hunks.forEach(hunk => {
    hunk.lines.forEach(line => {
      if (line.type === 'deletion' && line.oldLineNumber) {
        deletedLineNums.add(line.oldLineNumber);
      }
    });
  });

  // Align old and new lines
  const maxLines = Math.max(oldLines.length, newLines.length);

  return (
    <div className="diff-side-by-side-container">
      <div className="diff-side-wrapper">
        <div className="diff-side-scroll" id="diff-left-scroll">
          <table className="diff-table">
            <tbody>
              {oldLines.map((line, index) => {
                const lineNum = index + 1;
                const isDeleted = deletedLineNums.has(lineNum);
                const isMoved = isDeleted && movedLines && movedLines.sentDeletions.has(line);
                const rowClass = [isDeleted ? 'deletion' : '', isMoved ? 'moved-line' : ''].filter(Boolean).join(' ');
                return (
                  <tr key={index} className={`diff-row ${rowClass}`}>
                    <td className={`diff-line-num ${isDeleted ? 'deletion' : ''}`}>{lineNum}</td>
                    <td
                      className={`diff-line-code ${rowClass}`}
                      dangerouslySetInnerHTML={{ __html: highlightCode(line, filePath) || ' ' }}
                    />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="diff-side-wrapper">
        <div className="diff-side-scroll" id="diff-right-scroll">
          <table className="diff-table">
            <tbody>
              {newLines.map((line, index) => {
                const lineNum = index + 1;
                const isAdded = added.has(lineNum);
                const isMoved = isAdded && movedLines && movedLines.receivedAdditions.has(line);
                const rowClass = [isAdded ? 'addition' : '', isMoved ? 'moved-line' : ''].filter(Boolean).join(' ');
                return (
                  <tr key={index} className={`diff-row ${rowClass}`}>
                    <td className={`diff-line-num ${isAdded ? 'addition' : ''}`}>{lineNum}</td>
                    <td className={`diff-line-code ${rowClass}`}>
                      <span dangerouslySetInnerHTML={{ __html: highlightCode(line, filePath) || ' ' }} />
                      {isMoved && <span className="moved-line-tag">Added</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// Helper functions
function splitLines(content: string): string[] {
  if (!content) return [];
  return content.split(/\r?\n/);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
