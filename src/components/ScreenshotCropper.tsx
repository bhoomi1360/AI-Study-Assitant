'use client';

import React, {
  useState,
  useCallback,
  useRef,
  useEffect,
} from 'react';
import Cropper from 'react-easy-crop';
import { getCroppedImg, PixelCrop } from '@/lib/cropImage';
import { mergeAnnotations } from '@/lib/annotationUtils';

/* ─── Types ──────────────────────────────────────────────────── */
type AnnotationTool = 'pen' | 'highlighter' | 'rect' | 'circle' | 'arrow';

interface Point {
  x: number;
  y: number;
}

interface Stroke {
  tool: AnnotationTool;
  color: string;
  width: number;
  points: Point[];
}

interface Props {
  screenshot: string;
  onAnalyze: (dataUrl: string, mode: 'full' | 'crop') => void;
  isAnalyzing: boolean;
}

/* ─── Constants ──────────────────────────────────────────────── */
const COLORS = ['#ef4444', '#f59e0b', '#10b981', '#6366f1', '#06b6d4', '#ffffff'];
const WIDTHS = [3, 6, 12] as const;

const TOOLS: { id: AnnotationTool; label: string; icon: React.ReactNode }[] = [
  {
    id: 'pen',
    label: 'Freehand Pen',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
      </svg>
    ),
  },
  {
    id: 'highlighter',
    label: 'Highlighter',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m9 11-6 6v3h9l3-3" />
        <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
      </svg>
    ),
  },
  {
    id: 'rect',
    label: 'Rectangle / Bounding Box',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2" />
      </svg>
    ),
  },
  {
    id: 'circle',
    label: 'Circle / Ellipse',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
      </svg>
    ),
  },
  {
    id: 'arrow',
    label: 'Arrow',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="5" y1="12" x2="19" y2="12" />
        <polyline points="12 5 19 12 12 19" />
      </svg>
    ),
  },
];

