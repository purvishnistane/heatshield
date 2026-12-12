import { useEffect, useRef } from 'react';

/**
 * Ambient atmospheric warm orbs + fine architectural grid behind frosted glass surfaces
 * so backdrop-filter blur reveals genuine luminous depth and refraction.
 */
export function GlassBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Subtle architectural micro-grid */}
      <div className="glass-grid-pattern absolute inset-0 opacity-45" />

      {/* Slow-drifting thermal & frosted-crystal depth orbs */}
      <div className="glass-orb-1 absolute -top-32 -left-24 h-[520px] w-[520px] rounded-full" />
      <div className="glass-orb-2 absolute top-[12%] -right-28 h-[480px] w-[480px] rounded-full" />
      <div className="glass-orb-3 absolute -bottom-36 left-[28%] h-[560px] w-[560px] rounded-full" />
    </div>
  );
}

/**
 * Memorable GPU-composited cursor light spot + frosted glass edge specular illumination
 * + crisp optical click burst. Disabled automatically on touch devices or reduced motion.
 */
export function CursorSpotlight() {
  const haloRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const burstLayerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!finePointer || reducedMotion) return;

    let targetX = -400;
    let targetY = -400;
    let currentX = -400;
    let currentY = -400;
    let visible = false;
    let pressed = false;
    let rafId = 0;
    let activePanel: HTMLElement | null = null;

    const clearPanelHighlight = () => {
      if (activePanel) {
        activePanel.style.removeProperty('--glass-mx');
        activePanel.style.removeProperty('--glass-my');
        activePanel = null;
      }
    };

    const tick = () => {
      // Smooth spring-like damping on GPU transform only (zero layout recalculation)
      currentX += (targetX - currentX) * 0.22;
      currentY += (targetY - currentY) * 0.22;

      const halo = haloRef.current;
      const core = coreRef.current;
      const ring = ringRef.current;

      if (halo) {
        halo.style.opacity = visible ? '1' : '0';
        halo.style.transform = `translate3d(${currentX - 190}px, ${currentY - 190}px, 0)`;
      }
      if (core) {
        core.style.opacity = visible ? '1' : '0';
        const scale = pressed ? 0.72 : 1;
        core.style.transform = `translate3d(${targetX - 36}px, ${targetY - 36}px, 0) scale(${scale})`;
      }
      if (ring) {
        ring.style.opacity = visible ? (pressed ? '0.95' : '0.45') : '0';
        const ringScale = pressed ? 0.65 : 1;
        ring.style.transform = `translate3d(${targetX - 10}px, ${targetY - 10}px, 0) scale(${ringScale})`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!visible) {
        currentX = targetX;
        currentY = targetY;
        visible = true;
      }

      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const panel = targetEl?.closest('.glass-panel, .glass-dark-panel, .glass-interactive') as HTMLElement | null;
      if (panel !== activePanel) {
        clearPanelHighlight();
        activePanel = panel;
      }
      if (activePanel) {
        const rect = activePanel.getBoundingClientRect();
        activePanel.style.setProperty('--glass-mx', `${(e.clientX - rect.left).toFixed(1)}px`);
        activePanel.style.setProperty('--glass-my', `${(e.clientY - rect.top).toFixed(1)}px`);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      pressed = true;

      // Optical click light burst
      const container = burstLayerRef.current;
      if (container) {
        const dot = document.createElement('span');
        dot.className = 'cursor-click-burst';
        dot.style.left = `${e.clientX}px`;
        dot.style.top = `${e.clientY}px`;
        container.appendChild(dot);
        window.setTimeout(() => dot.remove(), 440);
      }
    };

    const onPointerUp = () => {
      pressed = false;
    };

    const onPointerLeave = () => {
      visible = false;
      pressed = false;
      clearPanelHighlight();
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('mouseleave', onPointerLeave);
      clearPanelHighlight();
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden select-none"
    >
      {/* Warm ambient solar spotlight halo trailing pointer */}
      <div ref={haloRef} className="cursor-light-halo" />

      {/* Tight crisp inner specular glow */}
      <div ref={coreRef} className="cursor-light-core" />

      {/* Tiny luminous lens ring around pointer */}
      <div ref={ringRef} className="cursor-light-ring" />

      {/* Transient click light bursts */}
      <div ref={burstLayerRef} className="fixed inset-0" />
    </div>
  );
}
