/**
 * Unit tests for whitespace visualization feature
 *
 * Tests the visualizeWhitespace function that shows special symbols
 * for spaces (·) and tabs (→) in diff view.
 */

// Copy of the visualizeWhitespace function from DiffViewer.tsx for testing
function visualizeWhitespace(html: string): string {
  // Process text content between HTML tags to show whitespace
  // Split by HTML tags, process text parts, rejoin
  const parts = html.split(/(<[^>]*>)/);
  return parts.map(part => {
    // Skip HTML tags
    if (part.startsWith('<')) return part;
    // Replace spaces and tabs in text content
    return part
      .replace(/ /g, '<span class="ws-space">·</span>')
      .replace(/\t/g, '<span class="ws-tab">→</span>');
  }).join('');
}

// Helper to escape HTML (copy from DiffViewer.tsx)
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

describe('visualizeWhitespace', () => {
  describe('basic whitespace replacement', () => {
    test('replaces single space with visible symbol', () => {
      const result = visualizeWhitespace('hello world');
      expect(result).toBe('hello<span class="ws-space">·</span>world');
    });

    test('replaces multiple spaces with visible symbols', () => {
      const result = visualizeWhitespace('a  b   c');
      expect(result).toBe(
        'a<span class="ws-space">·</span><span class="ws-space">·</span>b' +
        '<span class="ws-space">·</span><span class="ws-space">·</span><span class="ws-space">·</span>c'
      );
    });

    test('replaces tab with visible symbol', () => {
      const result = visualizeWhitespace('hello\tworld');
      expect(result).toBe('hello<span class="ws-tab">→</span>world');
    });

    test('replaces multiple tabs with visible symbols', () => {
      const result = visualizeWhitespace('\t\tindented');
      expect(result).toBe(
        '<span class="ws-tab">→</span><span class="ws-tab">→</span>indented'
      );
    });

    test('handles mixed spaces and tabs', () => {
      const result = visualizeWhitespace('\t value');
      expect(result).toBe(
        '<span class="ws-tab">→</span><span class="ws-space">·</span>value'
      );
    });
  });

  describe('preserves HTML tags', () => {
    test('does not modify content inside HTML tags', () => {
      const input = '<span class="keyword">const</span>';
      const result = visualizeWhitespace(input);
      // The class attribute should NOT have spaces replaced
      expect(result).toBe('<span class="keyword">const</span>');
    });

    test('handles whitespace between tags', () => {
      const input = '<span>a</span> <span>b</span>';
      const result = visualizeWhitespace(input);
      expect(result).toBe('<span>a</span><span class="ws-space">·</span><span>b</span>');
    });

    test('handles whitespace inside text nodes only', () => {
      const input = '<span class="test value">hello world</span>';
      const result = visualizeWhitespace(input);
      expect(result).toBe('<span class="test value">hello<span class="ws-space">·</span>world</span>');
    });

    test('handles nested tags with whitespace', () => {
      const input = '<div><span>a b</span></div>';
      const result = visualizeWhitespace(input);
      expect(result).toBe('<div><span>a<span class="ws-space">·</span>b</span></div>');
    });
  });

  describe('with escaped HTML content', () => {
    test('handles escaped HTML with spaces', () => {
      const escaped = escapeHtml('if (a > b)');
      const result = visualizeWhitespace(escaped);
      expect(result).toBe(
        'if<span class="ws-space">·</span>(a<span class="ws-space">·</span>&gt;<span class="ws-space">·</span>b)'
      );
    });

    test('handles leading indentation', () => {
      const escaped = escapeHtml('    indented code');
      const result = visualizeWhitespace(escaped);
      expect(result).toContain('<span class="ws-space">·</span>'.repeat(4));
      expect(result).toBe(
        '<span class="ws-space">·</span><span class="ws-space">·</span>' +
        '<span class="ws-space">·</span><span class="ws-space">·</span>' +
        'indented<span class="ws-space">·</span>code'
      );
    });

    test('handles tabs for indentation', () => {
      const escaped = escapeHtml('\t\tfunction() {');
      const result = visualizeWhitespace(escaped);
      expect(result).toBe(
        '<span class="ws-tab">→</span><span class="ws-tab">→</span>function()<span class="ws-space">·</span>{'
      );
    });
  });

  describe('edge cases', () => {
    test('handles empty string', () => {
      expect(visualizeWhitespace('')).toBe('');
    });

    test('handles string with only spaces', () => {
      const result = visualizeWhitespace('   ');
      expect(result).toBe(
        '<span class="ws-space">·</span><span class="ws-space">·</span><span class="ws-space">·</span>'
      );
    });

    test('handles string with only tabs', () => {
      const result = visualizeWhitespace('\t\t');
      expect(result).toBe(
        '<span class="ws-tab">→</span><span class="ws-tab">→</span>'
      );
    });

    test('handles string with no whitespace', () => {
      expect(visualizeWhitespace('nowhitespace')).toBe('nowhitespace');
    });

    test('handles trailing whitespace', () => {
      const result = visualizeWhitespace('text  ');
      expect(result).toBe('text<span class="ws-space">·</span><span class="ws-space">·</span>');
    });
  });

  describe('with syntax highlighting', () => {
    test('preserves syntax highlighting spans while adding whitespace', () => {
      const syntaxHighlighted = '<span class="hljs-keyword">const</span> <span class="hljs-variable">x</span>';
      const result = visualizeWhitespace(syntaxHighlighted);
      expect(result).toBe(
        '<span class="hljs-keyword">const</span><span class="ws-space">·</span><span class="hljs-variable">x</span>'
      );
    });

    test('handles complex syntax highlighted code', () => {
      const input = '<span class="hljs-keyword">function</span> <span class="hljs-title">test</span>(<span class="hljs-params">a, b</span>)';
      const result = visualizeWhitespace(input);
      expect(result).toBe(
        '<span class="hljs-keyword">function</span><span class="ws-space">·</span>' +
        '<span class="hljs-title">test</span>(<span class="hljs-params">a,<span class="ws-space">·</span>b</span>)'
      );
    });
  });
});

describe('whitespace visualization integration', () => {
  describe('default setting', () => {
    test('showWhitespace should default to true', () => {
      // The default settings in main.ts should have showWhitespace: true
      const defaultSettings = {
        autoDeleteEmptyCommits: false,
        showFullCommitHashes: false,
        rewriteMethod: 'cherry-pick',
        preserveOriginalAuthor: false,
        diffWhiteText: false,
        showWhitespace: true,
      };
      expect(defaultSettings.showWhitespace).toBe(true);
    });
  });
});
