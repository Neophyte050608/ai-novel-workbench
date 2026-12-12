import { memo, useEffect, useRef, useState } from 'react';
import {
  BOOK_SPIRIT_FALLBACK_URL,
  BOOK_SPIRIT_MODEL_URL,
  canRunLive2D,
  loadPixiLive2DRuntime,
  prefersReducedMotion,
  tuneBookSpiritInternalModel,
  type Live2DInternalModelLike,
} from './live2dLoader';
import './bookSpiritLive2D.css';

export type BookSpiritLive2DMood = 'idle' | 'writing' | 'draft' | 'happy';

export interface BookSpiritLive2DStageProps {
  mood: BookSpiritLive2DMood;
  happyToken?: number;
  width?: number;
  height?: number;
  modelUrl?: string;
  fallbackUrl?: string;
  className?: string;
}

type Live2DModelInstance = {
  width: number;
  height: number;
  anchor: { set: (x: number, y?: number) => void };
  scale: { set: (x: number, y?: number) => void };
  position: { set: (x: number, y?: number) => void };
  expression: (id?: string | number) => Promise<boolean>;
  motion: (group: string, index?: number, priority?: number) => Promise<boolean>;
  focus: (x: number, y: number, instant?: boolean) => void;
  destroy: (options?: boolean | { children?: boolean; texture?: boolean; baseTexture?: boolean }) => void;
  internalModel?: Live2DInternalModelLike;
};

const MOOD_MOTION_GROUP: Record<BookSpiritLive2DMood, string> = {
  idle: 'Idle',
  writing: 'Writing',
  draft: 'Draft',
  happy: 'Happy',
};

