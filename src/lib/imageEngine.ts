import { encodeBmp24, encodeGif89a, injectJpegDpi, injectPngDpi } from './encoders';

export type UnitType = 'percent' | 'pixels' | 'centimeters' | 'inches';
export type FitMode = 'stretch' | 'crop' | 'fit';
export type OutputFormat = 'jpeg' | 'png' | 'webp' | 'gif' | 'bmp';

export interface ImageEffects {
  grayscale: boolean;
  sepia: boolean;
  invert: boolean;
  brightness: number; // 50–150
  contrast: number; // 50–150
  blur: number; // 0–10 px
}

export interface ResizeSettings {
  width: number;
  height: number;
  unit: UnitType;
  lockAspect: boolean;
  dpi: number;
  fitMode: FitMode;
  format: OutputFormat;
  quality: number; // 1–100
  transparentBg: boolean;
  bgColor: string;
  rotation: 0 | 90 | 180 | 270;
  flipX: boolean;
  flipY: boolean;
  effects: ImageEffects;
}

export interface SourceImageItem {
  id: string;
  file: File;
  name: string;
  originalSize: number;
  naturalWidth: number;
  naturalHeight: number;
  previewUrl: string;
  element: HTMLImageElement;
}

export interface ProcessedImageResult {
  id: string;
  filename: string;
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  originalSize: number;
  size: number;
  format: OutputFormat;
}

export const FORMAT_META: Record<
  OutputFormat,
  { label: string; ext: string; mime: string; lossy: boolean; supportsAlpha: boolean }
> = {
  jpeg: { label: 'JPG', ext: 'jpg', mime: 'image/jpeg', lossy: true, supportsAlpha: false },
  png: { label: 'PNG', ext: 'png', mime: 'image/png', lossy: false, supportsAlpha: true },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', lossy: true, supportsAlpha: true },
  gif: { label: 'GIF', ext: 'gif', mime: 'image/gif', lossy: false, supportsAlpha: true },
  bmp: { label: 'BMP', ext: 'bmp', mime: 'image/bmp', lossy: false, supportsAlpha: false },
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
}

