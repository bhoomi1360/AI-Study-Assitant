'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AnalysisStatus, ChatFollowUpStatus, ChatMessage, AnalysisResult } from '../types/electron';
import ScreenshotCropper from '@/components/ScreenshotCropper';

type DetectedQuestionType =
  | 'direct_question'
  | 'mcq'
  | 'fill_in_the_blank'
  | 'problem_solving'
  | 'interview_question'
  | 'exam_question'
  | 'programming'
  | 'general';

interface HistoryItem {
  id: string;
  screenshot: string; // the specific image analyzed (full or cropped)
  timestamp: number;
  summary: string;
  keyPoints: string[];
  answer: string;
  chat: ChatMessage[];
  mode: 'full' | 'crop';
  detectedType?: DetectedQuestionType;
}

interface AISettings {
  apiKey: string;
  model: string;
  streamproof: boolean;
}

const cleanLegacySummary = (summary: string, detectedType: string): string => {
  if (!summary) return 'General Content';
  
  // If it doesn't contain "screenshot", it's already a clean/short title, so leave it alone
  if (!summary.toLowerCase().includes('screenshot')) {
    return summary;
  }

  let topic = '';

  // 1. Try to extract from "on [Topic]" or "about [Topic]" if it mentions a question/MCQ/problem
  const onMatch = summary.match(/(?:question|mcq|problem|quiz)\s+on\s+([^.]+)/i);
  const aboutMatch = summary.match(/(?:question|mcq|problem|quiz)\s+about\s+([^.]+)/i);
  
  if (onMatch && onMatch[1]) {
    topic = onMatch[1].trim();
  } else if (aboutMatch && aboutMatch[1]) {
    topic = aboutMatch[1].trim();
  } else {
    // 2. Otherwise extract after verbs like shows, showing, presents, contains, features, depicts
    const verbMatch = summary.match(/(?:shows|showing|presents|contains|features|depicts|has)\s+(?:a|an|the)?\s*([^.]+)/i);
    if (verbMatch && verbMatch[1]) {
      topic = verbMatch[1].trim();
    }
  }

  if (topic) {
    // Remove trailing/leading punctuation
    topic = topic.replace(/[.,;:!]+$/, '').trim();

    // Clean up generic prefixes in topic
    topic = topic.replace(/^(a|an|the)\s+/i, '');
    topic = topic.replace(/^(multiple-choice question|mcq|question|code snippet|web page|screenshot|image of|view of)\s+(?:on|of|about|for|showing)\s+/i, '');
    
    // Capitalize each word properly
    topic = topic
      .split(/\s+/)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
      
    // Handle specific mappings for cleaner terms:
    topic = topic.replace(/Function Declaration/i, 'Function Analysis');
    
    // Make sure we suffix with MCQ or Question or Analysis based on type if not already present
    if (detectedType === 'mcq' && !topic.toLowerCase().includes('mcq')) {
      topic = `${topic} MCQ`;
    } else if (detectedType === 'programming' && !/analysis|code|function|query|program/i.test(topic)) {
      topic = `${topic} Analysis`;
    } else if (detectedType === 'direct_question' && !topic.toLowerCase().includes('question')) {
      topic = `${topic} Question`;
    }
  }

  // Final fallback or validation
  if (!topic || topic.length < 3) {
    switch (detectedType) {
      case 'mcq': return 'MCQ Question';
      case 'programming': return 'Programming Question';
      case 'direct_question': return 'Direct Question';
      case 'problem_solving': return 'Problem Solving';
      case 'fill_in_the_blank': return 'Fill in the Blank';
      case 'interview_question': return 'Interview Question';
      case 'exam_question': return 'Exam Question';
      default: return 'General Content';
    }
  }

  // Ensure it doesn't get too long
  const words = topic.split(/\s+/);
  if (words.length > 5) {
    return words.slice(0, 4).join(' ') + ' Question';
  }

  return topic;
};

