/**
 * BUG: Duplicate line deletion picks wrong line
 *
 * When a file has multiple lines with identical content, and a commit
 * deletes one of those lines, moving that deletion to another commit
 * may delete the WRONG line (the first occurrence instead of the correct one).
 *
 * Root cause: applyChangesToContent() uses indexOf() to find lines by content,
 * which finds the first match, not necessarily the correct line.
 */

import {
  createTestRepo,
  cleanupTempDir,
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

describe('Duplicate Line Bug', () => {
  test('BUG-001: Deleting duplicate line should target correct position', async () => {
    // Setup: File with duplicate lines at positions 2 and 5
    // Commit 1: Create file with two identical lines at different positions
    // Commit 2: Make some other change (so there's a commit to move to)
    // Commit 3: Delete the SECOND occurrence of the duplicate line (line 5)
    //
    // Operation: Move the deletion from commit 3 to commit 2
    //
    // Expected: Line 5 should be deleted in commit 2, not line 2
    // Bug: Line 2 (first occurrence) gets deleted instead

    const commits = [
      {
        message: 'commit 1: file with duplicate lines',
        files: [{
          path: 'test.c',
          content: 'line1\n    int x;\nline3\nline4\n    int x;\nline6\n'
        }]
      },
      {
        message: 'commit 2: add comment',
        files: [{
          path: 'test.c',
          content: 'line1\n    int x;\nline3\nline4\n    int x;\nline6\n// comment\n'
        }]
      },
      {
        message: 'commit 3: remove second int x',
        files: [{
          path: 'test.c',
          // Deletes line 5 (the second "    int x;"), keeps line 2
          content: 'line1\n    int x;\nline3\nline4\nline6\n// comment\n'
        }]
      },
    ];

    const fixture = await createTestRepo(commits);
    repoPath = fixture.repoPath;
    gitService = fixture.gitService;
    hashes = fixture.hashes;

    // Verify initial state
    const beforeHistory = await getFileHistoryContents(gitService, 'test.c');
    console.log('Before move - commit 3 content:', beforeHistory[0].content);
    console.log('Before move - commit 2 content:', beforeHistory[1].content);
    console.log('Before move - commit 1 content:', beforeHistory[2].content);

    // The source (commit 3) deletes "    int x;" at line 5
    // We want to move this deletion to commit 2

    // Move deletion from commit 3 (hashes[0]) to commit 2 (hashes[1])
    await gitService.moveChanges({
      sourceCommit: hashes[0], // commit 3 (newest)
      targetCommit: hashes[1], // commit 2
      file: 'test.c',
      branch: 'master',
    });

    // Check results
    const afterHistory = await getFileHistoryContents(gitService, 'test.c');
    console.log('After move - commit 3 content:', afterHistory[0].content);
    console.log('After move - commit 2 content:', afterHistory[1].content);
    console.log('After move - commit 1 content:', afterHistory[2].content);

    // The final state should be identical
    expect(afterHistory[0].content).toBe(beforeHistory[0].content);

    // Commit 2 should now have the deletion applied
    // EXPECTED: line1, int x (line 2), line3, line4, line6, comment
    //           (line 5 "int x" is deleted)
    const expectedCommit2Content = 'line1\n    int x;\nline3\nline4\nline6\n// comment\n';

    // This is the BUG check - if the bug exists, this will fail
    // because the FIRST "int x" (line 2) will be deleted instead of line 5
    expect(afterHistory[1].content).toBe(expectedCommit2Content);

    // Also verify: commit 1 should be unchanged
    expect(afterHistory[2].content).toBe(beforeHistory[2].content);
  });

  test('BUG-002: Real world case - apr_mmap_t deletion', async () => {
    // This simulates the actual httpd bug case
    // A struct has "apr_mmap_t *mm;" and a function also has "apr_mmap_t *mm;"
    // When we delete the one in the function, it should not affect the struct

    const commits = [
      {
        message: 'Initial file with duplicate variable declarations',
        files: [{
          path: 'mod_file_cache.c',
          content: `typedef struct {
    apr_finfo_t finfo;
    int is_mmapped;
#if APR_HAS_MMAP
    apr_mmap_t *mm;
#endif
} a_file;

static int mmap_handler(request_rec *r) {
#if APR_HAS_MMAP
    conn_rec *c = r->connection;
    apr_bucket *b;
    apr_mmap_t *mm;
    apr_bucket_brigade *bb;

    apr_mmap_dup(&mm, file->mm, r->pool);
    return OK;
#endif
}
`
        }]
      },
      {
        message: 'Refactor to use immortal bucket (keeps apr_mmap_t *mm local var)',
        files: [{
          path: 'mod_file_cache.c',
          content: `typedef struct {
    apr_finfo_t finfo;
    int is_mmapped;
#if APR_HAS_MMAP
    apr_mmap_t *mm;
#endif
} a_file;

static int mmap_handler(request_rec *r) {
#if APR_HAS_MMAP
    conn_rec *c = r->connection;
    apr_bucket *b;
    apr_mmap_t *mm;
    apr_bucket_brigade *bb;

    b = apr_bucket_immortal_create(file->mm->mm, size, alloc);
    return OK;
#endif
}
`
        }]
      },
      {
        message: 'Remove unused local variable',
        files: [{
          path: 'mod_file_cache.c',
          // Removes the LOCAL "apr_mmap_t *mm;" (function), NOT the struct one
          content: `typedef struct {
    apr_finfo_t finfo;
    int is_mmapped;
#if APR_HAS_MMAP
    apr_mmap_t *mm;
#endif
} a_file;

static int mmap_handler(request_rec *r) {
#if APR_HAS_MMAP
    conn_rec *c = r->connection;
    apr_bucket *b;
    apr_bucket_brigade *bb;

    b = apr_bucket_immortal_create(file->mm->mm, size, alloc);
    return OK;
#endif
}
`
        }]
      },
    ];

    const fixture = await createTestRepo(commits);
    repoPath = fixture.repoPath;
    gitService = fixture.gitService;
    hashes = fixture.hashes;

    // Move the variable removal from commit 3 to commit 2
    await gitService.moveChanges({
      sourceCommit: hashes[0], // commit 3
      targetCommit: hashes[1], // commit 2
      file: 'mod_file_cache.c',
      branch: 'master',
    });

    const afterHistory = await getFileHistoryContents(gitService, 'mod_file_cache.c');

    console.log('After move - commit 3 (HEAD):', afterHistory[0].content);
    console.log('After move - commit 2:', afterHistory[1].content);

    // Final state (commit 3 / HEAD) should be unchanged
    expect(afterHistory[0].content).toContain('typedef struct');

    // Check commit 2 - this is where the deletion was moved TO
    // The struct should STILL have apr_mmap_t *mm
    const commit2Content = afterHistory[1].content!;
    const structSection = commit2Content.split('static int mmap_handler')[0];
    const functionSection = commit2Content.split('static int mmap_handler')[1];

    console.log('Commit 2 struct section:', structSection);
    console.log('Commit 2 function section:', functionSection);

    // BUG CHECK: The struct should still have apr_mmap_t *mm
    // If the bug exists, the struct's apr_mmap_t *mm will be deleted instead
    expect(structSection).toContain('apr_mmap_t *mm;');

    // And the function should NOT have apr_mmap_t *mm (it was moved)
    expect(functionSection).not.toContain('apr_mmap_t *mm;');
  });

  test('BUG-003: Moving additions should insert at correct position, not append to end', async () => {
    // This bug occurs when moving additions from one commit to another.
    // The additions should be inserted at their original position using context,
    // not appended to the end of the file.
    //
    // Real-world case: okhttp repo
    // - Commit adds imports at lines 18 and 20 (in the import section at top)
    // - User moves those lines to an earlier commit
    // - BUG: The imports appear at the END of the file (line 956-957)
    //   instead of at the correct position (lines 18 and 20)

    const commits = [
      {
        message: 'commit 1: initial file with imports',
        files: [{
          path: 'OkHttpTest.kt',
          content: [
            'package okhttp.android.test',
            '',
            'import android.os.Build',
            'import androidx.test.platform.app.InstrumentationRegistry',
            'import com.google.android.gms.common.GooglePlayServicesNotAvailableException',
            '',
            'class OkHttpTest {',
            '  fun test() {',
            '    println("test")',
            '  }',
            '}',
            ''
          ].join('\n')
        }]
      },
      {
        message: 'commit 2: add new imports',
        files: [{
          path: 'OkHttpTest.kt',
          content: [
            'package okhttp.android.test',
            '',
            'import android.content.Context',  // NEW - line 3
            'import android.os.Build',
            'import androidx.test.core.app.ApplicationProvider',  // NEW - line 5
            'import androidx.test.platform.app.InstrumentationRegistry',
            'import com.google.android.gms.common.GooglePlayServicesNotAvailableException',
            '',
            'class OkHttpTest {',
            '  fun test() {',
            '    println("test")',
            '  }',
            '}',
            ''
          ].join('\n')
        }]
      }
    ];

    const fixture = await createTestRepo(commits);
    repoPath = fixture.repoPath;
    gitService = fixture.gitService;
    hashes = fixture.hashes; // [commit2, commit1]

    // Move the two new imports from commit 2 to commit 1
    await gitService.moveChanges({
      sourceCommit: hashes[0], // commit 2 (has the additions)
      targetCommit: hashes[1], // commit 1 (should receive the additions)
      file: 'OkHttpTest.kt',
      branch: 'master',
      changes: [
        { type: 'addition', content: 'import android.content.Context' },
        { type: 'addition', content: 'import androidx.test.core.app.ApplicationProvider' }
      ],
    });

    // Get the file content after the move
    const history = await getFileHistoryContents(gitService, 'OkHttpTest.kt');
    const commit1Content = history[1].content!; // commit 1 should now have the imports

    console.log('Commit 1 content after move:', commit1Content);

    // Split into lines for analysis
    const lines = commit1Content.split('\n');

    // BUG CHECK: The imports should be in the import section (top of file)
    // NOT at the end of the file

    // Find where the imports are
    const contextLine = lines.findIndex(l => l === 'import android.content.Context');
    const appProviderLine = lines.findIndex(l => l === 'import androidx.test.core.app.ApplicationProvider');

    console.log('Context import at line:', contextLine);
    console.log('ApplicationProvider import at line:', appProviderLine);

    // The imports should be near the top (in the import section), not at the end
    // In the original file, the class starts around line 7, so imports should be before that
    const classLine = lines.findIndex(l => l.includes('class OkHttpTest'));

    expect(contextLine).toBeGreaterThan(0); // Should exist
    expect(contextLine).toBeLessThan(classLine); // Should be before the class definition
    expect(appProviderLine).toBeGreaterThan(0); // Should exist
    expect(appProviderLine).toBeLessThan(classLine); // Should be before the class definition

    // Also verify the imports don't appear at the end of the file (the bug)
    const lastNonEmptyLine = lines.length - 2; // -1 for 0-index, -1 for trailing empty
    expect(contextLine).toBeLessThan(lastNonEmptyLine - 3); // Should not be near end
    expect(appProviderLine).toBeLessThan(lastNonEmptyLine - 3); // Should not be near end
  });
});
