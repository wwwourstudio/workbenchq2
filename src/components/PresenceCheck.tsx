import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CameraOff, Check, Smile } from 'lucide-react';

/**
 * Camera presence step: turn toward the glowing arc of the dial, then smile.
 *
 * Everything runs on this device with MediaPipe Face Landmarker (WebAssembly). No frame, photo or
 * face measurement is uploaded or stored; only a short transcript of which steps passed and when
 * leaves this component, and the caller reduces that to a SHA-256 commitment.
 *
 * This is a "a person is here and paying attention" check layered on top of the passkey. The
 * passkey (Face ID / Touch ID / Windows Hello / phone) is what actually proves who you are.
 */

export type PresenceStep = 'left' | 'right' | 'up' | 'down' | 'smile';

export interface PresenceTranscriptEntry {
  step: PresenceStep;
  ms: number;
  v: number;
}

interface PresenceCheckProps {
  onDone: (transcript: PresenceTranscriptEntry[]) => void;
  onSkip: (reason: string) => void;
}

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const MEDIAPIPE_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0';

const HOLD_FRAMES = 6;
const CALIBRATION_FRAMES = 12;
const TIMEOUT_MS = 60_000;

const STEP_TEXT: Record<PresenceStep, string> = {
  left: 'Turn your head left',
  right: 'Turn your head right',
  up: 'Tilt your head up',
  down: 'Tilt your head down',
  smile: 'Now smile',
};

const STEP_ICON: Record<PresenceStep, React.ComponentType<{ className?: string }>> = {
  left: ArrowLeft,
  right: ArrowRight,
  up: ArrowUp,
  down: ArrowDown,
  smile: Smile,
};

/** Centre angle (degrees, SVG: 0 = right, 90 = down) of each direction's arc on the dial. */
const STEP_ANGLE: Record<Exclude<PresenceStep, 'smile'>, number> = { right: 0, down: 90, left: 180, up: 270 };
const TICKS = 72;
const ARC_HALF_WIDTH = 40; // degrees either side of the arc centre

