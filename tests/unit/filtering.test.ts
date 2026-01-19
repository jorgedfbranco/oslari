/**
 * Unit tests for commit filtering functionality
 *
 * Tests the filtering logic used in CommitsList and CommitsFilter components.
 */

interface MockCommit {
  hash: string;
  message: string;
  author: string;
  date: string;
}

// Copy of the filtering logic from CommitsList for testing
function filterCommits(
  commits: MockCommit[],
  filterText: string,
  caseSensitive: boolean,
  useRegex: boolean
): MockCommit[] {
  if (!filterText) return commits;

  const searchText = caseSensitive ? filterText : filterText.toLowerCase();

  let pattern: RegExp | null = null;
  if (useRegex) {
    try {
      pattern = new RegExp(filterText, caseSensitive ? '' : 'i');
    } catch {
      // Invalid regex, fall back to string matching
    }
  }

  return commits.filter(commit => {
    const testString = (text: string) => {
      if (pattern) {
        return pattern.test(text);
      }
      const compareText = caseSensitive ? text : text.toLowerCase();
      return compareText.includes(searchText);
    };

    // Search in hash and message
    return testString(commit.hash) || testString(commit.message);
  });
}

// Copy of the highlightText logic for testing
function getHighlightMatches(
  text: string,
  filterText: string,
  caseSensitive: boolean,
  useRegex: boolean
): { start: number; end: number }[] {
  if (!filterText) return [];

  try {
    let pattern: RegExp;
    if (useRegex) {
      pattern = new RegExp(filterText, caseSensitive ? 'g' : 'gi');
    } else {
      const escaped = filterText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      pattern = new RegExp(escaped, caseSensitive ? 'g' : 'gi');
    }

    const matches: { start: number; end: number }[] = [];
    let match;
    while ((match = pattern.exec(text)) !== null) {
      matches.push({ start: match.index, end: match.index + match[0].length });
    }
    return matches;
  } catch {
    return [];
  }
}

// Sample commits for testing
const sampleCommits: MockCommit[] = [
  { hash: 'abc123def', message: 'Fix bug in login feature', author: 'Alice', date: '2024-01-01' },
  { hash: 'def456ghi', message: 'Add new authentication module', author: 'Bob', date: '2024-01-02' },
  { hash: 'ghi789jkl', message: 'Update README.md', author: 'Charlie', date: '2024-01-03' },
  { hash: 'jkl012mno', message: 'Refactor user service', author: 'Alice', date: '2024-01-04' },
  { hash: 'ABC999XYZ', message: 'IMPORTANT: Security patch', author: 'Security Team', date: '2024-01-05' },
];

