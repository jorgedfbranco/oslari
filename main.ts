import { app, BrowserWindow, ipcMain, dialog, shell, Menu, MenuItemConstructorOptions } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { spawn } from 'child_process';
import { GitService, REWRITE_METHODS, ProgressCallback } from './src/git-service';
import { parseGitDiff } from './src/diff-parser';
import type { RewriteMethod, Settings } from './src/types';

// Get version from package.json
// eslint-disable-next-line @typescript-eslint/no-var-requires
const packageJson = require('../package.json');
const APP_VERSION: string = packageJson.version;
const APP_NAME = 'Oslari';

// Auto-updater (only in production builds)
interface AutoUpdater {
  autoDownload: boolean;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  on: (event: string, callback: Function) => void;
  checkForUpdates: () => Promise<unknown>;
  downloadUpdate: () => void;
  quitAndInstall: () => void;
}

let autoUpdater: AutoUpdater | null = null;
if (app.isPackaged) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    autoUpdater = require('electron-updater').autoUpdater;
    if (autoUpdater) {
      autoUpdater.autoDownload = false;
    }
  } catch (e) {
    const error = e as Error;
    console.log('Auto-updater not available:', error.message);
  }
}

let mainWindow: BrowserWindow | null = null;
let gitService: GitService | null = null;
let recentRepositories: string[] = [];
const userDataPath = app.getPath('userData');
const recentReposFile = path.join(userDataPath, 'recent-repos.json');

// Check for --dev flag in command line arguments
const isDevMode = process.argv.includes('--dev');

// Settings
interface AppSettings extends Settings {
  autoDeleteEmptyCommits: boolean;
  showFullCommitHashes: boolean;
  rewriteMethod: RewriteMethod;
  preserveOriginalAuthor: boolean;
  diffWhiteText: boolean;
  showWhitespace: boolean;
  grayOutBaseBranchCommits: boolean;
}

const defaultSettings: AppSettings = {
  autoDeleteEmptyCommits: false,
  showFullCommitHashes: false,
  rewriteMethod: 'cherry-pick',
  preserveOriginalAuthor: false,
  diffWhiteText: false,
  showWhitespace: true,
  grayOutBaseBranchCommits: true,
};
let settings: AppSettings = { ...defaultSettings };
const settingsFile = path.join(userDataPath, 'settings.json');

// Binary extensions configuration file
const binaryExtensionsFile = path.join(userDataPath, 'binary-extensions.json');

// Default binary extensions (used if config file doesn't exist)
const DEFAULT_BINARY_EXTENSIONS = [
  // Images
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.svg', '.tiff', '.tif', '.psd', '.raw', '.heif', '.heic',
  // Audio
  '.mp3', '.wav', '.flac', '.aac', '.ogg', '.wma', '.m4a', '.aiff',
  // Video
  '.mp4', '.avi', '.mkv', '.mov', '.wmv', '.flv', '.webm', '.m4v', '.mpeg', '.mpg',
  // Archives
  '.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.iso', '.dmg',
  // Executables/Libraries
  '.exe', '.dll', '.so', '.dylib', '.bin', '.app', '.msi', '.deb', '.rpm',
  // Documents
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
  // Fonts
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
  // Other binary
  '.class', '.jar', '.war', '.ear', '.pyc', '.pyo', '.o', '.obj', '.a', '.lib',
  '.db', '.sqlite', '.sqlite3', '.dat', '.sav',
  '.DS_Store', '.lock'
];

// Read binary extensions fresh from file (never cached)
function readBinaryExtensions(): string[] {
  try {
    if (fs.existsSync(binaryExtensionsFile)) {
      const data = fs.readFileSync(binaryExtensionsFile, 'utf8');
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed : DEFAULT_BINARY_EXTENSIONS;
    }
  } catch (error) {
    console.error('Failed to read binary extensions:', error);
  }
  // Create default file if it doesn't exist
  saveBinaryExtensions(DEFAULT_BINARY_EXTENSIONS);
  return DEFAULT_BINARY_EXTENSIONS;
}

// Save binary extensions to file
function saveBinaryExtensions(extensions: string[]): void {
  try {
    fs.writeFileSync(binaryExtensionsFile, JSON.stringify(extensions, null, 2));
  } catch (error) {
    console.error('Failed to save binary extensions:', error);
  }
}

// Add a binary extension to the list
function addBinaryExtension(extension: string): string[] {
  const ext = extension.startsWith('.') ? extension.toLowerCase() : '.' + extension.toLowerCase();
  const extensions = readBinaryExtensions();
  if (!extensions.includes(ext)) {
    extensions.push(ext);
    extensions.sort();
    saveBinaryExtensions(extensions);
  }
  return extensions;
}

