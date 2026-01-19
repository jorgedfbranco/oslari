import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';

export function BranchSelector() {
  const { state, dispatch, showToast } = useApp();
  const gitAPI = useGitAPI();
  const [searchText, setSearchText] = useState(state.currentBranch || '');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync searchText when currentBranch changes externally (e.g., after checkout)
  useEffect(() => {
    if (!isDropdownOpen && state.currentBranch) {
      setSearchText(state.currentBranch);
    }
  }, [state.currentBranch, isDropdownOpen]);

  // Filter branches based on search
  const filteredBranches = state.branches.filter(branch =>
    branch.toLowerCase().includes(searchText.toLowerCase())
  );

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleInputFocus = useCallback(() => {
    setIsDropdownOpen(true);
  }, []);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchText(e.target.value);
    setIsDropdownOpen(true);
  }, []);

  const handleBranchSelect = useCallback(async (branch: string) => {
    try {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: true, message: `Checking out ${branch}...` } });
      await gitAPI.checkoutBranch(branch);
      dispatch({ type: 'SET_CURRENT_BRANCH', payload: branch });
      setSearchText(branch);
      setIsDropdownOpen(false);
      showToast(`Switched to branch ${branch}`, 'success');
    } catch (error) {
      showToast(`Failed to checkout branch: ${error}`, 'error');
    } finally {
      dispatch({ type: 'SET_LOADING', payload: { isLoading: false } });
    }
  }, [gitAPI, dispatch, showToast]);

  if (state.branches.length === 0) {
    return null;
  }

  return (
    <div className="branch-section" id="branch-section">
      <div className="branch-header">
        <label>Branch:</label>
      </div>
      <div className="branch-search-container" ref={dropdownRef}>
        <input
          ref={inputRef}
          type="text"
          id="branch-search"
          className="branch-search"
          placeholder="Search or select branch..."
          value={searchText}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
        />
        <div
          id="branch-dropdown"
          className={`branch-dropdown ${isDropdownOpen && filteredBranches.length > 0 ? 'open' : ''}`}
        >
          {filteredBranches.map(branch => (
            <div
              key={branch}
              className={`branch-option ${branch === state.currentBranch ? 'selected' : ''}`}
              onClick={() => handleBranchSelect(branch)}
            >
              {branch}
            </div>
          ))}
          {isDropdownOpen && filteredBranches.length === 0 && (
            <div className="branch-no-results">No matching branches</div>
          )}
        </div>
      </div>
    </div>
  );
}
