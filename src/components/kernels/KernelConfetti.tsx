import React, { useEffect, useRef } from 'react';

/*
 * The burst for a kernel discovery: shards fly out of the kernel mark in every direction, spin and
 * fall, about 1.8 seconds, then the canvas goes idle. Muted greys plus the warm and sage highlight
 * families from src/index.css, with a few bright sparks. Skipped when the user prefers reduced motion.
 */

const COLORS = ['#e4e5e9', '#d2d4da', '#9499a8', '#ff4d00', '#ff9c6e', '#8fae9c', '#ff4d00'];

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vr: number;
  color: string;
  spark: boolean;
}

export const KernelConfetti: React.FC<{
  burstKey: string;
  /** Viewport point the burst starts from. Defaults to the middle of the dialog's mark. */
  origin?: { x: number; y: number } | null;
}> = ({ burstKey, origin }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
    };
    resize();
    window.addEventListener('resize', resize);

    const cx = origin?.x ?? window.innerWidth / 2;
    const cy = origin?.y ?? window.innerHeight * 0.32;
    const pieces: Piece[] = Array.from({ length: 110 }, (_, i) => {
      const angle = (i / 110) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 5 + Math.random() * 9;
      const spark = i % 9 === 0;
      return {
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3,
        w: spark ? 3 : 3 + Math.random() * 4,
        h: spark ? 3 : 6 + Math.random() * 7,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.35,
        color: spark ? '#ff5516' : COLORS[Math.floor(Math.random() * COLORS.length)],
        spark,
      };
    });

    const DURATION = 1800;
    const start = performance.now();
    let raf = 0;
    const frame = (t: number) => {
      const elapsed = t - start;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const fade = Math.max(0, 1 - Math.max(0, elapsed - DURATION * 0.5) / (DURATION * 0.5));
      for (const p of pieces) {
        p.vy += 0.22;
        p.vx *= 0.975;
        p.vy *= 0.975;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.globalAlpha = fade * (p.spark ? 0.9 : 1);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.spark) {
          ctx.beginPath();
          ctx.arc(0, 0, p.w / 2 + 0.5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 2)));
        }
        ctx.restore();
      }
      if (elapsed < DURATION) raf = requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [burstKey]);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[61] h-full w-full" />;
};
