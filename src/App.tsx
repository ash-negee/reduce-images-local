import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  Lock,
  Moon,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Upload,
  Wand2,
} from 'lucide-react';
import { CompareSlider } from './components/CompareSlider';
import { PrivacyDialog } from './components/PrivacyDialog';
import { createZipBlob } from './lib/encoders';
import {
  FORMAT_META,
  findQualityForTargetKb,
  formatBytes,
  fromPixels,
  getOrientedDims,
  loadSourceImage,
  processImage,
  toPixels,
  triggerDownload,
  type FitMode,
  type OutputFormat,
  type ProcessedImageResult,
  type ResizeSettings,
  type SourceImageItem,
  type UnitType,
} from './lib/imageEngine';

const DEFAULT_EFFECTS = {
  grayscale: false,
  sepia: false,
  invert: false,
  brightness: 100,
  contrast: 100,
  blur: 0,
};

function getSystemScheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getRenderedScheme(): 'light' | 'dark' {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const content = meta?.content ?? 'light dark';
  if (content === 'light' || content === 'dark') return content;
  return getSystemScheme();
}

export default function App() {
  const [items, setItems] = useState<SourceImageItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState('');
  const [panelTab, setPanelTab] = useState<'resize' | 'edit'>('resize');
  const [viewMode, setViewMode] = useState<'split' | 'side' | 'output'>('split');
  const [targetKb, setTargetKb] = useState('');
  const [solvingTarget, setSolvingTarget] = useState(false);
  const [livePreview, setLivePreview] = useState<ProcessedImageResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ProcessedImageResult[] | null>(null);

  const [settings, setSettings] = useState<ResizeSettings>({
    width: 100,
    height: 100,
    unit: 'percent',
    lockAspect: true,
    dpi: 72,
    fitMode: 'stretch',
    format: 'jpeg',
    quality: 85,
    transparentBg: true,
    bgColor: '#ffffff',
    rotation: 0,
    flipX: false,
    flipY: false,
    effects: { ...DEFAULT_EFFECTS },
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const addMoreRef = useRef<HTMLInputElement | null>(null);
  const privacyRef = useRef<HTMLDialogElement | null>(null);

  const activeItem = useMemo(
    () => items.find((i) => i.id === activeId) ?? items[0] ?? null,
    [items, activeId]
  );

  // Sync theme override across tabs
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
        if (meta) {
          meta.content = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark';
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggleTheme = () => {
    const target: 'light' | 'dark' = getRenderedScheme() === 'dark' ? 'light' : 'dark';
    const sys = getSystemScheme();
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    try {
      if (target === sys) {
        localStorage.removeItem('color-scheme');
        if (meta) meta.content = 'light dark';
      } else {
        localStorage.setItem('color-scheme', target);
        if (meta) meta.content = target;
      }
    } catch {
      if (meta) meta.content = target;
    }
  };

  // Debounced live preview for the active image
  useEffect(() => {
    if (!activeItem || results) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const out = await processImage(activeItem, settings);
        if (cancelled) {
          URL.revokeObjectURL(out.previewUrl);
          return;
        }
        setLivePreview((prev) => {
          if (prev) URL.revokeObjectURL(prev.previewUrl);
          return out;
        });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Preview error.');
      }
    }, 110);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeItem, settings, results]);

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setError('');
    setResults((prev) => {
      prev?.forEach((r) => URL.revokeObjectURL(r.previewUrl));
      return null;
    });

    const loaded: SourceImageItem[] = [];
    const rejected: string[] = [];
    for (const f of files) {
      if (!f.type.startsWith('image/') && !/\.(jpe?g|png|bmp|gif|webp|avif|svg)$/i.test(f.name)) {
        rejected.push(f.name);
        continue;
      }
      try {
        loaded.push(await loadSourceImage(f));
      } catch {
        rejected.push(f.name);
      }
    }

    if (rejected.length > 0) {
      setError(`Unsupported file(s) skipped: ${rejected.join(', ')}. Use JPG, PNG, WebP, GIF, or BMP.`);
    }
    if (loaded.length === 0) return;

    setItems((prev) => {
      const next = [...prev, ...loaded];
      if (!activeId) setActiveId(loaded[0].id);
      return next;
    });
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const victim = prev.find((i) => i.id === id);
      if (victim) URL.revokeObjectURL(victim.previewUrl);
      const next = prev.filter((i) => i.id !== id);
      if (activeId === id) setActiveId(next[0]?.id ?? null);
      return next;
    });
  };

  const clearAll = () => {
    items.forEach((i) => URL.revokeObjectURL(i.previewUrl));
    results?.forEach((r) => URL.revokeObjectURL(r.previewUrl));
    if (livePreview) URL.revokeObjectURL(livePreview.previewUrl);
    setItems([]);
    setActiveId(null);
    setLivePreview(null);
    setResults(null);
    setError('');
  };

  const oriented = activeItem
    ? getOrientedDims(activeItem.naturalWidth, activeItem.naturalHeight, settings.rotation)
    : { w: 100, h: 100 };

  const handleUnitChange = (nextUnit: UnitType) => {
    if (!activeItem) {
      setSettings((s) => ({ ...s, unit: nextUnit }));
      return;
    }
    const curWpx = toPixels(settings.width, settings.unit, oriented.w, settings.dpi);
    const curHpx = toPixels(settings.height, settings.unit, oriented.h, settings.dpi);
    setSettings((s) => ({
      ...s,
      unit: nextUnit,
      width: fromPixels(curWpx, nextUnit, oriented.w, s.dpi),
      height: fromPixels(curHpx, nextUnit, oriented.h, s.dpi),
    }));
  };

  const handleWidthChange = (raw: number) => {
    const val = Math.max(0.1, raw || 1);
    setSettings((s) => {
      if (!s.lockAspect || !activeItem) return { ...s, width: val };
      const pxW = toPixels(val, s.unit, oriented.w, s.dpi);
      const pxH = Math.max(1, Math.round(pxW * (oriented.h / oriented.w)));
      return {
        ...s,
        width: val,
        height: fromPixels(pxH, s.unit, oriented.h, s.dpi),
      };
    });
  };

  const handleHeightChange = (raw: number) => {
    const val = Math.max(0.1, raw || 1);
    setSettings((s) => {
      if (!s.lockAspect || !activeItem) return { ...s, height: val };
      const pxH = toPixels(val, s.unit, oriented.h, s.dpi);
      const pxW = Math.max(1, Math.round(pxH * (oriented.w / oriented.h)));
      return {
        ...s,
        height: val,
        width: fromPixels(pxW, s.unit, oriented.w, s.dpi),
      };
    });
  };

  const handleTargetKb = async () => {
    if (!activeItem) return;
    const kb = Number(targetKb);
    if (!kb || kb <= 0) return;
    setSolvingTarget(true);
    setError('');
    try {
      const targetFormat: OutputFormat = FORMAT_META[settings.format].lossy ? settings.format : 'jpeg';
      const q = await findQualityForTargetKb(activeItem, { ...settings, format: targetFormat }, kb);
      setSettings((s) => ({ ...s, format: targetFormat, quality: q }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not fit target file size.');
    } finally {
      setSolvingTarget(false);
    }
  };

  const handleResizeAll = async () => {
    if (items.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const batch: ProcessedImageResult[] = [];
      for (const item of items) {
        batch.push(await processImage(item, settings));
      }
      setResults(batch);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Resizing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadZip = async () => {
    if (!results || results.length === 0) return;
    const zip = await createZipBlob(results.map((r) => ({ name: r.filename, blob: r.blob })));
    triggerDownload(zip, 'resized-images.zip');
  };

  const meta = FORMAT_META[settings.format];
  const savingsPct =
    activeItem && livePreview
      ? Math.round((1 - livePreview.size / Math.max(1, activeItem.originalSize)) * 100)
      : 0;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <header className="site-header">
        <div className="header-inner">
          <a
            href="#/"
            className="brand"
            aria-label="ReduceImages Local home"
            onClick={(e) => {
              e.preventDefault();
              setResults((prev) => {
                prev?.forEach((r) => URL.revokeObjectURL(r.previewUrl));
                return null;
              });
            }}
          >
            <svg className="brand-logo" viewBox="0 0 64 64" fill="none" aria-hidden="true">
              <rect width="64" height="64" rx="14" fill="#0D9488" />
              <rect x="13" y="16" width="38" height="32" rx="5" fill="#fff" />
              <circle cx="24" cy="27" r="4" fill="#0D9488" />
              <path d="M17 42l10-10 7 7 6-5 7 8H17z" fill="#0D9488" />
              <path d="M44 12h8v8M52 12l-9 9" stroke="#CCFBF1" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>
              Reduce<span className="brand-accent">Images</span>
            </span>
            <span className="brand-tag">Local</span>
          </a>

          <div className="header-actions">
            <button
              type="button"
              className="privacy-pill"
              onClick={() => privacyRef.current?.showModal()}
              aria-label="100% local processing — zero uploads. Learn more."
            >
              <ShieldCheck size={16} aria-hidden="true" />
              <span className="privacy-pill-text">100% Local · Zero Uploads</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              id="theme-toggle-btn"
              onClick={toggleTheme}
            >
              <span className="theme-icon-sun" aria-hidden="true"><Moon size={18} /></span>
              <span className="theme-icon-moon" aria-hidden="true"><Sun size={18} /></span>
              <span className="visually-hidden theme-icon-sun">Switch to dark theme</span>
              <span className="visually-hidden theme-icon-moon">Switch to light theme</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="app-main">
        {results ? (
          <section className="result-section" aria-live="polite">
            <div className="result-banner">
              <div className="result-circle">
                <CheckCircle2 size={30} aria-hidden="true" />
              </div>
              <div>
                <h1 className="hero-title" style={{ fontSize: 'clamp(1.45rem, 2.6vw, 2rem)' }}>
                  Your image{results.length === 1 ? ' has' : 's have'} been resized!
                </h1>
                <p style={{ margin: '0.4rem 0 0', color: 'var(--ink-secondary)' }}>
                  Processed 100% locally in your browser &middot; zero uploads.
                </p>
              </div>
              <div className="toolbar-group" style={{ justifyContent: 'center' }}>
                {results.length === 1 ? (
                  <button
                    type="button"
                    className="btn-primary-lg"
                    onClick={() => triggerDownload(results[0].blob, results[0].filename)}
                  >
                    <Download size={20} aria-hidden="true" />
                    Download Image ({formatBytes(results[0].size)})
                  </button>
                ) : (
                  <button type="button" className="btn-primary-lg" onClick={handleDownloadZip}>
                    <Archive size={20} aria-hidden="true" />
                    Download All ({results.length}) as ZIP
                  </button>
                )}
              </div>
              <div className="toolbar-group" style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    results.forEach((r) => URL.revokeObjectURL(r.previewUrl));
                    setResults(null);
                  }}
                >
                  <SlidersHorizontal size={15} aria-hidden="true" /> Adjust settings
                </button>
                <button type="button" className="btn-secondary" onClick={clearAll}>
                  <RotateCcw size={15} aria-hidden="true" /> Start over
                </button>
              </div>
            </div>

            <div className="result-list">
              {results.map((r) => {
                const pct = Math.round((1 - r.size / Math.max(1, r.originalSize)) * 100);
                return (
                  <article className="result-item" key={r.id}>
                    <div className="result-thumb">
                      <img src={r.previewUrl} alt={r.filename} />
                    </div>
                    <div className="result-filename" title={r.filename}>
                      {r.filename}
                    </div>
                    <div className="stats-bar">
                      <span className="stat-pill">
                        <strong>{r.width} &times; {r.height}</strong> px
                      </span>
                      <span className="stat-pill">
                        {formatBytes(r.originalSize)} &rarr; <strong>{formatBytes(r.size)}</strong>
                      </span>
                      <span className={`stat-pill ${pct >= 0 ? 'savings' : 'larger'}`}>
                        {pct >= 0 ? `-${pct}%` : `+${Math.abs(pct)}%`}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => triggerDownload(r.blob, r.filename)}
                    >
                      <Download size={15} aria-hidden="true" /> Download
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        ) : items.length === 0 ? (
          <section className="hero-stage">
            <h1 className="hero-title">Resize, compress &amp; convert images locally</h1>
            <p className="hero-subtitle">
              A private, unlimited clone of ReduceImages — resize by percent, pixels, cm, or inches, set real DPI, choose Stretch/Crop/Fit, apply effects, and export JPG, PNG, WebP, GIF, or BMP without ever uploading a photo.
            </p>
            {error && (
              <div className="alert alert-danger" style={{ marginBottom: '1rem', textAlign: 'left' }}>
                {error}
              </div>
            )}
            <div
              className={`dropzone${isDragging ? ' is-dragging' : ''}`}
              onDragEnter={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFiles(e.dataTransfer.files);
              }}
            >
              <input
                ref={fileInputRef}
                id="image-upload-input"
                type="file"
                accept="image/jpeg,image/png,image/bmp,image/gif,image/webp,.jpg,.jpeg,.png,.bmp,.gif,.webp"
                multiple
                className="visually-hidden"
                onChange={(e) => {
                  if (e.target.files) handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn-primary-lg"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={21} aria-hidden="true" />
                Select Image(s)
              </button>
              <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
                Drop one or multiple images here, or browse
              </p>
              <div className="format-chips" aria-label="Supported image formats">
                {['JPG', 'PNG', 'WebP', 'GIF', 'BMP'].map((f) => (
                  <span key={f} className="chip">{f}</span>
                ))}
              </div>
              <span className="local-chip">
                <ShieldCheck size={14} aria-hidden="true" />
                Images never leave your device
              </span>
            </div>
          </section>
        ) : (
          <div className="workbench">
            <div className="workbench-main">
              {error && <div className="alert alert-danger">{error}</div>}

              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                <div className="toolbar">
                  <div className="toolbar-group">
                    <div className="segmented" role="group" aria-label="Preview mode">
                      <button type="button" aria-pressed={viewMode === 'split'} onClick={() => setViewMode('split')}>
                        Compare
                      </button>
                      <button type="button" aria-pressed={viewMode === 'side'} onClick={() => setViewMode('side')}>
                        Side by side
                      </button>
                      <button type="button" aria-pressed={viewMode === 'output'} onClick={() => setViewMode('output')}>
                        Result
                      </button>
                    </div>
                  </div>
                  <div className="toolbar-group">
                    <input
                      ref={addMoreRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="visually-hidden"
                      onChange={(e) => {
                        if (e.target.files) handleFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <button type="button" className="btn-secondary" onClick={() => addMoreRef.current?.click()}>
                      <ImagePlus size={15} aria-hidden="true" /> Add images
                    </button>
                    <button type="button" className="btn-ghost-danger" onClick={clearAll}>
                      <Trash2 size={15} aria-hidden="true" /> Clear all
                    </button>
                  </div>
                </div>

                {activeItem && (
                  <div className="stats-bar">
                    <span className="stat-pill" title={activeItem.name}>
                      Original: <strong>{activeItem.naturalWidth}&times;{activeItem.naturalHeight}</strong> &middot; {formatBytes(activeItem.originalSize)}
                    </span>
                    {livePreview && (
                      <>
                        <span className="stat-pill">
                          New: <strong>{livePreview.width}&times;{livePreview.height}</strong> &middot; {formatBytes(livePreview.size)} ({meta.label})
                        </span>
                        <span className={`stat-pill ${savingsPct >= 0 ? 'savings' : 'larger'}`}>
                          {savingsPct >= 0 ? `${savingsPct}% smaller` : `${Math.abs(savingsPct)}% larger`}
                        </span>
                      </>
                    )}
                  </div>
                )}

                <div className="preview-stage">
                  {activeItem && livePreview ? (
                    viewMode === 'split' ? (
                      <CompareSlider
                        originalUrl={activeItem.previewUrl}
                        processedUrl={livePreview.previewUrl}
                        alt={activeItem.name}
                      />
                    ) : viewMode === 'side' ? (
                      <div className="side-by-side-grid">
                        <div className="side-pane">
                          <div className="side-pane-label">
                            <span>Original</span>
                            <span>{formatBytes(activeItem.originalSize)}</span>
                          </div>
                          <img src={activeItem.previewUrl} alt={`Original ${activeItem.name}`} />
                        </div>
                        <div className="side-pane">
                          <div className="side-pane-label">
                            <span>Resized ({meta.label})</span>
                            <span>{formatBytes(livePreview.size)}</span>
                          </div>
                          <img src={livePreview.previewUrl} alt={`Resized ${activeItem.name}`} />
                        </div>
                      </div>
                    ) : (
                      <img src={livePreview.previewUrl} alt={`Resized preview of ${activeItem.name}`} />
                    )
                  ) : (
                    <span style={{ color: 'var(--ink-muted)' }}>Generating local preview…</span>
                  )}
                </div>
              </div>

              {items.length > 0 && (
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                  <div className="toolbar">
                    <strong style={{ fontSize: '0.9rem' }}>
                      Queue ({items.length} image{items.length === 1 ? '' : 's'})
                    </strong>
                    <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                      Click any image to preview settings
                    </span>
                  </div>
                  <div className="queue-grid">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className={`queue-item${activeItem?.id === item.id ? ' is-active' : ''}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => setActiveId(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveId(item.id);
                          }
                        }}
                      >
                        <div className="queue-thumb">
                          <img src={item.previewUrl} alt={item.name} />
                        </div>
                        <div className="queue-name" title={item.name}>{item.name}</div>
                        <div className="queue-meta">
                          <span>{item.naturalWidth}&times;{item.naturalHeight} &middot; {formatBytes(item.originalSize)}</span>
                          <button
                            type="button"
                            className="mini-icon-btn danger"
                            aria-label={`Remove ${item.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeItem(item.id);
                            }}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <aside className="workbench-side">
              <div className="segmented" role="group" aria-label="Settings tab">
                <button type="button" aria-pressed={panelTab === 'resize'} onClick={() => setPanelTab('resize')}>
                  Resize &amp; Format
                </button>
                <button type="button" aria-pressed={panelTab === 'edit'} onClick={() => setPanelTab('edit')}>
                  Rotate &amp; Effects
                </button>
              </div>

              {panelTab === 'resize' ? (
                <>
                  <div className="field">
                    <span className="field-label">Units</span>
                    <div className="segmented" role="group" aria-label="Dimension units">
                      {(
                        [
                          { id: 'percent', label: '%' },
                          { id: 'pixels', label: 'px' },
                          { id: 'centimeters', label: 'cm' },
                          { id: 'inches', label: 'in' },
                        ] as const
                      ).map((u) => (
                        <button
                          type="button"
                          key={u.id}
                          aria-pressed={settings.unit === u.id}
                          onClick={() => handleUnitChange(u.id)}
                        >
                          {u.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="dim-row">
                    <div className="field">
                      <label htmlFor="dim-w">Width (W)</label>
                      <input
                        id="dim-w"
                        type="number"
                        min={1}
                        step={settings.unit === 'pixels' ? 1 : 0.1}
                        className="input"
                        value={settings.width}
                        onChange={(e) => handleWidthChange(Number(e.target.value))}
                      />
                    </div>
                    <button
                      type="button"
                      className="lock-btn"
                      aria-pressed={settings.lockAspect}
                      aria-label={settings.lockAspect ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                      onClick={() => setSettings((s) => ({ ...s, lockAspect: !s.lockAspect }))}
                    >
                      {settings.lockAspect ? <Lock size={16} aria-hidden="true" /> : <Unlock size={16} aria-hidden="true" />}
                    </button>
                    <div className="field">
                      <label htmlFor="dim-h">Height (H)</label>
                      <input
                        id="dim-h"
                        type="number"
                        min={1}
                        step={settings.unit === 'pixels' ? 1 : 0.1}
                        className="input"
                        value={settings.height}
                        onChange={(e) => handleHeightChange(Number(e.target.value))}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="dpi-input">
                      <span>Resolution (DPI)</span>
                      <span style={{ fontWeight: 500, color: 'var(--ink-muted)' }}>{settings.dpi} DPI</span>
                    </label>
                    <input
                      id="dpi-input"
                      type="number"
                      min={1}
                      max={1200}
                      className="input"
                      value={settings.dpi}
                      onChange={(e) => setSettings((s) => ({ ...s, dpi: Math.max(1, Number(e.target.value) || 72) }))}
                    />
                    <div className="dpi-presets">
                      {[72, 96, 150, 300].map((d) => (
                        <button
                          type="button"
                          key={d}
                          className="preset-btn"
                          aria-pressed={settings.dpi === d}
                          onClick={() => setSettings((s) => ({ ...s, dpi: d }))}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  {!settings.lockAspect && (
                    <div className="field">
                      <span className="field-label">Fit mode</span>
                      <div className="segmented" role="group" aria-label="Fit mode">
                        {(['stretch', 'crop', 'fit'] as FitMode[]).map((m) => (
                          <button
                            type="button"
                            key={m}
                            aria-pressed={settings.fitMode === m}
                            onClick={() => setSettings((s) => ({ ...s, fitMode: m }))}
                          >
                            {m[0].toUpperCase() + m.slice(1)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="field">
                    <span className="field-label">Format</span>
                    <div className="format-grid" role="group" aria-label="Output format">
                      {(['jpeg', 'png', 'webp', 'gif', 'bmp'] as OutputFormat[]).map((fmt) => (
                        <button
                          type="button"
                          key={fmt}
                          className="format-btn"
                          aria-pressed={settings.format === fmt}
                          onClick={() => setSettings((s) => ({ ...s, format: fmt }))}
                        >
                          {FORMAT_META[fmt].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {meta.lossy && (
                    <>
                      <div className="field">
                        <label htmlFor="quality-range">
                          <span>Quality</span>
                          <span style={{ color: 'var(--brand-ink)' }}>{settings.quality}%</span>
                        </label>
                        <input
                          id="quality-range"
                          type="range"
                          min={1}
                          max={100}
                          className="range-input"
                          value={settings.quality}
                          onChange={(e) => setSettings((s) => ({ ...s, quality: Number(e.target.value) }))}
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="target-kb">Target max size (KB)</label>
                        <div style={{ display: 'flex', gap: '0.45rem' }}>
                          <input
                            id="target-kb"
                            type="number"
                            min={5}
                            className="input"
                            placeholder="e.g. 100"
                            value={targetKb}
                            onChange={(e) => setTargetKb(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ flexShrink: 0 }}
                            disabled={solvingTarget || !targetKb}
                            onClick={handleTargetKb}
                          >
                            <Wand2 size={15} aria-hidden="true" />
                            {solvingTarget ? '...' : 'Fit'}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="field">
                    <span className="field-label">Background</span>
                    <div className="bg-row">
                      {meta.supportsAlpha && (
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={settings.transparentBg}
                            onChange={(e) => setSettings((s) => ({ ...s, transparentBg: e.target.checked }))}
                          />
                          Transparent
                        </label>
                      )}
                      {(!meta.supportsAlpha || !settings.transparentBg) && (
                        <>
                          <input
                            type="color"
                            aria-label="Background fill color"
                            className="color-swatch"
                            value={settings.bgColor}
                            onChange={(e) => setSettings((s) => ({ ...s, bgColor: e.target.value }))}
                          />
                          <span style={{ fontSize: '0.82rem', fontFamily: 'var(--font-mono)', color: 'var(--ink-secondary)' }}>
                            {settings.bgColor.toUpperCase()}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="field">
                    <span className="field-label">Rotate &amp; Flip</span>
                    <div className="field-row">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setSettings((s) => ({ ...s, rotation: ((s.rotation + 270) % 360) as 0 | 90 | 180 | 270 }))}
                      >
                        <RotateCcw size={15} aria-hidden="true" /> Left 90°
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setSettings((s) => ({ ...s, rotation: ((s.rotation + 90) % 360) as 0 | 90 | 180 | 270 }))}
                      >
                        <RotateCw size={15} aria-hidden="true" /> Right 90°
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        aria-pressed={settings.flipX}
                        onClick={() => setSettings((s) => ({ ...s, flipX: !s.flipX }))}
                      >
                        <FlipHorizontal2 size={15} aria-hidden="true" /> Flip H
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        aria-pressed={settings.flipY}
                        onClick={() => setSettings((s) => ({ ...s, flipY: !s.flipY }))}
                      >
                        <FlipVertical2 size={15} aria-hidden="true" /> Flip V
                      </button>
                    </div>
                  </div>

                  <div className="field">
                    <span className="field-label">Effects</span>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={settings.effects.grayscale}
                        onChange={(e) => setSettings((s) => ({ ...s, effects: { ...s.effects, grayscale: e.target.checked } }))}
                      />
                      Black &amp; White (Grayscale)
                    </label>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={settings.effects.sepia}
                        onChange={(e) => setSettings((s) => ({ ...s, effects: { ...s.effects, sepia: e.target.checked } }))}
                      />
                      Sepia
                    </label>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={settings.effects.invert}
                        onChange={(e) => setSettings((s) => ({ ...s, effects: { ...s.effects, invert: e.target.checked } }))}
                      />
                      Invert colors
                    </label>
                  </div>

                  <div className="field">
                    <label htmlFor="eff-bright">
                      <span>Brightness</span>
                      <span>{settings.effects.brightness}%</span>
                    </label>
                    <input
                      id="eff-bright"
                      type="range"
                      min={50}
                      max={150}
                      className="range-input"
                      value={settings.effects.brightness}
                      onChange={(e) => setSettings((s) => ({ ...s, effects: { ...s.effects, brightness: Number(e.target.value) } }))}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="eff-contrast">
                      <span>Contrast</span>
                      <span>{settings.effects.contrast}%</span>
                    </label>
                    <input
                      id="eff-contrast"
                      type="range"
                      min={50}
                      max={150}
                      className="range-input"
                      value={settings.effects.contrast}
                      onChange={(e) => setSettings((s) => ({ ...s, effects: { ...s.effects, contrast: Number(e.target.value) } }))}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="eff-blur">
                      <span>Blur</span>
                      <span>{settings.effects.blur}px</span>
                    </label>
                    <input
                      id="eff-blur"
                      type="range"
                      min={0}
                      max={10}
                      step={0.5}
                      className="range-input"
                      value={settings.effects.blur}
                      onChange={(e) => setSettings((s) => ({ ...s, effects: { ...s.effects, blur: Number(e.target.value) } }))}
                    />
                  </div>

                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      setSettings((s) => ({
                        ...s,
                        rotation: 0,
                        flipX: false,
                        flipY: false,
                        effects: { ...DEFAULT_EFFECTS },
                      }))
                    }
                  >
                    <Sparkles size={15} aria-hidden="true" /> Reset transform &amp; effects
                  </button>
                </>
              )}

              <button
                type="button"
                className="btn-primary-lg"
                style={{ width: '100%', marginTop: '0.25rem' }}
                disabled={busy}
                onClick={handleResizeAll}
              >
                {busy
                  ? 'Resizing...'
                  : items.length === 1
                    ? 'Resize Image'
                    : `Resize ${items.length} Images`}
              </button>
            </aside>
          </div>
        )}

        <section className="info-section" aria-label="How image resizing works">
          <article className="info-card">
            <h2>What is an image file size?</h2>
            <p>
              Digital images are made of millions of pixels, each storing red, green, and blue color values (usually 3 bytes per pixel). A 10-megapixel photo therefore represents roughly 30 MB of uncompressed pixel data.
            </p>
            <p>
              Formats like JPG and WebP compress redundant detail to shrink file sizes for email and the web, while PNG, GIF, and BMP preserve crisp graphics or lossless data.
            </p>
          </article>
          <article className="info-card">
            <h2>How to reduce image file size</h2>
            <p>
              <strong>Resize dimensions:</strong> Lowering width and height (for example 50% or ~1900 &times; 1100 px) sharply cuts pixel count while keeping photos crisp on phones, laptops, and TVs.
            </p>
            <p>
              <strong>Adjust quality &amp; format:</strong> Exporting as JPG or WebP around 80–90% quality — or using the <em>Target max size (KB)</em> solver — gives dramatic size savings with minimal visible loss.
            </p>
          </article>
          <article className="info-card">
            <h2>Why 100% local matters</h2>
            <p>
              Personal IDs, receipts, family photos, and design assets never leave your computer. Real DPI headers (JFIF/pHYs), GIF89a encoding, 24-bit BMP output, and batch ZIP archives all run right in your browser under a strict zero-external CSP.
            </p>
          </article>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
            <ShieldCheck size={17} color="var(--success)" aria-hidden="true" />
            <span>
              <strong>ReduceImages Local</strong> &mdash; Private in-browser image resizer. Zero uploads.
            </span>
          </div>
          <button
            type="button"
            style={{ border: 0, background: 'transparent', padding: 0, color: 'inherit', textDecoration: 'underline' }}
            onClick={() => privacyRef.current?.showModal()}
          >
            Privacy Guarantee
          </button>
        </div>
      </footer>

      <PrivacyDialog dialogRef={privacyRef} />
    </div>
  );
}
