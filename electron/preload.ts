import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  onScreenshotCaptured: (callback: (dataUrl: string) => void) => {
    const subscription = (_event: any, dataUrl: string) => callback(dataUrl);
    ipcRenderer.on('screenshot-captured', subscription);
    return () => {
      ipcRenderer.removeListener('screenshot-captured', subscription);
    };
  },
  onAnalysisStatus: (callback: (status: any) => void) => {
    const subscription = (_event: any, status: any) => callback(status);
    ipcRenderer.on('analysis-status', subscription);
    return () => {
      ipcRenderer.removeListener('analysis-status', subscription);
    };
  },
  onChatFollowUpStatus: (callback: (status: any) => void) => {
    const subscription = (_event: any, status: any) => callback(status);
    ipcRenderer.on('chat-follow-up-status', subscription);
    return () => {
      ipcRenderer.removeListener('chat-follow-up-status', subscription);
    };
  },
  // Renderer triggers AI analysis on a specific image data URL
  triggerAnalysis: (dataUrl: string, customSettings?: { apiKey?: string; model?: string }) =>
    ipcRenderer.send('trigger-analysis', { dataUrl, customSettings }),
  triggerChatFollowUp: (messages: any[], customSettings?: { apiKey?: string; model?: string }) =>
    ipcRenderer.send('trigger-chat-follow-up', { messages, customSettings }),
  closeWindow: () => ipcRenderer.send('window-close'),
  minimizeWindow: () => ipcRenderer.send('window-minimize'),
  setStreamproof: (enable: boolean) => ipcRenderer.send('set-streamproof', enable),
});
