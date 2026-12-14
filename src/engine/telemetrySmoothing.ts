export type TelemetrySmoothingMode = 'raw' | 'ema' | 'kernel';

export interface TelemetryZoomWindow {
  /** Normalized start position in [0, 1] across the full ring buffer */
  start: number;
  /** Normalized end position in [0, 1] across the full ring buffer */
  end: number;
}

export const FULL_ZOOM_WINDOW: TelemetryZoomWindow = { start: 0, end: 1 };
export const MIN_ZOOM_SPAN = 0.1; // up to 10x zoom

export function clampZoomWindow(win: TelemetryZoomWindow): TelemetryZoomWindow {
  const rawSpan = win.end - win.start;
  const span = Math.min(1, Math.max(MIN_ZOOM_SPAN, Number.isFinite(rawSpan) ? rawSpan : 1));
  let start = Number.isFinite(win.start) ? win.start : 0;
  let end = start + span;
  if (start < 0) {
    start = 0;
    end = span;
  }
  if (end > 1) {
    end = 1;
    start = Math.max(0, 1 - span);
  }
  return {
    start: Number(start.toFixed(5)),
    end: Number(end.toFixed(5)),
  };
}

/**
 * Zoom around a normalized anchor inside the current visible window [0, 1].
 * factor < 1 zooms IN (smaller span); factor > 1 zooms OUT (larger span).
 */
export function zoomWindowAt(
  win: TelemetryZoomWindow,
  anchorInView: number,
  factor: number,
): TelemetryZoomWindow {
  const cur = clampZoomWindow(win);
  const clampedAnchor = Math.min(1, Math.max(0, anchorInView));
  const curSpan = cur.end - cur.start;
  const nextSpan = Math.min(1, Math.max(MIN_ZOOM_SPAN, curSpan * factor));
  const anchorGlobal = cur.start + clampedAnchor * curSpan;
  const nextStart = anchorGlobal - clampedAnchor * nextSpan;
  return clampZoomWindow({ start: nextStart, end: nextStart + nextSpan });
}

/**
 * Pan the zoomed window horizontally by a delta expressed as a fraction of the current visible width.
 */
export function panZoomWindow(win: TelemetryZoomWindow, deltaViewFraction: number): TelemetryZoomWindow {
  const cur = clampZoomWindow(win);
  const span = cur.end - cur.start;
  if (span >= 0.999) return FULL_ZOOM_WINDOW;
  const shift = deltaViewFraction * span;
  let start = cur.start + shift;
  if (start < 0) start = 0;
  if (start + span > 1) start = 1 - span;
  return clampZoomWindow({ start, end: start + span });
}

export function getZoomLevel(win: TelemetryZoomWindow): number {
  const span = Math.max(MIN_ZOOM_SPAN, win.end - win.start);
  return 1 / span;
}

/**
 * Apply real-time frame smoothing to a numeric telemetry series.
 * - 'raw': returns original series unchanged
 * - 'ema': causal exponential moving average controlled by strength in [0.1, 0.95]
 *          (higher strength = smoother / heavier damping, alpha = 1 - strength * 0.85)
 * - 'kernel': 5-tap Savitzky-Golay / Gaussian weighted filter blended by strength
 */
export function smoothTelemetrySeries(
  values: number[],
  mode: TelemetrySmoothingMode,
  strength = 0.65,
): number[] {
  const n = values.length;
  if (n <= 1 || mode === 'raw') return values.slice();

  const s = Math.min(0.95, Math.max(0.05, strength));

  if (mode === 'ema') {
    const alpha = Math.max(0.08, Math.min(0.92, 1 - s * 0.86));
    const out = new Array<number>(n);
    out[0] = values[0];
    for (let i = 1; i < n; i += 1) {
      out[i] = alpha * values[i] + (1 - alpha) * out[i - 1];
    }
    return out;
  }

  // Peak-preserving 5-tap Gaussian/Savitzky-Golay blend
  const weights = [0.1, 0.22, 0.36, 0.22, 0.1];
  const passes = s > 0.7 ? 2 : 1;
  let current = values.slice();

  for (let pass = 0; pass < passes; pass += 1) {
    const next = new Array<number>(n);
    for (let i = 0; i < n; i += 1) {
      let acc = 0;
      let wSum = 0;
      for (let k = -2; k <= 2; k += 1) {
        const idx = Math.min(n - 1, Math.max(0, i + k));
        const w = weights[k + 2];
        acc += current[idx] * w;
        wSum += w;
      }
      const filtered = acc / wSum;
      next[i] = current[i] * (1 - s) + filtered * s;
    }
    current = next;
  }

  return current;
}

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Monotone cubic spline (Fritsch-Carlson) SVG path builder that eliminates
 * ringing / overshoot while delivering silky-smooth curves.
 */
export function buildMonotoneSplinePath(points: Point2D[]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const dx = new Array<number>(n - 1);
  const dy = new Array<number>(n - 1);
  const m = new Array<number>(n - 1);

  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = Math.max(1e-4, points[i + 1].x - points[i].x);
    dy[i] = points[i + 1].y - points[i].y;
    m[i] = dy[i] / dx[i];
  }

  const tangents = new Array<number>(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]);
    }
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const step = dx[i] / 3;
    const c1x = points[i].x + step;
    const c1y = points[i].y + tangents[i] * step;
    const c2x = points[i + 1].x - step;
    const c2y = points[i + 1].y - tangents[i + 1] * step;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`;
  }
  return d;
}

export function buildLinearPath(points: Point2D[]): string {
  if (points.length === 0) return '';
  return points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
    .join(' ');
}

export function buildClosedAreaPath(linePath: string, points: Point2D[], baselineY: number): string {
  if (!linePath || points.length < 2) return '';
  const first = points[0];
  const last = points[points.length - 1];
  return `${linePath} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} L ${first.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;
}

export interface SliceStats {
  min: number;
  max: number;
  mean: number;
  p95: number;
  latest: number;
}

export function computeSliceStats(values: number[]): SliceStats {
  if (values.length === 0) {
    return { min: 0, max: 0, mean: 0, p95: 0, latest: 0 };
  }
  let min = values[0];
  let max = values[0];
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return {
    min,
    max,
    mean: sum / values.length,
    p95: sorted[p95Idx],
    latest: values[values.length - 1],
  };
}
