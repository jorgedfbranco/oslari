import React, { useState, useCallback, useEffect } from 'react';

const presets = [
  { name: 'Match Right Panel', value: 'linear-gradient(180deg, rgba(50, 62, 74, 0.9) 0%, rgba(35, 45, 55, 0.95) 50%, rgba(26, 32, 38, 1) 100%)' },
  { name: 'Darker', value: 'linear-gradient(180deg, rgba(30, 38, 45, 0.95) 0%, rgba(22, 28, 34, 1) 100%)' },
  { name: 'Very Dark', value: 'linear-gradient(180deg, rgba(20, 26, 32, 0.98) 0%, rgba(16, 20, 24, 1) 100%)' },
  { name: 'Near Black', value: 'linear-gradient(180deg, rgba(18, 22, 26, 1) 0%, rgba(12, 14, 18, 1) 100%)' },
  { name: 'Blue Tint', value: 'linear-gradient(180deg, rgba(25, 35, 50, 0.95) 0%, rgba(18, 24, 32, 1) 100%)' },
  { name: 'Warm Dark', value: 'linear-gradient(180deg, rgba(35, 30, 28, 0.95) 0%, rgba(22, 20, 18, 1) 100%)' },
  { name: 'Subtle Gray', value: 'linear-gradient(180deg, rgba(45, 50, 55, 0.9) 0%, rgba(28, 32, 36, 0.98) 100%)' },
  { name: 'Flat Dark', value: '#1a1e22' },
  { name: 'Flat Charcoal', value: '#252a30' },
  { name: 'Flat Navy', value: '#1e2530' },
];

export function ColorTester() {
  const [isOpen, setIsOpen] = useState(false);
  const [currentPreset, setCurrentPreset] = useState(0);
  const [whiteText, setWhiteText] = useState(false);

  // Apply white text option
  useEffect(() => {
    const styleId = 'diff-white-text-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;

    if (whiteText) {
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `
        .diff-row.addition .diff-line-code,
        .diff-row.addition .diff-line-code span,
        .diff-line-code.addition,
        .diff-line-code.addition span,
        .diff-row.deletion .diff-line-code,
        .diff-row.deletion .diff-line-code span,
        .diff-line-code.deletion,
        .diff-line-code.deletion span {
          color: #ffffff !important;
        }
      `;
    } else if (styleEl) {
      styleEl.remove();
    }
  }, [whiteText]);

  const applyColor = useCallback((value: string) => {
    const diffContent = document.querySelector('.diff-content') as HTMLElement;
    const diffSection = document.getElementById('diff-section');
    if (diffContent) {
      diffContent.style.background = value;
    }
    if (diffSection) {
      diffSection.style.background = value;
    }
  }, []);

  const handlePresetClick = useCallback((index: number) => {
    setCurrentPreset(index);
    applyColor(presets[index].value);
  }, [applyColor]);

  const handleNext = useCallback(() => {
    const next = (currentPreset + 1) % presets.length;
    setCurrentPreset(next);
    applyColor(presets[next].value);
  }, [currentPreset, applyColor]);

  const handlePrev = useCallback(() => {
    const prev = (currentPreset - 1 + presets.length) % presets.length;
    setCurrentPreset(prev);
    applyColor(presets[prev].value);
  }, [currentPreset, applyColor]);

  // Toggle with F9
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F9') {
        setIsOpen(prev => !prev);
      }
      if (isOpen) {
        if (e.key === 'ArrowLeft') {
          handlePrev();
        } else if (e.key === 'ArrowRight') {
          handleNext();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleNext, handlePrev]);

  if (!isOpen) {
    return null;
  }

  return (
    <div style={{
      position: 'fixed',
      bottom: '40px',
      right: '20px',
      background: 'rgba(30, 35, 40, 0.95)',
      border: '1px solid #4a5568',
      borderRadius: '8px',
      padding: '12px',
      zIndex: 9999,
      minWidth: '220px',
      boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
    }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '10px',
        borderBottom: '1px solid #4a5568',
        paddingBottom: '8px',
      }}>
        <span style={{ color: '#d4a84b', fontWeight: 600, fontSize: '13px' }}>Diff Background Tester</span>
        <button
          onClick={() => setIsOpen(false)}
          style={{
            background: 'none',
            border: 'none',
            color: '#888',
            cursor: 'pointer',
            fontSize: '16px',
          }}
        >×</button>
      </div>

      <div style={{ marginBottom: '10px' }}>
        <div style={{
          color: '#aaa',
          fontSize: '11px',
          marginBottom: '6px'
        }}>
          Current: <span style={{ color: '#7eb8da' }}>{presets[currentPreset].name}</span>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={handlePrev}
            style={{
              flex: 1,
              padding: '6px 12px',
              background: '#3a464f',
              border: '1px solid #4a5568',
              borderRadius: '4px',
              color: '#e0e0e8',
              cursor: 'pointer',
            }}
          >← Prev</button>
          <button
            onClick={handleNext}
            style={{
              flex: 1,
              padding: '6px 12px',
              background: '#3a464f',
              border: '1px solid #4a5568',
              borderRadius: '4px',
              color: '#e0e0e8',
              cursor: 'pointer',
            }}
          >Next →</button>
        </div>
      </div>

      <div style={{
        maxHeight: '200px',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
      }}>
        {presets.map((preset, index) => (
          <button
            key={preset.name}
            onClick={() => handlePresetClick(index)}
            style={{
              padding: '6px 10px',
              background: index === currentPreset ? '#4a5568' : '#2d3748',
              border: index === currentPreset ? '1px solid #d4a84b' : '1px solid #3a464f',
              borderRadius: '4px',
              color: index === currentPreset ? '#d4a84b' : '#ccc',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: '12px',
            }}
          >
            {preset.name}
          </button>
        ))}
      </div>

      {/* White text toggle */}
      <div style={{
        marginTop: '10px',
        paddingTop: '8px',
        borderTop: '1px solid #4a5568',
      }}>
        <button
          onClick={() => setWhiteText(!whiteText)}
          style={{
            width: '100%',
            padding: '6px 10px',
            background: whiteText ? '#4a5568' : '#2d3748',
            border: whiteText ? '1px solid #d4a84b' : '1px solid #3a464f',
            borderRadius: '4px',
            color: whiteText ? '#d4a84b' : '#ccc',
            cursor: 'pointer',
            textAlign: 'left',
            fontSize: '12px',
          }}
        >
          {whiteText ? '✓ ' : ''}White text on add/del
        </button>
      </div>

      <div style={{
        marginTop: '8px',
        color: '#666',
        fontSize: '10px'
      }}>
        Press F9 to toggle | ← → to cycle
      </div>
    </div>
  );
}
