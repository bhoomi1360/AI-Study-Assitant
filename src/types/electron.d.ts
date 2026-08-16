export interface AnalysisResult {
  answer: string;
  summary: string;
  keyPoints: string[];
  detectedType:
    | 'direct_question'
    | 'mcq'
    | 'fill_in_the_blank'
    | 'problem_solving'
    | 'interview_question'
    | 'exam_question'
    | 'programming'
    | 'general';
}

export type AnalysisStatus =
  | { type: 'idle' }
  | { type: 'loading' }
  | { type: 'success'; data: AnalysisResult }
  | { type: 'error'; error: string };

export type ChatFollowUpStatus =
  | { type: 'idle' }
  | { type: 'loading' }
  | { type: 'success'; content: string }
  | { type: 'error'; error: string };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface IElectronAPI {
  onScreenshotCaptured: (callback: (dataUrl: string) => void) => () => void;
  onAnalysisStatus: (callback: (status: AnalysisStatus) => void) => () => void;
  onChatFollowUpStatus: (callback: (status: ChatFollowUpStatus) => void) => () => void;
  triggerAnalysis: (dataUrl: string, customSettings?: { apiKey?: string; model?: string }) => void;
  triggerChatFollowUp: (messages: any[], customSettings?: { apiKey?: string; model?: string }) => void;
  closeWindow: () => void;
  minimizeWindow: () => void;
  setStreamproof: (enable: boolean) => void;
}

declare global {
  interface Window {
    electronAPI: IElectronAPI;
  }
}
