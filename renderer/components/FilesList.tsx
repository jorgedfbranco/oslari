import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';
import { ContextMenu, useContextMenu } from './ContextMenu';
import type { FileChange } from '../../src/types';
import type { ContextMenuItem } from './ContextMenu';

type ViewMode = 'flat' | 'tree';

interface TreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  file?: FileChange;
  children: TreeNode[];
}

export function FilesList() {
  const { state, dispatch, showToast } = useApp();
  const gitAPI = useGitAPI();
  const [draggingFile, setDraggingFile] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('flat');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [fileIcons, setFileIcons] = useState<Map<string, string>>(new Map());
  const [binaryExtensions, setBinaryExtensions] = useState<Set<string>>(new Set());
  const { menuState, openMenu, closeMenu } = useContextMenu();

  // Fetch binary extensions on mount and when they change
  useEffect(() => {
    const fetchBinaryExtensions = async () => {
      try {
        const extensions = await window.gitAPI.getBinaryExtensions();
        setBinaryExtensions(new Set(extensions));
      } catch (error) {
        console.error('Failed to fetch binary extensions:', error);
      }
    };
    fetchBinaryExtensions();
  }, [state.binaryExtensionsVersion]);

  // Get extension from file path
  const getExtension = useCallback((filePath: string): string => {
    const lastDot = filePath.lastIndexOf('.');
    const lastSlash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
    if (lastDot > lastSlash && lastDot !== -1) {
      return filePath.substring(lastDot).toLowerCase();
    }
    return '';
  }, []);

  // Fetch file icons for all unique extensions
  useEffect(() => {
    if (state.files.length === 0) return;

    const extensions = new Set<string>();
    for (const file of state.files) {
      const ext = getExtension(file.path);
      if (ext) {
        extensions.add(ext);
      }
    }

    const fetchIcons = async () => {
      const icons = new Map<string, string>();
      for (const ext of extensions) {
        try {
          const icon = await window.gitAPI.getFileIcon(ext);
          if (icon) {
            icons.set(ext, icon);
          }
        } catch (error) {
          console.error('Failed to fetch icon for', ext, error);
        }
      }
      setFileIcons(icons);
    };

    fetchIcons();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.files]);

  // Sort files alphabetically by path
  const sortedFiles = useMemo(() => {
    return [...state.files].sort((a, b) => a.path.localeCompare(b.path));
  }, [state.files]);

  // Build tree structure from flat file list
  const fileTree = useMemo(() => {
    const root: TreeNode = { name: '', path: '', isFolder: true, children: [] };

    for (const file of sortedFiles) {
      const parts = file.path.split('/');
      let current = root;

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isFile = i === parts.length - 1;
        const currentPath = parts.slice(0, i + 1).join('/');

        let child = current.children.find(c => c.name === part);
        if (!child) {
          child = {
            name: part,
            path: currentPath,
            isFolder: !isFile,
            file: isFile ? file : undefined,
            children: [],
          };
          current.children.push(child);
        }
        current = child;
      }
    }

    // Compress single-child folder chains (e.g., a/b/c -> "a/b/c" as one folder)
    const compressFolders = (node: TreeNode): void => {
      // First, recursively compress children
      node.children.forEach(compressFolders);

      // Then, compress this node's children
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        // If child is a folder with exactly one child that is also a folder
        while (
          child.isFolder &&
          child.children.length === 1 &&
          child.children[0].isFolder
        ) {
          const grandchild = child.children[0];
          // Merge: combine names and take grandchild's children
          child.name = child.name + '/' + grandchild.name;
          child.path = grandchild.path;
          child.children = grandchild.children;
        }
      }
    };
    compressFolders(root);

    // Sort children: folders first, then files, both alphabetically
    const sortChildren = (node: TreeNode) => {
      node.children.sort((a, b) => {
        if (a.isFolder && !b.isFolder) return -1;
        if (!a.isFolder && b.isFolder) return 1;
        return a.name.localeCompare(b.name);
      });
      node.children.forEach(sortChildren);
    };
    sortChildren(root);

    return root;
  }, [sortedFiles]);

  // Auto-expand all folders when files change
  useEffect(() => {
    const allFolders = new Set<string>();
    const collectFolders = (node: TreeNode) => {
      if (node.isFolder && node.path) {
        allFolders.add(node.path);
      }
      node.children.forEach(collectFolders);
    };
    collectFolders(fileTree);
    setExpandedFolders(allFolders);
  }, [fileTree]);

  const toggleFolder = useCallback((path: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  // Calculate total stats
  const totalStats = useMemo(() => {
    return state.files.reduce((acc, file) => ({
      additions: acc.additions + (file.additions || 0),
      deletions: acc.deletions + (file.deletions || 0),
    }), { additions: 0, deletions: 0 });
  }, [state.files]);

  const handleFileClick = useCallback(async (file: FileChange) => {
    if (!state.currentCommit) return;

    dispatch({ type: 'SET_CURRENT_FILE', payload: file.path });

    try {
      // Fetch both diff and file contents in parallel
      const [diff, contents] = await Promise.all([
        gitAPI.getFileDiff(state.currentCommit.hash, file.path),
        gitAPI.getFileContents(state.currentCommit.hash, file.path, file.status),
      ]);

      dispatch({ type: 'SET_CURRENT_DIFF', payload: diff });
      dispatch({
        type: 'SET_FILE_CONTENTS',
        payload: {
          oldContent: contents.before || '',
          newContent: contents.after || '',
          rawDiff: '', // Will use the parsed diff hunks
        }
      });
    } catch (error) {
      showToast(`Failed to load diff: ${error}`, 'error');
    }
  }, [state.currentCommit, gitAPI, dispatch, showToast]);

  const handleContextMenu = useCallback((file: FileChange, e: React.MouseEvent) => {
    e.preventDefault();
    openMenu(e, file);
  }, [openMenu]);

  const handleMarkAsBinary = useCallback(async () => {
    const file = menuState.data as FileChange;
    if (!file) return;

    // Extract extension from file path
    const lastDot = file.path.lastIndexOf('.');
    if (lastDot === -1) {
      showToast('File has no extension', 'error');
      return;
    }

    const extension = file.path.substring(lastDot).toLowerCase();
    const added = await gitAPI.addBinaryExtension(extension);

    if (added) {
      showToast(`Marked ${extension} as binary`, 'success');
      // Dispatch to trigger a refresh of binary extensions check
      dispatch({ type: 'BINARY_EXTENSIONS_CHANGED' });
    } else {
      showToast(`${extension} is already marked as binary`, 'info');
    }
  }, [menuState.data, gitAPI, showToast, dispatch]);

  const handleRemoveBinaryExtension = useCallback(async () => {
    const file = menuState.data as FileChange;
    if (!file) return;

    // Extract extension from file path
    const lastDot = file.path.lastIndexOf('.');
    if (lastDot === -1) {
      showToast('File has no extension', 'error');
      return;
    }

    const extension = file.path.substring(lastDot).toLowerCase();
    const removed = await gitAPI.removeBinaryExtension(extension);

    if (removed) {
      showToast(`Removed ${extension} from binary extensions`, 'success');
      // Dispatch to trigger a refresh of binary extensions check
      dispatch({ type: 'BINARY_EXTENSIONS_CHANGED' });
    } else {
      showToast(`${extension} is not marked as binary`, 'info');
    }
  }, [menuState.data, gitAPI, showToast, dispatch]);

  const handleOpenFile = useCallback(async () => {
    const file = menuState.data as FileChange;
    if (!file) return;
    try {
      await gitAPI.openFile(file.path);
    } catch (error) {
      console.error('Failed to open file:', error);
      showToast('Failed to open file', 'error');
    }
  }, [menuState.data, gitAPI, showToast]);

  const handleOpenFolder = useCallback(async () => {
    const file = menuState.data as FileChange;
    if (!file) return;
    try {
      await gitAPI.openFolderInExplorer(file.path);
    } catch (error) {
      console.error('Failed to open folder:', error);
      showToast('Failed to open folder', 'error');
    }
  }, [menuState.data, gitAPI, showToast]);

  // Context menu items
  const contextMenuItems: ContextMenuItem[] = useMemo(() => {
    const file = menuState.data as FileChange | null;
    const hasExtension = file ? file.path.includes('.') : false;
    const extension = file && hasExtension ? file.path.substring(file.path.lastIndexOf('.')).toLowerCase() : '';
    const isMarkedAsBinary = hasExtension && binaryExtensions.has(extension);

    return [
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
      { id: 'sep1', label: '', onClick: () => {}, separator: true },
      {
        id: 'copy-path',
        label: 'Copy File Path',
        onClick: () => {
          const f = menuState.data as FileChange;
          navigator.clipboard.writeText(f.path);
          showToast('Path copied to clipboard', 'info');
        },
      },
      { id: 'sep2', label: '', onClick: () => {}, separator: true },
      {
        id: 'mark-binary',
        label: isMarkedAsBinary
          ? `No longer mark ${extension} as binary extension`
          : hasExtension
            ? `Mark ${extension} as a binary extension`
            : 'Mark extension as a binary',
        onClick: isMarkedAsBinary ? handleRemoveBinaryExtension : handleMarkAsBinary,
        disabled: !hasExtension,
      },
    ];
  }, [menuState.data, showToast, handleMarkAsBinary, handleRemoveBinaryExtension, handleOpenFile, handleOpenFolder, binaryExtensions]);

  const handleDragStart = useCallback((file: FileChange, e: React.DragEvent) => {
    if (!state.currentCommit) return;

    setDraggingFile(file.path);

    // Set drag data
    e.dataTransfer.setData('application/json', JSON.stringify({
      type: 'file-move',
      sourceCommit: state.currentCommit.hash,
      file: file.path,
      branch: state.currentBranch || '',
    }));
    e.dataTransfer.effectAllowed = 'move';

    // Set custom drag image
    const dragGhost = document.createElement('div');
    dragGhost.className = 'file-drag-ghost';
    dragGhost.textContent = file.path;
    document.body.appendChild(dragGhost);
    e.dataTransfer.setDragImage(dragGhost, 0, 0);

    // Remove the ghost element after a short delay
    setTimeout(() => {
      document.body.removeChild(dragGhost);
    }, 0);
  }, [state.currentCommit, state.currentBranch]);

  const handleDragEnd = useCallback(() => {
    setDraggingFile(null);
  }, []);

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'added': return <span className="file-status-label added">Added</span>;
      case 'modified': return <span className="file-status-label modified">Modified</span>;
      case 'deleted': return <span className="file-status-label deleted">Deleted</span>;
      case 'renamed': return <span className="file-status-label renamed">Renamed</span>;
      case 'copied': return <span className="file-status-label">Copied</span>;
      default: return <span className="file-status-label">{status}</span>;
    }
  };

  // Render tree node recursively
  const renderTreeNode = (node: TreeNode, depth: number = 0): React.ReactNode => {
    if (node.isFolder) {
      const isExpanded = expandedFolders.has(node.path);
      return (
        <div key={node.path || 'root'} className="tree-folder">
          {node.path && (
            <div
              className="tree-folder-header"
              style={{ paddingLeft: `${depth * 16}px` }}
              onClick={() => toggleFolder(node.path)}
            >
              <span className={`tree-folder-icon ${isExpanded ? 'expanded' : ''}`}>
                {isExpanded ? '▼' : '▶'}
              </span>
              <span className="tree-folder-name">{node.name}/</span>
            </div>
          )}
          {(isExpanded || !node.path) && (
            <div className="tree-folder-children">
              {node.children.map(child => renderTreeNode(child, node.path ? depth + 1 : depth))}
            </div>
          )}
        </div>
      );
    }

    // It's a file
    const file = node.file!;
    const isSelected = state.currentFile === file.path;
    const isDragging = draggingFile === file.path;
    const ext = getExtension(file.path);
    const icon = ext ? fileIcons.get(ext) : null;

    return (
      <div
        key={file.path}
        className={`file-item tree-file ${isSelected ? 'selected' : ''} ${isDragging ? 'dragging' : ''}`}
        style={{ paddingLeft: `${depth * 16}px` }}
        onClick={() => handleFileClick(file)}
        onContextMenu={(e) => handleContextMenu(file, e)}
        title={file.path}
        draggable
        onDragStart={(e) => handleDragStart(file, e)}
        onDragEnd={handleDragEnd}
      >
        {getStatusLabel(file.status)}
        {icon && <img src={icon} alt="" className="file-type-icon" />}
        <span className="file-path">{node.name}</span>
        <span className="file-stats">
          {file.additions !== undefined && file.additions > 0 && (
            <span className="file-additions">+{file.additions}</span>
          )}
          {' '}
          {file.deletions !== undefined && file.deletions > 0 && (
            <span className="file-deletions">-{file.deletions}</span>
          )}
        </span>
      </div>
    );
  };

  if (state.files.length === 0) {
    return (
      <>
        <div className="files-header">
          <h4>Changed Files</h4>
        </div>
        <div id="files-list" className="files-list">
          <div className="empty-files">No files changed</div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="files-header">
        <h4>Changed Files</h4>
        <div className="files-header-actions">
          <button
            className={`view-toggle-btn ${viewMode === 'flat' ? 'active' : ''}`}
            onClick={() => setViewMode('flat')}
            title="Flat view"
          >
            ☰
          </button>
          <button
            className={`view-toggle-btn ${viewMode === 'tree' ? 'active' : ''}`}
            onClick={() => setViewMode('tree')}
            title="Tree view"
          >
            ⊞
          </button>
          <span id="files-total-stats" className="file-stats">
            <span className="file-additions">+{totalStats.additions}</span>
            {' '}
            <span className="file-deletions">-{totalStats.deletions}</span>
          </span>
        </div>
      </div>
      <div id="files-list" className="files-list">
        {viewMode === 'flat' ? (
          sortedFiles.map((file) => {
            const isSelected = state.currentFile === file.path;
            const isDragging = draggingFile === file.path;

            const ext = getExtension(file.path);
            const icon = ext ? fileIcons.get(ext) : null;

            return (
              <div
                key={file.path}
                className={`file-item ${isSelected ? 'selected' : ''} ${isDragging ? 'dragging' : ''}`}
                onClick={() => handleFileClick(file)}
                onContextMenu={(e) => handleContextMenu(file, e)}
                title={file.path}
                draggable
                onDragStart={(e) => handleDragStart(file, e)}
                onDragEnd={handleDragEnd}
              >
                {getStatusLabel(file.status)}
                {icon && <img src={icon} alt="" className="file-type-icon" />}
                <span className="file-path">{file.path}</span>
                <span className="file-stats">
                  {file.additions !== undefined && file.additions > 0 && (
                    <span className="file-additions">+{file.additions}</span>
                  )}
                  {' '}
                  {file.deletions !== undefined && file.deletions > 0 && (
                    <span className="file-deletions">-{file.deletions}</span>
                  )}
                </span>
              </div>
            );
          })
        ) : (
          renderTreeNode(fileTree)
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
