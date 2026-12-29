import { crc32 } from './crc32';

/** Inject or update JFIF APP0 DPI density inside a JPEG byte buffer. */
export function injectJpegDpi(jpeg: Uint8Array, dpi: number): Uint8Array {
  const safeDpi = Math.max(1, Math.min(65535, Math.round(dpi)));
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;

  // Check if an APP0 JFIF segment is already right after SOI
  if (jpeg.length >= 20 && jpeg[2] === 0xff && jpeg[3] === 0xe0) {
    const isJfif =
      jpeg[6] === 0x4a && // J
      jpeg[7] === 0x46 && // F
      jpeg[8] === 0x49 && // I
      jpeg[9] === 0x46 && // F
      jpeg[10] === 0x00;
    if (isJfif) {
      const copy = jpeg.slice();
      copy[13] = 1; // units = dots per inch
      copy[14] = (safeDpi >> 8) & 0xff;
      copy[15] = safeDpi & 0xff;
      copy[16] = (safeDpi >> 8) & 0xff;
      copy[17] = safeDpi & 0xff;
      return copy;
    }
  }

  // Otherwise insert a new 16-byte JFIF APP0 segment after SOI
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
    0x01, 0x01, // version 1.01
    0x01, // units = DPI
    (safeDpi >> 8) & 0xff, safeDpi & 0xff, // Xdensity
    (safeDpi >> 8) & 0xff, safeDpi & 0xff, // Ydensity
    0x00, 0x00, // no thumbnail
  ]);
  const out = new Uint8Array(jpeg.length + app0.length);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(jpeg.subarray(2), 2 + app0.length);
  return out;
}

/** Insert or replace the PNG pHYs chunk with exact DPI metadata. */
export function injectPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || !sig.every((v, i) => png[i] === v)) return png;

  const ppm = Math.max(1, Math.round(dpi / 0.0254)); // pixels per meter
  const physData = new Uint8Array(9);
  const dv = new DataView(physData.buffer);
  dv.setUint32(0, ppm, false);
  dv.setUint32(4, ppm, false);
  physData[8] = 1; // unit = meter

  const type = new Uint8Array([0x70, 0x48, 0x59, 0x73]); // "pHYs"
  const typeAndData = new Uint8Array(4 + 9);
  typeAndData.set(type, 0);
  typeAndData.set(physData, 4);
  const crcVal = crc32(typeAndData);

  const physChunk = new Uint8Array(4 + 4 + 9 + 4);
  const cdv = new DataView(physChunk.buffer);
  cdv.setUint32(0, 9, false);
  physChunk.set(typeAndData, 4);
  cdv.setUint32(17, crcVal, false);

  const chunks: Uint8Array[] = [png.subarray(0, 8)];
  let offset = 8;
  let inserted = false;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);

  while (offset + 8 <= png.length) {
    const len = view.getUint32(offset, false);
    const total = 12 + len;
    if (offset + total > png.length) break;
    const chunkType = String.fromCharCode(
      png[offset + 4],
      png[offset + 5],
      png[offset + 6],
      png[offset + 7]
    );
    if (chunkType === 'pHYs') {
      // skip old pHYs chunk
      offset += total;
      continue;
    }
    chunks.push(png.subarray(offset, offset + total));
    if (chunkType === 'IHDR' && !inserted) {
      chunks.push(physChunk);
      inserted = true;
    }
    offset += total;
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Encode ImageData into a real 24-bit uncompressed BMP file with DPI metadata. */
export function encodeBmp24(imageData: ImageData, dpi: number, bgHex = '#ffffff'): Uint8Array {
  const { width, height, data } = imageData;
  const [br, bg, bb] = parseHexRgb(bgHex);
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const fileSize = 54 + pixelBytes;
  const out = new Uint8Array(fileSize);
  const dv = new DataView(out.buffer);
  const ppm = Math.max(1, Math.round(dpi / 0.0254));

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // B
  out[1] = 0x4d; // M
  dv.setUint32(2, fileSize, true);
  dv.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, height, true); // bottom-up
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, pixelBytes, true);
  dv.setInt32(38, ppm, true);
  dv.setInt32(42, ppm, true);

  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    const dstRow = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const si = (srcY * width + x) * 4;
      const a = data[si + 3] / 255;
      const r = Math.round(data[si] * a + br * (1 - a));
      const g = Math.round(data[si + 1] * a + bg * (1 - a));
      const b = Math.round(data[si + 2] * a + bb * (1 - a));
      const di = dstRow + x * 3;
      out[di] = b;
      out[di + 1] = g;
      out[di + 2] = r;
    }
  }
  return out;
}

/**
 * Pure TypeScript GIF89a encoder with median-cut 256-color quantization,
 * optional 1-bit transparency, and spec-compliant variable-width LZW compression.
 */
