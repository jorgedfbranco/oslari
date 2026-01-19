import React, { useCallback, useState, useRef, useEffect } from 'react';
import { useApp } from '../context';
import { FilesList } from './FilesList';
import { DiffViewer } from './DiffViewer';

export function RightPanel() {
  const { state } = useApp();
  const [headerHeight, setHeaderHeight] = useState<number | null>(null);
  const [filesHeight, setFilesHeight] = useState<number | null>(null);
  const isDraggingHeader = useRef(false);
  const isDraggingFiles = useRef(false);
  const headerRef = useRef<HTMLDivElement>(null);
  const filesRef = useRef<HTMLDivElement>(null);
  // Store initial values when drag starts to avoid feedback loop
  const dragStartY = useRef(0);
  const dragStartHeight = useRef(0);

  const handleHeaderSplitterMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingHeader.current = true;
    dragStartY.current = e.clientY;
    dragStartHeight.current = headerRef.current?.getBoundingClientRect().height || 60;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  }, []);

  const handleFilesSplitterMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingFiles.current = true;
    dragStartY.current = e.clientY;
    dragStartHeight.current = filesRef.current?.getBoundingClientRect().height || 100;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingHeader.current) {
        const delta = e.clientY - dragStartY.current;
        const newHeight = dragStartHeight.current + delta;
        setHeaderHeight(Math.max(40, Math.min(newHeight, 300)));
      }
      if (isDraggingFiles.current) {
        const delta = e.clientY - dragStartY.current;
        const newHeight = dragStartHeight.current + delta;
        setFilesHeight(Math.max(50, Math.min(newHeight, 400)));
      }
    };

    const handleMouseUp = () => {
      isDraggingHeader.current = false;
      isDraggingFiles.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const getDisplayHash = useCallback((hash: string) => {
    if (state.settings.showFullCommitHashes) {
      return hash;
    }
    return hash.substring(0, 7);
  }, [state.settings.showFullCommitHashes]);

  if (!state.currentCommit) {
    return null;
  }

  const commit = state.currentCommit;

  return (
    <>
      {/* Commit Header */}
      <div
        ref={headerRef}
        className="panel-header"
        id="commit-header"
        style={headerHeight !== null ? { height: headerHeight, overflow: 'auto' } : undefined}
      >
        <h3 id="commit-title" className="commit-title-large">{commit.message}</h3>
        <div className="commit-hash-row">
          <span className="commit-hash">{getDisplayHash(commit.hash)}</span>
          <span className="commit-author">{commit.author}</span>
          <span className="commit-date">{new Date(commit.date).toLocaleString()}</span>
        </div>
        {commit.body && <pre id="commit-body" className="commit-body">{commit.body}</pre>}
      </div>

      {/* Header Splitter */}
      <div
        className="h-splitter header-splitter"
        id="header-splitter"
        onMouseDown={handleHeaderSplitterMouseDown}
      />

      {/* Files Section */}
      <div
        ref={filesRef}
        className="files-section"
        id="files-section"
        style={filesHeight !== null ? { height: filesHeight, maxHeight: 'none' } : undefined}
      >
        <FilesList />
      </div>

      {/* Files/Diff Splitter */}
      <div
        className="h-splitter"
        id="h-splitter"
        onMouseDown={handleFilesSplitterMouseDown}
      />

      {/* Diff Section */}
      <div className="diff-section" id="diff-section">
        <DiffViewer />
      </div>
    </>
  );
}
