/**
 * Integration tests for Undo/Redo operations
 */

import {
  createFixtureA,
  cleanupTempDir,
  assertRepoState,
  getCommitMessages,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';

describe('Undo/Redo Operations', () => {
  let repoPath: string;
  let gitService: GitService;
  let hashes: string[];

  beforeEach(async () => {
    const fixture = await createFixtureA();
    repoPath = fixture.repoPath;
    gitService = fixture.gitService;
    hashes = fixture.hashes; // [commit5, commit4, commit3, commit2, commit1] (newest first)
  });

  afterEach(() => {
    cleanupTempDir(repoPath);
  });

  describe('Undo Operations', () => {
    test('UR-001: Undo single operation restores previous state', async () => {
      // Get original state
      const originalMessages = await getCommitMessages(gitService);

      // Perform operation (edit commit message)
      await gitService.editCommitMessage(hashes[0], 'New message');

      // Verify operation worked
      const afterEdit = await getCommitMessages(gitService);
      expect(afterEdit[0]).toBe('New message');

      // Get history and undo (skip first entry which is current state)
      const history = gitService.getHeadHistory(5);
      expect(history.length).toBeGreaterThan(1);
      await gitService.restoreHead(history[1].hash);

      // Verify restored to original state
      const afterUndo = await getCommitMessages(gitService);
      expect(afterUndo).toEqual(originalMessages);
    });

    test('UR-003: Multiple undo operations work in sequence', async () => {
      // Get original state and hash
      const originalMessages = await getCommitMessages(gitService);
      const initialHistory = gitService.getHeadHistory(10);
      const originalHash = initialHistory[0].hash; // "Opened repository" hash

      // Perform first operation
      await gitService.editCommitMessage(hashes[0], 'First edit');
      const afterFirst = await getCommitMessages(gitService);
      expect(afterFirst[0]).toBe('First edit');

      // Perform second operation
      await gitService.editCommitMessage(hashes[1], 'Second edit');
      const afterSecond = await getCommitMessages(gitService);
      expect(afterSecond[0]).toBe('First edit');
      expect(afterSecond[1]).toBe('Second edit');

      // Undo second operation (go back to "First edit" state)
      let history = gitService.getHeadHistory(10);
      await gitService.restoreHead(history[1].hash);
      const afterFirstUndo = await getCommitMessages(gitService);
      expect(afterFirstUndo[0]).toBe('First edit');
      expect(afterFirstUndo[1]).toBe('commit 4: add line4');

      // Undo to original state by using the original hash
      await gitService.restoreHead(originalHash);
      const afterSecondUndo = await getCommitMessages(gitService);
      expect(afterSecondUndo).toEqual(originalMessages);
    });

    test('UR-006: Undo with empty history returns empty', async () => {
      // Clear history
      gitService.clearHeadHistory();

      const history = gitService.getHeadHistory(5);
      expect(history.length).toBe(0);
    });

    test('UR-008: Undo preserves file contents correctly', async () => {
      // Perform an operation that changes file content via squash
      await gitService.squashCommits([hashes[0], hashes[1]], 'Squashed commit');

      // Verify squash worked (should have 4 commits now)
      let messages = await getCommitMessages(gitService);
      expect(messages.length).toBe(4);
      expect(messages[0]).toBe('Squashed commit');

      // Undo
      const history = gitService.getHeadHistory(5);
      await gitService.restoreHead(history[1].hash);

      // Verify full state restored
      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        commitMessages: [
          'commit 5: add line5',
          'commit 4: add line4',
          'commit 3: add line3',
          'commit 2: add line2',
          'commit 1: create file',
        ],
        files: {
          'file.txt': 'line1\nline2\nline3\nline4\nline5\n',
        },
      });
    });
  });

  describe('Redo Operations', () => {
    test('UR-002: Redo after undo restores the undone state', async () => {
      // Perform operation
      await gitService.editCommitMessage(hashes[0], 'New message');
      const afterEdit = await getCommitMessages(gitService);
      expect(afterEdit[0]).toBe('New message');

      // Undo (this should push to redo stack)
      const history = gitService.getHeadHistory(5);
      await gitService.restoreHead(history[1].hash);

      // Verify undone
      const afterUndo = await getCommitMessages(gitService);
      expect(afterUndo[0]).toBe('commit 5: add line5');

      // Get redo stack and verify entry exists
      const redoStack = gitService.getRedoStack();
      expect(redoStack.length).toBe(1);

      // Redo
      await gitService.redo();

      // Verify restored to edited state
      const afterRedo = await getCommitMessages(gitService);
      expect(afterRedo[0]).toBe('New message');
    });

    test('UR-004: Multiple redo operations work in sequence', async () => {
      // Get original state and hash
      const originalMessages = await getCommitMessages(gitService);
      const initialHistory = gitService.getHeadHistory(10);
      const originalHash = initialHistory[0].hash;

      // Perform first operation
      await gitService.editCommitMessage(hashes[0], 'First edit');
      const afterFirstEdit = await getCommitMessages(gitService);
      const firstEditHistory = gitService.getHeadHistory(10);
      const firstEditHash = firstEditHistory[0].hash;

      // Perform second operation
      await gitService.editCommitMessage(hashes[1], 'Second edit');
      const afterBothEdits = await getCommitMessages(gitService);

      // Undo to first edit state
      await gitService.restoreHead(firstEditHash);

      // Undo to original state
      await gitService.restoreHead(originalHash);

      // Verify we're back to original
      const afterUndos = await getCommitMessages(gitService);
      expect(afterUndos).toEqual(originalMessages);

      // Redo stack should have 2 entries
      let redoStack = gitService.getRedoStack();
      expect(redoStack.length).toBe(2);

      // Redo first operation (goes to first edit state)
      await gitService.redo();
      const afterFirstRedo = await getCommitMessages(gitService);
      expect(afterFirstRedo[0]).toBe('First edit');

      // Redo second operation (goes to both edits state)
      await gitService.redo();
      const afterSecondRedo = await getCommitMessages(gitService);
      expect(afterSecondRedo).toEqual(afterBothEdits);

      // Redo stack should be empty now
      redoStack = gitService.getRedoStack();
      expect(redoStack.length).toBe(0);
    });

    test('UR-005: New operation clears redo stack', async () => {
      // Perform operation
      await gitService.editCommitMessage(hashes[0], 'First edit');

      // Undo
      const history = gitService.getHeadHistory(5);
      await gitService.restoreHead(history[1].hash);

      // Verify redo stack has entry
      let redoStack = gitService.getRedoStack();
      expect(redoStack.length).toBe(1);

      // Perform new operation (this should clear redo stack)
      await gitService.editCommitMessage(hashes[0], 'New operation');

      // Verify redo stack is cleared
      redoStack = gitService.getRedoStack();
      expect(redoStack.length).toBe(0);
    });

    test('UR-007: Redo with empty redo stack does nothing', async () => {
      // Ensure redo stack is empty
      gitService.clearRedoStack();
      const redoStack = gitService.getRedoStack();
      expect(redoStack.length).toBe(0);

      // Get current state
      const beforeRedo = await getCommitMessages(gitService);

      // Attempt redo (should do nothing)
      await gitService.redo();

      // State should be unchanged
      const afterRedo = await getCommitMessages(gitService);
      expect(afterRedo).toEqual(beforeRedo);
    });

    test('UR-009: Redo stack persists across operations until cleared', async () => {
      // Perform operation
      await gitService.editCommitMessage(hashes[0], 'Edit 1');

      // Undo
      let history = gitService.getHeadHistory(5);
      await gitService.restoreHead(history[1].hash);

      // Verify redo stack has entry
      let redoStack = gitService.getRedoStack();
      expect(redoStack.length).toBe(1);
      const redoEntry = redoStack[0];

      // Undo again (should add to redo stack, not clear it)
      // This simulates going further back in history
      history = gitService.getHeadHistory(5);
      if (history.length > 1) {
        await gitService.restoreHead(history[1].hash);
      }

      // Redo stack should still have the first entry
      redoStack = gitService.getRedoStack();
      expect(redoStack.length).toBeGreaterThanOrEqual(1);
    });
  });
});