export function encodeGif89a(imageData: ImageData, allowTransparency = true): Uint8Array {
  const { width, height, data } = imageData;
  const pixelCount = width * height;
  const sampleStep = Math.max(1, Math.floor(pixelCount / 16000));

  let hasTransparent = false;
  const samples: [number, number, number][] = [];
  for (let i = 0; i < pixelCount; i++) {
    const a = data[i * 4 + 3];
    if (allowTransparency && a < 128) {
      hasTransparent = true;
      continue;
    }
    if (i % sampleStep === 0) {
      samples.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
    }
  }
  if (samples.length === 0) samples.push([255, 255, 255]);

  // Median-cut quantization down to up to 255 colors (+1 slot for transparency if needed)
  const maxColors = hasTransparent ? 255 : 256;
  const palette = medianCut(samples, maxColors);
  const transparentIndex = hasTransparent ? palette.length : -1;
  if (hasTransparent) palette.push([0, 0, 0]);

  // Pad palette to power of 2 (min 2)
  let colorDepth = 1;
  while ((1 << colorDepth) < palette.length && colorDepth < 8) colorDepth++;
  const tableSize = 1 << colorDepth;
  while (palette.length < tableSize) palette.push([0, 0, 0]);

  // Map every pixel to nearest palette index with small cache for speed
  const indices = new Uint8Array(pixelCount);
  const cache = new Map<number, number>();
  for (let i = 0; i < pixelCount; i++) {
    const si = i * 4;
    if (hasTransparent && data[si + 3] < 128) {
      indices[i] = transparentIndex;
      continue;
    }
    const r = data[si];
    const g = data[si + 1];
    const b = data[si + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let idx = cache.get(key);
    if (idx === undefined) {
      let best = 0;
      let bestDist = Infinity;
      const limit = hasTransparent ? transparentIndex : palette.length;
      for (let p = 0; p < limit; p++) {
        const dr = r - palette[p][0];
        const dg = g - palette[p][1];
        const db = b - palette[p][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      idx = best;
      cache.set(key, idx);
    }
    indices[i] = idx;
  }

  const out: number[] = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  };
  const pushU16 = (v: number) => {
    out.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header
  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  out.push(0x80 | ((colorDepth - 1) << 4) | (colorDepth - 1)); // Global Color Table flag
  out.push(0); // bg color index
  out.push(0); // aspect ratio

  // Global Color Table
  for (const [r, g, b] of palette) out.push(r, g, b);

  // Graphic Control Extension (only when transparent)
  if (hasTransparent) {
    out.push(0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, transparentIndex, 0x00);
  }

  // Image Descriptor
  out.push(0x2c);
  pushU16(0);
  pushU16(0);
  pushU16(width);
  pushU16(height);
  out.push(0x00);

  // LZW image data
  const minCodeSize = Math.max(2, colorDepth);
  out.push(minCodeSize);
  const lzwBytes = lzwEncode(indices, minCodeSize);
  for (let pos = 0; pos < lzwBytes.length; pos += 255) {
    const chunkLen = Math.min(255, lzwBytes.length - pos);
    out.push(chunkLen);
    for (let i = 0; i < chunkLen; i++) out.push(lzwBytes[pos + i]);
  }
  out.push(0x00); // block terminator
  out.push(0x3b); // trailer

  return new Uint8Array(out);
}

function medianCut(colors: [number, number, number][], maxColors: number): [number, number, number][] {
  const buckets: [number, number, number][][] = [colors];
  while (buckets.length < maxColors) {
    let splitIdx = -1;
    let bestRange = -1;
    let bestChannel = 0;
    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i];
      if (b.length < 2) continue;
      let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
      for (const [r, g, bl] of b) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (g < minG) minG = g;
        if (g > maxG) maxG = g;
        if (bl < minB) minB = bl;
        if (bl > maxB) maxB = bl;
      }
      const rR = maxR - minR;
      const rG = maxG - minG;
      const rB = maxB - minB;
      const max = Math.max(rR, rG, rB);
      if (max > bestRange) {
        bestRange = max;
        splitIdx = i;
        bestChannel = max === rR ? 0 : max === rG ? 1 : 2;
      }
    }
    if (splitIdx === -1 || bestRange === 0) break;
    const target = buckets[splitIdx];
    target.sort((a, b) => a[bestChannel] - b[bestChannel]);
    const mid = Math.floor(target.length / 2);
    buckets.splice(splitIdx, 1, target.slice(0, mid), target.slice(mid));
  }
  return buckets.map((b) => {
    let r = 0, g = 0, bl = 0;
    for (const c of b) {
      r += c[0];
      g += c[1];
      bl += c[2];
    }
    const n = b.length || 1;
    return [Math.round(r / n), Math.round(g / n), Math.round(bl / n)];
  });
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  const MAX_CODE = 4096;

  let dict = new Map<number, number>();
  const bytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emit = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  emit(clearCode);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const existing = dict.get(key);
    if (existing !== undefined) {
      prefix = existing;
    } else {
      emit(prefix);
      if (nextCode < MAX_CODE) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        emit(clearCode);
        dict = new Map();
        codeSize = minCodeSize + 1;
        nextCode = endCode + 1;
      }
      prefix = k;
    }
  }
  emit(prefix);
  emit(endCode);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);
  return new Uint8Array(bytes);
}

/** Zero-dependency PKZIP writer (STORE mode) with valid CRC32 and UTF-8 names. */
export async function createZipBlob(entries: { name: string; blob: Blob }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((Math.floor(now.getSeconds() / 2)) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const data = new Uint8Array(await entry.blob.arrayBuffer());
    const checksum = crc32(data);

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true); // version needed
    ldv.setUint16(6, 0x0800, true); // UTF-8 flag
    ldv.setUint16(8, 0, true); // method: STORE
    ldv.setUint16(10, dosTime, true);
    ldv.setUint16(12, dosDate, true);
    ldv.setUint32(14, checksum, true);
    ldv.setUint32(18, data.length, true);
    ldv.setUint32(22, data.length, true);
    ldv.setUint16(26, nameBytes.length, true);
    ldv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(ch.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint16(12, dosTime, true);
    cdv.setUint16(14, dosDate, true);
    cdv.setUint32(16, checksum, true);
    cdv.setUint32(20, data.length, true);
    cdv.setUint32(24, data.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    parts.push(lh, data);
    central.push(ch);
    offset += lh.length + data.length;
  }

  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralSize, true);
  edv.setUint32(16, offset, true);

  return new Blob([...parts, ...central, eocd] as BlobPart[], { type: 'application/zip' });
}
