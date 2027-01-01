'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/** One 10×15 thermal label: a fixed box that shrinks its content to fit, so nothing spills onto a second label. */
export function FitSheet({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fit = () => {
      const outer = box.current;
      const inner = content.current;
      if (!outer || !inner) return;
      // A smaller scale gets a wider layout, so text re-wraps and only shrinks as much as it has to.
      for (let scale = 1; scale >= 0.4; scale -= 0.03) {
        inner.style.width = `${100 / scale}%`;
        inner.style.minHeight = `${outer.clientHeight / scale}px`;
        inner.style.transform = scale < 1 ? `scale(${scale})` : '';
        if (inner.offsetHeight * scale <= outer.clientHeight + 1) break;
      }
    };
    fit();
    void document.fonts.ready.then(fit);
    window.addEventListener('beforeprint', fit);
    return () => window.removeEventListener('beforeprint', fit);
  }, [children]);
  return (
    <div ref={box} className="sheet">
      <div ref={content} className="sheet-content">{children}</div>
    </div>
  );
}
