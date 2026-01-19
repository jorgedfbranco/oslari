import type { FileDiff, DiffHunk, DiffLine } from './types';

/**
 * Parse raw git diff output into a FileDiff object
 */
export function parseGitDiff(rawDiff: string, filePath: string): FileDiff {
  const lines = rawDiff.split('\n');
  const hunks: DiffHunk[] = [];
  let additions = 0;
  let deletions = 0;
  let isBinary = false;
  let oldFile: string | undefined;

  let currentHunk: DiffHunk | null = null;
  let oldLineNum = 0;
  let newLineNum = 0;

  for (const line of lines) {
    // Check for binary file
    if (line.startsWith('Binary files') || line.includes('GIT binary patch')) {
      isBinary = true;
      continue;
    }

    // Check for old file name (for renames)
    if (line.startsWith('--- a/')) {
      oldFile = line.substring(6);
      continue;
    }

    // Check for new file name
    if (line.startsWith('+++ b/')) {
      // We already have filePath, but could verify here
      continue;
    }

    // Parse hunk header: @@ -oldStart,oldLines +newStart,newLines @@
    const hunkMatch = line.match(/^@@ -(\d+),?(\d*) \+(\d+),?(\d*) @@/);
    if (hunkMatch) {
      if (currentHunk) {
        hunks.push(currentHunk);
      }

      oldLineNum = parseInt(hunkMatch[1], 10);
      newLineNum = parseInt(hunkMatch[3], 10);

      currentHunk = {
        oldStart: oldLineNum,
        oldLines: parseInt(hunkMatch[2] || '1', 10),
        newStart: newLineNum,
        newLines: parseInt(hunkMatch[4] || '1', 10),
        lines: [],
      };
      continue;
    }

    // Skip diff headers
    if (line.startsWith('diff --git') ||
        line.startsWith('index ') ||
        line.startsWith('---') ||
        line.startsWith('+++') ||
        line.startsWith('new file mode') ||
        line.startsWith('deleted file mode') ||
        line.startsWith('old mode') ||
        line.startsWith('new mode') ||
        line.startsWith('similarity index') ||
        line.startsWith('rename from') ||
        line.startsWith('rename to') ||
        line.startsWith('\\ No newline at end of file')) {
      continue;
    }

    // Parse diff lines
    if (currentHunk) {
      let diffLine: DiffLine;

      if (line.startsWith('+')) {
        diffLine = {
          type: 'addition',
          content: line.substring(1),
          newLineNumber: newLineNum++,
        };
        additions++;
        currentHunk.lines.push(diffLine);
      } else if (line.startsWith('-')) {
        diffLine = {
          type: 'deletion',
          content: line.substring(1),
          oldLineNumber: oldLineNum++,
        };
        deletions++;
        currentHunk.lines.push(diffLine);
      } else if (line.startsWith(' ') || line === '') {
        // Context line (starts with space) or empty line
        diffLine = {
          type: 'context',
          content: line.startsWith(' ') ? line.substring(1) : line,
          oldLineNumber: oldLineNum++,
          newLineNumber: newLineNum++,
        };
        currentHunk.lines.push(diffLine);
      }
      // Skip other lines (like "\ No newline at end of file")
    }
  }

  // Push the last hunk
  if (currentHunk) {
    hunks.push(currentHunk);
  }

  return {
    file: filePath,
    oldFile: oldFile !== filePath ? oldFile : undefined,
    status: determineStatus(rawDiff),
    hunks,
    additions,
    deletions,
    isBinary,
  };
}

function determineStatus(rawDiff: string): string {
  if (rawDiff.includes('new file mode')) {
    return 'A';
  }
  if (rawDiff.includes('deleted file mode')) {
    return 'D';
  }
  if (rawDiff.includes('rename from')) {
    return 'R';
  }
  return 'M';
}
