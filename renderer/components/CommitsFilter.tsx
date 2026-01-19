import React, { useCallback, useMemo } from 'react';
import { useApp } from '../context';

export function CommitsFilter() {
  const { state, dispatch, showToast } = useApp();

  // Count filtered commits
  const filterCount = useMemo(() => {
    if (!state.filterText) return null;

    const searchText = state.filterCaseSensitive
      ? state.filterText
      : state.filterText.toLowerCase();

    let pattern: RegExp | null = null;
    if (state.filterUseRegex) {
      try {
        pattern = new RegExp(state.filterText, state.filterCaseSensitive ? '' : 'i');
      } catch {
        // Invalid regex
      }
    }

    const count = state.commits.filter(commit => {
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

      // Search in file paths if enabled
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
    }).length;

    return `${count}/${state.commits.length}`;
  }, [state.commits, state.filterText, state.filterCaseSensitive, state.filterUseRegex, state.filterSearchFiles, state.commitFilePaths]);

  const handleFilterChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    dispatch({ type: 'SET_FILTER_TEXT', payload: e.target.value });
  }, [dispatch]);

  const handleToggleCaseSensitive = useCallback(() => {
    dispatch({ type: 'TOGGLE_FILTER_CASE_SENSITIVE' });
  }, [dispatch]);

  const handleToggleRegex = useCallback(() => {
    dispatch({ type: 'TOGGLE_FILTER_REGEX' });
  }, [dispatch]);

  const handleToggleSearchFiles = useCallback(() => {
    dispatch({ type: 'TOGGLE_FILTER_SEARCH_FILES' });
  }, [dispatch]);

  const handleToggleSearchDiffs = useCallback(() => {
    showToast('Search in diffs is not yet implemented', 'info');
  }, [showToast]);

  return (
    <div className="commits-filter" id="commits-filter">
      <input
        type="text"
        id="commit-filter"
        className="filter-input"
        placeholder="Filter commits..."
        value={state.filterText}
        onChange={handleFilterChange}
      />
      <div className="filter-options">
        <button
          id="filter-case"
          className={`filter-option-btn ${state.filterCaseSensitive ? 'active' : ''}`}
          title="Case Sensitive"
          onClick={handleToggleCaseSensitive}
        >
          Aa
        </button>
        <button
          id="filter-regex"
          className={`filter-option-btn ${state.filterUseRegex ? 'active' : ''}`}
          title="Use Regex"
          onClick={handleToggleRegex}
        >
          .*
        </button>
        <button
          id="filter-files"
          className={`filter-option-btn ${state.filterSearchFiles ? 'active' : ''}`}
          title="Search in file paths"
          onClick={handleToggleSearchFiles}
        >
          F
        </button>
        <button
          id="filter-diffs"
          className="filter-option-btn disabled"
          title="Search in diffs (not yet implemented)"
          onClick={handleToggleSearchDiffs}
        >
          D
        </button>
      </div>
      {state.filePathsLoading && (
        <span className="filter-loading">...</span>
      )}
      {filterCount && !state.filePathsLoading && (
        <span id="filter-count" className="filter-count">{filterCount}</span>
      )}
    </div>
  );
}
