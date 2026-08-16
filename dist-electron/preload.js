"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('electronAPI', {
    onScreenshotCaptured: (callback) => {
        const subscription = (_event, dataUrl) => callback(dataUrl);
        electron_1.ipcRenderer.on('screenshot-captured', subscription);
        return () => {
            electron_1.ipcRenderer.removeListener('screenshot-captured', subscription);
        };
    },
    onAnalysisStatus: (callback) => {
        const subscription = (_event, status) => callback(status);
        electron_1.ipcRenderer.on('analysis-status', subscription);
        return () => {
            electron_1.ipcRenderer.removeListener('analysis-status', subscription);
        };
    },
    onChatFollowUpStatus: (callback) => {
        const subscription = (_event, status) => callback(status);
        electron_1.ipcRenderer.on('chat-follow-up-status', subscription);
        return () => {
            electron_1.ipcRenderer.removeListener('chat-follow-up-status', subscription);
        };
    },
    // Renderer triggers AI analysis on a specific image data URL
    triggerAnalysis: (dataUrl, customSettings) => electron_1.ipcRenderer.send('trigger-analysis', { dataUrl, customSettings }),
    triggerChatFollowUp: (messages, customSettings) => electron_1.ipcRenderer.send('trigger-chat-follow-up', { messages, customSettings }),
    closeWindow: () => electron_1.ipcRenderer.send('window-close'),
    minimizeWindow: () => electron_1.ipcRenderer.send('window-minimize'),
    setStreamproof: (enable) => electron_1.ipcRenderer.send('set-streamproof', enable),
});
