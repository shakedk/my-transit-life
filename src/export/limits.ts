// Measures what this browser can do, once per page: the longest 2D canvas side (tested, cheap),
// the WebGL drawing buffer limits, and whether this is a low-memory device (phones, tablets,
// navigator.deviceMemory ≤ 4). plan.ts turns these into the highest DPI per paper size.
// Canvas area is not probed (that would allocate gigabytes): the known engine limits are used.

import { DESKTOP_LIMITS, MOBILE_LIMITS, type DeviceLimits } from './plan';

const SIDES = [65_535, 32_767, 16_384, 8192, 4096] as const;

/** True when a 1-pixel-tall canvas `side` wide can be drawn on and read back. */
function canvasSideWorks(side: number): boolean {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = side;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(side - 1, 0, 1, 1);
    const pixel = ctx.getImageData(side - 1, 0, 1, 1).data;
    return pixel[0] === 255 && pixel[3] === 255;
  } catch {
    return false;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** The smallest of WebGL2's texture, renderbuffer and viewport limits, or null without WebGL2. */
function glLimit(): number | null {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const gl = canvas.getContext('webgl2');
  if (!gl) return null;
  try {
    const texture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const renderbuffer = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    const viewport: unknown = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    const dims =
      viewport instanceof Int32Array ? Math.min(viewport[0] ?? 0, viewport[1] ?? 0) : texture;
    const limit = Math.min(texture, renderbuffer, dims);
    return Number.isFinite(limit) && limit > 0 ? limit : null;
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

function isLowMemoryDevice(): boolean {
  const memory: unknown = (navigator as Navigator & { deviceMemory?: unknown }).deviceMemory;
  if (typeof memory === 'number' && memory <= 4) return true;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const fine = typeof matchMedia === 'function' && matchMedia('(any-pointer: fine)').matches;
  return coarse && !fine;
}

let cached: DeviceLimits | null = null;

/** This browser's limits (measured on first call, then remembered). */
export function probeLimits(): DeviceLimits {
  if (cached) return cached;
  if (typeof document === 'undefined') return DESKTOP_LIMITS;
  const lowMemory = isLowMemoryDevice();
  const base = lowMemory ? MOBILE_LIMITS : DESKTOP_LIMITS;
  const side = SIDES.find((s) => canvasSideWorks(s)) ?? 2048;
  const gl = glLimit();
  cached = {
    ...base,
    maxCanvasSide: side,
    maxGlSize: gl ?? 0,
    lowMemory,
  };
  return cached;
}

/** The limits if measured already, else a desktop's (for a first render before measuring). */
export function knownLimits(): DeviceLimits {
  return cached ?? DESKTOP_LIMITS;
}