export const BookSpiritLive2DStage = memo(function BookSpiritLive2DStage({
  mood,
  happyToken = 0,
  width = 184,
  height = 216,
  modelUrl = BOOK_SPIRIT_MODEL_URL,
  fallbackUrl = BOOK_SPIRIT_FALLBACK_URL,
  className,
}: BookSpiritLive2DStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modelRef = useRef<Live2DModelInstance | null>(null);
  const moodRef = useRef<BookSpiritLive2DMood>(mood);
  moodRef.current = mood;

  const [reducedMotion, setReducedMotion] = useState(() => prefersReducedMotion());
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>(() => (
    canRunLive2D() ? 'loading' : 'fallback'
  ));

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      const reduced = mq.matches;
      setReducedMotion(reduced);
      if (reduced) setStatus('fallback');
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (reducedMotion || !canRunLive2D()) {
      setStatus('fallback');
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let rafGaze = 0;
    let app: import('pixi.js').Application | null = null;
    let model: Live2DModelInstance | null = null;
    let cleanupModelTuning: (() => void) | null = null;
    let pointer = { x: 0, y: 0 };
    let rect = hostRef.current?.getBoundingClientRect();
    const measure = () => { rect = hostRef.current?.getBoundingClientRect(); };
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    if (hostRef.current) observer?.observe(hostRef.current);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    // Dragging changes transforms without resizing the stage.
    window.addEventListener('pointerdown', measure);
    window.addEventListener('pointerup', measure);

    const handlePointerMove = (event: PointerEvent) => {
      if (!model || !hostRef.current || document.hidden || event.buttons !== 0) return;
      pointer = { x: event.clientX, y: event.clientY };
      if (rafGaze) return;
      rafGaze = window.requestAnimationFrame(() => {
        rafGaze = 0;
        if (!model || !rect) return;
        const centerX = rect.left + rect.width * 0.5;
        const centerY = rect.top + rect.height * 0.34;
        const dx = Math.max(-1, Math.min(1, (pointer.x - centerX) / 560));
        const dy = Math.max(-1, Math.min(1, (pointer.y - centerY) / 460));
        // Gentle distance-preserving gaze instead of model.focus() unit-circle snapping.
        if (model.internalModel?.focusController) {
          model.internalModel.focusController.focus(dx * 0.65, -dy * 0.55);
        } else {
          model.focus(width * 0.5 + dx * (width * 0.55), height * 0.36 + dy * (height * 0.45));
        }
      });
    };

    const handleVisibility = () => {
      if (!app) return;
      if (document.hidden) app.ticker.stop();
      else app.ticker.start();
    };

    setStatus('loading');

    void (async () => {
      try {
        const { PIXI, Live2DModel } = await loadPixiLive2DRuntime();
        if (disposed || !canvasRef.current) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pixiApp = new PIXI.Application({
          view: canvasRef.current,
          width,
          height,
          backgroundAlpha: 0,
          antialias: true,
          autoDensity: true,
          resolution: dpr,
          preserveDrawingBuffer: true,
        });
        app = pixiApp;

        const loaded = (await Live2DModel.from(modelUrl, {
          autoInteract: false,
        })) as unknown as Live2DModelInstance;

        if (disposed) {
          loaded.destroy(true);
          pixiApp.destroy(false, { children: true, texture: true, baseTexture: true });
          app = null;
          return;
        }

        const naturalW = loaded.width || 1000;
        const naturalH = loaded.height || 1000;
        const scale = Math.min(width / naturalW, height / naturalH) * 1.18;
        loaded.anchor.set(0.5, 0.52);
        loaded.scale.set(scale);
        loaded.position.set(width * 0.5, height * 0.54);

        pixiApp.stage.addChild(loaded as unknown as import('pixi.js').DisplayObject);
        cleanupModelTuning = tuneBookSpiritInternalModel(loaded.internalModel);
        model = loaded;
        modelRef.current = loaded;

        const initialMood = moodRef.current;
        void loaded.expression(initialMood).catch(() => undefined);
        void loaded.motion(MOOD_MOTION_GROUP[initialMood], 0).catch(() => undefined);

        window.addEventListener('pointermove', handlePointerMove, { passive: true });
        document.addEventListener('visibilitychange', handleVisibility);
        setStatus('ready');
      } catch {
        if (!disposed) setStatus('fallback');
      }
    })();

    return () => {
      disposed = true;
      if (rafGaze) window.cancelAnimationFrame(rafGaze);
      window.removeEventListener('pointermove', handlePointerMove);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('pointerdown', measure);
      window.removeEventListener('pointerup', measure);
      document.removeEventListener('visibilitychange', handleVisibility);
      cleanupModelTuning?.();
      cleanupModelTuning = null;
      modelRef.current = null;
      if (model) {
        try { model.destroy(true); } catch { /* ignore cleanup errors */ }
        model = null;
      }
      if (app) {
        try { app.destroy(false, { children: true, texture: true, baseTexture: true }); } catch { /* ignore cleanup errors */ }
        app = null;
      }
    };
  }, [height, modelUrl, reducedMotion, width]);

  useEffect(() => {
    const model = modelRef.current;
    if (!model || status !== 'ready') return;
    void model.expression(mood).catch(() => undefined);
    void model.motion(MOOD_MOTION_GROUP[mood], 0, 2).catch(() => undefined);
  }, [mood, status]);

  useEffect(() => {
    const model = modelRef.current;
    if (!model || status !== 'ready' || happyToken <= 0) return;
    void model.expression('happy').catch(() => undefined);
    void model.motion('Happy', 0, 3).catch(() => undefined);
    const timer = window.setTimeout(() => {
      const current = modelRef.current;
      if (!current) return;
      void current.expression(moodRef.current).catch(() => undefined);
      void current.motion(MOOD_MOTION_GROUP[moodRef.current], 0, 1).catch(() => undefined);
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [happyToken, status]);

  return (
    <div
      ref={hostRef}
      className={['spirit-live2d-stage', `is-${mood}`, `is-${status}`, className].filter(Boolean).join(' ')}
      style={{ width, height }}
      data-live2d-status={status}
      aria-hidden="true"
    >
      <span className="spirit-live2d-stage__aura" />
      <canvas
        ref={canvasRef}
        className="spirit-live2d-stage__canvas"
      />
      {status !== 'ready' ? (
        <img
          className="spirit-live2d-stage__fallback"
          src={fallbackUrl}
          alt=""
          draggable={false}
        />
      ) : null}
    </div>
  );
});
