import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { StepBatchReport } from '../types/workbench';

interface OverviewTelemetryD3ChartProps {
  history: StepBatchReport[];
  epsQ15: number;
}

interface TelemetryPoint {
  tick: number;
  divergenceRatePct: number;
  qpuSavingsPct: number;
  divergentCount: number;
  totalTiles: number;
  rmseQ15: number;
}

interface ChartSceneRefs {
  innerW: number;
  innerH: number;
  yScale: d3.ScaleLinear<number, number>;
  xScale: d3.ScaleLinear<number, number>;
  xAxisGroup: d3.Selection<SVGGElement, unknown, null, undefined>;
  savingsAreaPath: d3.Selection<SVGPathElement, unknown, null, undefined>;
  divAreaPath: d3.Selection<SVGPathElement, unknown, null, undefined>;
  savingsLinePath: d3.Selection<SVGPathElement, unknown, null, undefined>;
  divLinePath: d3.Selection<SVGPathElement, unknown, null, undefined>;
  latestSavDot: d3.Selection<SVGCircleElement, unknown, null, undefined>;
  latestDivDot: d3.Selection<SVGCircleElement, unknown, null, undefined>;
  focusGroup: d3.Selection<SVGGElement, unknown, null, undefined>;
  focusSavDot: d3.Selection<SVGCircleElement, unknown, null, undefined>;
  focusDivDot: d3.Selection<SVGCircleElement, unknown, null, undefined>;
}