describe('Commit Filtering', () => {
  describe('Basic filtering (case-insensitive, no regex)', () => {
    test('returns all commits when filter is empty', () => {
      const result = filterCommits(sampleCommits, '', false, false);
      expect(result).toEqual(sampleCommits);
    });

    test('filters by commit message (case-insensitive)', () => {
      const result = filterCommits(sampleCommits, 'bug', false, false);
      expect(result).toHaveLength(1);
      expect(result[0].message).toBe('Fix bug in login feature');
    });

    test('filters by commit hash (case-insensitive)', () => {
      const result = filterCommits(sampleCommits, 'abc', false, false);
      expect(result).toHaveLength(2); // 'abc123def' and 'ABC999XYZ'
    });

    test('matches partial text', () => {
      const result = filterCommits(sampleCommits, 'auth', false, false);
      expect(result).toHaveLength(1);
      expect(result[0].message).toBe('Add new authentication module');
    });

    test('returns empty array when no matches', () => {
      const result = filterCommits(sampleCommits, 'nonexistent', false, false);
      expect(result).toHaveLength(0);
    });

    test('matches in message regardless of case', () => {
      const result = filterCommits(sampleCommits, 'IMPORTANT', false, false);
      expect(result).toHaveLength(1);
      expect(result[0].message).toBe('IMPORTANT: Security patch');
    });
  });

  describe('Case-sensitive filtering', () => {
    test('matches exact case in message', () => {
      const result = filterCommits(sampleCommits, 'Fix', true, false);
      expect(result).toHaveLength(1);
      expect(result[0].message).toBe('Fix bug in login feature');
    });

    test('does not match different case in message', () => {
      const result = filterCommits(sampleCommits, 'fix', true, false);
      expect(result).toHaveLength(0);
    });

    test('matches exact case in hash', () => {
      const result = filterCommits(sampleCommits, 'ABC', true, false);
      expect(result).toHaveLength(1);
      expect(result[0].hash).toBe('ABC999XYZ');
    });

    test('does not match different case in hash', () => {
      const result = filterCommits(sampleCommits, 'abc', true, false);
      expect(result).toHaveLength(1);
      expect(result[0].hash).toBe('abc123def');
    });
  });

  describe('Regex filtering', () => {
    test('matches using regex pattern', () => {
      const result = filterCommits(sampleCommits, '^Fix', false, true);
      expect(result).toHaveLength(1);
      expect(result[0].message).toBe('Fix bug in login feature');
    });

    test('matches word boundary regex', () => {
      const result = filterCommits(sampleCommits, '\\buser\\b', false, true);
      expect(result).toHaveLength(1);
      expect(result[0].message).toBe('Refactor user service');
    });

    test('matches regex with character class', () => {
      const result = filterCommits(sampleCommits, '[A-Z]{3}', false, true);
      // Should match 'ABC' in hash and 'IMPORTANT' and 'README' in messages
      expect(result.length).toBeGreaterThan(0);
    });

    test('handles invalid regex gracefully', () => {
      // Invalid regex should fall back to string matching
      const result = filterCommits(sampleCommits, '[invalid', false, true);
      expect(result).toHaveLength(0); // '[invalid' is not in any commit
    });

    test('case-sensitive regex', () => {
      const result = filterCommits(sampleCommits, '^IMPORTANT', true, true);
      expect(result).toHaveLength(1);
    });

    test('case-insensitive regex', () => {
      const result = filterCommits(sampleCommits, '^important', false, true);
      expect(result).toHaveLength(1);
    });
  });

  describe('Edge cases', () => {
    test('handles special regex characters in non-regex mode', () => {
      const commits = [
        { hash: 'test123', message: 'Fix issue with file.txt', author: 'Dev', date: '2024-01-01' },
        { hash: 'test456', message: 'Update (config) settings', author: 'Dev', date: '2024-01-02' },
      ];

      // The '.' should not act as a wildcard in non-regex mode
      const result1 = filterCommits(commits, 'file.txt', false, false);
      expect(result1).toHaveLength(1);

      // Parentheses should be treated literally
      const result2 = filterCommits(commits, '(config)', false, false);
      expect(result2).toHaveLength(1);
    });

    test('filters empty message commits', () => {
      const commits = [
        { hash: 'empty123', message: '', author: 'Dev', date: '2024-01-01' },
        { hash: 'normal456', message: 'Normal commit', author: 'Dev', date: '2024-01-02' },
      ];

      const result = filterCommits(commits, 'empty', false, false);
      expect(result).toHaveLength(1);
      expect(result[0].hash).toBe('empty123');
    });
  });
});

// Extended test interface with file paths
interface MockCommitWithFiles extends MockCommit {
  filePaths?: string[];
}

// Extended filtering function with file path support
function filterCommitsWithFiles(
  commits: MockCommitWithFiles[],
  filterText: string,
  caseSensitive: boolean,
  useRegex: boolean,
  searchFiles: boolean
): MockCommitWithFiles[] {
  if (!filterText) return commits;

  const searchText = caseSensitive ? filterText : filterText.toLowerCase();

  let pattern: RegExp | null = null;
  if (useRegex) {
    try {
      pattern = new RegExp(filterText, caseSensitive ? '' : 'i');
    } catch {
      // Invalid regex, fall back to string matching
    }
  }

  return commits.filter(commit => {
    const testString = (text: string) => {
      if (pattern) {
        return pattern.test(text);
      }
      const compareText = caseSensitive ? text : text.toLowerCase();
      return compareText.includes(searchText);
    };

    // Search in hash and message
    if (testString(commit.hash) || testString(commit.message)) {
      return true;
    }

    // Search in file paths if enabled
    if (searchFiles && commit.filePaths) {
      for (const path of commit.filePaths) {
        if (testString(path)) {
          return true;
        }
      }
    }

    return false;
  });
}

