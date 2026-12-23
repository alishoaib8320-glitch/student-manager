import { useEffect } from 'react';

// Keep in sync with the card selectors in theme.css.
const CARD_SELECTOR = [
  '.card',
  '.stat-card',
  '.module-card',
  '.auth-card',
  '.student-feature__recent',
  '.not-found',
].join(', ');

const MAX_TILT_DEG = 4;

/**
 * Pointer-driven 3D tilt + cursor spotlight for card surfaces.
 * Writes CSS custom properties directly on the hovered card (no React state),
 * so pointer moves never trigger a re-render.
 */
export default function useCardTilt() {
  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let active = null;
    let lastEvent = null;

    const clear = (el) => {
      if (!el) return;
      el.style.removeProperty('--card-tilt-x');
      el.style.removeProperty('--card-tilt-y');
      el.style.removeProperty('--card-mx');
      el.style.removeProperty('--card-my');
      el.style.removeProperty('--card-glow');
    };

    const flush = () => {
      frame = 0;
      if (reducedMotion.matches || !lastEvent) return;

      const el = lastEvent.target instanceof Element ? lastEvent.target.closest(CARD_SELECTOR) : null;
      if (!el) {
        if (active) clear(active);
        active = null;
        return;
      }

      if (active && active !== el) clear(active);
      active = el;

      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const x = Math.min(1, Math.max(0, (lastEvent.clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (lastEvent.clientY - rect.top) / rect.height));

      el.style.setProperty('--card-tilt-x', `${((0.5 - y) * 2 * MAX_TILT_DEG).toFixed(2)}deg`);
      el.style.setProperty('--card-tilt-y', `${((x - 0.5) * 2 * MAX_TILT_DEG).toFixed(2)}deg`);
      el.style.setProperty('--card-mx', `${(x * 100).toFixed(1)}%`);
      el.style.setProperty('--card-my', `${(y * 100).toFixed(1)}%`);
      el.style.setProperty('--card-glow', '1');
    };

    const onPointerMove = (event) => {
      if (event.pointerType === 'touch') return;
      lastEvent = event;
      if (!frame) frame = requestAnimationFrame(flush);
    };

    const onPointerOut = (event) => {
      if (!(event.target instanceof Element)) return;
      const from = event.target.closest(CARD_SELECTOR);
      if (!from) return;
      const to = event.relatedTarget instanceof Element ? event.relatedTarget : null;
      if (!to || !from.contains(to)) {
        clear(from);
        if (active === from) active = null;
      }
    };

    const resetActive = () => {
      if (active) clear(active);
      active = null;
      lastEvent = null;
    };

    // If the OS motion preference flips to "reduce", drop any active tilt.
    const onMotionChange = () => {
      if (reducedMotion.matches) resetActive();
    };

    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerout', onPointerOut, { passive: true });
    window.addEventListener('blur', resetActive);
    reducedMotion.addEventListener?.('change', onMotionChange);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerout', onPointerOut);
      window.removeEventListener('blur', resetActive);
      reducedMotion.removeEventListener?.('change', onMotionChange);
      resetActive();
    };
  }, []);
}
