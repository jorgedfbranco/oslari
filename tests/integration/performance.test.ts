/**
 * Performance tests comparing all three rewrite approaches
 */

import {
  createTestRepo,
  cleanupTempDir,
  assertRepoState,
  getFileHistoryContents,
} from '../helpers/repo-helper';
import type GitService from '../../src/git-service';

let repoPath: string | null = null;
let gitService: GitService | null = null;
let hashes: string[] | null = null;

afterEach(async () => {
  if (repoPath) {
    cleanupTempDir(repoPath);
    repoPath = null;
    gitService = null;
    hashes = null;
  }
});

// Helper to create a standard test repo
async function createStandardTestRepo() {
  const commits = [
    { message: 'commit 1', files: [{ path: 'file.txt', content: 'line1\n' }] },
    { message: 'commit 2', files: [{ path: 'file.txt', content: 'line1\nline2\n' }] },
    { message: 'commit 3', files: [{ path: 'file.txt', content: 'line1\nline2\nline3\n' }] },
    { message: 'commit 4', files: [{ path: 'file.txt', content: 'line1\nline2\nline3\nline4\n' }] },
    { message: 'commit 5', files: [{ path: 'file.txt', content: 'line1\nline2\nline3\nline4\nline5\n' }] },
  ];
  return createTestRepo(commits);
}

describe('Performance Tests', () => {
  describe('All Three Methods Comparison', () => {
    test('PERF-001: Cherry-pick method', async () => {
      const fixture = await createStandardTestRepo();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('cherry-pick');

      const start = Date.now();
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 5
        targetCommit: hashes[2], // commit 3
        file: 'file.txt',
        branch: 'master',
      });
      const duration = Date.now() - start;

      console.log(`Cherry-pick method: ${duration}ms`);

      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        files: { 'file.txt': 'line1\nline2\nline3\nline4\nline5\n' }
      });

      expect(duration).toBeLessThan(30000);
    });

    test('PERF-002: Fast-import method', async () => {
      const fixture = await createStandardTestRepo();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('fast-import');

      const start = Date.now();
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 5
        targetCommit: hashes[2], // commit 3
        file: 'file.txt',
        branch: 'master',
      });
      const duration = Date.now() - start;

      console.log(`Fast-import method: ${duration}ms`);

      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        files: { 'file.txt': 'line1\nline2\nline3\nline4\nline5\n' }
      });

      expect(duration).toBeLessThan(30000);
    });

    test('PERF-003: Plumbing method', async () => {
      const fixture = await createStandardTestRepo();
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('plumbing');

      const start = Date.now();
      await gitService.moveChanges({
        sourceCommit: hashes[0], // commit 5
        targetCommit: hashes[2], // commit 3
        file: 'file.txt',
        branch: 'master',
      });
      const duration = Date.now() - start;

      console.log(`Plumbing method: ${duration}ms`);

      await assertRepoState(gitService, repoPath, {
        commitCount: 5,
        files: { 'file.txt': 'line1\nline2\nline3\nline4\nline5\n' }
      });

      expect(duration).toBeLessThan(30000);
    });
  });

  describe('Large Repository Tests', () => {
    test('PERF-010: Cherry-pick with 10 commits', async () => {
      const commits = [];
      for (let i = 1; i <= 10; i++) {
        commits.push({
          message: `commit ${i}`,
          files: [{ path: 'file.txt', content: Array.from({ length: i }, (_, j) => `line${j + 1}`).join('\n') + '\n' }]
        });
      }

      const fixture = await createTestRepo(commits);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('cherry-pick');

      const start = Date.now();
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[5],
        file: 'file.txt',
        branch: 'master',
      });
      const duration = Date.now() - start;

      console.log(`Cherry-pick (10 commits): ${duration}ms`);
      expect(duration).toBeLessThan(60000);
    });

    test('PERF-011: Fast-import with 10 commits', async () => {
      const commits = [];
      for (let i = 1; i <= 10; i++) {
        commits.push({
          message: `commit ${i}`,
          files: [{ path: 'file.txt', content: Array.from({ length: i }, (_, j) => `line${j + 1}`).join('\n') + '\n' }]
        });
      }

      const fixture = await createTestRepo(commits);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('fast-import');

      const start = Date.now();
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[5],
        file: 'file.txt',
        branch: 'master',
      });
      const duration = Date.now() - start;

      console.log(`Fast-import (10 commits): ${duration}ms`);
      expect(duration).toBeLessThan(60000);
    });

    test('PERF-012: Plumbing with 10 commits', async () => {
      const commits = [];
      for (let i = 1; i <= 10; i++) {
        commits.push({
          message: `commit ${i}`,
          files: [{ path: 'file.txt', content: Array.from({ length: i }, (_, j) => `line${j + 1}`).join('\n') + '\n' }]
        });
      }

      const fixture = await createTestRepo(commits);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('plumbing');

      const start = Date.now();
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[5],
        file: 'file.txt',
        branch: 'master',
      });
      const duration = Date.now() - start;

      console.log(`Plumbing (10 commits): ${duration}ms`);
      expect(duration).toBeLessThan(60000);
    });
  });

  describe('Correctness Verification', () => {
    test('PERF-020: All methods produce identical results', async () => {
      // Test that all three methods produce the same final state
      const commits = [
        { message: 'commit 1', files: [{ path: 'a.txt', content: 'a1\n' }] },
        { message: 'commit 2', files: [{ path: 'a.txt', content: 'a1\na2\n' }] },
        { message: 'commit 3', files: [{ path: 'b.txt', content: 'b1\n' }] },
      ];

      // Test fast-import
      let fixture = await createTestRepo(commits);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('fast-import');
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[2],
        file: 'b.txt',
        branch: 'master',
      });

      const fastImportHistory = await getFileHistoryContents(gitService, 'b.txt');
      cleanupTempDir(repoPath);

      // Test plumbing
      fixture = await createTestRepo(commits);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('plumbing');
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[2],
        file: 'b.txt',
        branch: 'master',
      });

      const plumbingHistory = await getFileHistoryContents(gitService, 'b.txt');
      cleanupTempDir(repoPath);

      // Test cherry-pick
      fixture = await createTestRepo(commits);
      repoPath = fixture.repoPath;
      gitService = fixture.gitService;
      hashes = fixture.hashes;

      gitService.setRewriteMethod('cherry-pick');
      await gitService.moveChanges({
        sourceCommit: hashes[0],
        targetCommit: hashes[2],
        file: 'b.txt',
        branch: 'master',
      });

      const cherryPickHistory = await getFileHistoryContents(gitService, 'b.txt');

      // All methods should produce the same result
      expect(fastImportHistory[2].content).toBe(plumbingHistory[2].content);
      expect(fastImportHistory[2].content).toBe(cherryPickHistory[2].content);
      expect(fastImportHistory[2].content).toBe('b1\n'); // commit 1 now has b.txt
    });
  });
});
