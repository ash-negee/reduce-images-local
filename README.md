# ReduceImages Local — Private In-Browser Image Resizer

A 100% client-side, zero-upload clone of [reduceimages.com](https://www.reduceimages.com/) designed to be hosted freely on **GitHub Pages** with **zero backend**, **zero CDNs**, **zero analytics**, and **zero npm audit vulnerabilities**.

## Features
- **Units:** Resize by **percent (`%`)**, **pixels (`px`)**, **centimeters (`cm`)**, or **inches (`in`)** with aspect-ratio lock.
- **Real DPI Metadata:** Writes actual JFIF `APP0` DPI density (JPG), `pHYs` chunk (PNG), and `BITMAPINFOHEADER` PPM (BMP) with presets `72 / 96 / 150 / 300`.
- **Fit Modes:** `Stretch`, `Crop` (cover/center-crop), and `Fit` (contain with background or transparency).
- **Output Formats (zero external libraries):** `JPG`, `PNG`, `WebP`, **real GIF89a** (pure-TS median-cut + LZW encoder), and **real 24-bit BMP**.
- **Quality & Target KB Solver:** Lossy quality slider (`1%–100%`) plus automatic binary-search fit to any max KB target.
- **Background & Transparency:** Transparent toggle (PNG/WebP/GIF) or custom fill color.
- **Rotate, Flip & Effects:** 90° left/right, flip H/V, grayscale, sepia, invert, brightness, contrast, blur.
- **Batch Mode & Live Compare:** Process unlimited images at once with interactive Before/After wipe slider, side-by-side compare, and zero-dependency PKZIP bulk download.

## Privacy & Security Architecture
- Dependencies: **only** `react`, `react-dom`, and `lucide-react` (`0` vulnerabilities in `npm audit --omit=dev`).
- Strict Content Security Policy in `index.html`: `default-src 'self'; connect-src 'self' data: blob:; img-src 'self' data: blob:;`.
- Zero `fetch()`, zero `XMLHttpRequest`, zero external fonts/scripts/CDNs.

## Development & Build
```bash
npm install
npm run dev
npm run build
```

## GitHub Pages Deployment
Push to `main` and select **Settings → Pages → Source: GitHub Actions**. `.github/workflows/deploy.yml` builds and publishes `dist/`.