/* ─── Canvas drawing helper ──────────────────────────────────── */
function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
  if (stroke.points.length === 0) return;

  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = 0.38;
    ctx.lineWidth = stroke.width * 3.5;
    ctx.lineCap = 'square';
  } else {
    ctx.globalAlpha = 1;
    ctx.lineWidth = stroke.width;
  }

  const pts = stroke.points;

  switch (stroke.tool) {
    case 'pen':
    case 'highlighter': {
      ctx.beginPath();
      if (pts.length === 1) {
        // Single dot
        ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) / 2;
          const my = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        ctx.stroke();
      }
      break;
    }

    case 'rect': {
      if (pts.length < 2) break;
      const [s, e] = pts;
      const x = Math.min(s.x, e.x);
      const y = Math.min(s.y, e.y);
      const w = Math.abs(e.x - s.x);
      const h = Math.abs(e.y - s.y);
      if (w < 1 || h < 1) break;
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.stroke();
      break;
    }

    case 'circle': {
      if (pts.length < 2) break;
      const [s, e] = pts;
      const cx = (s.x + e.x) / 2;
      const cy = (s.y + e.y) / 2;
      const rx = Math.abs(e.x - s.x) / 2;
      const ry = Math.abs(e.y - s.y) / 2;
      if (rx < 1 || ry < 1) break;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'arrow': {
      if (pts.length < 2) break;
      const [s, e] = pts;
      const dx = e.x - s.x;
      const dy = e.y - s.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1) break;
      const angle = Math.atan2(dy, dx);
      const headLen = Math.max(14, stroke.width * 4.5);

      // Shaft
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(e.x, e.y);
      ctx.stroke();

      // Filled arrowhead triangle
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(
        e.x - headLen * Math.cos(angle - Math.PI / 6.5),
        e.y - headLen * Math.sin(angle - Math.PI / 6.5)
      );
      ctx.lineTo(
        e.x - headLen * Math.cos(angle + Math.PI / 6.5),
        e.y - headLen * Math.sin(angle + Math.PI / 6.5)
      );
      ctx.closePath();
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

/* ─── Component ──────────────────────────────────────────────── */
export default function ScreenshotCropper({
  screenshot,
  onAnalyze,
  isAnalyzing,
}: Props) {
  /* Crop / zoom */
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<PixelCrop | null>(null);
  const [isCropping, setIsCropping] = useState(false);

  /* Annotation */
  const [annotationMode, setAnnotationMode] = useState(false);
  const [currentTool, setCurrentTool] = useState<AnnotationTool>('rect');
  const [strokeColor, setStrokeColor] = useState('#ef4444');
  const [strokeWidth, setStrokeWidth] = useState<number>(6);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);

  const currentStrokeRef = useRef<Stroke | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  /* Keep strokesRef in sync for use inside resize callbacks */
  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  /* Size the annotation canvas to match the container, redraw on resize */
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const syncSize = () => {
      const { width, height } = container.getBoundingClientRect();
      if (canvas.width !== Math.round(width) || canvas.height !== Math.round(height)) {
        canvas.width = Math.round(width);
        canvas.height = Math.round(height);
        const ctx = canvas.getContext('2d');
        if (ctx) strokesRef.current.forEach(s => drawStroke(ctx, s));
      }
    };

    const obs = new ResizeObserver(syncSize);
    obs.observe(container);
    syncSize();
    return () => obs.disconnect();
  }, []);

  /* Redraw full canvas whenever committed strokes change */
  const redrawAll = useCallback((committed: Stroke[], active?: Stroke) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    committed.forEach(s => drawStroke(ctx, s));
    if (active) drawStroke(ctx, active);
  }, []);

  useEffect(() => {
    redrawAll(strokes);
  }, [strokes, redrawAll]);

  const onCropComplete = useCallback(
    (_: unknown, pixels: PixelCrop) => setCroppedAreaPixels(pixels),
    []
  );

  /* ── Toggle annotation mode ── */
  const handleToggleAnnotation = useCallback(() => {
    if (!annotationMode) {
      // Enter: lock to zoom=1 so display coords = proportional to screenshot
      setZoom(1);
      setCrop({ x: 0, y: 0 });
      setAnnotationMode(true);
    } else {
      // Exit: wipe canvas
      setAnnotationMode(false);
      setStrokes([]);
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx && canvasRef.current)
        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
  }, [annotationMode]);

  /* ── Mouse helpers ── */
  const getPoint = (e: React.MouseEvent<HTMLCanvasElement>): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!annotationMode) return;
      e.preventDefault();
      const stroke: Stroke = {
        tool: currentTool,
        color: strokeColor,
        width: strokeWidth,
        points: [getPoint(e)],
      };
      currentStrokeRef.current = stroke;
      setIsDrawing(true);
    },
    [annotationMode, currentTool, strokeColor, strokeWidth]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!isDrawing || !currentStrokeRef.current) return;
      e.preventDefault();
      const pt = getPoint(e);
      const s = currentStrokeRef.current;

      if (s.tool === 'pen' || s.tool === 'highlighter') {
        s.points = [...s.points, pt];
      } else {
        s.points = [s.points[0], pt];
      }
      currentStrokeRef.current = { ...s, points: [...s.points] };
      redrawAll(strokesRef.current, currentStrokeRef.current);
    },
    [isDrawing, redrawAll]
  );

  const commitStroke = useCallback(() => {
    if (!isDrawing || !currentStrokeRef.current) return;
    const done = currentStrokeRef.current;
    setIsDrawing(false);
    currentStrokeRef.current = null;
    if (done.points.length > 0) {
      setStrokes(prev => [...prev, done]);
    }
  }, [isDrawing]);

  /* ── Undo / Clear ── */
  const handleUndo = useCallback(() => {
    setStrokes(prev => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setStrokes([]);
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx && canvasRef.current)
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
  }, []);

  /* ── Analyze handlers ── */
  const handleAnalyzeFull = useCallback(() => {
    onAnalyze(screenshot, 'full');
  }, [screenshot, onAnalyze]);

  const handleAnalyzeSelected = useCallback(async () => {
    if (!croppedAreaPixels) return;
    setIsCropping(true);
    try {
      const url = await getCroppedImg(screenshot, croppedAreaPixels);
      onAnalyze(url, 'crop');
    } catch (err) {
      console.error('Crop failed:', err);
    } finally {
      setIsCropping(false);
    }
  }, [screenshot, croppedAreaPixels, onAnalyze]);

  const handleAnalyzeAnnotated = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setIsCropping(true);
    try {
      const merged = await mergeAnnotations(screenshot, canvas);
      onAnalyze(merged, 'full');
    } catch (err) {
      console.error('Annotation merge failed:', err);
    } finally {
      setIsCropping(false);
    }
  }, [screenshot, onAnalyze]);

  const disabled = isAnalyzing || isCropping;

  /* ─── Render ─────────────────────────────────────────────── */
  return (
    <div className="cropper-wrapper">

      {/* ── Image viewer + drawing canvas ─────────────────── */}
      <div className="cropper-canvas" ref={containerRef}>
        <Cropper
          image={screenshot}
          crop={crop}
          zoom={zoom}
          aspect={undefined}
          cropShape="rect"
          showGrid={!annotationMode}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={onCropComplete}
          style={{
            containerStyle: { background: '#0a0a0c', borderRadius: '0' },
            cropAreaStyle: annotationMode
              ? { border: 'none', boxShadow: 'none' }
              : {
                  border: '2px solid #6366f1',
                  boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
                  color: '#6366f1',
                },
          }}
        />

        {/* Drawing overlay canvas */}
        <canvas
          ref={canvasRef}
          className={`annotation-canvas${annotationMode ? ' active' : ''}`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={commitStroke}
          onMouseLeave={commitStroke}
          style={{ cursor: annotationMode ? 'crosshair' : 'default' }}
        />

        {/* Annotation mode badge in corner of image */}
        {annotationMode && (
          <div className="ann-image-badge">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
            </svg>
            Annotate Mode
          </div>
        )}
      </div>

      {/* ── Annotation toolbar OR Zoom controls ──────────── */}
      {annotationMode ? (
        <div className="annotation-toolbar">

          {/* Tool selector */}
          <div className="ann-group">
            {TOOLS.map(t => (
              <button
                key={t.id}
                className={`ann-tool-btn${currentTool === t.id ? ' active' : ''}`}
                onClick={() => setCurrentTool(t.id)}
                title={t.label}
              >
                {t.icon}
              </button>
            ))}
          </div>

          <div className="ann-divider" />

          {/* Color swatches */}
          <div className="ann-group">
            {COLORS.map(c => (
              <button
                key={c}
                className={`ann-color-swatch${strokeColor === c ? ' active' : ''}`}
                style={{ background: c }}
                onClick={() => setStrokeColor(c)}
                title={c}
              />
            ))}
          </div>

          <div className="ann-divider" />

          {/* Stroke width */}
          <div className="ann-group">
            {WIDTHS.map(w => (
              <button
                key={w}
                className={`ann-width-btn${strokeWidth === w ? ' active' : ''}`}
                onClick={() => setStrokeWidth(w)}
                title={`Stroke: ${w}px`}
              >
                <span
                  className="ann-width-dot"
                  style={{ width: w * 2 + 2, height: w * 2 + 2 }}
                />
              </button>
            ))}
          </div>

          <div className="ann-divider" />

          {/* Undo & Clear */}
          <div className="ann-group">
            <button
              className="ann-tool-btn"
              onClick={handleUndo}
              disabled={strokes.length === 0}
              title="Undo last stroke"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 14 4 9 9 4" />
                <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
              </svg>
            </button>
            <button
              className="ann-tool-btn ann-clear-btn"
              onClick={handleClear}
              disabled={strokes.length === 0}
              title="Clear all annotations"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
            </button>
          </div>

          {/* Stroke count */}
          {strokes.length > 0 && (
            <span className="ann-stroke-count">
              {strokes.length} stroke{strokes.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      ) : (
        /* Zoom controls (normal mode) */
        <div className="cropper-controls">
          <button
            className="zoom-btn"
            onClick={() => setZoom(z => Math.max(1, z - 0.2))}
            disabled={zoom <= 1}
            title="Zoom out"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
              <line x1="8" y1="11" x2="14" y2="11" />
            </svg>
          </button>
          <input
            className="zoom-slider"
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={e => setZoom(Number(e.target.value))}
          />
          <button
            className="zoom-btn"
            onClick={() => setZoom(z => Math.min(3, z + 0.2))}
            disabled={zoom >= 3}
            title="Zoom in"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
              <line x1="11" y1="8" x2="11" y2="14" />
              <line x1="8" y1="11" x2="14" y2="11" />
            </svg>
          </button>
          <button
            className="zoom-btn reset-btn"
            onClick={() => { setZoom(1); setCrop({ x: 0, y: 0 }); }}
            disabled={zoom === 1 && crop.x === 0 && crop.y === 0}
            title="Reset Zoom & Pan"
          >
            Reset
          </button>
        </div>
      )}

      {/* ── Annotate mode toggle row ──────────────────────── */}
      <div className="ann-mode-row">
        <button
          className={`ann-mode-toggle${annotationMode ? ' active' : ''}`}
          onClick={handleToggleAnnotation}
          disabled={disabled}
          title={annotationMode ? 'Exit annotation mode' : 'Draw bounding boxes, highlights & arrows on the screenshot'}
        >
          {annotationMode ? (
            <>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
              Exit Annotate
            </>
          ) : (
            <>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
              ✏ Annotate
            </>
          )}
        </button>
        {!annotationMode && (
          <span className="ann-hint-text">Draw boxes, circles & arrows before analyzing</span>
        )}
      </div>

      {/* ── Action Buttons ────────────────────────────────── */}
      <div className="cropper-actions">
        {annotationMode ? (
          /* Annotation mode: single "Analyze with Annotations" button */
          <button
            id="btn-analyze-annotated"
            className="action-btn action-btn-annotate"
            onClick={handleAnalyzeAnnotated}
            disabled={disabled || strokes.length === 0}
            title={strokes.length === 0 ? 'Draw at least one annotation first' : 'Send annotated screenshot to AI'}
          >
            {isCropping ? (
              <span className="btn-spinner" />
            ) : (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            )}
            Analyze with Annotations
          </button>
        ) : (
          /* Normal mode: full screenshot + crop buttons */
          <>
            <button
              id="btn-analyze-full"
              className="action-btn action-btn-ghost"
              onClick={handleAnalyzeFull}
              disabled={disabled}
            >
              {isAnalyzing ? (
                <span className="btn-spinner" />
              ) : (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <polyline points="21 15 16 10 5 21" />
                </svg>
              )}
              Analyze Full Screenshot
            </button>
            <button
              id="btn-analyze-selected"
              className="action-btn action-btn-primary"
              onClick={handleAnalyzeSelected}
              disabled={disabled || isCropping}
            >
              {isCropping ? (
                <span className="btn-spinner" />
              ) : (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 11 12 14 22 4" />
                  <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
              )}
              Analyze Selected Area
            </button>
          </>
        )}
      </div>
    </div>
  );
}
