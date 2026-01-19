import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execSync } from 'child_process';

export interface TestRepo {
  path: string;
  cleanup: () => void;
}

/**
 * Creates a temporary git repository for testing
 */
export function createTestRepo(name: string = 'test-repo'): TestRepo {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `oslari-e2e-${name}-`));

  // Initialize git repo
  execSync('git init', { cwd: tmpDir, stdio: 'pipe' });
  execSync('git config user.email "test@test.com"', { cwd: tmpDir, stdio: 'pipe' });
  execSync('git config user.name "Test User"', { cwd: tmpDir, stdio: 'pipe' });

  return {
    path: tmpDir,
    cleanup: () => {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

/**
 * Add a file and commit it
 */
export function addCommit(repoPath: string, fileName: string, content: string, message: string): string {
  const filePath = path.join(repoPath, fileName);
  // Create parent directories if they don't exist
  const dirPath = path.dirname(filePath);
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  fs.writeFileSync(filePath, content);
  execSync(`git add "${fileName}"`, { cwd: repoPath, stdio: 'pipe' });
  execSync(`git commit -m "${message}"`, { cwd: repoPath, stdio: 'pipe' });

  // Return the commit hash
  const hash = execSync('git rev-parse HEAD', { cwd: repoPath, encoding: 'utf-8' }).trim();
  return hash;
}

/**
 * Create a test repo with some commits
 */
export function createRepoWithCommits(): TestRepo {
  const repo = createTestRepo();

  // Add initial commits
  addCommit(repo.path, 'README.md', '# Test Project\n\nThis is a test.', 'Initial commit');
  addCommit(repo.path, 'src/index.ts', 'console.log("Hello");', 'Add source file');
  addCommit(repo.path, 'src/index.ts', 'console.log("Hello World");', 'Update greeting');

  return repo;
}
