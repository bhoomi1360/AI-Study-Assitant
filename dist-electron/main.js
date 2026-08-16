"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path = __importStar(require("path"));
const dotenv = __importStar(require("dotenv"));
const ai_1 = require("./ai");
// Load environment variables from .env file at the workspace root
dotenv.config();
const aiService = new ai_1.AIService();
let mainWindow = null;
async function captureScreenshot(window) {
    try {
        // Hide the window before taking the screenshot so the panel itself is not in the image
        const wasVisible = window.isVisible();
        if (wasVisible) {
            window.hide();
            // Wait a moment to ensure the OS has finished hiding the window
            await new Promise((resolve) => setTimeout(resolve, 150));
        }
        const primaryDisplay = electron_1.screen.getPrimaryDisplay();
        const { width, height } = primaryDisplay.bounds;
        // Cap the thumbnail at 1280px wide to keep the base64 payload under API limits.
        // Vision APIs work best with images in the 800–1280px range.
        const maxWidth = 1280;
        const scale = Math.min(1, maxWidth / width);
        const thumbWidth = Math.round(width * scale);
        const thumbHeight = Math.round(height * scale);
        const sources = await electron_1.desktopCapturer.getSources({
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
    }
    catch (error) {
        console.error('Failed to capture screenshot:', error);
    }
}
function createWindow() {
    const primaryDisplay = electron_1.screen.getPrimaryDisplay();
    const { workArea } = primaryDisplay;
    const panelWidth = 400;
    mainWindow = new electron_1.BrowserWindow({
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
    const isDev = !electron_1.app.isPackaged;
    if (isDev) {
        const loadDevServer = () => {
            mainWindow?.loadURL('http://localhost:3000').catch(() => {
                console.log('Next.js dev server not ready, retrying in 1s...');
                setTimeout(loadDevServer, 1000);
            });
        };
        loadDevServer();
    }
    else {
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
electron_1.app.whenReady().then(() => {
    createWindow();
    // Register Ctrl + Shift + A global shortcut
    const shortcut = 'CommandOrControl+Shift+A';
    const isRegistered = electron_1.globalShortcut.register(shortcut, () => {
        if (mainWindow) {
            captureScreenshot(mainWindow);
        }
    });
    if (!isRegistered) {
        console.error(`Failed to register global shortcut: ${shortcut}`);
    }
    else {
        console.log(`Successfully registered global shortcut: ${shortcut}`);
    }
    // User-triggered AI analysis: renderer sends the dataUrl to analyze
    // (either full screenshot or cropped region) plus optional custom settings
    electron_1.ipcMain.on('trigger-analysis', (_, { dataUrl, customSettings }) => {
        if (!mainWindow || mainWindow.isDestroyed())
            return;
        mainWindow.webContents.send('analysis-status', { type: 'loading' });
        aiService
            .analyzeScreenshot(dataUrl, customSettings)
            .then((result) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('analysis-status', { type: 'success', data: result });
            }
        })
            .catch((err) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('analysis-status', {
                    type: 'error',
                    error: err?.message || 'Vision AI analysis failed.',
                });
            }
        });
    });
    // Follow-up chat handler
    electron_1.ipcMain.on('trigger-chat-follow-up', (_, { messages, customSettings }) => {
        if (!mainWindow || mainWindow.isDestroyed())
            return;
        mainWindow.webContents.send('chat-follow-up-status', { type: 'loading' });
        aiService
            .chatFollowUp(messages, customSettings)
            .then((content) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('chat-follow-up-status', { type: 'success', content });
            }
        })
            .catch((err) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('chat-follow-up-status', {
                    type: 'error',
                    error: err?.message || 'Chat follow-up failed.',
                });
            }
        });
    });
    // IPC calls for custom title bar controls
    electron_1.ipcMain.on('window-close', () => {
        if (mainWindow)
            mainWindow.close();
    });
    electron_1.ipcMain.on('window-minimize', () => {
        if (mainWindow)
            mainWindow.minimize();
    });
    electron_1.ipcMain.on('set-streamproof', (_event, enable) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.setContentProtection(enable);
            mainWindow.setSkipTaskbar(enable);
        }
    });
});
electron_1.app.on('activate', () => {
    if (electron_1.BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
electron_1.app.on('will-quit', () => {
    electron_1.globalShortcut.unregisterAll();
});