describe('File Path Filtering', () => {
  const commitsWithFiles: MockCommitWithFiles[] = [
    {
      hash: 'abc123',
      message: 'Add login page',
      author: 'Alice',
      date: '2024-01-01',
      filePaths: ['src/pages/Login.tsx', 'src/styles/login.css'],
    },
    {
      hash: 'def456',
      message: 'Fix API error handling',
      author: 'Bob',
      date: '2024-01-02',
      filePaths: ['src/api/client.ts', 'src/utils/errors.ts'],
    },
    {
      hash: 'ghi789',
      message: 'Update README',
      author: 'Charlie',
      date: '2024-01-03',
      filePaths: ['README.md'],
    },
  ];

  test('does not search file paths when disabled', () => {
    const result = filterCommitsWithFiles(commitsWithFiles, 'Login.tsx', false, false, false);
    expect(result).toHaveLength(0); // Not in hash or message
  });

  test('searches file paths when enabled', () => {
    const result = filterCommitsWithFiles(commitsWithFiles, 'Login.tsx', false, false, true);
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe('abc123');
  });

  test('matches partial file path', () => {
    const result = filterCommitsWithFiles(commitsWithFiles, 'api/', false, false, true);
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe('def456');
  });

  test('case-insensitive file path search', () => {
    const result = filterCommitsWithFiles(commitsWithFiles, 'readme', false, false, true);
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe('ghi789');
  });

  test('case-sensitive file path search', () => {
    const result = filterCommitsWithFiles(commitsWithFiles, 'readme', true, false, true);
    expect(result).toHaveLength(0); // 'readme' !== 'README'
  });

  test('regex file path search', () => {
    const result = filterCommitsWithFiles(commitsWithFiles, '\\.tsx$', false, true, true);
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe('abc123');
  });

  test('still finds matches in hash/message even with file search enabled', () => {
    const result = filterCommitsWithFiles(commitsWithFiles, 'README', false, false, true);
    // Should match both by message ("Update README") and by file path ("README.md")
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe('ghi789');
  });

  test('matches any of multiple file paths', () => {
    const result = filterCommitsWithFiles(commitsWithFiles, 'errors.ts', false, false, true);
    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe('def456');
  });
});

describe('Highlight Matches', () => {
  describe('Basic highlighting', () => {
    test('returns empty array for empty filter', () => {
      const matches = getHighlightMatches('Hello world', '', false, false);
      expect(matches).toEqual([]);
    });

    test('finds single match', () => {
      const matches = getHighlightMatches('Hello world', 'world', false, false);
      expect(matches).toEqual([{ start: 6, end: 11 }]);
    });

    test('finds multiple matches', () => {
      const matches = getHighlightMatches('the quick brown fox jumps over the lazy dog', 'the', false, false);
      expect(matches).toHaveLength(2);
      expect(matches[0]).toEqual({ start: 0, end: 3 });
      expect(matches[1]).toEqual({ start: 31, end: 34 });
    });

    test('case-insensitive matching', () => {
      const matches = getHighlightMatches('Hello HELLO hello', 'hello', false, false);
      expect(matches).toHaveLength(3);
    });
  });

  describe('Case-sensitive highlighting', () => {
    test('only matches exact case', () => {
      const matches = getHighlightMatches('Hello HELLO hello', 'hello', true, false);
      expect(matches).toHaveLength(1);
      expect(matches[0]).toEqual({ start: 12, end: 17 });
    });
  });

  describe('Regex highlighting', () => {
    test('highlights regex matches', () => {
      const matches = getHighlightMatches('Fix: bug #123 and bug #456', 'bug #\\d+', false, true);
      expect(matches).toHaveLength(2);
    });

    test('handles invalid regex', () => {
      const matches = getHighlightMatches('Hello world', '[invalid', false, true);
      expect(matches).toEqual([]);
    });
  });

  describe('Special characters', () => {
    test('escapes special regex characters in non-regex mode', () => {
      const matches = getHighlightMatches('file.txt and file2txt', 'file.txt', false, false);
      expect(matches).toHaveLength(1);
      expect(matches[0]).toEqual({ start: 0, end: 8 });
    });

    test('handles parentheses in non-regex mode', () => {
      const matches = getHighlightMatches('function(arg) test', '(arg)', false, false);
      expect(matches).toHaveLength(1);
    });
  });
});
