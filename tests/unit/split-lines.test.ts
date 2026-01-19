/**
 * Unit tests for the splitLines utility function
 *
 * This function is defined in renderer/renderer.js but we test the logic here
 * to ensure trailing newlines are handled correctly.
 */

// Copy of the splitLines function from renderer.js for testing
function splitLines(content: string | null | undefined): string[] {
  if (!content) return [];
  const lines = content.split(/\r?\n/);
  // Remove trailing empty string if content ended with newline
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

describe('splitLines', () => {
  describe('empty/null input', () => {
    test('returns empty array for null', () => {
      expect(splitLines(null)).toEqual([]);
    });

    test('returns empty array for undefined', () => {
      expect(splitLines(undefined)).toEqual([]);
    });

    test('returns empty array for empty string', () => {
      expect(splitLines('')).toEqual([]);
    });
  });

  describe('single line', () => {
    test('single line without trailing newline', () => {
      expect(splitLines('hello')).toEqual(['hello']);
    });

    test('single line with trailing newline (LF)', () => {
      expect(splitLines('hello\n')).toEqual(['hello']);
    });

    test('single line with trailing newline (CRLF)', () => {
      expect(splitLines('hello\r\n')).toEqual(['hello']);
    });
  });

  describe('multiple lines', () => {
    test('multiple lines without trailing newline', () => {
      expect(splitLines('line1\nline2\nline3')).toEqual(['line1', 'line2', 'line3']);
    });

    test('multiple lines with trailing newline (LF)', () => {
      expect(splitLines('line1\nline2\nline3\n')).toEqual(['line1', 'line2', 'line3']);
    });

    test('multiple lines with trailing newline (CRLF)', () => {
      expect(splitLines('line1\r\nline2\r\nline3\r\n')).toEqual(['line1', 'line2', 'line3']);
    });

    test('mixed line endings', () => {
      expect(splitLines('line1\nline2\r\nline3\n')).toEqual(['line1', 'line2', 'line3']);
    });
  });

  describe('empty lines in content', () => {
    test('empty line in middle of file', () => {
      expect(splitLines('line1\n\nline3')).toEqual(['line1', '', 'line3']);
    });

    test('empty line in middle with trailing newline', () => {
      expect(splitLines('line1\n\nline3\n')).toEqual(['line1', '', 'line3']);
    });

    test('multiple empty lines', () => {
      expect(splitLines('line1\n\n\nline4\n')).toEqual(['line1', '', '', 'line4']);
    });

    test('file starting with empty line', () => {
      expect(splitLines('\nline2\nline3\n')).toEqual(['', 'line2', 'line3']);
    });
  });

  describe('real-world file content', () => {
    test('typical source file with package declaration', () => {
      const content = 'package okhttp.android.test\n\nimport android.os.StrictMode\nimport android.os.StrictMode.ThreadPolicy\n';
      const lines = splitLines(content);
      expect(lines).toEqual([
        'package okhttp.android.test',
        '',
        'import android.os.StrictMode',
        'import android.os.StrictMode.ThreadPolicy'
      ]);
      expect(lines.length).toBe(4);
    });

    test('file with only newlines', () => {
      expect(splitLines('\n\n\n')).toEqual(['', '', '']);
    });
  });
});
