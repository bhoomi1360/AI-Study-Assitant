import { app, BrowserWindow, globalShortcut, ipcMain, screen, desktopCapturer } from 'electron';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { AIService } from './ai';

// Load environment variables from .env file at the workspace root
dotenv.config();

const aiService = new AIService();
let mainWindow: BrowserWindow | null = null;

async function captureScreenshot(window: BrowserWindow) {
  try {
    // Hide the window before taking the screenshot so the panel itself is not in the image
    const wasVisible = window.isVisible();
    if (wasVisible) {
      window.hide();
      // Wait a moment to ensure the OS has finished hiding the window
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    const primaryDisplay = screen.getPrimaryDisplay();
    const { width, height } = primaryDisplay.bounds;

    // Cap the thumbnail at 1280px wide to keep the base64 payload under API limits.
    // Vision APIs work best with images in the 800–1280px range.
    const maxWidth = 1280;
    const scale = Math.min(1, maxWidth / width);
    const thumbWidth = Math.round(width * scale);
    const thumbHeight = Math.round(height * scale);

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: thumbWidth,
        height: thumbHeight,
      },
    });

    // Restore window visibility after capture
    if (wasVisible) {
      window.show();
      window.focus();
    }

    if (sources.length > 0) {
      const primarySource = sources[0];
      const dataUrl = primarySource.thumbnail.toDataURL();

      if (window && !window.isDestroyed()) {
        // Send screenshot to renderer — AI analysis is now user-triggered via button
        window.webContents.send('screenshot-captured', dataUrl);
      }
    }
  } catch (error) {
    console.error('Failed to capture screenshot:', error);
  }
}

function createWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { workArea } = primaryDisplay;
  const panelWidth = 400;

  mainWindow = new BrowserWindow({
    width: panelWidth,
    height: workArea.height,
    x: workArea.x + workArea.width - panelWidth,
    y: workArea.y,
    alwaysOnTop: true,
    frame: false,
    resizable: true,
    show: false,
    backgroundColor: '#121214',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenu(null);

  const isDev = !app.isPackaged;
  if (isDev) {
    const loadDevServer = () => {
      mainWindow?.loadURL('http://localhost:3000').catch(() => {
        console.log('Next.js dev server not ready, retrying in 1s...');
        setTimeout(loadDevServer, 1000);
      });
    };
    loadDevServer();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../out/index.html')).catch((err) => {
      console.error('Failed to load index.html:', err);
    });
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  // Register Ctrl + Shift + A global shortcut
  const shortcut = 'CommandOrControl+Shift+A';
  const isRegistered = globalShortcut.register(shortcut, () => {
    if (mainWindow) {
      captureScreenshot(mainWindow);
    }
  });

  if (!isRegistered) {
    console.error(`Failed to register global shortcut: ${shortcut}`);
  } else {
    console.log(`Successfully registered global shortcut: ${shortcut}`);
  }

  // User-triggered AI analysis: renderer sends the dataUrl to analyze
  // (either full screenshot or cropped region) plus optional custom settings
  ipcMain.on('trigger-analysis', (_, { dataUrl, customSettings }: { dataUrl: string; customSettings?: { apiKey?: string; model?: string } }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;

    mainWindow.webContents.send('analysis-status', { type: 'loading' });

    aiService
      .analyzeScreenshot(dataUrl, customSettings)
      .then((result) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('analysis-status', { type: 'success', data: result });
        }
      })
      .catch((err: any) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('analysis-status', {
            type: 'error',
            error: err?.message || 'Vision AI analysis failed.',
          });
        }
      });
  });

  // Follow-up chat handler
  ipcMain.on('trigger-chat-follow-up', (_, { messages, customSettings }: { messages: any[]; customSettings?: { apiKey?: string; model?: string } }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;

    mainWindow.webContents.send('chat-follow-up-status', { type: 'loading' });

    aiService
      .chatFollowUp(messages, customSettings)
      .then((content) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('chat-follow-up-status', { type: 'success', content });
        }
      })
      .catch((err: any) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('chat-follow-up-status', {
            type: 'error',
            error: err?.message || 'Chat follow-up failed.',
          });
        }
      });
  });

  // IPC calls for custom title bar controls
  ipcMain.on('window-close', () => {
    if (mainWindow) mainWindow.close();
  });

  ipcMain.on('window-minimize', () => {
    if (mainWindow) mainWindow.minimize();
  });

  ipcMain.on('set-streamproof', (_event, enable: boolean) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setContentProtection(enable);
      mainWindow.setSkipTaskbar(enable);
    }
  });
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
