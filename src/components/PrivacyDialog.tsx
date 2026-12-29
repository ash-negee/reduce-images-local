import { useEffect } from 'react';
import { Lock, ServerOff, ShieldCheck, X } from 'lucide-react';

interface PrivacyDialogProps {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
}

export function PrivacyDialog({ dialogRef }: PrivacyDialogProps) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [dialogRef]);

  return (
    <dialog
      ref={dialogRef}
      id="privacy-dialog"
      aria-labelledby="privacy-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
      }}
    >
      <div className="dialog-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
          <ShieldCheck size={21} color="var(--success)" aria-hidden="true" />
          <h1 id="privacy-dialog-title">100% Local Privacy</h1>
        </div>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close privacy details">
            <X size={18} aria-hidden="true" />
          </button>
        </form>
      </div>
      <div className="dialog-body">
        <p style={{ margin: 0 }}>
          <strong>ReduceImages Local</strong> performs every resize, crop, DPI update, GIF/BMP/WebP/JPG/PNG encoding, and ZIP archive purely inside your browser using native Canvas and TypedArrays.
        </p>

        <div className="dialog-point">
          <span className="dialog-point-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
            <ServerOff size={17} aria-hidden="true" />
          </span>
          <div>
            <h3>Zero Uploads &amp; Zero External Libraries</h3>
            <p>No backend, no CDN scripts, no Google Fonts, no analytics, and zero <code>fetch</code> or <code>XMLHttpRequest</code> calls anywhere in the app.</p>
          </div>
        </div>

        <div className="dialog-point">
          <span className="dialog-point-icon" style={{ background: 'var(--info-soft)', color: 'var(--info)' }}>
            <Lock size={17} aria-hidden="true" />
          </span>
          <div>
            <h3>Browser-Enforced CSP</h3>
            <p>A strict Content Security Policy (<code>default-src &apos;self&apos;; connect-src &apos;self&apos; data: blob:;</code>) ensures your browser physically blocks any third-party outbound connection.</p>
          </div>
        </div>
      </div>
      <div className="dialog-footer">
        <form method="dialog">
          <button type="submit" className="btn-primary" autoFocus>
            Got it
          </button>
        </form>
      </div>
    </dialog>
  );
}