function angularDistance(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

type TickState = 'idle' | 'target' | 'filled' | 'done';

/**
 * The dial: tick marks around the camera. The arc for the current direction glows and fills from
 * its centre outward while the pose is held; finished directions stay green.
 */
const Dial: React.FC<{
  steps: PresenceStep[];
  stepIndex: number;
  hold: number;
  phase: 'starting' | 'running' | 'done' | 'failed';
  faceVisible: boolean;
}> = ({ steps, stepIndex, hold, phase, faceVisible }) => {
  const current = steps[stepIndex];
  const completed = new Set(steps.slice(0, stepIndex));
  const ticks = Array.from({ length: TICKS }, (_, i) => {
    const angle = (i * 360) / TICKS;
    let state: TickState = 'idle';
    if (phase === 'done') state = 'done';
    else {
      for (const dir of ['left', 'right', 'up', 'down'] as const) {
        const dist = angularDistance(angle, STEP_ANGLE[dir]);
        if (dist > ARC_HALF_WIDTH) continue;
        if (completed.has(dir)) state = 'done';
        else if (phase === 'running' && faceVisible && current === dir) {
          state = dist <= hold * ARC_HALF_WIDTH ? 'filled' : 'target';
        }
      }
      if (phase === 'running' && faceVisible && current === 'smile') {
        state = angle / 360 <= hold ? 'filled' : 'target';
      }
    }
    return { angle, state };
  });
  return (
    <svg viewBox="0 0 200 200" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
      {ticks.map(({ angle, state }) => {
        const rad = (angle * Math.PI) / 180;
        const long = state === 'filled' || state === 'done';
        const r1 = 91;
        const r2 = long ? 99 : 96.5;
        return (
          <line
            key={angle}
            x1={100 + r1 * Math.cos(rad)}
            y1={100 + r1 * Math.sin(rad)}
            x2={100 + r2 * Math.cos(rad)}
            y2={100 + r2 * Math.sin(rad)}
            strokeWidth={2}
            strokeLinecap="round"
            className={`transition-[stroke,opacity] duration-200 ${
              state === 'done'
                ? 'stroke-emerald-400'
                : state === 'filled'
                  ? 'stroke-accent-muted'
                  : state === 'target'
                    ? 'stroke-accent-muted opacity-40 motion-safe:animate-pulse'
                    : 'stroke-white/15'
            }`}
          />
        );
      })}
    </svg>
  );
};

/** Chevrons drifting toward the edge the user should turn to. */
const DirectionCue: React.FC<{ step: Exclude<PresenceStep, 'smile'> }> = ({ step }) => {
  const Icon = STEP_ICON[step];
  const place: Record<typeof step, string> = {
    left: 'left-3 top-1/2 -translate-y-1/2',
    right: 'right-3 top-1/2 -translate-y-1/2',
    up: 'top-3 left-1/2 -translate-x-1/2',
    down: 'bottom-3 left-1/2 -translate-x-1/2',
  };
  const drift: Record<typeof step, string> = {
    left: 'motion-safe:animate-[wb-drift-left_1.2s_ease-in-out_infinite]',
    right: 'motion-safe:animate-[wb-drift-right_1.2s_ease-in-out_infinite]',
    up: 'motion-safe:animate-[wb-drift-up_1.2s_ease-in-out_infinite]',
    down: 'motion-safe:animate-[wb-drift-down_1.2s_ease-in-out_infinite]',
  };
  return (
    <span
      className={`absolute flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm ${place[step]} ${drift[step]}`}
      aria-hidden
    >
      <Icon className="h-5 w-5" />
    </span>
  );
};

function shuffledSteps(): PresenceStep[] {
  const turns: PresenceStep[] = ['left', 'right', 'up', 'down'];
  const rand = new Uint32Array(turns.length);
  crypto.getRandomValues(rand);
  for (let i = turns.length - 1; i > 0; i--) {
    const j = rand[i] % (i + 1);
    [turns[i], turns[j]] = [turns[j], turns[i]];
  }
  return [...turns, 'smile'];
}

type Landmark = { x: number; y: number };

/** Head-pose ratios from landmarks, in mirrored (on-screen) coordinates. */
function poseRatios(lm: Landmark[]): { yaw: number; pitch: number } | null {
  const nose = lm[1];
  const cheekA = lm[234];
  const cheekB = lm[454];
  const top = lm[10];
  const chin = lm[152];
  if (!nose || !cheekA || !cheekB || !top || !chin) return null;
  const mx = (p: Landmark) => 1 - p.x;
  const lo = Math.min(mx(cheekA), mx(cheekB));
  const hi = Math.max(mx(cheekA), mx(cheekB));
  const height = chin.y - top.y;
  if (hi - lo < 1e-3 || height < 1e-3) return null;
  return { yaw: (mx(nose) - lo) / (hi - lo), pitch: (nose.y - top.y) / height };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const PresenceCheck: React.FC<PresenceCheckProps> = ({ onDone, onSkip }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<'starting' | 'running' | 'done' | 'failed'>('starting');
  const [failReason, setFailReason] = useState<string>('');
  const [steps] = useState<PresenceStep[]>(shuffledSteps);
  const [stepIndex, setStepIndex] = useState(0);
  const [faceVisible, setFaceVisible] = useState(false);
  const [calibrating, setCalibrating] = useState(true);
  const [hold, setHold] = useState(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const fail = useCallback((reason: string) => {
    setFailReason(reason);
    setPhase('failed');
  }, []);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    let landmarker: { detectForVideo: (v: HTMLVideoElement, t: number) => unknown; close: () => void } | null =
      null;

    const run = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        fail('This browser has no camera access.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch (error) {
        const name = (error as { name?: string })?.name;
        fail(
          name === 'NotAllowedError'
            ? 'Camera permission was declined.'
            : name === 'NotFoundError'
              ? 'No camera was found.'
              : 'The camera could not be started.',
        );
        return;
      }
      if (cancelled) return;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play().catch(() => {});

      try {
        const visionMod = (await import(
          /* @vite-ignore */ `${MEDIAPIPE_CDN}/vision_bundle.mjs`
        )) as {
          FaceLandmarker: {
            createFromOptions: (
              wasmFileset: { wasmLoaderPath: string; wasmBinaryPath: string },
              options: Record<string, unknown>,
            ) => Promise<unknown>;
          };
        };
        const loaderUrl = `${MEDIAPIPE_CDN}/wasm/vision_wasm_internal.js`;
        const binaryUrl = `${MEDIAPIPE_CDN}/wasm/vision_wasm_internal.wasm`;
        landmarker = (await visionMod.FaceLandmarker.createFromOptions(
          { wasmLoaderPath: loaderUrl, wasmBinaryPath: binaryUrl },
          {
            baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
          },
        )) as unknown as typeof landmarker;
      } catch {
        fail('Face tracking could not load on this device.');
        return;
      }
      if (cancelled) return;
      setPhase('running');

      const startedAt = performance.now();
      const transcript: PresenceTranscriptEntry[] = [];
      let index = 0;
      let hold = 0;
      let calibrated = 0;
      let baseYaw = 0;
      let basePitch = 0;
      let lastFace = false;
      let lastHold = -1;
      const showHold = (h: number) => {
        if (h !== lastHold) {
          lastHold = h;
          setHold(h / HOLD_FRAMES);
        }
      };

      const tick = () => {
        if (cancelled || !landmarker || !video) return;
        const now = performance.now();
        if (now - startedAt > TIMEOUT_MS) {
          fail("We couldn't follow your face in time.");
          return;
        }
        if (video.readyState >= 2) {
          const result = landmarker.detectForVideo(video, now) as {
            faceLandmarks?: Landmark[][];
            faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[];
          };
          const lm = result.faceLandmarks?.[0];
          const pose = lm ? poseRatios(lm) : null;
          const hasFace = Boolean(pose);
          if (hasFace !== lastFace) {
            lastFace = hasFace;
            setFaceVisible(hasFace);
          }
          if (pose) {
            if (calibrated < CALIBRATION_FRAMES) {
              baseYaw += pose.yaw / CALIBRATION_FRAMES;
              basePitch += pose.pitch / CALIBRATION_FRAMES;
              calibrated += 1;
              if (calibrated === CALIBRATION_FRAMES) setCalibrating(false);
            } else {
              const step = steps[index];
              let value = 0;
              let ok = false;
              if (step === 'smile') {
                const cats = result.faceBlendshapes?.[0]?.categories ?? [];
                const score = (name: string) => cats.find((c) => c.categoryName === name)?.score ?? 0;
                value = (score('mouthSmileLeft') + score('mouthSmileRight')) / 2;
                ok = value > 0.5;
              } else {
                const dYaw = pose.yaw - baseYaw;
                const dPitch = pose.pitch - basePitch;
                value = step === 'left' || step === 'right' ? dYaw : dPitch;
                ok =
                  (step === 'left' && dYaw < -0.12) ||
                  (step === 'right' && dYaw > 0.12) ||
                  (step === 'up' && dPitch < -0.06) ||
                  (step === 'down' && dPitch > 0.06);
              }
              hold = ok ? hold + 1 : 0;
              showHold(Math.min(hold, HOLD_FRAMES));
              if (hold >= HOLD_FRAMES) {
                transcript.push({ step, ms: Math.round((now - startedAt) / 50) * 50, v: round2(value) });
                hold = 0;
                index += 1;
                showHold(0);
                if (index >= steps.length) {
                  // The camera's job is done: switch it off straight away.
                  stream?.getTracks().forEach((t) => t.stop());
                  setPhase('done');
                  onDoneRef.current(transcript);
                  return;
                }
                setStepIndex(index);
              }
            }
          } else {
            hold = 0;
            showHold(0);
          }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };

    void run();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      try {
        landmarker?.close();
      } catch {
        // ignore
      }
    };
  }, [fail, steps]);

  const step = steps[stepIndex];
  const StepIcon = STEP_ICON[step];

  if (phase === 'failed') {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-6 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05]">
          <CameraOff className="h-5 w-5 text-zinc-400" aria-hidden />
        </span>
        <p className="text-sm text-zinc-200">{failReason}</p>
        <button
          type="button"
          onClick={() => onSkip(failReason)}
          className="rounded-lg border border-white/[0.14] px-4 py-2 text-sm font-medium text-white hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          Continue without the camera
        </button>
      </div>
    );
  }

  const instruction =
    phase === 'starting'
      ? 'Starting your camera…'
      : phase === 'done'
        ? 'Presence check passed'
        : !faceVisible
          ? 'Fit your face inside the circle'
          : calibrating
            ? 'Hold still for a moment'
            : STEP_TEXT[step];

  return (
    <div className="flex flex-col items-center">
      <div className="relative aspect-square w-52 max-w-full sm:w-56 [@media(min-height:900px)]:sm:w-64">
        <div
          className={`absolute inset-[9%] overflow-hidden rounded-full bg-black ring-1 transition-shadow duration-500 ${
            phase === 'done' ? 'ring-emerald-400/60' : 'ring-white/10'
          }`}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full -scale-x-100 object-cover transition-[filter,opacity] duration-500 ${
              phase === 'done' ? 'opacity-40 blur-sm' : ''
            }`}
            aria-label="Your camera preview. It stays on this device."
          />
          {phase === 'starting' && (
            <div className="absolute inset-0 motion-safe:animate-pulse bg-gradient-to-b from-white/[0.06] to-transparent" />
          )}
          {phase === 'running' && faceVisible && !calibrating && step !== 'smile' && <DirectionCue step={step} />}
          {phase === 'done' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-400 text-black shadow-[0_0_40px_rgba(154,191,170,0.45)] motion-safe:animate-[wb-pop_420ms_cubic-bezier(.2,1.4,.4,1)]">
                <Check className="h-8 w-8" strokeWidth={3} aria-hidden />
              </span>
            </div>
          )}
        </div>
        <Dial steps={steps} stepIndex={stepIndex} hold={hold} phase={phase} faceVisible={faceVisible && !calibrating} />
      </div>

      <p className="mt-3 flex items-center gap-2 text-[15px] font-medium text-white" aria-live="polite">
        {phase === 'running' && faceVisible && !calibrating && (
          <StepIcon className="h-4 w-4 text-emphasis" aria-hidden />
        )}
        {instruction}
      </p>

      <ol className="mt-3 flex items-center gap-1.5" aria-label="Presence check steps">
        {steps.map((s, i) => {
          const Icon = STEP_ICON[s];
          const done = phase === 'done' || i < stepIndex;
          const active = phase === 'running' && i === stepIndex;
          return (
            <li
              key={s}
              aria-label={`${STEP_TEXT[s]}${done ? ', done' : active ? ', now' : ''}`}
              className={`flex h-7 w-7 items-center justify-center rounded-full border text-[11px] transition-colors duration-300 ${
                done
                  ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-300'
                  : active
                    ? 'border-line-strong bg-tint text-emphasis'
                    : 'border-white/10 text-zinc-500'
              }`}
            >
              {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Icon className="h-3.5 w-3.5" aria-hidden />}
            </li>
          );
        })}
      </ol>

      <p className="mt-3 text-center text-[11.5px] leading-relaxed text-zinc-500">
        Checks that a person is here, not who you are: your passkey does that. Runs on this device; no
        photos are saved or sent.
        {phase !== 'done' && (
          <>
            {' '}
            <button
              type="button"
              onClick={() => onSkip('skipped')}
              className="text-zinc-400 underline underline-offset-2 hover:text-white"
            >
              Skip
            </button>
          </>
        )}
      </p>
    </div>
  );
};
