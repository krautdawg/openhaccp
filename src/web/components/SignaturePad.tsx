import { useEffect, useId, useRef } from 'react';

/**
 * Signature field on a canvas: finger, stylus or mouse via pointer events. Reports a PNG data URL (transparent
 * background, so an empty field is fully transparent) or null after clearing.
 */
export function SignaturePad({ label, required, error, onChange }: { label: string; required?: boolean; error?: string; onChange: (png: string | null) => void }) {
  const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = canvas.current!;
    // Sharp lines on dense screens, capped so the PNG stays well under the 200 KB limit.
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(c.clientWidth * scale);
    c.height = Math.round(c.clientHeight * scale);
    const ctx = c.getContext('2d')!;
    ctx.scale(scale, scale);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(c).color;
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function line(to: { x: number; y: number }) {
    const ctx = canvas.current!.getContext('2d')!;
    const from = last.current ?? { x: to.x - 0.1, y: to.y };
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    last.current = to;
  }
  function end() {
    if (!last.current) return;
    last.current = null;
    onChange(canvas.current!.toDataURL('image/png'));
  }
  function clear() {
    const c = canvas.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    onChange(null);
  }

  return (
    <div className="field">
      <span className="label" id={`${id}-label`}>{label}{required ? '' : ' (freiwillig)'}</span>
      <div className="sig-pad" data-invalid={error ? true : undefined}>
        <canvas
          ref={canvas}
          role="img"
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            last.current = null;
            line(point(e));
          }}
          onPointerMove={(e) => last.current && line(point(e))}
          onPointerUp={end}
          onPointerCancel={end}
        />
      </div>
      <div className="sig-actions">
        <span id={`${id}-hint`} className="hint">Unterschreib mit Finger, Stift oder Maus über der Linie. Mit der Tastatur geht das nicht; frag dann den Verein nach dem Mandat auf Papier.</span>
        <button type="button" className="btn btn-ghost" onClick={clear}>Unterschrift löschen</button>
      </div>
      {error && <span id={`${id}-error`} className="error" role="alert">{error}</span>}
    </div>
  );
}
