import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from 'lucide-react';
import { isSoftwareWebGL } from '../lib/webglCapability';
import { BlochTraceStep, QubitBlochState, QubitNode } from '../types/workbench';

interface BlochSphereModalProps {
  open: boolean;
  onClose: () => void;
  qubitStates: QubitBlochState[];
  hardwareNodes: QubitNode[];
  selectedQubitId: number;
  onSelectQubit: (qubitId: number) => void;
  traceSteps?: BlochTraceStep[];
}

export const BlochSphereModal: React.FC<BlochSphereModalProps> = ({
  open,
  onClose,
  qubitStates,
  hardwareNodes,
  selectedQubitId,
  onSelectQubit,
  traceSteps,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const steps = traceSteps && traceSteps.length > 0 ? traceSteps : null;
  const maxStep = steps ? steps.length - 1 : 0;
  const [stepIdx, setStepIdx] = useState<number>(maxStep);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (open) {
      setStepIdx(maxStep);
      setPlaying(false);
    }
  }, [open, maxStep]);

  useEffect(() => {
    if (!open || !playing || !steps || steps.length <= 1) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= maxStep) {
          setPlaying(false);
          return maxStep;
        }
        return prev + 1;
      });
    }, 550);
    return () => window.clearInterval(timer);
  }, [open, playing, steps, maxStep]);

  const clampedStep = steps ? Math.max(0, Math.min(maxStep, stepIdx)) : 0;
  const currentTraceStep = steps ? steps[clampedStep] : null;
  const displayedQubitStates = currentTraceStep?.qubitStates ?? qubitStates;

  const logicalIdx =
    displayedQubitStates.length > 0 ? Math.abs(selectedQubitId) % displayedQubitStates.length : 0;
  const activeState = displayedQubitStates[logicalIdx] ?? {
    qubitId: 0,
    x: 0,
    y: 0,
    z: 1,
    thetaRad: 0,
    phiRad: 0,
    prob0: 1,
    prob1: 0,
    alphaMag: 1,
    betaMag: 0,
    purity: 1,
    blochRadius: 1,
  };
  const hwNode = hardwareNodes.find((n) => n.qubitId === selectedQubitId) ?? hardwareNodes[0] ?? null;

  const stateRef = useRef(activeState);
  stateRef.current = activeState;

  const sceneActionsRef = useRef<{
    syncVector: () => void;
    resetOrbit: () => void;
  }>({
    syncVector: () => {},
    resetOrbit: () => {},
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = isSoftwareWebGL();
    const width = Math.max(260, container.clientWidth || 460);
    const height = Math.max(260, container.clientHeight || 340);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.className = 'block h-full w-full cursor-grab touch-none active:cursor-grabbing';
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060609);
    scene.fog = new THREE.FogExp2(0x060609, 0.08);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 40);
    camera.position.set(2.15, 1.5, 2.35);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.65;
    controls.maxDistance = 5.5;
    controls.enablePan = false;

    const hemi = new THREE.HemisphereLight(0xaad0ff, 0x1b1512, 0.55);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff1de, 1.4);
    keyLight.position.set(3.2, 4.5, 3.0);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xff5516, 0.75);
    rimLight.position.set(-3.0, -1.5, -2.5);
    scene.add(rimLight);

    // Composite 8-part procedural optical gimbal assembly
    const gimbalGroup = new THREE.Group();
    scene.add(gimbalGroup);

    // 1. Equatorial brushed titanium bezel
    const eqGeo = new THREE.TorusGeometry(1.02, 0.022, 16, 80);
    const titaniumMat = new THREE.MeshPhysicalMaterial({
      color: 0xb6beca,
      metalness: 0.92,
      roughness: 0.22,
      clearcoat: 0.4,
      anisotropy: 0.75,
    });
    const eqRing = new THREE.Mesh(eqGeo, titaniumMat);
    eqRing.rotation.x = Math.PI / 2;
    gimbalGroup.add(eqRing);

    // 2 & 3. Orthogonal dark blued steel meridian rings
    const merGeo = new THREE.TorusGeometry(1.01, 0.011, 12, 72);
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x454b58,
      metalness: 0.85,
      roughness: 0.48,
    });
    const merA = new THREE.Mesh(merGeo, steelMat);
    const merB = new THREE.Mesh(merGeo, steelMat);
    merB.rotation.y = Math.PI / 2;
    gimbalGroup.add(merA, merB);

    // 4. Translucent optical sapphire crystal globe
    const crystalGeo = new THREE.SphereGeometry(0.99, 36, 36);
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      metalness: 0.0,
      roughness: 0.08,
      transmission: isSoftwareGl ? 0 : 0.86,
      transparent: true,
      opacity: isSoftwareGl ? 0.16 : 0.28,
      ior: 1.55,
      thickness: 0.4,
      clearcoat: 1.0,
      depthWrite: false,
    });
    const crystalSphere = new THREE.Mesh(crystalGeo, crystalMat);
    crystalSphere.renderOrder = 4;
    gimbalGroup.add(crystalSphere);

    // 5. Machined bottom pedestal base + contact ground ring
    const baseGeo = new THREE.CylinderGeometry(0.55, 0.68, 0.08, 40);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x16161c,
      metalness: 0.6,
      roughness: 0.55,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -1.24;
    gimbalGroup.add(baseMesh);

    // 6. Cartesian X, Y, Z calibrated hairlines
    const axisGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -1.16, 0),
      new THREE.Vector3(0, 1.16, 0),
      new THREE.Vector3(-1.16, 0, 0),
      new THREE.Vector3(1.16, 0, 0),
      new THREE.Vector3(0, 0, -1.16),
      new THREE.Vector3(0, 0, 1.16),
    ]);
    const axisMat = new THREE.LineBasicMaterial({ color: 0x52525b, transparent: true, opacity: 0.5 });
    const axisLines = new THREE.LineSegments(axisGeo, axisMat);
    gimbalGroup.add(axisLines);

    // 7. State Vector |psi> Pivot Group (shaft + precision cone tip + glow orb)
    const vecGroup = new THREE.Group();
    const shaftGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.86, 16);
    shaftGeo.translate(0, 0.43, 0);
    const emberMat = new THREE.MeshPhysicalMaterial({
      color: 0xff5516,
      emissive: 0xff3d00,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.35,
    });
    const shaftMesh = new THREE.Mesh(shaftGeo, emberMat);
    const coneGeo = new THREE.ConeGeometry(0.062, 0.16, 20);
    coneGeo.translate(0, 0.92, 0);
    const coneMesh = new THREE.Mesh(coneGeo, emberMat);
    vecGroup.add(shaftMesh, coneMesh);
    gimbalGroup.add(vecGroup);

    // 8. Equatorial phase projection trace line
    const projGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
    ]);
    const projMat = new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.8 });
    const projLine = new THREE.Line(projGeo, projMat);
    gimbalGroup.add(projLine);

    const upVec = new THREE.Vector3(0, 1, 0);
    const targetDir = new THREE.Vector3(0, 1, 0);
    const targetQuat = new THREE.Quaternion();

    const syncVector = () => {
      const s = stateRef.current;
      // Map quantum (x, y, z) -> Three.js (+Z quantum = +Y up, +X right, +Y = -Z depth)
      targetDir.set(s.x, s.z, -s.y);
      const len = Math.max(0.18, Math.min(1.0, targetDir.length()));
      targetDir.normalize();
      targetQuat.setFromUnitVectors(upVec, targetDir);
      vecGroup.quaternion.copy(targetQuat);
      vecGroup.scale.set(1, len, 1);

      const pAttr = projGeo.attributes.position as THREE.BufferAttribute;
      pAttr.setXYZ(0, 0, 0, 0);
      pAttr.setXYZ(1, s.x, 0, -s.y);
      pAttr.setXYZ(2, s.x, s.z, -s.y);
      pAttr.needsUpdate = true;
    };

    let disposed = false;
    let contextLost = false;
    let rafId = 0;
    let timeoutId = 0;
    let activeSync: WebGLSync | null = null;
    let activeGl: WebGL2RenderingContext | null = null;
    let renderBusy = false;
    let renderDirty = false;

    function clearPendingSync() {
      if (activeSync && activeGl) {
        try {
          activeGl.deleteSync(activeSync);
        } catch {
          // Ignore delete errors after context loss
        }
      }
      activeSync = null;
      activeGl = null;
    }

    function afterDraw(cb: () => void) {
      if (disposed || contextLost) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        timeoutId = window.setTimeout(() => {
          if (!disposed) cb();
        }, 80);
        return;
      }
      clearPendingSync();
      activeGl = gl;
      activeSync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || contextLost) {
          clearPendingSync();
          return;
        }
        const state = activeSync && gl.getSyncParameter(activeSync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          timeoutId = window.setTimeout(poll, 5);
        } else {
          clearPendingSync();
          timeoutId = window.setTimeout(() => {
            if (!disposed) cb();
          }, 80);
        }
      };
      timeoutId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed || contextLost) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame(() => {
        if (disposed || contextLost) {
          renderBusy = false;
          return;
        }
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (!disposed && !contextLost && renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlChange = () => requestRender();
    controls.addEventListener('change', onControlChange);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      renderBusy = false;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      clearPendingSync();
    };
    const onContextRestored = () => {
      if (disposed) return;
      contextLost = false;
      syncVector();
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const ro = new ResizeObserver((entries) => {
      if (disposed) return;
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(240, Math.floor(entry.contentRect.width));
      const h = Math.max(240, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(container);

    sceneActionsRef.current = {
      syncVector: () => {
        if (!disposed) {
          syncVector();
          requestRender();
        }
      },
      resetOrbit: () => {
        if (disposed) return;
        camera.position.set(2.15, 1.5, 2.35);
        controls.target.set(0, 0, 0);
        controls.update();
        requestRender();
      },
    };

    syncVector();
    if (!isSoftwareGl) renderer.compile(scene, camera);
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      clearPendingSync();
      ro.disconnect();
      controls.removeEventListener('change', onControlChange);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      eqGeo.dispose();
      titaniumMat.dispose();
      merGeo.dispose();
      steelMat.dispose();
      crystalGeo.dispose();
      crystalMat.dispose();
      baseGeo.dispose();
      baseMat.dispose();
      axisGeo.dispose();
      axisMat.dispose();
      shaftGeo.dispose();
      coneGeo.dispose();
      emberMat.dispose();
      projGeo.dispose();
      projMat.dispose();
      envTex.dispose();
      renderer.dispose();
      container.replaceChildren();
      sceneActionsRef.current = { syncVector: () => {}, resetOrbit: () => {} };
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      sceneActionsRef.current.syncVector();
    }
  }, [open, activeState]);

  if (!open) return null;

  const thetaDeg = ((activeState.thetaRad * 180) / Math.PI).toFixed(1);
  const phiDeg = ((activeState.phiRad * 180) / Math.PI).toFixed(1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-white/[0.12] bg-[#0B0B0E] shadow-2xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="3D Bloch Sphere Qubit Inspector"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.08] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-sm sm:text-base font-semibold text-white">
              3D Optical Bloch Gimbal — Physical q[{selectedQubitId}] (Logical q[{logicalIdx}])
            </h2>
            <p className="mt-0.5 text-xs text-[#8E8E98]">
              Partial-trace reduced density matrix ρ_q showing optical state vector, polar θ, and azimuthal φ.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => sceneActionsRef.current.resetOrbit()}
              className="flex min-h-[40px] sm:min-h-0 items-center gap-1 rounded border border-white/[0.1] bg-[#111114] px-2.5 py-1.5 font-mono text-[11px] text-[#D4D4DC] hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset Orbit</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
              aria-label="Close Bloch Sphere Modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="no-scrollbar flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto border-b border-white/[0.06] bg-[#08080A] px-4 py-2 sm:px-5 sm:py-2.5">
          <span className="mr-1 shrink-0 font-mono text-[11px] text-[#6B6B76]">Circuit Qubits:</span>
          {displayedQubitStates.map((qs) => (
            <button
              key={qs.qubitId}
              type="button"
              onClick={() => onSelectQubit(qs.qubitId)}
              className={`min-h-[36px] sm:min-h-0 shrink-0 rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                logicalIdx === qs.qubitId
                  ? 'bg-[#FF5516] text-white'
                  : 'border border-white/[0.08] bg-[#111114] text-[#8E8E98] hover:text-white'
              }`}
            >
              q[{qs.qubitId}]
            </button>
          ))}
        </div>

        {steps && steps.length > 1 && currentTraceStep && (
          <div className="flex flex-wrap items-center gap-2.5 border-b border-white/[0.06] bg-[#0C0C10] px-4 py-2 sm:px-5 font-mono text-[11px] tabular-nums">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (!playing && clampedStep >= maxStep) {
                    setStepIdx(0);
                  }
                  setPlaying((p) => !p);
                }}
                aria-label={playing ? 'Pause gate evolution' : 'Play gate evolution'}
                className="flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded border border-[#FF5516]/45 bg-[#FF5516]/15 px-2.5 py-1 text-white hover:bg-[#FF5516] transition-colors"
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{playing ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx((s) => Math.max(0, s - 1));
                }}
                disabled={clampedStep <= 0}
                aria-label="Previous gate step"
                className="flex min-h-[36px] sm:min-h-0 items-center justify-center rounded border border-white/[0.1] bg-[#111114] px-2 py-1 text-[#D4D4DC] hover:text-white disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx((s) => Math.min(maxStep, s + 1));
                }}
                disabled={clampedStep >= maxStep}
                aria-label="Next gate step"
                className="flex min-h-[36px] sm:min-h-0 items-center justify-center rounded border border-white/[0.1] bg-[#111114] px-2 py-1 text-[#D4D4DC] hover:text-white disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <input
              type="range"
              min={0}
              max={maxStep}
              step={1}
              value={clampedStep}
              onChange={(e) => {
                setPlaying(false);
                setStepIdx(Number(e.target.value));
              }}
              aria-label="Gate evolution timeline scrubber"
              className="min-w-[140px] flex-1 accent-[#FF5516]"
            />

            <div className="flex items-center gap-2 text-[#D4D4DC]">
              <span className="text-[#8E8E98]">
                Step {clampedStep}/{maxStep}
              </span>
              <span className="text-emerald-400 truncate max-w-[200px]" title={currentTraceStep.gateLabel}>
                {currentTraceStep.gateLabel}
              </span>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <div className="relative border-b border-white/[0.08] lg:col-span-7 lg:border-b-0 lg:border-r">
              <div ref={mountRef} className="h-[240px] sm:h-[340px] w-full bg-[#060609]" />
              <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 sm:right-auto flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-white/[0.08] bg-[#08080C]/95 px-2.5 py-1 font-mono text-[10px] sm:text-[10.5px] text-[#8E8E98]">
                <span>Drag to orbit 3D gimbal</span>
                <span className="inline-flex items-center gap-1.5 text-[#FF5516]">
                  <span className="h-0.5 w-3 bg-[#FF5516]" aria-hidden="true" />
                  |ψ⟩ Vector
                </span>
                <span className="text-emerald-400">— φ Phase trace</span>
              </div>
            </div>

            <div className="space-y-4 p-4 sm:p-5 font-mono text-xs tabular-nums lg:col-span-5">
            <div className="rounded border border-white/[0.08] bg-[#060608] p-3.5">
              <div className="text-[11px] text-[#8E8E98]">Effective Single-Qubit Superposition</div>
              <div className="mt-1.5 text-[13px] text-white">
                |ψ⟩ ≈ {activeState.alphaMag.toFixed(3)}|0⟩ + {activeState.betaMag.toFixed(3)}e
                <sup className="text-emerald-400">i({activeState.phiRad.toFixed(2)})</sup>|1⟩
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded border border-white/[0.06] bg-[#111114] p-3">
                <div className="text-[10.5px] text-[#8E8E98]">Polar Angle θ</div>
                <div className="mt-1 text-sm text-amber-400">{thetaDeg}°</div>
                <div className="text-[10.5px] text-[#6B6B76]">{activeState.thetaRad.toFixed(4)} rad</div>
              </div>
              <div className="rounded border border-white/[0.06] bg-[#111114] p-3">
                <div className="text-[10.5px] text-[#8E8E98]">Phase Angle φ</div>
                <div className="mt-1 text-sm text-emerald-400">{phiDeg}°</div>
                <div className="text-[10.5px] text-[#6B6B76]">{activeState.phiRad.toFixed(4)} rad</div>
              </div>
            </div>

            <div className="space-y-2 rounded border border-white/[0.06] bg-[#111114] p-3.5">
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#D4D4DC]">P(|0⟩) = |α|²</span>
                  <span className="text-white">{(activeState.prob0 * 100).toFixed(1)}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-[#18181D]">
                  <div
                    className="h-full bg-white"
                    style={{ width: `${Math.min(100, activeState.prob0 * 100)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#D4D4DC]">P(|1⟩) = |β|²</span>
                  <span className="text-[#FF5516]">{(activeState.prob1 * 100).toFixed(1)}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-[#18181D]">
                  <div
                    className="h-full bg-[#FF5516]"
                    style={{ width: `${Math.min(100, activeState.prob1 * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-white/[0.08] pt-3 text-[11px]">
              <div className="flex justify-between">
                <span className="text-[#8E8E98]">Bloch Vector (x, y, z)</span>
                <span className="text-white">
                  ({activeState.x.toFixed(2)}, {activeState.y.toFixed(2)}, {activeState.z.toFixed(2)})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8E8E98]">State Purity Tr(ρ²) / |r|</span>
                <span className={activeState.purity < 0.95 ? 'text-emerald-400' : 'text-white'}>
                  {activeState.purity.toFixed(3)} ({activeState.purity < 0.95 ? 'Entangled' : 'Pure'})
                </span>
              </div>
              {hwNode && (
                <div className="flex justify-between">
                  <span className="text-[#8E8E98]">Hardware T1 / T2 / 2Q Err</span>
                  <span className="text-[#D4D4DC]">
                    {hwNode.t1Us}µs / {hwNode.t2Us}µs / {(hwNode.gateErr2Q * 100).toFixed(2)}%
                  </span>
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};