export default function Home() {
  // Navigation State
  const [activeTab, setActiveTab] = useState<'new-analysis' | 'history' | 'settings'>('new-analysis');

  // Sidebar settings state (saved in localStorage)
  const [settings, setSettings] = useState<AISettings>({ apiKey: '', model: '', streamproof: false });
  const [tempApiKey, setTempApiKey] = useState('');
  const [tempModel, setTempModel] = useState('openai/gpt-4o-mini');
  const [tempStreamproof, setTempStreamproof] = useState(false);

  // Persistent History
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  // Active Session & Image State
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [analyzedImage, setAnalyzedImage] = useState<string | null>(null); // Image that was sent to AI
  const [capturedTime, setCapturedTime] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisStatus>({ type: 'idle' });
  const [analyzeMode, setAnalyzeMode] = useState<'full' | 'crop' | null>(null);

  // Chat follow-up state
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Success Toasts
  const [toast, setToast] = useState<string | null>(null);

  // Ref to automatically scroll chat to bottom
  const chatEndRef = useRef<HTMLDivElement>(null);

  // 1. Initial Load: Retrieve History & Settings
  useEffect(() => {
    if (typeof window !== 'undefined') {
      // Load settings
      const savedSettings = localStorage.getItem('screenshot_assistant_settings');
      if (savedSettings) {
        try {
          const parsed = JSON.parse(savedSettings) as AISettings;
          const streamproofVal = parsed.streamproof ?? false;
          setSettings({
            apiKey: parsed.apiKey || '',
            model: parsed.model || 'openai/gpt-4o-mini',
            streamproof: streamproofVal
          });
          setTempApiKey(parsed.apiKey || '');
          setTempModel(parsed.model || 'openai/gpt-4o-mini');
          setTempStreamproof(streamproofVal);
          
          // Apply streamproof settings immediately on startup
          if (typeof window !== 'undefined' && window.electronAPI && window.electronAPI.setStreamproof) {
            window.electronAPI.setStreamproof(streamproofVal);
          }
        } catch (e) {
          console.error('Error parsing settings:', e);
        }
      }

      // Load history
      const savedHistory = localStorage.getItem('screenshot_assistant_history');
      if (savedHistory) {
        try {
          const parsed = JSON.parse(savedHistory) as HistoryItem[];
          let mutated = false;
          const cleanedHistory = parsed.map(item => {
            const cleaned = cleanLegacySummary(item.summary, item.detectedType || 'general');
            if (cleaned !== item.summary) {
              mutated = true;
              return { ...item, summary: cleaned };
            }
            return item;
          });
          setHistory(cleanedHistory);
          if (mutated) {
            localStorage.setItem('screenshot_assistant_history', JSON.stringify(cleanedHistory));
          }
        } catch (e) {
          console.error('Error parsing history:', e);
        }
      }
    }
  }, []);

  // 2. Helper to Save History
  const saveHistory = (newHistory: HistoryItem[]) => {
    setHistory(newHistory);
    if (typeof window !== 'undefined') {
      localStorage.setItem('screenshot_assistant_history', JSON.stringify(newHistory));
    }
  };

  // 3. Electron IPC Registering
  useEffect(() => {
    if (typeof window !== 'undefined' && window.electronAPI) {
      // Screenshot captured listener
      const unsubscribeScreenshot = window.electronAPI.onScreenshotCaptured((dataUrl) => {
        setScreenshot(dataUrl);
        setAnalyzedImage(null);
        setAnalysis({ type: 'idle' });
        setAnalyzeMode(null);
        setActiveSessionId(null);
        setChatError(null);

        const now = new Date();
        setCapturedTime(
          now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        );

        // Auto transition to the capture tab
        setActiveTab('new-analysis');
      });

      // Initial analysis status listener
      const unsubscribeAnalysis = window.electronAPI.onAnalysisStatus((status) => {
        setAnalysis(status);

        // If the initial analysis completes successfully, save it to history
        if (status.type === 'success') {
          setChatError(null);
          // If we are starting a fresh session
          if (!activeSessionId && analyzedImage) {
            const newSessionId = String(Date.now());
            const newHistoryItem: HistoryItem = {
              id: newSessionId,
              screenshot: analyzedImage,
              timestamp: Date.now(),
              summary: status.data.summary,
              keyPoints: status.data.keyPoints,
              answer: status.data.answer,
              chat: [],
              mode: analyzeMode || 'full',
              detectedType: status.data.detectedType ?? 'general',
            };

            const updatedHistory = [newHistoryItem, ...history];
            saveHistory(updatedHistory);
            setActiveSessionId(newSessionId);
          } else if (activeSessionId) {
            // If regenerating an existing session
            const updatedHistory = history.map((item) => {
              if (item.id === activeSessionId) {
                return {
                  ...item,
                  summary: status.data.summary,
                  keyPoints: status.data.keyPoints,
                  answer: status.data.answer,
                  detectedType: status.data.detectedType ?? 'general',
                  chat: [], // clear follow-up chats on main prompt regeneration
                };
              }
              return item;
            });
            saveHistory(updatedHistory);
          }
        }
      });

      // Chat follow-up status listener
      const unsubscribeChatFollowUp = window.electronAPI.onChatFollowUpStatus((status) => {
        if (status.type === 'loading') {
          setChatLoading(true);
          setChatError(null);
        } else if (status.type === 'success') {
          setChatLoading(false);
          setChatError(null);

          if (activeSessionId) {
            const assistantMsg: ChatMessage = {
              id: String(Date.now() + 1),
              role: 'assistant',
              content: status.content,
              timestamp: Date.now(),
            };

            const updatedHistory = history.map((item) => {
              if (item.id === activeSessionId) {
                return {
                  ...item,
                  chat: [...item.chat, assistantMsg],
                };
              }
              return item;
            });
            saveHistory(updatedHistory);
          }
        } else if (status.type === 'error') {
          setChatLoading(false);
          setChatError(status.error);
        }
      });

      return () => {
        unsubscribeScreenshot();
        unsubscribeAnalysis();
        unsubscribeChatFollowUp();
      };
    }
  }, [screenshot, analyzedImage, analyzeMode, history, activeSessionId]);

  // Scroll to bottom of chat when messages or loading states change
  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [history, activeSessionId, chatLoading]);

  // 4. Initial Analysis Trigger
  const handleAnalyze = useCallback(
    (dataUrl: string, mode: 'full' | 'crop') => {
      if (typeof window !== 'undefined' && window.electronAPI) {
        setAnalyzeMode(mode);
        setAnalyzedImage(dataUrl);
        setAnalysis({ type: 'loading' });

        const customSettings = {
          apiKey: settings.apiKey.trim() || undefined,
          model: settings.model.trim() || undefined,
        };

        window.electronAPI.triggerAnalysis(dataUrl, customSettings);
      }
    },
    [settings]
  );

  // 5. Regenerate Action
  const handleRegenerate = useCallback(() => {
    if (analyzedImage && typeof window !== 'undefined' && window.electronAPI) {
      setAnalysis({ type: 'loading' });
      const customSettings = {
        apiKey: settings.apiKey.trim() || undefined,
        model: settings.model.trim() || undefined,
      };
      window.electronAPI.triggerAnalysis(analyzedImage, customSettings);
    }
  }, [analyzedImage, settings]);

  // 6. Follow-up Chat Trigger
  const handleSendChat = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!chatInput.trim() || chatLoading || !activeSessionId) return;

      const activeSession = history.find((h) => h.id === activeSessionId);
      if (!activeSession) return;

      const userMsg: ChatMessage = {
        id: String(Date.now()),
        role: 'user',
        content: chatInput,
        timestamp: Date.now(),
      };

      // 1. Instantly append to localized state for smooth UX
      const updatedHistory = history.map((item) => {
        if (item.id === activeSessionId) {
          return {
            ...item,
            chat: [...item.chat, userMsg],
          };
        }
        return item;
      });
      setHistory(updatedHistory);
      setChatInput('');
      setChatLoading(true);
      setChatError(null);

      // 2. Build multi-turn prompt context array
      const initialPrompt = `You are a helpful AI that analyzes screenshots.

Analyze this screenshot. Explain the content in simple language.
- If it contains a concept, teach it clearly.
- If it contains a question, answer it directly.
- If it contains technical content, explain it step by step.
- If it contains code, explain what the code does.

IMPORTANT: Respond ONLY with a valid JSON object — no markdown, no code fences, no extra text.
The JSON must have exactly these three fields:
{
  "summary": "A short, descriptive title (3-5 words maximum) identifying the main topic/subject of the content, e.g. 'Programming Languages MCQ', 'SQL Query Question', 'JavaScript Function Analysis', or 'Accounting Theory Question'. Do NOT write a sentence.",
  "keyPoints": ["point 1", "point 2", "point 3"],
  "answer": "A detailed explanation formatted in plain text. Use newlines for readability."
}`;

      const messages: any[] = [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: activeSession.screenshot } },
            { type: 'text', text: initialPrompt },
          ],
        },
        {
          role: 'assistant',
          // Pass the initial analysis as clean readable text, NOT JSON,
          // so the model understands it should reply in the same natural format.
          content: `Here is my analysis of the screenshot:

**Summary:** ${activeSession.summary}

**Key Points:**
${activeSession.keyPoints.map((p) => `- ${p}`).join('\n')}

**Explanation:**
${activeSession.answer}`,
        },
      ];

      // Add existing chat follow-ups (including the new user turn we just added)
      activeSession.chat.forEach((m) => {
        messages.push({
          role: m.role,
          content: m.content,
        });
      });
      messages.push({
        role: 'user',
        content: userMsg.content,
      });

      // 3. Trigger Electron IPC
      if (typeof window !== 'undefined' && window.electronAPI) {
        const customSettings = {
          apiKey: settings.apiKey.trim() || undefined,
          model: settings.model.trim() || undefined,
        };
        window.electronAPI.triggerChatFollowUp(messages, customSettings);
      }
    },
    [chatInput, chatLoading, activeSessionId, history, settings]
  );

  // 7. Clipboard Copy Helper
  const handleCopyText = (text: string, label: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => {
        setToast(`Copied ${label} to clipboard!`);
        setTimeout(() => setToast(null), 2000);
      });
    }
  };

  // 8. Delete History Item
  const handleDeleteHistory = (id: string, e: React.MouseEvent) => {
    e.stopPropagation(); // prevent opening the item
    const updatedHistory = history.filter((item) => item.id !== id);
    saveHistory(updatedHistory);

    if (activeSessionId === id) {
      setActiveSessionId(null);
      setScreenshot(null);
      setAnalyzedImage(null);
      setAnalysis({ type: 'idle' });
      setAnalyzeMode(null);
    }
  };

  // 9. Load History Item into Active Workspace
  const handleOpenHistory = (item: HistoryItem) => {
    setActiveSessionId(item.id);
    setScreenshot(item.screenshot);
    setAnalyzedImage(item.screenshot);
    setAnalyzeMode(item.mode);
    setAnalysis({
      type: 'success',
      data: {
        answer: item.answer,
        summary: item.summary,
        keyPoints: item.keyPoints,
        detectedType: item.detectedType ?? 'general',
      },
    });
    setChatError(null);
    setActiveTab('new-analysis');
  };

  // 10. Save Custom Settings
  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const newSettings: AISettings = {
      apiKey: tempApiKey.trim(),
      model: tempModel.trim(),
      streamproof: tempStreamproof,
    };
    setSettings(newSettings);
    if (typeof window !== 'undefined') {
      localStorage.setItem('screenshot_assistant_settings', JSON.stringify(newSettings));
      if (window.electronAPI && window.electronAPI.setStreamproof) {
        window.electronAPI.setStreamproof(tempStreamproof);
      }
    }
    setToast('Settings saved successfully!');
    setTimeout(() => setToast(null), 2000);
  };

  // Lightweight markdown parser for answers
  const parseMarkdown = (text: string) => {
    if (!text) return null;
    // Split on code fences first, preserving them as separate segments
    const segments = text.split(/(```[\s\S]*?```)/g);
    return segments.map((seg, segIdx) => {
      // Code fence block
      if (seg.startsWith('```')) {
        const firstNewline = seg.indexOf('\n');
        const lang = seg.slice(3, firstNewline).trim() || 'text';
        const code = seg.slice(firstNewline + 1, seg.lastIndexOf('```')).trim();
        return (
          <div key={segIdx} className="md-code-block">
            <div className="md-code-header">
              <span className="md-code-lang">{lang}</span>
              <button
                className="md-code-copy"
                onClick={() => handleCopyText(code, 'code')}
                title="Copy code"
              >
                Copy
              </button>
            </div>
            <pre className="md-pre"><code>{code}</code></pre>
          </div>
        );
      }
      // Regular text segment — process line-by-line
      return seg.split('\n').map((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return <li key={`${segIdx}-${idx}`} className="md-list-item">{parseInline(trimmed.substring(2))}</li>;
        }
        if (trimmed.startsWith('### ')) return <h4 key={`${segIdx}-${idx}`} className="md-h4">{parseInline(trimmed.substring(4))}</h4>;
        if (trimmed.startsWith('## '))  return <h3 key={`${segIdx}-${idx}`} className="md-h3">{parseInline(trimmed.substring(3))}</h3>;
        if (trimmed.startsWith('# '))   return <h2 key={`${segIdx}-${idx}`} className="md-h2">{parseInline(trimmed.substring(2))}</h2>;
        if (trimmed === '') return <div key={`${segIdx}-${idx}`} className="md-space" />;
        return <p key={`${segIdx}-${idx}`} className="md-p">{parseInline(line)}</p>;
      });
    });
  };

  const parseInline = (text: string) => {
    return text.split(/(\*\*.*?\*\*)/g).map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={i} className="md-strong">{part.slice(2, -2)}</strong>;
      }
      return part;
    });
  };

  // Detection badge config
  const DETECTION_BADGE_CONFIG: Record<DetectedQuestionType, { label: string; icon: string; cls: string }> = {
    direct_question:  { label: 'Question Detected',    icon: '?',  cls: 'badge-question'   },
    mcq:              { label: 'MCQ Detected',          icon: '☑',  cls: 'badge-mcq'        },
    fill_in_the_blank:{ label: 'Fill in the Blank',    icon: '✏',  cls: 'badge-fill'       },
    problem_solving:  { label: 'Problem / Numerical',  icon: '∑',  cls: 'badge-math'       },
    interview_question:{ label: 'Interview Question',  icon: '💼', cls: 'badge-interview'  },
    exam_question:    { label: 'Exam Question',         icon: '📝', cls: 'badge-exam'       },
    programming:      { label: 'Programming Question', icon: '</>', cls: 'badge-code'       },
    general:          { label: 'General Content',      icon: '◈',  cls: 'badge-general'    },
  };

  const getDetectionBadge = (type: DetectedQuestionType | undefined) => {
    const cfg = DETECTION_BADGE_CONFIG[type ?? 'general'];
    return (
      <div className={`detection-badge ${cfg.cls}`}>
        <span className="detection-badge-icon">{cfg.icon}</span>
        <span>{cfg.label}</span>
      </div>
    );
  };

  // Active Session Reference helper
  const activeSession = history.find((h) => h.id === activeSessionId);
  const isAnalyzing = analysis.type === 'loading';

  return (
    <div className="app-layout">
      {/* Sidebar Navigation */}
      <aside className="sidebar">
        <div className="sidebar-logo">
          <div className="logo-glow" />
          <span>SA</span>
        </div>
        <nav className="sidebar-nav">
          <button
            className={`nav-item ${activeTab === 'new-analysis' ? 'active' : ''}`}
            onClick={() => setActiveTab('new-analysis')}
            title="New Screenshot Analysis"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
              <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
              <line x1="12" y1="22.08" x2="12" y2="12" />
            </svg>
            <span className="nav-label">New Capture</span>
          </button>
          <button
            className={`nav-item ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => setActiveTab('history')}
            title="History"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            <span className="nav-label">History</span>
          </button>
          <button
            className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
            title="Settings"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            <span className="nav-label">Settings</span>
          </button>
        </nav>
      </aside>

      {/* Main Workspace Area */}
      <main className="main-content-wrapper">
        {/* Tab 1: New Screenshot capture & Active Workspace */}
        {activeTab === 'new-analysis' && (
          <div className="app-container">
            <header className="app-header">
              <h1>AI Study Assistant</h1>
              <p>Press the hotkey to snap a screenshot and start studying</p>
            </header>

            <section className="shortcut-card">
              <p className="shortcut-text">Global Keyboard Hotkey</p>
              <div className="keyboard-shortcut">
                <kbd className="key-cap">Ctrl</kbd>
                <span className="key-plus">+</span>
                <kbd className="key-cap">Shift</kbd>
                <span className="key-plus">+</span>
                <kbd className="key-cap">A</kbd>
              </div>
            </section>

            {/* Screenshot Crop Editor */}
            <section className={`preview-container ${screenshot ? 'has-image' : ''}`}>
              <div className="preview-header">
                <div className="preview-title">
                  <span className={`status-dot ${screenshot ? '' : 'idle'}`} />
                  <span>
                    {!screenshot
                      ? 'Waiting for Hotkey'
                      : isAnalyzing
                      ? `Analyzing ${analyzeMode === 'crop' ? 'Selection' : 'Full Screenshot'}…`
                      : 'Screenshot Editor'}
                  </span>
                </div>
                {capturedTime && !activeSessionId && (
                  <span className="captured-time">{capturedTime}</span>
                )}
              </div>

              <div className="preview-content">
                {screenshot ? (
                  <ScreenshotCropper
                    screenshot={screenshot}
                    onAnalyze={handleAnalyze}
                    isAnalyzing={isAnalyzing}
                  />
                ) : (
                  <div className="placeholder-view">
                    <div className="placeholder-icon">
                      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <polyline points="21 15 16 10 5 21" />
                      </svg>
                    </div>
                    <p>Press Ctrl+Shift+A. Zoom/Pan or select an area to analyze.</p>
                  </div>
                )}
              </div>
            </section>

            {/* Analysis Loading */}
            {analysis.type === 'loading' && (
              <section className="skeleton-container">
                <div className="skeleton-header-row">
                  <div className="skeleton-spinner" />
                  <div className="skeleton-line skeleton-title" />
                </div>
                <div className="skeleton-line skeleton-text-1" />
                <div className="skeleton-line skeleton-text-2" />
                <div className="skeleton-line skeleton-text-3" />
                <div className="skeleton-line skeleton-text-4" />
              </section>
            )}

            {/* Analysis Error */}
            {analysis.type === 'error' && (
              <section className="error-container">
                <div className="error-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                </div>
                <div className="error-content">
                  <h2 className="error-title">Analysis Failed</h2>
                  <p className="error-message">{analysis.error}</p>
                </div>
              </section>
            )}

            {/* Analysis Success */}
            {analysis.type === 'success' && (
              <div className="analysis-results-section">
                {/* Detection badge — prominently displayed above results */}
                {getDetectionBadge(analysis.data.detectedType)}

                <div className="results-toolbar">
                  {analyzeMode === 'crop' && (
                    <div className="crop-mode-badge">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="9 11 12 14 22 4" />
                        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                      </svg>
                      <span>Selection only</span>
                    </div>
                  )}

                  {/* Quick copy & regenerate controls */}
                  <div className="utility-buttons">
                    <button
                      className="utility-btn"
                      onClick={() => handleCopyText(analysis.data.summary, 'Summary')}
                      title="Copy Summary"
                    >
                      Copy Summary
                    </button>
                    <button
                      className="utility-btn"
                      onClick={() => handleCopyText(analysis.data.answer, 'Explanation')}
                      title="Copy Explanation"
                    >
                      Copy Answer
                    </button>
                    <button
                      className="utility-btn accent-btn"
                      onClick={handleRegenerate}
                      disabled={isAnalyzing}
                      title="Regenerate Answer"
                    >
                      Regenerate
                    </button>
                  </div>
                </div>

                <section className="summary-container">
                  <div className="summary-header">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                    </svg>
                    <span>Summary</span>
                  </div>
                  <p className="summary-text">{analysis.data.summary}</p>
                </section>

                <section className="key-points-container">
                  <h2 className="key-points-title">Key Points</h2>
                  <ul className="key-points-list">
                    {analysis.data.keyPoints.map((point, index) => (
                      <li key={index} className="key-point-item">{point}</li>
                    ))}
                  </ul>
                </section>

                <section className="answer-container">
                  <h2 className="answer-title">Explanation</h2>
                  <div className="answer-content">{parseMarkdown(analysis.data.answer)}</div>
                </section>

                {/* Follow-up Chat System */}
                {activeSessionId && activeSession && (
                  <section className="chat-section">
                    <h3 className="chat-section-title">Follow-up Questions</h3>

                    <div className="chat-messages-container">
                      {/* Initial Context Message Indicator */}
                      <div className="chat-system-message">
                        Screenshot loaded. Chat context is active.
                      </div>

                      {activeSession.chat.map((msg) => (
                        <div key={msg.id} className={`chat-message ${msg.role}`}>
                          <div className="chat-bubble">
                            {msg.role === 'assistant' ? parseMarkdown(msg.content) : msg.content}
                          </div>
                          <span className="chat-time">
                            {new Date(msg.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      ))}

                      {/* Chat Loader */}
                      {chatLoading && (
                        <div className="chat-message assistant loading">
                          <div className="chat-bubble">
                            <span className="dot-typing" />
                          </div>
                        </div>
                      )}

                      {/* Chat Error Notification */}
                      {chatError && (
                        <div className="chat-error-message">
                          <span>{chatError}</span>
                        </div>
                      )}

                      <div ref={chatEndRef} />
                    </div>

                    <form onSubmit={handleSendChat} className="chat-input-bar">
                      <input
                        type="text"
                        placeholder="Ask follow-up (e.g., Explain simpler, translate, create quiz...)"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        disabled={chatLoading}
                      />
                      <button
                        type="submit"
                        disabled={!chatInput.trim() || chatLoading}
                        title="Send follow-up question"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="22" y1="2" x2="11" y2="13" />
                          <polygon points="22 2 15 22 11 13 2 9 22 2" />
                        </svg>
                      </button>
                    </form>
                  </section>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Persistent History List */}
        {activeTab === 'history' && (
          <div className="app-container">
            <header className="app-header">
              <h1>Analysis History</h1>
              <p>Review and resume conversations for previously captured screenshots</p>
            </header>

            {history.length === 0 ? (
              <div className="history-empty-state">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 8v4l3 3" />
                  <circle cx="12" cy="12" r="9" />
                </svg>
                <p>No study history found. Snap screenshots to start saving sessions.</p>
              </div>
            ) : (
              <div className="history-grid">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="history-card"
                    onClick={() => handleOpenHistory(item)}
                  >
                    <div className="history-card-left">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.screenshot}
                        alt="Screenshot thumbnail"
                        className="history-thumbnail"
                      />
                    </div>
                    <div className="history-card-center">
                      <div className="history-card-meta">
                        <span className={`history-card-type-badge ${DETECTION_BADGE_CONFIG[item.detectedType ?? 'general'].cls}`}>
                          {DETECTION_BADGE_CONFIG[item.detectedType ?? 'general'].icon}{' '}
                          {DETECTION_BADGE_CONFIG[item.detectedType ?? 'general'].label}
                        </span>
                        <span className="history-card-time">
                          {new Date(item.timestamp).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                          })}{' '}
                          {new Date(item.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="history-card-summary">{item.summary || 'No summary available'}</p>
                      {item.chat.length > 0 && (
                        <div className="history-chat-indicator">
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                          </svg>
                          <span>{item.chat.length} chat message{item.chat.length > 1 ? 's' : ''}</span>
                        </div>
                      )}
                    </div>
                    <div className="history-card-right">
                      <button
                        className="history-delete-btn"
                        onClick={(e) => handleDeleteHistory(item.id, e)}
                        title="Delete Session"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          <line x1="10" y1="11" x2="10" y2="17" />
                          <line x1="14" y1="11" x2="14" y2="17" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Configuration Settings */}
        {activeTab === 'settings' && (
          <div className="app-container">
            <header className="app-header">
              <h1>Settings</h1>
              <p>Configure and customize OpenRouter API integrations</p>
            </header>

            <form onSubmit={handleSaveSettings} className="settings-form">
              <div className="form-group">
                <label htmlFor="custom-api-key">Custom OpenRouter API Key</label>
                <input
                  id="custom-api-key"
                  type="password"
                  placeholder={
                    settings.apiKey
                      ? '••••••••••••••••••••••••••••••••••••••••'
                      : 'Optional (Falls back to .env configuration)'
                  }
                  value={tempApiKey}
                  onChange={(e) => setTempApiKey(e.target.value)}
                />
                <span className="input-hint">
                  Saved settings are stored locally in your renderer cache. Leave blank to read from the application .env file.
                </span>
              </div>

              <div className="form-group">
                <label htmlFor="custom-model">OpenRouter Model ID</label>
                <select
                  id="custom-model-select"
                  value={
                    [
                      'google/gemini-2.5-flash',
                      'openai/gpt-4o-mini',
                      'google/gemini-flash-1.5',
                      'google/gemini-2.0-flash-exp:free',
                      'meta-llama/llama-3.2-11b-vision-instruct:free',
                      'qwen/qwen-2-vl-72b-instruct:free',
                      'openai/gpt-4o',
                      'anthropic/claude-3.5-sonnet',
                    ].includes(tempModel)
                      ? tempModel
                      : 'custom'
                  }
                  onChange={(e) => {
                    if (e.target.value !== 'custom') {
                      setTempModel(e.target.value);
                    }
                  }}
                  style={{ marginBottom: '8px' }}
                >
                  <option value="google/gemini-2.5-flash">google/gemini-2.5-flash (Fast & High Quota)</option>
                  <option value="openai/gpt-4o-mini">openai/gpt-4o-mini (Recommended)</option>
                  <option value="google/gemini-flash-1.5">google/gemini-flash-1.5</option>
                  <option value="google/gemini-2.0-flash-exp:free">google/gemini-2.0-flash-exp:free (Free Vision)</option>
                  <option value="meta-llama/llama-3.2-11b-vision-instruct:free">meta-llama/llama-3.2-11b-vision-instruct:free (Free Vision)</option>
                  <option value="qwen/qwen-2-vl-72b-instruct:free">qwen/qwen-2-vl-72b-instruct:free (Free Vision)</option>
                  <option value="openai/gpt-4o">openai/gpt-4o</option>
                  <option value="anthropic/claude-3.5-sonnet">anthropic/claude-3.5-sonnet</option>
                  <option value="custom">Custom OpenRouter Model ID...</option>
                </select>
                <input
                  id="custom-model-input"
                  type="text"
                  placeholder="e.g. google/gemini-2.5-flash"
                  value={tempModel}
                  onChange={(e) => setTempModel(e.target.value)}
                />
                <span className="input-hint">
                  Selected model must support Vision inputs. Automatic model failover will seamlessly switch to secondary vision models if rate limits occur.
                </span>
              </div>

              <div className="form-group streamproof-checkbox-group">
                <label className="checkbox-label" htmlFor="custom-streamproof">
                  <input
                    id="custom-streamproof"
                    type="checkbox"
                    checked={tempStreamproof}
                    onChange={(e) => setTempStreamproof(e.target.checked)}
                  />
                  <span>Enable Streamproof & Stealth Mode (Anti-Screen Capture & Hide Taskbar Icon)</span>
                </label>
                <span className="input-hint">
                  Hides the assistant window from OBS, Discord, Zoom screenshares, and screenshots, and removes the app icon from the Windows taskbar.
                </span>
              </div>

              <div className="settings-status-card">
                <div className="status-header">Credentials Status</div>
                <div className="status-item">
                  <span className="status-label">Using custom settings:</span>
                  <span className={`status-val ${settings.apiKey ? 'active' : ''}`}>
                    {settings.apiKey ? 'Active' : 'Inactive (using .env)'}
                  </span>
                </div>
                <div className="status-item">
                  <span className="status-label">Active Model:</span>
                  <span className="status-val">{settings.model || '.env default'}</span>
                </div>
                <div className="status-item">
                  <span className="status-label">Streamproof Protection:</span>
                  <span className={`status-val ${settings.streamproof ? 'active' : ''}`}>
                    {settings.streamproof ? 'Enabled (Transparent)' : 'Disabled'}
                  </span>
                </div>
              </div>

              <button type="submit" className="settings-save-btn">
                Save Configurations
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Floating success toast alerts */}
      {toast && (
        <div className="toast-notification">
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
