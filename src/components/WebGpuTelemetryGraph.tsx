import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Lock, Maximize2, Radio, ZoomIn, ZoomOut } from 'lucide-react';
import {
  buildClosedAreaPath,
  buildLinearPath,
  buildMonotoneSplinePath,
  clampZoomWindow,
  computeSliceStats,
  FULL_ZOOM_WINDOW,
  getZoomLevel,
  panZoomWindow,
  smoothTelemetrySeries,
  TelemetrySmoothingMode,
  TelemetryZoomWindow,
  zoomWindowAt,
} from '../engine/telemetrySmoothing';

export interface TelemetrySeriesConfig {
  id: string;
  label: string;
  color: string;
  unit: string;
  values: number[];
  dashed?: boolean;
  areaFill?: boolean;
  decimals?: number;
}

interface WebGpuTelemetryGraphProps {
  title?: string;
  subtitle?: string;
  ticks: number[];
  series: TelemetrySeriesConfig[];
  yUnit?: string;
  fixedYDomain?: [number, number];
  height?: number;
  compact?: boolean;
  defaultSmoothingMode?: TelemetrySmoothingMode;
  defaultSmoothingStrength?: number;
  headerRight?: React.ReactNode;
  emptyMessage?: string;
  onInspectIndex?: (index: number | null) => void;
}

const SMOOTHING_OPTIONS: Array<{ id: TelemetrySmoothingMode; label: string }> = [
  { id: 'raw', label: 'Raw' },
  { id: 'ema', label: 'EMA' },
  { id: 'kernel', label: 'Kernel' },
];

