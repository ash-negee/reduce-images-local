import { useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface CompareSliderProps {
  originalUrl: string;
  processedUrl: string;
  alt: string;
}

export function CompareSlider({ originalUrl, processedUrl, alt }: CompareSliderProps) {
  const [pct, setPct] = useState(50);

  return (
    <div className="compare-wrap">
      <img src={processedUrl} alt={`Resized ${alt}`} className="compare-base" draggable={false} />
      <div
        className="compare-overlay"
        style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }}
      >
        <img src={originalUrl} alt={`Original ${alt}`} draggable={false} />
      </div>
      <div className="compare-divider" style={{ left: `${pct}%` }} aria-hidden="true">
        <span className="compare-knob">
          <MoveHorizontal size={16} aria-hidden="true" />
        </span>
      </div>
      <span className="compare-tag" style={{ left: 10 }}>Original</span>
      <span className="compare-tag" style={{ right: 10 }}>Resized</span>
      <input
        type="range"
        min={0}
        max={100}
        value={pct}
        aria-label="Compare original and resized image position"
        className="compare-range-input"
        onChange={(e) => setPct(Number(e.target.value))}
      />
    </div>
  );
}
