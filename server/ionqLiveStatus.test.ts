import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { parseIonqBackends, primeIonqStatus, resetIonqStatusForTesting } from './ionqLiveStatus.ts';
import { computeLiveQpuFleetTelemetry } from './liveSseBusAndPlanners.ts';

const sample = [
  { backend: 'qpu.forte-enterprise-1', status: 'available', qubits: 36, average_queue_time: 1800, last_updated: '2026-12-16T20:00:00Z', degraded: false },
  { backend: 'qpu.forte-1', status: 'unavailable', qubits: 36, average_queue_time: 0, last_updated: '2026-12-16T20:00:00Z' },
  { nonsense: true },
];

beforeEach(() => resetIonqStatusForTesting());

test('parses IonQ backends and skips malformed entries', () => {
  const parsed = parseIonqBackends(sample);
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0], {
    backend: 'qpu.forte-enterprise-1',
    status: 'available',
    qubits: 36,
    averageQueueSeconds: 1800,
    degraded: false,
    lastUpdated: '2026-12-16T20:00:00Z',
  });
  assert.equal(parseIonqBackends({ backends: sample }).length, 2);
  assert.deepEqual(parseIonqBackends('garbage'), []);
});

test('fleet telemetry marks IonQ live and the rest modeled', async () => {
  const fetcher = async () => new Response(JSON.stringify(sample), { status: 200 });
  const snap = await primeIonqStatus(fetcher);
  assert.ok(snap);
  const fleet = computeLiveQpuFleetTelemetry(Date.now(), snap);
  const ionq = fleet.nodes.find((n) => n.providerId === 'ionq');
  assert.ok(ionq, 'catalog has an IonQ system');
  assert.equal(ionq.dataSource, 'live');
  assert.equal(ionq.status, 'online');
  assert.equal(ionq.live?.averageQueueSeconds, 1800);
  assert.ok(fleet.nodes.filter((n) => n.providerId !== 'ionq').every((n) => n.dataSource === 'modeled'));
});

test('a failing IonQ call leaves everything modeled', async () => {
  const snap = await primeIonqStatus(async () => {
    throw new Error('network down');
  });
  assert.equal(snap, null);
  const fleet = computeLiveQpuFleetTelemetry(Date.now(), snap);
  assert.ok(fleet.nodes.every((n) => n.dataSource === 'modeled'));
});