export const WebGpuTelemetryGraph: React.FC<WebGpuTelemetryGraphProps> = ({
  title,
  subtitle,
  ticks,
  series,
  yUnit = '',
  fixedYDomain,
  height = 176,
  compact = false,
  defaultSmoothingMode = 'ema',
  defaultSmoothingStrength = 0.62,
  headerRight,
  emptyMessage = 'Sampling live WebGPU pipeline telemetry…',
  onInspectIndex,
}) => {
  const uid = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const minimapRef = useRef<SVGSVGElement | null>(null);

  const [smoothingMode, setSmoothingMode] = useState<TelemetrySmoothingMode>(defaultSmoothingMode);
  const [smoothingStrength, setSmoothingStrength] = useState<number>(defaultSmoothingStrength);
  const [showRawGhost, setShowRawGhost] = useState<boolean>(true);
  const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({});
  const [zoomWin, setZoomWin] = useState<TelemetryZoomWindow>(FULL_ZOOM_WINDOW);
  const [followLive, setFollowLive] = useState<boolean>(true);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Drag / brush zoom interaction state
  const [brushRange, setBrushRange] = useState<{ startRatio: number; endRatio: number } | null>(null);
  const dragStateRef = useRef<{
    mode: 'pan' | 'brush';
    startClientX: number;
    startRatio: number;
    initialWin: TelemetryZoomWindow;
    plotWidth: number;
  } | null>(null);
  const minimapDragRef = useRef<{
    startClientX: number;
    initialWin: TelemetryZoomWindow;
    width: number;
  } | null>(null);

  // Real-time frame interpolation state for fluid 60fps transitions on incoming telemetry frames
  const [displaySeriesMap, setDisplaySeriesMap] = useState<Record<string, number[]>>({});
  const displaySeriesRef = useRef<Record<string, number[]>>({});
  const targetSeriesRef = useRef<Record<string, number[]>>({});
  const rafRef = useRef<number | null>(null);

  const sampleCount = ticks.length;
  const zoomLevel = getZoomLevel(zoomWin);
  const isZoomed = zoomLevel > 1.03;

  // Compute smoothed target series for each channel
  const smoothedTargetMap = useMemo(() => {
    const map: Record<string, number[]> = {};
    for (const s of series) {
      map[s.id] = smoothTelemetrySeries(s.values, smoothingMode, smoothingStrength);
    }
    return map;
  }, [series, smoothingMode, smoothingStrength]);

  // Smooth real-time frame interpolation loop (respects prefers-reduced-motion)
  useEffect(() => {
    targetSeriesRef.current = smoothedTargetMap;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion || smoothingMode === 'raw') {
      displaySeriesRef.current = smoothedTargetMap;
      setDisplaySeriesMap(smoothedTargetMap);
      return;
    }

    // Initialize immediately if sample length changed dramatically or first mount
    const prevKeys = Object.keys(displaySeriesRef.current);
    const nextKeys = Object.keys(smoothedTargetMap);
    const needsSnap =
      prevKeys.length === 0 ||
      nextKeys.some((k) => {
        const prevArr = displaySeriesRef.current[k];
        const nextArr = smoothedTargetMap[k];
        return !prevArr || prevArr.length !== nextArr.length;
      });

    if (needsSnap) {
      // Preserve tail smoothness when ring buffer is full (same length) and snap on length growth
      const seeded: Record<string, number[]> = {};
      for (const k of nextKeys) {
        const prevArr = displaySeriesRef.current[k];
        const nextArr = smoothedTargetMap[k];
        if (prevArr && prevArr.length === nextArr.length - 1 && nextArr.length > 1) {
          seeded[k] = [...prevArr, prevArr[prevArr.length - 1]];
        } else {
          seeded[k] = nextArr.slice();
        }
      }
      displaySeriesRef.current = seeded;
      setDisplaySeriesMap(seeded);
    }

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }

    const lerpRate = Math.max(0.18, Math.min(0.45, 0.42 - smoothingStrength * 0.22));
    let frames = 0;

    const step = () => {
      frames += 1;
      const cur = displaySeriesRef.current;
      const target = targetSeriesRef.current;
      let maxDiff = 0;
      const updated: Record<string, number[]> = {};

      for (const key of Object.keys(target)) {
        const tgtArr = target[key];
        const curArr = cur[key] ?? tgtArr;
        if (curArr.length !== tgtArr.length) {
          updated[key] = tgtArr.slice();
          continue;
        }
        const blended = new Array<number>(tgtArr.length);
        for (let i = 0; i < tgtArr.length; i += 1) {
          const diff = tgtArr[i] - curArr[i];
          if (Math.abs(diff) > maxDiff) maxDiff = Math.abs(diff);
          blended[i] = Math.abs(diff) < 0.002 ? tgtArr[i] : curArr[i] + diff * lerpRate;
        }
        updated[key] = blended;
      }

      displaySeriesRef.current = updated;
      setDisplaySeriesMap(updated);

      if (maxDiff > 0.015 && frames < 24) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        displaySeriesRef.current = target;
        setDisplaySeriesMap(target);
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [smoothedTargetMap, smoothingMode, smoothingStrength]);

  // Keep zoomed window anchored to live edge if followLive is ON
  const effectiveZoomWin = useMemo<TelemetryZoomWindow>(() => {
    if (!isZoomed) return FULL_ZOOM_WINDOW;
    if (followLive) {
      const span = zoomWin.end - zoomWin.start;
      return clampZoomWindow({ start: 1 - span, end: 1 });
    }
    return zoomWin;
  }, [followLive, isZoomed, zoomWin]);

  // Visible index slice [startIdx..endIdx]
  const visibleSlice = useMemo(() => {
    if (sampleCount === 0) return { startIdx: 0, endIdx: -1, count: 0 };
    if (sampleCount === 1) return { startIdx: 0, endIdx: 0, count: 1 };
    const startIdx = Math.max(0, Math.floor(effectiveZoomWin.start * (sampleCount - 1)));
    const endIdx = Math.min(
      sampleCount - 1,
      Math.max(startIdx + 1, Math.ceil(effectiveZoomWin.end * (sampleCount - 1))),
    );
    return { startIdx, endIdx, count: endIdx - startIdx + 1 };
  }, [effectiveZoomWin.end, effectiveZoomWin.start, sampleCount]);

  // SVG layout geometry
  const svgW = compact ? 420 : 680;
  const svgH = height;
  const padL = compact ? 34 : 44;
  const padR = 12;
  const padT = 12;
  const padB = compact ? 20 : 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const visibleSeries = useMemo(
    () => series.filter((s) => !hiddenSeries[s.id]),
    [hiddenSeries, series],
  );

  // Dynamic Y domain across visible zoomed slice
  const yDomain = useMemo<[number, number]>(() => {
    if (fixedYDomain) return fixedYDomain;
    let minV = Number.POSITIVE_INFINITY;
    let maxV = Number.NEGATIVE_INFINITY;
    for (const s of visibleSeries) {
      const smoothArr = displaySeriesMap[s.id] ?? smoothedTargetMap[s.id] ?? s.values;
      for (let i = visibleSlice.startIdx; i <= visibleSlice.endIdx; i += 1) {
        const rawV = s.values[i];
        const smV = smoothArr[i];
        if (Number.isFinite(rawV)) {
          if (rawV < minV) minV = rawV;
          if (rawV > maxV) maxV = rawV;
        }
        if (Number.isFinite(smV)) {
          if (smV < minV) minV = smV;
          if (smV > maxV) maxV = smV;
        }
      }
    }
    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) return [0, 100];
    const lo = Math.max(0, minV > 0 ? minV * 0.88 : minV);
    const span = Math.max(1, maxV - lo);
    return [Number(lo.toFixed(2)), Number((maxV + span * 0.14).toFixed(2))];
  }, [displaySeriesMap, fixedYDomain, smoothedTargetMap, visibleSeries, visibleSlice.endIdx, visibleSlice.startIdx]);

  const mapX = useCallback(
    (globalIdx: number) => {
      if (visibleSlice.count <= 1) return padL + plotW / 2;
      const frac = (globalIdx - visibleSlice.startIdx) / Math.max(1, visibleSlice.endIdx - visibleSlice.startIdx);
      return padL + frac * plotW;
    },
    [padL, plotW, visibleSlice.count, visibleSlice.endIdx, visibleSlice.startIdx],
  );

  const mapY = useCallback(
    (val: number) => {
      const [lo, hi] = yDomain;
      const clamped = Math.min(hi, Math.max(lo, val));
      const frac = (clamped - lo) / Math.max(1e-6, hi - lo);
      return padT + (1 - frac) * plotH;
    },
    [padT, plotH, yDomain],
  );

  // Build SVG paths for smoothed and raw ghost series
  const renderedSeries = useMemo(() => {
    if (visibleSlice.count < 1) return [];
    return visibleSeries.map((s) => {
      const smoothArr = displaySeriesMap[s.id] ?? smoothedTargetMap[s.id] ?? s.values;
      const smoothPts: Array<{ x: number; y: number; val: number; raw: number; idx: number }> = [];
      const rawPts: Array<{ x: number; y: number }> = [];

      for (let i = visibleSlice.startIdx; i <= visibleSlice.endIdx; i += 1) {
        const x = mapX(i);
        const smVal = smoothArr[i] ?? s.values[i] ?? 0;
        const rawVal = s.values[i] ?? smVal;
        smoothPts.push({ x, y: mapY(smVal), val: smVal, raw: rawVal, idx: i });
        rawPts.push({ x, y: mapY(rawVal) });
      }

      const linePath =
        smoothingMode === 'raw' ? buildLinearPath(smoothPts) : buildMonotoneSplinePath(smoothPts);
      const areaPath = s.areaFill ? buildClosedAreaPath(linePath, smoothPts, padT + plotH) : '';
      const rawGhostPath =
        smoothingMode !== 'raw' && showRawGhost ? buildLinearPath(rawPts) : '';

      return {
        ...s,
        smoothPts,
        linePath,
        areaPath,
        rawGhostPath,
      };
    });
  }, [
    displaySeriesMap,
    mapX,
    mapY,
    padT,
    plotH,
    showRawGhost,
    smoothedTargetMap,
    smoothingMode,
    visibleSeries,
    visibleSlice.count,
    visibleSlice.endIdx,
    visibleSlice.startIdx,
  ]);

  // Visible slice stats for primary series
  const primaryStats = useMemo(() => {
    const primary = visibleSeries[0] ?? series[0];
    if (!primary || visibleSlice.count === 0) return null;
    const smoothArr = displaySeriesMap[primary.id] ?? smoothedTargetMap[primary.id] ?? primary.values;
    const sliceRaw = primary.values.slice(visibleSlice.startIdx, visibleSlice.endIdx + 1);
    const sliceSmoothed = smoothArr.slice(visibleSlice.startIdx, visibleSlice.endIdx + 1);
    const rawStats = computeSliceStats(sliceRaw);
    const smStats = computeSliceStats(sliceSmoothed);
    // Compute jitter reduction (% reduction in frame-to-frame delta amplitude)
    const meanAbsDelta = (arr: number[]) => {
      if (arr.length < 2) return 0;
      let acc = 0;
      for (let i = 1; i < arr.length; i += 1) acc += Math.abs(arr[i] - arr[i - 1]);
      return acc / (arr.length - 1);
    };
    const rawDelta = meanAbsDelta(sliceRaw);
    const smDelta = meanAbsDelta(sliceSmoothed);
    const jitterCutPct =
      rawDelta > 1e-4 ? Math.max(0, Math.round(((rawDelta - smDelta) / rawDelta) * 100)) : 0;

    return {
      label: primary.label,
      unit: primary.unit,
      decimals: primary.decimals ?? 1,
      mean: smStats.mean,
      p95: rawStats.p95,
      jitterCutPct,
    };
  }, [displaySeriesMap, series, smoothedTargetMap, visibleSeries, visibleSlice.endIdx, visibleSlice.startIdx, visibleSlice.count]);

  // Minimap sparkline path (for primary visible channel across full buffer)
  const minimapPath = useMemo(() => {
    const primary = visibleSeries[0] ?? series[0];
    if (!primary || sampleCount < 2) return '';
    const vals = smoothedTargetMap[primary.id] ?? primary.values;
    const minV = fixedYDomain ? fixedYDomain[0] : Math.min(...vals);
    const maxV = fixedYDomain ? fixedYDomain[1] : Math.max(...vals, minV + 1);
    const pts = vals.map((v, idx) => ({
      x: (idx / Math.max(1, sampleCount - 1)) * svgW,
      y: 22 - ((v - minV) / Math.max(1e-5, maxV - minV)) * 18,
    }));
    return buildLinearPath(pts);
  }, [fixedYDomain, sampleCount, series, smoothedTargetMap, svgW, visibleSeries]);

  // Wheel zoom handler (non-passive listener so page doesn't scroll while zooming graph)
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const handleWheel = (e: WheelEvent) => {
      if (sampleCount < 4) return;
      e.preventDefault();
      const rect = svgEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((e.clientX - rect.left) / rect.width) * svgW;
      const anchor = Math.min(1, Math.max(0, (svgX - padL) / plotW));
      const factor = e.deltaY < 0 ? 0.78 : 1.28;
      setZoomWin((prev) => {
        const base = followLive && getZoomLevel(prev) > 1.03
          ? clampZoomWindow({ start: 1 - (prev.end - prev.start), end: 1 })
          : prev;
        const next = zoomWindowAt(base, anchor, factor);
        if (next.end < 0.995) {
          setFollowLive(false);
        }
        return next;
      });
    };

    svgEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => svgEl.removeEventListener('wheel', handleWheel);
  }, [followLive, padL, plotW, sampleCount, svgW]);

  const handleZoomIn = () => {
    setZoomWin((prev) => {
      const base = followLive && getZoomLevel(prev) > 1.03
        ? clampZoomWindow({ start: 1 - (prev.end - prev.start), end: 1 })
        : prev;
      return zoomWindowAt(base, 0.85, 0.65);
    });
  };

  const handleZoomOut = () => {
    setZoomWin((prev) => {
      const next = zoomWindowAt(prev, 0.5, 1.54);
      if (getZoomLevel(next) <= 1.04) {
        setFollowLive(true);
        return FULL_ZOOM_WINDOW;
      }
      return next;
    });
  };

  const handleResetZoom = () => {
    setZoomWin(FULL_ZOOM_WINDOW);
    setFollowLive(true);
    setBrushRange(null);
  };

  const getRatioFromClientX = (clientX: number): number => {
    const svgEl = svgRef.current;
    if (!svgEl) return 0;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const svgX = ((clientX - rect.left) / rect.width) * svgW;
    return Math.min(1, Math.max(0, (svgX - padL) / plotW));
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (sampleCount < 4) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = getRatioFromClientX(e.clientX);
    const mode: 'pan' | 'brush' = isZoomed && !e.shiftKey ? 'pan' : 'brush';
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode,
      startClientX: e.clientX,
      startRatio: ratio,
      initialWin: effectiveZoomWin,
      plotWidth: (rect.width * plotW) / svgW,
    };
    if (mode === 'brush') {
      setBrushRange({ startRatio: ratio, endRatio: ratio });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (sampleCount === 0) return;
    const ratio = getRatioFromClientX(e.clientX);

    if (dragStateRef.current) {
      const drag = dragStateRef.current;
      if (drag.mode === 'pan') {
        const dxPx = e.clientX - drag.startClientX;
        const deltaFrac = -dxPx / Math.max(40, drag.plotWidth);
        const panned = panZoomWindow(drag.initialWin, deltaFrac);
        setZoomWin(panned);
        setFollowLive(panned.end >= 0.995);
        return;
      }
      setBrushRange({ startRatio: drag.startRatio, endRatio: ratio });
      return;
    }

    const idx = Math.round(
      visibleSlice.startIdx + ratio * Math.max(0, visibleSlice.endIdx - visibleSlice.startIdx),
    );
    const clampedIdx = Math.min(sampleCount - 1, Math.max(0, idx));
    setHoveredIdx(clampedIdx);
    onInspectIndex?.(clampedIdx);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.mode === 'brush' && brushRange) {
      const lo = Math.min(brushRange.startRatio, brushRange.endRatio);
      const hi = Math.max(brushRange.startRatio, brushRange.endRatio);
      setBrushRange(null);
      if (hi - lo > 0.04) {
        const span = drag.initialWin.end - drag.initialWin.start;
        const nextStart = drag.initialWin.start + lo * span;
        const nextEnd = drag.initialWin.start + hi * span;
        const clamped = clampZoomWindow({ start: nextStart, end: nextEnd });
        setZoomWin(clamped);
        setFollowLive(clamped.end >= 0.995);
      }
    }
  };

  const handlePointerLeave = () => {
    if (!dragStateRef.current) {
      setHoveredIdx(null);
      onInspectIndex?.(null);
    }
  };

  // Minimap scrub handlers
  const handleMinimapPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isZoomed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const clickRatio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const span = effectiveZoomWin.end - effectiveZoomWin.start;
    // If clicked outside handle, jump center to click position
    let startWin = effectiveZoomWin;
    if (clickRatio < effectiveZoomWin.start || clickRatio > effectiveZoomWin.end) {
      startWin = clampZoomWindow({ start: clickRatio - span / 2, end: clickRatio + span / 2 });
      setZoomWin(startWin);
      setFollowLive(startWin.end >= 0.995);
    }
    minimapDragRef.current = {
      startClientX: e.clientX,
      initialWin: startWin,
      width: rect.width,
    };
  };

  const handleMinimapPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = minimapDragRef.current;
    if (!drag) return;
    const dxFrac = (e.clientX - drag.startClientX) / Math.max(40, drag.width);
    const span = drag.initialWin.end - drag.initialWin.start;
    const next = clampZoomWindow({
      start: drag.initialWin.start + dxFrac,
      end: drag.initialWin.start + dxFrac + span,
    });
    setZoomWin(next);
    setFollowLive(next.end >= 0.995);
  };

  const handleMinimapPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!minimapDragRef.current) return;
    minimapDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const activeIdx =
    hoveredIdx !== null && hoveredIdx >= visibleSlice.startIdx && hoveredIdx <= visibleSlice.endIdx
      ? hoveredIdx
      : visibleSlice.endIdx;
  const activeTick = activeIdx >= 0 ? ticks[activeIdx] : null;

  const yTicks = useMemo(() => {
    const [lo, hi] = yDomain;
    const mid = lo + (hi - lo) / 2;
    return [hi, mid, lo];
  }, [yDomain]);

  const xTickIndices = useMemo(() => {
    if (visibleSlice.count <= 1) return visibleSlice.count === 1 ? [visibleSlice.startIdx] : [];
    const targetStops = compact ? 3 : 5;
    const indices: number[] = [];
    for (let i = 0; i < targetStops; i += 1) {
      const idx = Math.round(
        visibleSlice.startIdx +
          (i / (targetStops - 1)) * (visibleSlice.endIdx - visibleSlice.startIdx),
      );
      if (indices[indices.length - 1] !== idx) indices.push(idx);
    }
    return indices;
  }, [compact, visibleSlice.count, visibleSlice.endIdx, visibleSlice.startIdx]);

  const toggleSeries = (id: string) => {
    setHiddenSeries((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      const anyLeft = series.some((s) => !next[s.id]);
      return anyLeft ? next : prev;
    });
  };

  return (
    <div ref={containerRef} className="w-full space-y-2.5">
      {/* Header Row */}
      {(title || headerRight) && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && (
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  className={`${
                    compact ? 'font-mono text-[11px] font-semibold text-white' : 'font-display text-sm font-semibold text-white'
                  }`}
                >
                  {title}
                </h3>
                {activeTick !== null && (
                  <span className="font-mono text-[10.5px] tabular-nums text-[#FF8C5A]">
                    t{activeTick}
                  </span>
                )}
              </div>
            )}
            {subtitle && (
              <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[#8C919F]">
                {subtitle}
              </div>
            )}
          </div>
          {headerRight && <div className="flex items-center gap-2 shrink-0">{headerRight}</div>}
        </div>
      )}

      {/* Real-Time Frame Smoothing & Interactive Zoom Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-white/[0.06] py-1.5">
        {/* Left: Smoothing Mode + Alpha Scrubber + Raw Ghost */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Frame smoothing filter"
            className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#101218] p-0.5"
          >
            {SMOOTHING_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSmoothingMode(opt.id)}
                className={`rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors whitespace-nowrap shrink-0 ${
                  smoothingMode === opt.id
                    ? 'bg-[#FF5516] font-semibold text-white'
                    : 'text-[#8C919F] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {smoothingMode !== 'raw' && (
            <>
              <label className="inline-flex items-center gap-1.5 font-mono text-[10.5px] tabular-nums text-[#9AA0B0]">
                <span className="hidden sm:inline">Smooth</span>
                <input
                  type="range"
                  min={15}
                  max={90}
                  step={5}
                  value={Math.round(smoothingStrength * 100)}
                  onChange={(e) => setSmoothingStrength(Number(e.target.value) / 100)}
                  aria-label="Frame smoothing strength"
                  className="h-1 w-14 cursor-pointer accent-[#22D3EE]"
                />
                <span className="w-7 text-cyan-300">{Math.round(smoothingStrength * 100)}%</span>
              </label>

              <button
                type="button"
                onClick={() => setShowRawGhost((v) => !v)}
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors whitespace-nowrap shrink-0 ${
                  showRawGhost
                    ? 'border-white/15 bg-white/[0.06] text-[#D4D8E4]'
                    : 'border-white/[0.07] bg-transparent text-[#6E7485] hover:text-white'
                }`}
              >
                Ghost {showRawGhost ? 'ON' : 'OFF'}
              </button>
            </>
          )}
        </div>

        {/* Right: Interactive Zoom & Follow Controls */}
        <div className="flex items-center gap-1 font-mono text-[10.5px] tabular-nums">
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={!isZoomed}
            title="Zoom out (scroll down)"
            aria-label="Zoom out"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/[0.1] bg-[#101218] text-[#C8CCD8] hover:border-white/25 hover:text-white disabled:opacity-35"
          >
            <ZoomOut className="h-3 w-3" />
          </button>
          <span className="min-w-[36px] text-center text-[#D8DCE8]">
            {zoomLevel.toFixed(1)}×
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={zoomLevel >= 9.8 || sampleCount < 4}
            title="Zoom in (scroll up or drag range)"
            aria-label="Zoom in"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/[0.1] bg-[#101218] text-[#C8CCD8] hover:border-white/25 hover:text-white disabled:opacity-35"
          >
            <ZoomIn className="h-3 w-3" />
          </button>
          {isZoomed && (
            <>
              <button
                type="button"
                onClick={() => setFollowLive((v) => !v)}
                title={followLive ? 'Following live edge (click to freeze view)' : 'View pinned (click to follow live stream)'}
                className={`inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] transition-colors whitespace-nowrap shrink-0 ${
                  followLive
                    ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                    : 'border-amber-400/35 bg-amber-500/12 text-amber-200'
                }`}
              >
                {followLive ? <Radio className="h-2.5 w-2.5" /> : <Lock className="h-2.5 w-2.5" />}
                {followLive ? 'Live' : 'Pinned'}
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                title="Reset zoom to 1.0x (or double-click chart)"
                className="inline-flex h-6 items-center gap-1 rounded border border-white/[0.1] bg-[#101218] px-1.5 text-[10px] text-[#C8CCD8] hover:border-white/25 hover:text-white whitespace-nowrap shrink-0"
              >
                <Maximize2 className="h-2.5 w-2.5" />
                1×
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Numeric Readout & Interactive Series Legend */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[10.5px] tabular-nums">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {series.map((s) => {
            const isHidden = Boolean(hiddenSeries[s.id]);
            const smArr = displaySeriesMap[s.id] ?? smoothedTargetMap[s.id] ?? s.values;
            const smVal = activeIdx >= 0 ? smArr[activeIdx] : null;
            const rawVal = activeIdx >= 0 ? s.values[activeIdx] : null;
            const dec = s.decimals ?? 1;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => toggleSeries(s.id)}
                className={`inline-flex items-center gap-1.5 transition-opacity whitespace-nowrap ${
                  isHidden ? 'opacity-35' : 'opacity-100 hover:opacity-85'
                }`}
              >
                <span
                  className="inline-block h-[2px] w-3 shrink-0"
                  style={{
                    backgroundColor: s.color,
                    borderBottom: s.dashed ? `1px dashed ${s.color}` : undefined,
                  }}
                />
                <span className="text-[#9AA0B0]">{s.label}</span>
                {smVal !== null && Number.isFinite(smVal) && (
                  <span className="font-semibold text-white">
                    {smVal.toFixed(dec)}
                    {s.unit}
                  </span>
                )}
                {smoothingMode !== 'raw' &&
                  rawVal !== null &&
                  smVal !== null &&
                  Math.abs(rawVal - smVal) >= 0.05 && (
                    <span className="text-[9.5px] text-[#6E7485]">
                      (raw {rawVal.toFixed(dec)})
                    </span>
                  )}
              </button>
            );
          })}
        </div>

        {primaryStats && (
          <div className="flex items-center gap-2 text-[10px] text-[#7E8494] whitespace-nowrap">
            <span>
              Mean {primaryStats.mean.toFixed(primaryStats.decimals)}
              {primaryStats.unit}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              P95 {primaryStats.p95.toFixed(primaryStats.decimals)}
              {primaryStats.unit}
            </span>
            {smoothingMode !== 'raw' && primaryStats.jitterCutPct > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-cyan-300">−{primaryStats.jitterCutPct}% jitter</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Main SVG Telemetry Plot */}
      {sampleCount < 2 ? (
        <div
          style={{ height }}
          className="flex items-center justify-center rounded-lg border border-white/[0.06] bg-[#0D0F14] font-mono text-[11px] text-[#8C919F]"
        >
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-1.5">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${svgW} ${svgH}`}
            style={{ height }}
            className={`w-full select-none rounded-lg border border-white/[0.07] bg-[#0D0F14] ${
              isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
            }`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={handlePointerLeave}
            onDoubleClick={handleResetZoom}
            role="img"
            aria-label={title || 'WebGPU pipeline telemetry graph'}
          >
            <defs>
              <clipPath id={`clip-${uid}`}>
                <rect x={padL} y={padT - 2} width={plotW} height={plotH + 4} />
              </clipPath>
              {renderedSeries
                .filter((s) => s.areaFill)
                .map((s) => (
                  <linearGradient
                    key={s.id}
                    id={`grad-${uid}-${s.id}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor={s.color} stopOpacity="0.24" />
                    <stop offset="100%" stopColor={s.color} stopOpacity="0" />
                  </linearGradient>
                ))}
            </defs>

            {/* Horizontal Gridlines & Y Labels */}
            {yTicks.map((val, idx) => {
              const y = mapY(val);
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke="rgba(255,255,255,0.065)"
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill="#6E7485"
                    fontSize="9.5"
                    fontFamily="monospace"
                  >
                    {val >= 100 ? Math.round(val) : val.toFixed(val < 10 ? 1 : 0)}
                    {yUnit}
                  </text>
                </g>
              );
            })}

            {/* X-Axis Tick Labels */}
            {xTickIndices.map((idx) => {
              const x = mapX(idx);
              return (
                <text
                  key={idx}
                  x={x}
                  y={svgH - 6}
                  textAnchor="middle"
                  fill="#6E7485"
                  fontSize="9.5"
                  fontFamily="monospace"
                >
                  t{ticks[idx]}
                </text>
              );
            })}

            {/* Clipped Telemetry Series */}
            <g clipPath={`url(#clip-${uid})`}>
              {renderedSeries.map((s) => (
                <g key={s.id}>
                  {s.areaPath && (
                    <path d={s.areaPath} fill={`url(#grad-${uid}-${s.id})`} />
                  )}
                  {s.rawGhostPath && (
                    <path
                      d={s.rawGhostPath}
                      fill="none"
                      stroke={s.color}
                      strokeOpacity="0.24"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                  )}
                  <path
                    d={s.linePath}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={s.dashed ? 1.45 : 2}
                    strokeDasharray={s.dashed ? '4 3' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              ))}

              {/* Box-Zoom Brush Selection */}
              {brushRange && (
                <rect
                  x={padL + Math.min(brushRange.startRatio, brushRange.endRatio) * plotW}
                  y={padT}
                  width={Math.abs(brushRange.endRatio - brushRange.startRatio) * plotW}
                  height={plotH}
                  fill="rgba(34, 211, 238, 0.14)"
                  stroke="#22D3EE"
                  strokeWidth="1"
                />
              )}

              {/* Crosshair & Active Sample Dots */}
              {hoveredIdx !== null &&
                hoveredIdx >= visibleSlice.startIdx &&
                hoveredIdx <= visibleSlice.endIdx && (
                  <g>
                    <line
                      x1={mapX(hoveredIdx)}
                      y1={padT}
                      x2={mapX(hoveredIdx)}
                      y2={padT + plotH}
                      stroke="rgba(255,255,255,0.28)"
                      strokeDasharray="3 3"
                    />
                    {renderedSeries.map((s) => {
                      const pt = s.smoothPts[hoveredIdx - visibleSlice.startIdx];
                      if (!pt) return null;
                      return (
                        <circle
                          key={s.id}
                          cx={pt.x}
                          cy={pt.y}
                          r={3.6}
                          fill={s.color}
                          stroke="#0D0F14"
                          strokeWidth="1.5"
                        />
                      );
                    })}
                  </g>
                )}

              {/* Live Leading Edge Endpoint Dots */}
              {hoveredIdx === null &&
                renderedSeries.map((s) => {
                  const last = s.smoothPts[s.smoothPts.length - 1];
                  if (!last) return null;
                  return (
                    <circle
                      key={s.id}
                      cx={last.x}
                      cy={last.y}
                      r={3}
                      fill={s.color}
                      stroke="#0D0F14"
                      strokeWidth="1.3"
                    />
                  );
                })}
            </g>
          </svg>

          {/* Overview Minimap Scrubber (shown when zoomed in) */}
          {isZoomed && (
            <div className="space-y-0.5">
              <svg
                ref={minimapRef}
                viewBox={`0 0 ${svgW} 26`}
                className="h-[26px] w-full cursor-ew-resize select-none rounded border border-white/[0.08] bg-[#0B0D12]"
                onPointerDown={handleMinimapPointerDown}
                onPointerMove={handleMinimapPointerMove}
                onPointerUp={handleMinimapPointerUp}
                onPointerCancel={handleMinimapPointerUp}
                role="slider"
                aria-label="Zoom viewport scrubber"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(effectiveZoomWin.start * 100)}
              >
                <path
                  d={minimapPath}
                  fill="none"
                  stroke="rgba(255,255,255,0.25)"
                  strokeWidth="1.1"
                />
                {/* Shaded outside regions */}
                <rect
                  x={0}
                  y={0}
                  width={effectiveZoomWin.start * svgW}
                  height={26}
                  fill="rgba(5, 7, 11, 0.65)"
                />
                <rect
                  x={effectiveZoomWin.end * svgW}
                  y={0}
                  width={(1 - effectiveZoomWin.end) * svgW}
                  height={26}
                  fill="rgba(5, 7, 11, 0.65)"
                />
                {/* Active Zoom Window Frame */}
                <rect
                  x={effectiveZoomWin.start * svgW}
                  y={1}
                  width={Math.max(12, (effectiveZoomWin.end - effectiveZoomWin.start) * svgW)}
                  height={24}
                  fill="rgba(34, 211, 238, 0.14)"
                  stroke="#22D3EE"
                  strokeWidth="1.2"
                />
              </svg>
              <div className="flex items-center justify-between font-mono text-[9.5px] tabular-nums text-[#6E7485]">
                <span>
                  Viewing t{ticks[visibleSlice.startIdx]}–t{ticks[visibleSlice.endIdx]} ({visibleSlice.count}/{sampleCount} frames)
                </span>
                <span>Drag chart or minimap to pan · Shift+Drag to box-zoom · Double-click to reset</span>
              </div>
            </div>
          )}

          {!isZoomed && !compact && (
            <div className="flex items-center justify-between font-mono text-[9.5px] tabular-nums text-[#6E7485]">
              <span>
                Buffer: {sampleCount} frames (t{ticks[0]}–t{ticks[sampleCount - 1]})
              </span>
              <span>Scroll to zoom · Drag range to box-zoom · Click legend to isolate channel</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
