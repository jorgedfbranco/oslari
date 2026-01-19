import type { HljsAPI, GitAPI } from '../../src/types/electron';

declare global {
  interface Window {
    hljs: HljsAPI;
    gitAPI: GitAPI;
  }
}

export {};