// Remove a binary extension from the list
function removeBinaryExtension(extension: string): boolean {
  const ext = extension.startsWith('.') ? extension.toLowerCase() : '.' + extension.toLowerCase();
  const extensions = readBinaryExtensions();
  const index = extensions.indexOf(ext);
  if (index !== -1) {
    extensions.splice(index, 1);
    saveBinaryExtensions(extensions);
    return true;
  }
  return false;
}

// Panel visibility state (runtime only, not persisted)
interface PanelVisibility {
  commitsPanel: boolean;
  filterPanel: boolean;
  gitConsole: boolean;
}

let panelVisibility: PanelVisibility = {
  commitsPanel: true,
  filterPanel: true,
  gitConsole: false,
};

function loadSettings(): void {
  try {
    if (fs.existsSync(settingsFile)) {
      const data = fs.readFileSync(settingsFile, 'utf8');
      settings = { ...settings, ...JSON.parse(data) };
    }
  } catch (error) {
    console.error('Failed to load settings:', error);
  }
}

function saveSettings(): void {
  try {
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  } catch (error) {
    console.error('Failed to save settings:', error);
  }
}

// Git Log Logging
function sendGitLog(command: string, output: string, isError: boolean = false, duration: number | null = null): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('git-log', {
      command,
      output: output ? String(output).substring(0, 5000) : '',
      isError,
      duration,
      timestamp: new Date().toISOString(),
    });
  }
}

// Progress update for long operations
function sendProgress(message: string, progress: number | null): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('progress-update', { message, progress });
  }
}

// Load recent repositories from file
function loadRecentRepositories(): void {
  try {
    if (fs.existsSync(recentReposFile)) {
      const data = fs.readFileSync(recentReposFile, 'utf8');
      recentRepositories = JSON.parse(data);
    }
  } catch (error) {
    console.error('Error loading recent repositories:', error);
    recentRepositories = [];
  }
}

// Save recent repositories to file
function saveRecentRepositories(): void {
  try {
    fs.writeFileSync(recentReposFile, JSON.stringify(recentRepositories, null, 2));
  } catch (error) {
    console.error('Error saving recent repositories:', error);
  }
}

// Add a repository to recent list
function addToRecentRepositories(repoPath: string): void {
  recentRepositories = recentRepositories.filter(p => p !== repoPath);
  recentRepositories.unshift(repoPath);
  recentRepositories = recentRepositories.slice(0, 10);
  saveRecentRepositories();
  buildMenu();
}

// Remove a repository from recent list
function removeFromRecentRepositories(repoPath: string): void {
  recentRepositories = recentRepositories.filter(p => p !== repoPath);
  saveRecentRepositories();
  buildMenu();
}