export const OverviewTelemetryD3Chart: React.FC<OverviewTelemetryD3ChartProps> = ({
  history,
  epsQ15,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const sceneRef = useRef<ChartSceneRefs | null>(null);
  const dataRef = useRef<TelemetryPoint[]>([]);
  const [width, setWidth] = useState(760);
  const [hoveredPoint, setHoveredPoint] = useState<TelemetryPoint | null>(null);

  const data = useMemo<TelemetryPoint[]>(() => {
    return history.slice(-64).map((r) => ({
      tick: r.tick,
      divergenceRatePct: Number(
        ((r.divergentTileIds.length / Math.max(1, r.totalTiles)) * 100).toFixed(2),
      ),
      qpuSavingsPct: Number(r.savingsPct.toFixed(2)),
      divergentCount: r.divergentTileIds.length,
      totalTiles: r.totalTiles,
      rmseQ15: r.rmseQ15,
    }));
  }, [history]);

  dataRef.current = data;

  // Keep SVG coordinate space responsive to container width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(320, Math.floor(el.getBoundingClientRect().width));
      setWidth(next);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Build static SVG scaffold only when container width changes
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const height = 240;
    const margin = { top: 18, right: 20, bottom: 32, left: 46 };
    const innerW = Math.max(100, width - margin.left - margin.right);
    const innerH = Math.max(80, height - margin.top - margin.bottom);

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const defs = svg.append('defs');

    const savingsGrad = defs
      .append('linearGradient')
      .attr('id', 'wb-d3-savings-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    savingsGrad.append('stop').attr('offset', '0%').attr('stop-color', '#10B981').attr('stop-opacity', 0.22);
    savingsGrad.append('stop').attr('offset', '100%').attr('stop-color', '#10B981').attr('stop-opacity', 0.0);

    const divGrad = defs
      .append('linearGradient')
      .attr('id', 'wb-d3-div-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    divGrad.append('stop').attr('offset', '0%').attr('stop-color', '#FF5516').attr('stop-opacity', 0.28);
    divGrad.append('stop').attr('offset', '100%').attr('stop-color', '#FF5516').attr('stop-opacity', 0.0);

    const g = svg
      .attr('viewBox', `0 0 ${width} ${height}`)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const xScale = d3.scaleLinear().domain([1, 2]).range([0, innerW]);
    const yScale = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);

    const yTicks = [0, 25, 50, 75, 100];
    g.selectAll('.wb-grid-y')
      .data(yTicks)
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', 'rgba(255,255,255,0.06)')
      .attr('stroke-width', 1);

    const yAxis = d3
      .axisLeft(yScale)
      .tickValues(yTicks)
      .tickFormat((d) => `${d}%`)
      .tickSize(0)
      .tickPadding(8);

    const yAxisGroup = g.append('g').call(yAxis);
    yAxisGroup.select('.domain').remove();
    yAxisGroup
      .selectAll('text')
      .attr('fill', '#6B6B76')
      .attr('font-size', '10.5px')
      .attr('font-family', 'JetBrains Mono, monospace');

    const xAxisGroup = g.append('g').attr('transform', `translate(0,${innerH})`);

    const savingsAreaPath = g.append('path').attr('fill', 'url(#wb-d3-savings-grad)');
    const divAreaPath = g.append('path').attr('fill', 'url(#wb-d3-div-grad)');
    const savingsLinePath = g
      .append('path')
      .attr('fill', 'none')
      .attr('stroke', '#10B981')
      .attr('stroke-width', 2);
    const divLinePath = g
      .append('path')
      .attr('fill', 'none')
      .attr('stroke', '#FF5516')
      .attr('stroke-width', 2.25);

    const latestSavDot = g
      .append('circle')
      .attr('r', 3.5)
      .attr('fill', '#10B981')
      .attr('stroke', '#050505')
      .attr('stroke-width', 1.5)
      .style('display', 'none');

    const latestDivDot = g
      .append('circle')
      .attr('r', 3.5)
      .attr('fill', '#FF5516')
      .attr('stroke', '#050505')
      .attr('stroke-width', 1.5)
      .style('display', 'none');

    const focusGroup = g.append('g').style('display', 'none');
    focusGroup
      .append('line')
      .attr('class', 'wb-hover-line')
      .attr('y1', 0)
      .attr('y2', innerH)
      .attr('stroke', 'rgba(255,255,255,0.22)')
      .attr('stroke-dasharray', '3 3');

    const focusSavDot = focusGroup
      .append('circle')
      .attr('r', 4.5)
      .attr('fill', '#10B981')
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 1.5);

    const focusDivDot = focusGroup
      .append('circle')
      .attr('r', 4.5)
      .attr('fill', '#FF5516')
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 1.5);

    const bisectTick = d3.bisector<TelemetryPoint, number>((d) => d.tick).left;

    g.append('rect')
      .attr('width', innerW)
      .attr('height', innerH)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('mouseenter', () => {
        if (dataRef.current.length > 0) {
          focusGroup.style('display', null);
        }
      })
      .on('mouseleave', () => {
        focusGroup.style('display', 'none');
        setHoveredPoint(null);
      })
      .on('mousemove', (event: MouseEvent) => {
        const pts = dataRef.current;
        if (pts.length === 0) return;
        const [mx] = d3.pointer(event);
        const tickVal = xScale.invert(mx);
        const idx = bisectTick(pts, tickVal, 1);
        const d0 = pts[idx - 1];
        const d1 = pts[idx];
        const chosen =
          d1 && d0 ? (tickVal - d0.tick > d1.tick - tickVal ? d1 : d0) : d0 || d1;
        if (!chosen) return;

        const cx = xScale(chosen.tick);
        focusGroup.style('display', null);
        focusGroup.select('.wb-hover-line').attr('x1', cx).attr('x2', cx);
        focusSavDot.attr('cx', cx).attr('cy', yScale(chosen.qpuSavingsPct));
        focusDivDot.attr('cx', cx).attr('cy', yScale(chosen.divergenceRatePct));
        setHoveredPoint(chosen);
      });

    sceneRef.current = {
      innerW,
      innerH,
      yScale,
      xScale,
      xAxisGroup,
      savingsAreaPath,
      divAreaPath,
      savingsLinePath,
      divLinePath,
      latestSavDot,
      latestDivDot,
      focusGroup,
      focusSavDot,
      focusDivDot,
    };

    return () => {
      sceneRef.current = null;
    };
  }, [width]);

  // Incrementally update paths, axes, and endpoint dots on telemetry ticks without rebuilding DOM
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const minTick = data.length > 0 ? data[0].tick : 1;
    const maxTick = data.length > 1 ? data[data.length - 1].tick : minTick + 1;
    scene.xScale.domain([minTick, maxTick]);

    const xTickCount = Math.min(6, Math.max(2, data.length));
    const xAxis = d3
      .axisBottom(scene.xScale)
      .ticks(xTickCount)
      .tickFormat((d) => `t${Math.round(Number(d))}`)
      .tickSize(0)
      .tickPadding(10);

    scene.xAxisGroup.call(xAxis);
    scene.xAxisGroup.select('.domain').attr('stroke', 'rgba(255,255,255,0.08)');
    scene.xAxisGroup
      .selectAll('text')
      .attr('fill', '#6B6B76')
      .attr('font-size', '10.5px')
      .attr('font-family', 'JetBrains Mono, monospace');

    if (data.length === 0) {
      scene.savingsAreaPath.attr('d', null);
      scene.divAreaPath.attr('d', null);
      scene.savingsLinePath.attr('d', null);
      scene.divLinePath.attr('d', null);
      scene.latestSavDot.style('display', 'none');
      scene.latestDivDot.style('display', 'none');
      return;
    }

    const savingsArea = d3
      .area<TelemetryPoint>()
      .x((d) => scene.xScale(d.tick))
      .y0(scene.innerH)
      .y1((d) => scene.yScale(d.qpuSavingsPct))
      .curve(d3.curveMonotoneX);

    const divArea = d3
      .area<TelemetryPoint>()
      .x((d) => scene.xScale(d.tick))
      .y0(scene.innerH)
      .y1((d) => scene.yScale(d.divergenceRatePct))
      .curve(d3.curveMonotoneX);

    const savingsLine = d3
      .line<TelemetryPoint>()
      .x((d) => scene.xScale(d.tick))
      .y((d) => scene.yScale(d.qpuSavingsPct))
      .curve(d3.curveMonotoneX);

    const divLine = d3
      .line<TelemetryPoint>()
      .x((d) => scene.xScale(d.tick))
      .y((d) => scene.yScale(d.divergenceRatePct))
      .curve(d3.curveMonotoneX);

    scene.savingsAreaPath.datum(data).attr('d', savingsArea);
    scene.divAreaPath.datum(data).attr('d', divArea);
    scene.savingsLinePath.datum(data).attr('d', savingsLine);
    scene.divLinePath.datum(data).attr('d', divLine);

    const latest = data[data.length - 1];
    scene.latestSavDot
      .style('display', null)
      .attr('cx', scene.xScale(latest.tick))
      .attr('cy', scene.yScale(latest.qpuSavingsPct));
    scene.latestDivDot
      .style('display', null)
      .attr('cx', scene.xScale(latest.tick))
      .attr('cy', scene.yScale(latest.divergenceRatePct));
  }, [data, width]);

  const activeSample = hoveredPoint ?? data[data.length - 1] ?? null;

  return (
    <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#8E8E98]">
            Real-Time 64-Tick Telemetry Stream (D3)
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
            <span className="text-white">
              Window: {data.length}/64 ticks (eps={epsQ15} Q15)
            </span>
            {activeSample && (
              <>
                <span className="text-[#10B981]">
                  QPU Savings: {activeSample.qpuSavingsPct.toFixed(1)}%
                </span>
                <span className="text-[#FF5516]">
                  Q15 Divergence: {activeSample.divergenceRatePct.toFixed(1)}% (
                  {activeSample.divergentCount}/{activeSample.totalTiles} tiles)
                </span>
                <span className="text-[#8E8E98]">
                  t{activeSample.tick} · RMSE {activeSample.rmseQ15} Q15
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-5 font-mono text-[11px]">
          <span className="flex items-center gap-2 text-white">
            <span className="inline-block h-2 w-4 bg-[#10B981]" /> QPU Savings %
          </span>
          <span className="flex items-center gap-2 text-white">
            <span className="inline-block h-2 w-4 bg-[#FF5516]" /> Q15 Divergence Rate %
          </span>
        </div>
      </div>

      <div ref={containerRef} className="mt-4 w-full">
        <svg ref={svgRef} className="h-[240px] w-full select-none" />
      </div>
    </div>
  );
};
