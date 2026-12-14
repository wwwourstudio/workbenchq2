import { useEffect, useMemo, useRef, useState } from 'react';

export type TelemetryFlashTone = 'improve' | 'degrade';

export interface NodeTelemetrySample {
  id: string;
  t1Us: number;
  gateErr2Q: number;
}

export interface NodeTelemetryFlash {
  tone: TelemetryFlashTone;
  t1Tone: TelemetryFlashTone | null;
  errTone: TelemetryFlashTone | null;
  t1DeltaUs: number;
  errDeltaPct: number;
  seq: number;
}

export interface FleetTelemetrySummary {
  meanT1Us: number;
  meanGateErr2Q: number;
  flash: NodeTelemetryFlash | null;
}

const T1_EPSILON_US = 0.5;
const ERR_EPSILON = 0.00004; // 0.004%
const FLASH_DURATION_MS = 820;

/**
 * Tracks real-time fluctuations in each QPU node's T1 coherence time and 2Q gate error,
 * emitting smooth directional flash transitions ('improve' = T1 up / error down,
 * 'degrade' = T1 down / error up) for both individual node cards and aggregate fleet KPIs.
 */
export function useNodeTelemetryFlashes(
  nodes: readonly NodeTelemetrySample[],
): {
  nodeFlashes: Record<string, NodeTelemetryFlash>;
  fleetSummary: FleetTelemetrySummary;
} {
  const prevNodesRef = useRef<Map<string, { t1Us: number; gateErr2Q: number }>>(new Map());
  const prevFleetRef = useRef<{ meanT1Us: number; meanGateErr2Q: number } | null>(null);
  const seqRef = useRef(0);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const [nodeFlashes, setNodeFlashes] = useState<Record<string, NodeTelemetryFlash>>({});
  const [fleetFlash, setFleetFlash] = useState<NodeTelemetryFlash | null>(null);

  const fleetMeans = useMemo(() => {
    if (nodes.length === 0) {
      return { meanT1Us: 0, meanGateErr2Q: 0 };
    }
    let sumT1 = 0;
    let sumErr = 0;
    for (const n of nodes) {
      sumT1 += n.t1Us;
      sumErr += n.gateErr2Q;
    }
    return {
      meanT1Us: sumT1 / nodes.length,
      meanGateErr2Q: sumErr / nodes.length,
    };
  }, [nodes]);

  useEffect(() => {
    const prevMap = prevNodesRef.current;
    const nextFlashUpdates: Record<string, NodeTelemetryFlash> = {};
    const activeIds = new Set<string>();

    for (const node of nodes) {
      activeIds.add(node.id);
      const prev = prevMap.get(node.id);
      if (prev) {
        const dT1 = node.t1Us - prev.t1Us;
        const dErr = node.gateErr2Q - prev.gateErr2Q;
        const t1Changed = Math.abs(dT1) >= T1_EPSILON_US;
        const errChanged = Math.abs(dErr) >= ERR_EPSILON;

        if (t1Changed || errChanged) {
          const t1Tone: TelemetryFlashTone | null = t1Changed
            ? dT1 > 0
              ? 'improve'
              : 'degrade'
            : null;
          const errTone: TelemetryFlashTone | null = errChanged
            ? dErr < 0
              ? 'improve'
              : 'degrade'
            : null;
          // Prioritize degradation alert when mixed signals occur
          const tone: TelemetryFlashTone =
            t1Tone === 'degrade' || errTone === 'degrade' ? 'degrade' : 'improve';

          seqRef.current += 1;
          nextFlashUpdates[node.id] = {
            tone,
            t1Tone,
            errTone,
            t1DeltaUs: t1Changed ? Number(dT1.toFixed(1)) : 0,
            errDeltaPct: errChanged ? Number((dErr * 100).toFixed(3)) : 0,
            seq: seqRef.current,
          };
        }
      }
      prevMap.set(node.id, { t1Us: node.t1Us, gateErr2Q: node.gateErr2Q });
    }

    // Prune removed nodes from history map
    for (const id of Array.from(prevMap.keys())) {
      if (!activeIds.has(id)) {
        prevMap.delete(id);
      }
    }

    const updatedIds = Object.keys(nextFlashUpdates);
    if (updatedIds.length > 0) {
      setNodeFlashes((curr) => ({ ...curr, ...nextFlashUpdates }));

      for (const id of updatedIds) {
        const existingTimer = timersRef.current.get(id);
        if (existingTimer) clearTimeout(existingTimer);
        const expectedSeq = nextFlashUpdates[id].seq;
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setNodeFlashes((curr) => {
            if (!curr[id] || curr[id].seq !== expectedSeq) return curr;
            const copy = { ...curr };
            delete copy[id];
            return copy;
          });
        }, FLASH_DURATION_MS);
        timersRef.current.set(id, timer);
      }
    }

    // Track aggregate fleet T1 & 2Q gate error changes
    const prevFleet = prevFleetRef.current;
    if (nodes.length > 0 && prevFleet) {
      const dT1 = fleetMeans.meanT1Us - prevFleet.meanT1Us;
      const dErr = fleetMeans.meanGateErr2Q - prevFleet.meanGateErr2Q;
      const t1Changed = Math.abs(dT1) >= T1_EPSILON_US;
      const errChanged = Math.abs(dErr) >= ERR_EPSILON;

      if (t1Changed || errChanged) {
        const t1Tone: TelemetryFlashTone | null = t1Changed
          ? dT1 > 0
            ? 'improve'
            : 'degrade'
          : null;
        const errTone: TelemetryFlashTone | null = errChanged
          ? dErr < 0
            ? 'improve'
            : 'degrade'
          : null;
        const tone: TelemetryFlashTone =
          t1Tone === 'degrade' || errTone === 'degrade' ? 'degrade' : 'improve';

        seqRef.current += 1;
        const nextFleetFlash: NodeTelemetryFlash = {
          tone,
          t1Tone,
          errTone,
          t1DeltaUs: t1Changed ? Number(dT1.toFixed(1)) : 0,
          errDeltaPct: errChanged ? Number((dErr * 100).toFixed(3)) : 0,
          seq: seqRef.current,
        };
        setFleetFlash(nextFleetFlash);

        const existingFleetTimer = timersRef.current.get('__fleet__');
        if (existingFleetTimer) clearTimeout(existingFleetTimer);
        const expectedSeq = nextFleetFlash.seq;
        const timer = setTimeout(() => {
          timersRef.current.delete('__fleet__');
          setFleetFlash((curr) => (curr && curr.seq === expectedSeq ? null : curr));
        }, FLASH_DURATION_MS);
        timersRef.current.set('__fleet__', timer);
      }
    }
    prevFleetRef.current = nodes.length > 0 ? fleetMeans : null;
  }, [nodes, fleetMeans]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers.values()) {
        clearTimeout(t);
      }
      timers.clear();
    };
  }, []);

  const fleetSummary = useMemo<FleetTelemetrySummary>(
    () => ({
      meanT1Us: fleetMeans.meanT1Us,
      meanGateErr2Q: fleetMeans.meanGateErr2Q,
      flash: fleetFlash,
    }),
    [fleetMeans, fleetFlash],
  );

  return { nodeFlashes, fleetSummary };
}