// Build application menu
function buildMenu(): void {
  const recentMenu: MenuItemConstructorOptions[] =
    recentRepositories.length > 0
      ? recentRepositories.map(repoPath => ({
          label: repoPath,
          click: () => openRepositoryByPath(repoPath),
        }))
      : [{ label: 'No recent repositories', enabled: false }];

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Repositories',
      submenu: [
        {
          label: 'Open...',
          accelerator: 'CmdOrCtrl+O',
          click: () => mainWindow?.webContents.send('menu-open-repository'),
        },
        {
          label: 'Recent',
          submenu: recentMenu,
        },
        { type: 'separator' },
        {
          label: 'Current',
          enabled: !!gitService,
          submenu: [
            {
              label: 'Refresh',
              accelerator: 'CmdOrCtrl+R',
              click: () => mainWindow?.webContents.send('menu-refresh-repository'),
            },
            {
              label: 'Open in Explorer',
              accelerator: 'CmdOrCtrl+E',
              click: async () => {
                if (gitService) {
                  shell.openPath((gitService as unknown as { repoPath: string }).repoPath);
                }
              },
            },
            {
              label: 'Open Terminal Here',
              accelerator: 'CmdOrCtrl+T',
              click: () => {
                if (gitService) {
                  const repoPath = (gitService as unknown as { repoPath: string }).repoPath;
                  if (process.platform === 'win32') {
                    // Open Windows Terminal or cmd as fallback
                    spawn('cmd.exe', ['/c', 'start', 'cmd.exe'], {
                      cwd: repoPath,
                      detached: true,
                      stdio: 'ignore',
                    }).unref();
                  } else if (process.platform === 'darwin') {
                    // Open Terminal.app on macOS
                    spawn('open', ['-a', 'Terminal', repoPath], {
                      detached: true,
                      stdio: 'ignore',
                    }).unref();
                  } else {
                    // Linux - try common terminal emulators
                    const terminals = ['gnome-terminal', 'konsole', 'xterm'];
                    for (const term of terminals) {
                      try {
                        spawn(term, [], {
                          cwd: repoPath,
                          detached: true,
                          stdio: 'ignore',
                        }).unref();
                        break;
                      } catch {
                        // Try next terminal
                      }
                    }
                  }
                }
              },
            },
            { type: 'separator' },
            {
              label: 'Close Repository',
              accelerator: 'CmdOrCtrl+W',
              click: () => {
                gitService = null;
                buildMenu();
                mainWindow?.webContents.send('menu-close-repository');
              },
            },
          ],
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        {
          label: 'Undo',
          accelerator: 'CmdOrCtrl+Z',
          enabled: !!gitService,
          click: () => mainWindow?.webContents.send('menu-undo'),
        },
        {
          label: 'Redo',
          accelerator: 'CmdOrCtrl+Shift+Z',
          enabled: !!gitService,
          click: () => mainWindow?.webContents.send('menu-redo'),
        },
        { type: 'separator' },
        {
          label: 'Show Operations History...',
          enabled: !!gitService,
          click: () => mainWindow?.webContents.send('menu-show-history'),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Show Commits Panel',
          type: 'checkbox',
          checked: panelVisibility.commitsPanel,
          accelerator: 'CmdOrCtrl+B',
          click: (menuItem) => {
            panelVisibility.commitsPanel = menuItem.checked;
            mainWindow?.webContents.send('menu-set-left-panel', menuItem.checked);
          },
        },
        {
          label: 'Show Filter Panel',
          type: 'checkbox',
          checked: panelVisibility.filterPanel,
          accelerator: 'CmdOrCtrl+Shift+F',
          click: (menuItem) => {
            panelVisibility.filterPanel = menuItem.checked;
            mainWindow?.webContents.send('menu-set-filter-panel', menuItem.checked);
          },
        },
        {
          label: 'Show Git Log',
          type: 'checkbox',
          checked: panelVisibility.gitConsole,
          accelerator: 'CmdOrCtrl+Shift+G',
          click: (menuItem) => {
            panelVisibility.gitConsole = menuItem.checked;
            mainWindow?.webContents.send('menu-set-console-panel', menuItem.checked);
          },
        },
        { type: 'separator' },
        {
          label: 'Show Full Commit Hashes',
          type: 'checkbox',
          checked: settings.showFullCommitHashes,
          click: (menuItem) => {
            settings.showFullCommitHashes = menuItem.checked;
            saveSettings();
            mainWindow?.webContents.send('settings-changed', settings);
          },
        },
        ],
    },
    {
      label: 'Options',
      submenu: [
        {
          label: 'Auto-delete Empty Commits After Rewriting',
          type: 'checkbox',
          checked: settings.autoDeleteEmptyCommits,
          click: (menuItem) => {
            settings.autoDeleteEmptyCommits = menuItem.checked;
            saveSettings();
          },
        },
        {
          label: 'Preserve Original Author When Rewriting',
          type: 'checkbox',
          checked: settings.preserveOriginalAuthor,
          click: (menuItem) => {
            settings.preserveOriginalAuthor = menuItem.checked;
            saveSettings();
          },
        },
        {
          label: 'Gray Out Base Branch Commits',
          type: 'checkbox',
          checked: settings.grayOutBaseBranchCommits,
          click: (menuItem) => {
            settings.grayOutBaseBranchCommits = menuItem.checked;
            saveSettings();
            mainWindow?.webContents.send('settings-changed', settings);
          },
        },
        { type: 'separator' },
        {
          label: 'Diff Display',
          submenu: [
            {
              label: 'Show Changes Only',
              accelerator: 'CmdOrCtrl+1',
              click: () => mainWindow?.webContents.send('menu-diff-changes-only'),
            },
            {
              label: 'Show Full File',
              accelerator: 'CmdOrCtrl+2',
              click: () => mainWindow?.webContents.send('menu-diff-full-file'),
            },
            { type: 'separator' },
            {
              label: 'Unified View',
              accelerator: 'CmdOrCtrl+3',
              click: () => mainWindow?.webContents.send('menu-diff-unified'),
            },
            {
              label: 'Inline View',
              accelerator: 'CmdOrCtrl+4',
              click: () => mainWindow?.webContents.send('menu-diff-inline'),
            },
            {
              label: 'Side by Side View',
              accelerator: 'CmdOrCtrl+5',
              click: () => mainWindow?.webContents.send('menu-diff-side-by-side'),
            },
            { type: 'separator' },
            {
              label: 'Line Numbers on Left',
              accelerator: 'CmdOrCtrl+L',
              click: () => mainWindow?.webContents.send('menu-diff-linenum-left'),
            },
            {
              label: 'Line Numbers on Right',
              accelerator: 'CmdOrCtrl+Shift+R',
              click: () => mainWindow?.webContents.send('menu-diff-linenum-right'),
            },
            { type: 'separator' },
            {
              label: 'Toggle Syntax Highlighting',
              accelerator: 'CmdOrCtrl+H',
              click: () => mainWindow?.webContents.send('menu-diff-syntax-highlight'),
            },
            { type: 'separator' },
            {
              label: 'White Text on Changes',
              type: 'checkbox',
              checked: settings.diffWhiteText,
              click: () => {
                settings.diffWhiteText = !settings.diffWhiteText;
                saveSettings();
                mainWindow?.webContents.send('settings-changed', settings);
                buildMenu();
              },
            },
            {
              label: 'Show Whitespace',
              type: 'checkbox',
              checked: settings.showWhitespace,
              click: () => {
                settings.showWhitespace = !settings.showWhitespace;
                saveSettings();
                mainWindow?.webContents.send('settings-changed', settings);
                buildMenu();
              },
            },
          ],
        },
        { type: 'separator' },
        {
          label: 'Edit Binary Extensions List...',
          click: () => {
            if (!fs.existsSync(binaryExtensionsFile)) {
              saveBinaryExtensions(DEFAULT_BINARY_EXTENSIONS);
            }
            shell.showItemInFolder(binaryExtensionsFile);
          },
        },
        { type: 'separator' },
        {
          label: 'Reset All Settings',
          click: async () => {
            const result = await dialog.showMessageBox(mainWindow!, {
              type: 'question',
              buttons: ['Cancel', 'Reset'],
              defaultId: 0,
              cancelId: 0,
              title: 'Reset Settings',
              message: 'Are you sure you want to reset all settings to their defaults?',
            });
            if (result.response === 1) {
              settings = { ...defaultSettings };
              saveSettings();
              mainWindow?.webContents.send('settings-changed', settings);
              buildMenu();
            }
          },
        },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Check for Updates...',
          click: () => checkForUpdates(false),
        },
        { type: 'separator' },
        {
          label: 'About',
          click: () => mainWindow?.webContents.send('menu-show-about'),
        },
      ],
    },
  ];

  // Add Dev menu in development builds or when --dev flag is passed
  if (!app.isPackaged || isDevMode) {
    template.push({
      label: 'Dev',
      submenu: [
        {
          label: 'Commits List Gradient',
          submenu: [
            { label: 'None', click: () => mainWindow?.webContents.send('set-commits-gradient', 'none') },
            { label: 'Subtle', click: () => mainWindow?.webContents.send('set-commits-gradient', 'subtle') },
            { label: 'Medium (Default)', click: () => mainWindow?.webContents.send('set-commits-gradient', 'medium') },
            { label: 'Strong', click: () => mainWindow?.webContents.send('set-commits-gradient', 'strong') },
            { label: 'Very Strong', click: () => mainWindow?.webContents.send('set-commits-gradient', 'very-strong') },
            { type: 'separator' },
            { label: 'Blue Tint', click: () => mainWindow?.webContents.send('set-commits-gradient', 'blue') },
            { label: 'Purple Tint', click: () => mainWindow?.webContents.send('set-commits-gradient', 'purple') },
            { label: 'Green Tint', click: () => mainWindow?.webContents.send('set-commits-gradient', 'green') },
            { type: 'separator' },
            { label: 'Radial', click: () => mainWindow?.webContents.send('set-commits-gradient', 'radial') },
            { label: 'Diagonal', click: () => mainWindow?.webContents.send('set-commits-gradient', 'diagonal') },
          ],
        },
        {
          label: 'Right Panel Gradient',
          submenu: [
            { label: 'None', click: () => mainWindow?.webContents.send('set-right-panel-gradient', 'none') },
            { label: 'Subtle', click: () => mainWindow?.webContents.send('set-right-panel-gradient', 'subtle') },
            { label: 'Medium (Default)', click: () => mainWindow?.webContents.send('set-right-panel-gradient', 'medium') },
            { label: 'Strong', click: () => mainWindow?.webContents.send('set-right-panel-gradient', 'strong') },
            { type: 'separator' },
            { label: 'Blue Tint', click: () => mainWindow?.webContents.send('set-right-panel-gradient', 'blue') },
            { label: 'Purple Tint', click: () => mainWindow?.webContents.send('set-right-panel-gradient', 'purple') },
            { label: 'Green Tint', click: () => mainWindow?.webContents.send('set-right-panel-gradient', 'green') },
          ],
        },
        {
          label: 'Diff Section Gradient',
          submenu: [
            { label: 'None', click: () => mainWindow?.webContents.send('set-diff-gradient', 'none') },
            { label: 'Subtle (Default)', click: () => mainWindow?.webContents.send('set-diff-gradient', 'subtle') },
            { label: 'Medium', click: () => mainWindow?.webContents.send('set-diff-gradient', 'medium') },
            { label: 'Strong', click: () => mainWindow?.webContents.send('set-diff-gradient', 'strong') },
            { type: 'separator' },
            { label: 'Blue Tint', click: () => mainWindow?.webContents.send('set-diff-gradient', 'blue') },
            { label: 'Purple Tint', click: () => mainWindow?.webContents.send('set-diff-gradient', 'purple') },
          ],
        },
        { type: 'separator' },
        {
          label: 'Color Tester (F9)',
          click: () => mainWindow?.webContents.send('toggle-color-tester'),
        },
        { type: 'separator' },
        {
          label: 'Rewrite Method',
          submenu: [
            {
              label: 'Cherry-pick (Original)',
              type: 'radio',
              checked: settings.rewriteMethod === 'cherry-pick',
              click: () => {
                settings.rewriteMethod = 'cherry-pick';
                saveSettings();
                if (gitService) gitService.setRewriteMethod('cherry-pick');
              },
            },
            {
              label: 'Fast-import',
              type: 'radio',
              checked: settings.rewriteMethod === 'fast-import',
              click: () => {
                settings.rewriteMethod = 'fast-import';
                saveSettings();
                if (gitService) gitService.setRewriteMethod('fast-import');
              },
            },
            {
              label: 'Plumbing (mktree/commit-tree)',
              type: 'radio',
              checked: settings.rewriteMethod === 'plumbing',
              click: () => {
                settings.rewriteMethod = 'plumbing';
                saveSettings();
                if (gitService) gitService.setRewriteMethod('plumbing');
              },
            },
          ],
        },
      ],
    });
  }

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 600,
    icon: path.join(__dirname, 'renderer', 'icon.svg'),
    title: `${APP_NAME} v${APP_VERSION}`,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: true,
    },
  });

  // Load from Vite dev server in development, or from built files in production
  const isDev = process.env.VITE_DEV_SERVER_URL;
  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL!);
  } else {
    mainWindow.loadFile(path.join(__dirname, 'renderer/index.html'));
  }

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12') {
      mainWindow?.webContents.toggleDevTools();
    }
  });
}

