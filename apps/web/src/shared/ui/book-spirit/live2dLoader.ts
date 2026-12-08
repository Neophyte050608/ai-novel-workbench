export const BOOK_SPIRIT_MODEL_URL = '/live2d/book-spirit/book-spirit.model3.json';
export const BOOK_SPIRIT_FALLBACK_URL = '/live2d/book-spirit/fallback-portrait.png';
export const CUBISM_CORE_SCRIPT_URL = '/live2d/cubism/live2dcubismcore.min.js';

type BreathParamLike = {
  parameterId: string;
  peak: number;
};

type CubismCoreModelLike = {
  getParameterValueById: (id: string) => number;
  setParameterValueById: (id: string, value: number, weight?: number) => void;
  addParameterValueById: (id: string, value: number, weight?: number) => void;
};

export type Live2DInternalModelLike = {
  coreModel?: CubismCoreModelLike;
  focusController?: {
    x: number;
    y: number;
    focus: (x: number, y: number, instant?: boolean) => void;
  };
  breath?: {
    getParameters?: () => BreathParamLike[];
  };
  idParamAngleX?: string;
  idParamAngleY?: string;
  idParamAngleZ?: string;
  idParamEyeBallX?: string;
  idParamEyeBallY?: string;
  idParamBodyAngleX?: string;
  updateFocus?: () => void;
  on?: (event: string, listener: () => void) => void;
  off?: (event: string, listener: () => void) => void;
};

const HEAD_TILT_SCALE = 0.5;
const HEAD_TILT_MAX = 6.5;

export function dampenBookSpiritHeadTilt(rawAngleZ: number): number {
  return Math.max(-HEAD_TILT_MAX, Math.min(HEAD_TILT_MAX, rawAngleZ * HEAD_TILT_SCALE));
}

export function tuneBookSpiritInternalModel(internalModel: Live2DInternalModelLike | undefined): () => void {
  if (!internalModel) return () => undefined;

  const idAngleX = internalModel.idParamAngleX ?? 'ParamAngleX';
  const idAngleY = internalModel.idParamAngleY ?? 'ParamAngleY';
  const idAngleZ = internalModel.idParamAngleZ ?? 'ParamAngleZ';
  const idEyeX = internalModel.idParamEyeBallX ?? 'ParamEyeBallX';
  const idEyeY = internalModel.idParamEyeBallY ?? 'ParamEyeBallY';
  const idBodyX = internalModel.idParamBodyAngleX ?? 'ParamBodyAngleX';

  // Soften Cubism's built-in idle oscillation (especially ParamAngleZ peak=10 -> 2.8).
  const breathParams = internalModel.breath?.getParameters?.();
  if (Array.isArray(breathParams)) {
    for (const param of breathParams) {
      if (param.parameterId === idAngleZ) param.peak = Math.min(param.peak, 2.8);
      else if (param.parameterId === idAngleX) param.peak = Math.min(param.peak, 8);
      else if (param.parameterId === idAngleY) param.peak = Math.min(param.peak, 4.5);
      else if (param.parameterId === idBodyX) param.peak = Math.min(param.peak, 2.5);
    }
  }

  const coreModel = internalModel.coreModel;
  const focusController = internalModel.focusController;

  // Replace Cubism's aggressive focus head-tilt (-30) with a calmer diagonal tilt (-6).
  if (coreModel && focusController) {
    internalModel.updateFocus = () => {
      const fx = focusController.x;
      const fy = focusController.y;
      coreModel.addParameterValueById(idEyeX, fx);
      coreModel.addParameterValueById(idEyeY, fy);
      coreModel.addParameterValueById(idAngleX, fx * 24);
      coreModel.addParameterValueById(idAngleY, fy * 22);
      coreModel.addParameterValueById(idAngleZ, fx * fy * -6);
      coreModel.addParameterValueById(idBodyX, fx * 6);
    };
  }

  if (!coreModel || typeof internalModel.on !== 'function') {
    return () => undefined;
  }

  const handleBeforeModelUpdate = () => {
    const rawZ = coreModel.getParameterValueById(idAngleZ);
    coreModel.setParameterValueById(idAngleZ, dampenBookSpiritHeadTilt(rawZ));
  };
  internalModel.on('beforeModelUpdate', handleBeforeModelUpdate);

  return () => {
    internalModel.off?.('beforeModelUpdate', handleBeforeModelUpdate);
  };
}

type Live2DWindow = Window & {
  Live2DCubismCore?: unknown;
  PIXI?: unknown;
};

let cubismCorePromise: Promise<void> | undefined;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function hasWebGLSupport(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  if (typeof WebGLRenderingContext === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl') ?? canvas.getContext('experimental-webgl');
    if (!gl || typeof (gl as WebGLRenderingContext).getParameter !== 'function') return false;
    return true;
  } catch {
    return false;
  }
}

export function canRunLive2D(): boolean {
  return !prefersReducedMotion() && hasWebGLSupport();
}

export function ensureCubismCoreLoaded(scriptUrl = CUBISM_CORE_SCRIPT_URL): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Live2D Cubism Core requires a browser environment'));
  }
  const win = window as Live2DWindow;
  if (win.Live2DCubismCore) return Promise.resolve();
  if (cubismCorePromise) return cubismCorePromise;

  cubismCorePromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-live2d-cubism-core="true"]`);
    if (existing) {
      if (win.Live2DCubismCore) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => {
        cubismCorePromise = undefined;
        reject(new Error('Failed to load Live2D Cubism Core script'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.dataset.live2dCubismCore = 'true';
    script.addEventListener('load', () => {
      if (win.Live2DCubismCore) {
        resolve();
      } else {
        cubismCorePromise = undefined;
        reject(new Error('Live2D Cubism Core global was not initialized'));
      }
    }, { once: true });
    script.addEventListener('error', () => {
      cubismCorePromise = undefined;
      reject(new Error(`Failed to load ${scriptUrl}`));
    }, { once: true });
    document.head.appendChild(script);
  });

  return cubismCorePromise;
}

export async function loadPixiLive2DRuntime() {
  await ensureCubismCoreLoaded();
  const PIXI = await import('pixi.js');
  (window as Live2DWindow).PIXI = PIXI;
  const { Live2DModel } = await import('pixi-live2d-display/cubism4');
  Live2DModel.registerTicker(PIXI.Ticker);
  return { PIXI, Live2DModel };
}