export function baseName(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function toPixels(value: number, unit: UnitType, sourcePx: number, dpi: number): number {
  const safeDpi = Math.max(1, dpi || 72);
  let px = value;
  if (unit === 'percent') px = (sourcePx * value) / 100;
  else if (unit === 'inches') px = value * safeDpi;
  else if (unit === 'centimeters') px = (value / 2.54) * safeDpi;
  return Math.max(1, Math.min(12000, Math.round(px)));
}

export function fromPixels(px: number, unit: UnitType, sourcePx: number, dpi: number): number {
  const safeDpi = Math.max(1, dpi || 72);
  if (unit === 'percent') return Number(((px / Math.max(1, sourcePx)) * 100).toFixed(1));
  if (unit === 'inches') return Number((px / safeDpi).toFixed(2));
  if (unit === 'centimeters') return Number(((px / safeDpi) * 2.54).toFixed(2));
  return Math.round(px);
}

export function getOrientedDims(srcW: number, srcH: number, rotation: number): { w: number; h: number } {
  return rotation === 90 || rotation === 270 ? { w: srcH, h: srcW } : { w: srcW, h: srcH };
}

export async function loadSourceImage(file: File): Promise<SourceImageItem> {
  const previewUrl = URL.createObjectURL(file);
  const element = new Image();
  await new Promise<void>((resolve, reject) => {
    element.onload = () => resolve();
    element.onerror = () => {
      URL.revokeObjectURL(previewUrl);
      reject(new Error(`Unsupported or unreadable image: ${file.name}`));
    };
    element.src = previewUrl;
  });

  return {
    id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    file,
    name: file.name,
    originalSize: file.size,
    naturalWidth: element.naturalWidth || element.width,
    naturalHeight: element.naturalHeight || element.height,
    previewUrl,
    element,
  };
}

function buildFilterString(effects: ImageEffects): string {
  const parts: string[] = [];
  if (effects.grayscale) parts.push('grayscale(100%)');
  if (effects.sepia) parts.push('sepia(100%)');
  if (effects.invert) parts.push('invert(100%)');
  if (effects.brightness !== 100) parts.push(`brightness(${effects.brightness}%)`);
  if (effects.contrast !== 100) parts.push(`contrast(${effects.contrast}%)`);
  if (effects.blur > 0) parts.push(`blur(${effects.blur}px)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

/** Step-down draw produces noticeably sharper downscaled photos than single-pass bilinear resize. */
function renderSourceToCanvas(
  source: SourceImageItem,
  settings: ResizeSettings
): HTMLCanvasElement {
  const oriented = getOrientedDims(source.naturalWidth, source.naturalHeight, settings.rotation);

  // Step 1: apply rotation/flip + filter into oriented offscreen canvas
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = oriented.w;
  baseCanvas.height = oriented.h;
  const bctx = baseCanvas.getContext('2d');
  if (!bctx) throw new Error('Canvas 2D context unavailable.');
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = 'high';
  bctx.filter = buildFilterString(settings.effects);
  bctx.translate(oriented.w / 2, oriented.h / 2);
  bctx.rotate((settings.rotation * Math.PI) / 180);
  bctx.scale(settings.flipX ? -1 : 1, settings.flipY ? -1 : 1);
  bctx.drawImage(source.element, -source.naturalWidth / 2, -source.naturalHeight / 2);

  // Step 2: target dimensions
  let targetW = toPixels(settings.width, settings.unit, oriented.w, settings.dpi);
  let targetH = toPixels(settings.height, settings.unit, oriented.h, settings.dpi);
  if (settings.lockAspect) {
    const ratio = oriented.h / Math.max(1, oriented.w);
    targetH = Math.max(1, Math.round(targetW * ratio));
  }

  // Step 3: final output canvas with fitMode + background handling
  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const meta = FORMAT_META[settings.format];
  const fillBg = !meta.supportsAlpha || !settings.transparentBg;
  if (fillBg) {
    ctx.fillStyle = settings.bgColor || '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let sx = 0, sy = 0, sw = baseCanvas.width, sh = baseCanvas.height;
  let dx = 0, dy = 0, dw = targetW, dh = targetH;

  if (settings.fitMode === 'crop' && !settings.lockAspect) {
    const srcRatio = sw / sh;
    const dstRatio = targetW / targetH;
    if (srcRatio > dstRatio) {
      const nextSw = sh * dstRatio;
      sx = (sw - nextSw) / 2;
      sw = nextSw;
    } else {
      const nextSh = sw / dstRatio;
      sy = (sh - nextSh) / 2;
      sh = nextSh;
    }
  } else if (settings.fitMode === 'fit' && !settings.lockAspect) {
    const scale = Math.min(targetW / sw, targetH / sh);
    dw = Math.max(1, Math.round(sw * scale));
    dh = Math.max(1, Math.round(sh * scale));
    dx = Math.round((targetW - dw) / 2);
    dy = Math.round((targetH - dh) / 2);
  }

  // Progressive half-step downscaling when shrinking by > 2× for crisp output
  if (sw > dw * 2 && sh > dh * 2 && settings.fitMode === 'stretch') {
    let cur = baseCanvas;
    let cw = sw;
    let ch = sh;
    while (cw > dw * 2 && ch > dh * 2) {
      cw = Math.max(dw, Math.floor(cw / 2));
      ch = Math.max(dh, Math.floor(ch / 2));
      const tmp = document.createElement('canvas');
      tmp.width = cw;
      tmp.height = ch;
      const tctx = tmp.getContext('2d')!;
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(cur, 0, 0, cur.width, cur.height, 0, 0, cw, ch);
      cur = tmp;
    }
    ctx.drawImage(cur, 0, 0, cur.width, cur.height, dx, dy, dw, dh);
  } else {
    ctx.drawImage(baseCanvas, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  return out;
}

async function encodeCanvas(
  canvas: HTMLCanvasElement,
  settings: ResizeSettings
): Promise<Blob> {
  const meta = FORMAT_META[settings.format];

  if (settings.format === 'bmp') {
    const ctx = canvas.getContext('2d')!;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bytes = encodeBmp24(data, settings.dpi, settings.bgColor);
    return new Blob([new Uint8Array(bytes)], { type: 'image/bmp' });
  }

  if (settings.format === 'gif') {
    const ctx = canvas.getContext('2d')!;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bytes = encodeGif89a(data, settings.transparentBg);
    return new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
  }

  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Encoding failed.'))),
      meta.mime,
      meta.lossy ? Math.max(0.01, Math.min(1, settings.quality / 100)) : undefined
    );
  });

  // Inject real DPI metadata into JPG and PNG outputs
  if (settings.format === 'jpeg') {
    const bytes = new Uint8Array(await rawBlob.arrayBuffer());
    return new Blob([new Uint8Array(injectJpegDpi(bytes, settings.dpi))], { type: 'image/jpeg' });
  }
  if (settings.format === 'png') {
    const bytes = new Uint8Array(await rawBlob.arrayBuffer());
    return new Blob([new Uint8Array(injectPngDpi(bytes, settings.dpi))], { type: 'image/png' });
  }
  return rawBlob;
}

export async function processImage(
  source: SourceImageItem,
  settings: ResizeSettings
): Promise<ProcessedImageResult> {
  const canvas = renderSourceToCanvas(source, settings);
  const blob = await encodeCanvas(canvas, settings);
  const meta = FORMAT_META[settings.format];
  return {
    id: source.id,
    filename: `${baseName(source.name)}-resized.${meta.ext}`,
    blob,
    previewUrl: URL.createObjectURL(blob),
    width: canvas.width,
    height: canvas.height,
    originalSize: source.originalSize,
    size: blob.size,
    format: settings.format,
  };
}

/** Binary search the highest lossy quality (1–100) whose encoded size fits <= targetKb. */
export async function findQualityForTargetKb(
  source: SourceImageItem,
  settings: ResizeSettings,
  targetKb: number
): Promise<number> {
  const targetBytes = Math.max(1024, targetKb * 1024);
  const canvas = renderSourceToCanvas(source, settings);
  let lo = 1;
  let hi = 100;
  let best = 1;
  for (let step = 0; step < 8; step++) {
    const mid = Math.floor((lo + hi) / 2);
    const blob = await encodeCanvas(canvas, { ...settings, quality: mid });
    if (blob.size <= targetBytes) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}
