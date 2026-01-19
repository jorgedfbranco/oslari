import React, { useCallback } from 'react';
import { Modal } from './Modal';
import { useApp } from '../context';
import { useGitAPI } from '../hooks';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AboutModal({ isOpen, onClose }: AboutModalProps) {
  const { state } = useApp();
  const gitAPI = useGitAPI();

  const handleGitHubClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    gitAPI.openExternalLink('https://github.com/jorgedfbranco/oslari');
  }, [gitAPI]);

  const handleLinkedInClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    gitAPI.openExternalLink('https://linkedin.com/in/jorgedfbranco');
  }, [gitAPI]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={onClose}
      title="About Oslari"
      className="about-content"
    >
      <div className="about-body">
        <img src="icon.svg" alt="Oslari" className="about-logo" />
        <h2>Oslari</h2>
        <p className="about-version">Version {state.appInfo.version}</p>
        <p className="about-description">A visual tool for rewriting Git history</p>
        <div className="about-links">
          <a href="#" className="about-link" onClick={handleGitHubClick}>
            <span className="about-link-icon">&#x1F4BB;</span>
            GitHub
          </a>
          <a href="#" className="about-link" onClick={handleLinkedInClick}>
            <span className="about-link-icon">&#x1F464;</span>
            LinkedIn
          </a>
        </div>
        <p className="about-author">Vibecoded by Jorge Branco</p>
      </div>
    </Modal>
  );
}
