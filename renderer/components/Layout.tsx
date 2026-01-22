import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useApp } from '../context';
import { LeftPanel } from './LeftPanel';
import { RightPanel } from './RightPanel';
import { GitConsole } from './GitConsole';
import { EditModeBanner } from './EditModeBanner';

export function Layout() {
  const { state, dispatch } = useApp();
  const [leftPanelWidth, setLeftPanelWidth] = useState(420);
  const [consolePanelHeight, setConsolePanelHeight] = useState(200);
  const containerRef = useRef<HTMLDivElement>(null);
  const isDraggingSplitter = useRef(false);
  const isDraggingConsoleSplitter = useRef(false);
  // Store initial values when drag starts to avoid feedback loop
  const dragStartX = useRef(0);
  const dragStartY = useRef(0);
  const dragStartWidth = useRef(0);
  const dragStartHeight = useRef(0);

  // Vertical splitter drag handling
  const handleSplitterMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingSplitter.current = true;
    dragStartX.current = e.clientX;
    dragStartWidth.current = leftPanelWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [leftPanelWidth]);

  // Console splitter drag handling
  const handleConsoleSplitterMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingConsoleSplitter.current = true;
    dragStartY.current = e.clientY;
    dragStartHeight.current = consolePanelHeight;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  }, [consolePanelHeight]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingSplitter.current) {
        const delta = e.clientX - dragStartX.current;
        const newWidth = dragStartWidth.current + delta;
        // Get max width from window width
        const maxWidth = window.innerWidth - 300;
        setLeftPanelWidth(Math.max(200, Math.min(newWidth, maxWidth)));
      }
      if (isDraggingConsoleSplitter.current) {
        const delta = dragStartY.current - e.clientY; // Inverted: moving up increases height
        const newHeight = dragStartHeight.current + delta;
        setConsolePanelHeight(Math.max(100, Math.min(newHeight, 400)));
      }
    };

    const handleMouseUp = () => {
      isDraggingSplitter.current = false;
      isDraggingConsoleSplitter.current = false;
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

  const handleCollapseLeftPanel = useCallback(() => {
    dispatch({ type: 'SET_LEFT_PANEL_VISIBLE', payload: false });
    window.gitAPI.setPanelVisibility('left', false);
  }, [dispatch]);

  const handleExpandLeftPanel = useCallback(() => {
    dispatch({ type: 'SET_LEFT_PANEL_VISIBLE', payload: true });
    window.gitAPI.setPanelVisibility('left', true);
  }, [dispatch]);

  return (
    <>
      {/* Edit Mode Banner */}
      <EditModeBanner />

      {/* Left Panel */}
      {state.leftPanelVisible && (
        <>
          <LeftPanel
            width={leftPanelWidth}
            onCollapse={handleCollapseLeftPanel}
          />
          {/* Vertical Splitter */}
          <div
            className="splitter"
            id="splitter"
            onMouseDown={handleSplitterMouseDown}
          />
        </>
      )}

      {/* Expand button when left panel is collapsed */}
      {!state.leftPanelVisible && (
        <button
          className="panel-expand-btn"
          id="expand-left-panel"
          title="Show commits panel"
          onClick={handleExpandLeftPanel}
        >
          &#x276F;
        </button>
      )}

      {/* Right Panel */}
      <div ref={containerRef} className="right-panel">
        <RightPanel />

        {/* Console Splitter and Panel */}
        {state.consolePanelVisible && (
          <>
            <div
              className="console-splitter"
              id="console-splitter"
              onMouseDown={handleConsoleSplitterMouseDown}
            />
            <GitConsole height={consolePanelHeight} />
          </>
        )}
      </div>
    </>
  );
}