// Open repository by path (for recent repos)
async function openRepositoryByPath(repoPath: string): Promise<void> {
  try {
    gitService = new GitService(repoPath, sendGitLog, userDataPath);
    gitService.setRewriteMethod(settings.rewriteMethod || 'cherry-pick');
    gitService.setProgressCallback(sendProgress);
    const isRepo = await gitService.isGitRepository();

    if (!isRepo) {
      gitService = null;
      mainWindow?.webContents.send('repository-error', 'Selected folder is not a git repository');
      return;
    }

    const branches = await gitService.getBranches();
    const currentBranch = await gitService.getCurrentBranch();

    addToRecentRepositories(repoPath);

    await gitService.saveHeadSnapshot('Opened repository');

    mainWindow?.webContents.send('repository-opened', {
      success: true,
      path: repoPath,
      branches,
      currentBranch,
    });
  } catch (error) {
    gitService = null;
    const errorMessage = error instanceof Error ? error.message : String(error);
    mainWindow?.webContents.send('repository-error', errorMessage);
  }
}

// Auto-update setup
function setupAutoUpdater(): void {
  if (!autoUpdater) return;

  autoUpdater.on('checking-for-update', () => {
    console.log('Checking for updates...');
  });

  autoUpdater.on('update-available', async (info: { version: string }) => {
    console.log('Update available:', info.version);
    const result = await dialog.showMessageBox(mainWindow!, {
      type: 'info',
      title: 'Update Available',
      message: `A new version (${info.version}) is available. Would you like to download it now?`,
      buttons: ['Download', 'Later'],
      defaultId: 0,
      cancelId: 1,
    });
    if (result.response === 0) {
      autoUpdater?.downloadUpdate();
    }
  });

  autoUpdater.on('update-not-available', () => {
    console.log('No updates available');
  });

  autoUpdater.on('download-progress', (progress: { percent: number }) => {
    console.log(`Download progress: ${Math.round(progress.percent)}%`);
    if (mainWindow) {
      mainWindow.setProgressBar(progress.percent / 100);
    }
  });

  autoUpdater.on('update-downloaded', async () => {
    console.log('Update downloaded');
    if (mainWindow) {
      mainWindow.setProgressBar(-1);
    }
    const result = await dialog.showMessageBox(mainWindow!, {
      type: 'info',
      title: 'Update Ready',
      message: 'Update downloaded. The application will restart to install the update.',
      buttons: ['Restart Now', 'Later'],
      defaultId: 0,
      cancelId: 1,
    });
    if (result.response === 0) {
      autoUpdater?.quitAndInstall();
    }
  });

  autoUpdater.on('error', (err: Error) => {
    console.error('Auto-updater error:', err);
  });
}

function checkForUpdates(silent: boolean = false): void {
  if (!autoUpdater) {
    if (!silent) {
      dialog.showMessageBox(mainWindow!, {
        type: 'info',
        title: 'Updates',
        message: 'Auto-updates are only available in the packaged application.',
        buttons: ['OK'],
      });
    }
    return;
  }
  autoUpdater.checkForUpdates().catch((err: Error) => {
    if (!silent) {
      dialog.showMessageBox(mainWindow!, {
        type: 'error',
        title: 'Update Error',
        message: `Failed to check for updates: ${err.message}`,
        buttons: ['OK'],
      });
    }
  });
}

app.whenReady().then(async () => {
  loadRecentRepositories();
  loadSettings();
  buildMenu();
  createWindow();
  setupAutoUpdater();

  setTimeout(() => checkForUpdates(true), 5000);

  // Check for command line argument to open a repository
  const args = process.argv.slice(app.isPackaged ? 1 : 2);
  const repoPathArg = args.find(arg => !arg.startsWith('-') && !arg.startsWith('--'));
  if (repoPathArg && fs.existsSync(repoPathArg)) {
    // Wait for window to be ready, then open the repository
    mainWindow?.webContents.once('did-finish-load', () => {
      openRepositoryByPath(repoPathArg);
    });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handlers

ipcMain.handle('set-title', (_event, title: string) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setTitle(title);
  }
});

ipcMain.handle('get-app-info', () => {
  return { name: APP_NAME, version: APP_VERSION };
});

ipcMain.handle('get-settings', () => {
  return settings;
});

// Binary extensions IPC handlers
ipcMain.handle('get-binary-extensions', () => {
  // Always read fresh from file, never cached
  return readBinaryExtensions();
});

ipcMain.handle('add-binary-extension', (_event, extension: string) => {
  return addBinaryExtension(extension);
});

ipcMain.handle('remove-binary-extension', (_event, extension: string) => {
  return removeBinaryExtension(extension);
});

ipcMain.handle('open-binary-extensions-file', () => {
  // Ensure the file exists
  if (!fs.existsSync(binaryExtensionsFile)) {
    saveBinaryExtensions(DEFAULT_BINARY_EXTENSIONS);
  }
  shell.showItemInFolder(binaryExtensionsFile);
});

ipcMain.handle('get-binary-extensions-path', () => {
  return binaryExtensionsFile;
});

// File icon cache by extension
const fileIconCache = new Map<string, string>();

ipcMain.handle('get-file-icon', async (_event, extension: string): Promise<string | null> => {
  // Normalize extension
  const ext = extension.startsWith('.') ? extension.toLowerCase() : '.' + extension.toLowerCase();

  // Check cache first
  if (fileIconCache.has(ext)) {
    return fileIconCache.get(ext)!;
  }

  try {
    // On Windows, use a full path in temp directory for better icon resolution
    const tempDir = app.getPath('temp');
    const dummyPath = path.join(tempDir, `icon_dummy${ext}`);
    const icon = await app.getFileIcon(dummyPath, { size: 'small' });
    const dataUrl = icon.toDataURL();

    // Cache the result
    fileIconCache.set(ext, dataUrl);
    return dataUrl;
  } catch (error) {
    console.error('Failed to get file icon for', ext, error);
    return null;
  }
});

ipcMain.handle('get-recent-repositories', () => {
  return recentRepositories;
});

ipcMain.handle('remove-from-recent-repositories', (_event, repoPath: string) => {
  removeFromRecentRepositories(repoPath);
});

ipcMain.handle('open-repository-path', async (_event, repoPath: string) => {
  try {
    gitService = new GitService(repoPath, sendGitLog, userDataPath);
    gitService.setRewriteMethod(settings.rewriteMethod || 'cherry-pick');
    gitService.setProgressCallback(sendProgress);
    const isRepo = await gitService.isGitRepository();

    if (!isRepo) {
      gitService = null;
      return { success: false, error: 'Selected folder is not a git repository' };
    }

    const branches = await gitService.getBranches();
    const currentBranch = await gitService.getCurrentBranch();

    addToRecentRepositories(repoPath);

    await gitService.saveHeadSnapshot('Opened repository');

    return {
      success: true,
      path: repoPath,
      branches,
      currentBranch,
    };
  } catch (error) {
    gitService = null;
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('set-panel-visibility', (_event, panel: string, visible: boolean) => {
  if (panel === 'commitsPanel') {
    panelVisibility.commitsPanel = visible;
  } else if (panel === 'filterPanel') {
    panelVisibility.filterPanel = visible;
  } else if (panel === 'gitConsole') {
    panelVisibility.gitConsole = visible;
  }
  buildMenu();
});

ipcMain.handle('open-repository', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openDirectory'],
    title: 'Select Git Repository',
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { success: false, canceled: true };
  }

  const repoPath = result.filePaths[0];

  try {
    gitService = new GitService(repoPath, sendGitLog, userDataPath);
    gitService.setRewriteMethod(settings.rewriteMethod || 'cherry-pick');
    gitService.setProgressCallback(sendProgress);
    const isRepo = await gitService.isGitRepository();

    if (!isRepo) {
      gitService = null;
      return { success: false, error: 'Selected folder is not a git repository' };
    }

    const branches = await gitService.getBranches();
    const currentBranch = await gitService.getCurrentBranch();

    addToRecentRepositories(repoPath);

    await gitService.saveHeadSnapshot('Opened repository');

    return {
      success: true,
      path: repoPath,
      branches,
      currentBranch,
    };
  } catch (error) {
    gitService = null;
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('open-repo-in-explorer', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    shell.openPath((gitService as unknown as { repoPath: string }).repoPath);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('open-external-link', async (_event, url: string) => {
  try {
    await shell.openExternal(url);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('open-path-in-explorer', async (_event, folderPath: string) => {
  try {
    await shell.openPath(folderPath);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('get-commits', async (_event, branch: string, baseBranch: string | null = null) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const commits = await gitService.getCommits(branch, 100, baseBranch);
    return { success: true, commits };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('get-default-base-branch', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const baseBranch = await gitService.getDefaultBaseBranch();
    return { success: true, baseBranch };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('get-commit-files', async (_event, commitHash: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const files = await gitService.getCommitFiles(commitHash);
    return { success: true, files };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('get-file-diff', async (_event, commitHash: string, filePath: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const rawDiff = await gitService.getFileDiff(commitHash, filePath);
    const diff = parseGitDiff(rawDiff, filePath);
    return { success: true, diff };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('get-file-contents', async (_event, commitHash: string, filePath: string, fileStatus: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const contents = await gitService.getFileContents(commitHash, filePath, fileStatus);
    return { success: true, ...contents };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('edit-commit-message', async (_event, commitHash: string, newMessage: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.editCommitMessage(commitHash, newMessage);
    gitService.clearRedoStack();
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

// Helper function to optionally delete empty commits after rewrite operations
async function autoDeleteEmptyIfEnabled(): Promise<{ deleted: number; hashes: string[] }> {
  if (settings.autoDeleteEmptyCommits && gitService) {
    try {
      const result = await gitService.deleteEmptyCommits();
      return result;
    } catch (error) {
      console.error('Failed to auto-delete empty commits:', error);
    }
  }
  return { deleted: 0, hashes: [] };
}

ipcMain.handle('squash-commits', async (_event, commitHashes: string[], message: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.squashCommits(commitHashes, message);
    gitService.clearRedoStack();
    const autoDeleted = await autoDeleteEmptyIfEnabled();
    return { success: true, autoDeleted };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('reorder-commits', async (_event, commitOrder: string[]) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.reorderCommits(commitOrder);
    gitService.clearRedoStack();
    const autoDeleted = await autoDeleteEmptyIfEnabled();
    return { success: true, autoDeleted };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('checkout-branch', async (_event, branch: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.checkoutBranch(branch);
    gitService.clearHeadHistory();
    gitService.clearRedoStack();
    await gitService.saveHeadSnapshot(`Switched to branch ${branch}`);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('open-in-explorer', async (_event, filePath: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const repoPath = (gitService as unknown as { repoPath: string }).repoPath;
    const fullPath = path.join(repoPath, filePath);
    shell.showItemInFolder(fullPath);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('open-file', async (_event, filePath: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const repoPath = (gitService as unknown as { repoPath: string }).repoPath;
    const fullPath = path.join(repoPath, filePath);
    await shell.openPath(fullPath);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('open-folder-in-explorer', async (_event, filePath: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const repoPath = (gitService as unknown as { repoPath: string }).repoPath;
    const fullPath = path.join(repoPath, filePath);
    const folderPath = path.dirname(fullPath);
    shell.openPath(folderPath);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('check-file-exists', async (_event, filePath: string) => {
  if (!gitService) {
    return { fileExists: false, folderExists: false };
  }

  try {
    const repoPath = (gitService as unknown as { repoPath: string }).repoPath;
    const fullPath = path.join(repoPath, filePath);
    const folderPath = path.dirname(fullPath);
    const fileExists = fs.existsSync(fullPath);
    const folderExists = fs.existsSync(folderPath);
    return { fileExists, folderExists };
  } catch {
    return { fileExists: false, folderExists: false };
  }
});

ipcMain.handle('insert-empty-commit', async (_event, commitHash: string, position: 'before' | 'after', message: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.insertEmptyCommit(commitHash, position, message);
    gitService.clearRedoStack();
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('delete-commits', async (_event, commitHashes: string[]) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.deleteCommits(commitHashes);
    gitService.clearRedoStack();
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('is-rebase-in-progress', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const inProgress = gitService.isRebaseInProgress();
    return { success: true, inProgress };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('abort-rebase', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.abortRebase();
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

// Edit commit mode handlers
ipcMain.handle('start-edit-commit', async (_event, commitHash: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const result = await gitService.startEditCommit(commitHash);
    return { success: true, ...result };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('finish-edit-commit', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.finishEditCommit();
    gitService.clearRedoStack();
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('cancel-edit-commit', async (_event, originalHead: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.cancelEditCommit(originalHead);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

interface MoveChangesData {
  sourceCommit?: string;
  targetCommit: string;
  file?: string;
  files?: string[];
  fileChanges?: Array<{ file: string; changes?: unknown[] }>;
  branch: string;
  changes?: unknown[];
  sources?: Array<{ sourceCommit: string; fileChanges: Array<{ file: string; changes?: unknown[] }> }>;
}

ipcMain.handle('move-changes', async (_event, patchData: MoveChangesData) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.moveChanges({ ...patchData, preserveOriginalAuthor: settings.preserveOriginalAuthor } as Parameters<typeof gitService.moveChanges>[0]);
    gitService.clearRedoStack();
    const autoDeleted = await autoDeleteEmptyIfEnabled();
    return { success: true, autoDeleted };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('delete-empty-commits', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const result = await gitService.deleteEmptyCommits();
    gitService.clearRedoStack();
    return { success: true, ...result };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('get-rewrite-method', () => {
  return settings.rewriteMethod || 'cherry-pick';
});

ipcMain.handle('set-rewrite-method', (_event, method: string) => {
  const validMethods = ['cherry-pick', 'fast-import', 'plumbing'];
  if (!validMethods.includes(method)) {
    return { success: false, error: `Invalid method: ${method}` };
  }

  settings.rewriteMethod = method as RewriteMethod;
  saveSettings();

  if (gitService) {
    gitService.setRewriteMethod(method as RewriteMethod);
  }

  return { success: true };
});

ipcMain.handle('get-rewrite-methods', () => {
  return [
    { value: 'cherry-pick', label: 'Cherry-pick (Original)', description: 'Uses git cherry-pick - slower but more compatible' },
    { value: 'fast-import', label: 'Fast-import', description: 'Uses git fast-import stream - faster for most operations' },
    { value: 'plumbing', label: 'Plumbing', description: 'Uses git plumbing commands (mktree/commit-tree) - direct object manipulation' },
  ];
});

ipcMain.handle('get-head-history', async (_event, limit: number = 20) => {
  if (!gitService) {
    console.log('[IPC] get-head-history: No repository opened');
    return { success: false, error: 'No repository opened' };
  }

  try {
    const history = gitService.getHeadHistory(limit);
    console.log('[IPC] get-head-history: Returning', history.length, 'entries');
    return { success: true, history };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error('[IPC] get-head-history error:', errorMessage);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('restore-head', async (_event, hash: string) => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    await gitService.restoreHead(hash);
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('get-redo-stack', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened', stack: [] };
  }

  try {
    const stack = gitService.getRedoStack();
    return { success: true, stack };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage, stack: [] };
  }
});

ipcMain.handle('redo', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    const result = await gitService.redo();
    if (!result) {
      return { success: false, error: 'Nothing to redo' };
    }
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});

ipcMain.handle('clear-redo-stack', async () => {
  if (!gitService) {
    return { success: false, error: 'No repository opened' };
  }

  try {
    gitService.clearRedoStack();
    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
});
