import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type { CatalogCircuitScore } from '../engine/quantumComputeInsights';
import type { QpuCatalogSystem } from '../types/workbench';

interface HardwareFrontier3DProps {
  feasible: CatalogCircuitScore[];
  sysById: Map<string, QpuCatalogSystem>;
  selectedIds: string[];
  hoveredId: string | null;
  onHoverId: (id: string | null) => void;
  onToggleSystem: (sys: QpuCatalogSystem) => void;
}

interface NodePlot {
  score: CatalogCircuitScore;
  sys: QpuCatalogSystem;
  pos: THREE.Vector3;
  selected: boolean;
}

interface ProjectedLabel {
  id: string;
  name: string;
  x: number;
  y: number;
  opacity: number;
  selected: boolean;
  onFrontier: boolean;
}

const _proj = new THREE.Vector3();
const _targetScale = new THREE.Vector3();
const _defaultCamPos = new THREE.Vector3(6.8, 5.4, 9.6);
const _defaultTarget = new THREE.Vector3(0, 1.55, 0);

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function fmtUsd(v: number): string {
  if (v >= 100) return `$${v.toFixed(0)}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(3)}`;
}

/**
 * Interactive Three.js 3D Cost × Fidelity × Qubit Scale Pareto Frontier.
 * X: log10(cost/run), Y: error-free shot probability, Z: log10(physicalQubits).
 */
export const HardwareFrontier3D: React.FC<HardwareFrontier3DProps> = ({
  feasible,
  sysById,
  selectedIds,
  hoveredId,
  onHoverId,
  onToggleSystem,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [localHoverId, setLocalHoverId] = useState<string | null>(null);

  const activeHoverId = hoveredId ?? localHoverId;
  const activeHoverRef = useRef<string | null>(activeHoverId);
  activeHoverRef.current = activeHoverId;

  const autoOrbitRef = useRef(autoOrbit);
  autoOrbitRef.current = autoOrbit;

  const onHoverRef = useRef(onHoverId);
  onHoverRef.current = onHoverId;

  const onToggleRef = useRef(onToggleSystem);
  onToggleRef.current = onToggleSystem;

  const resetCamRef = useRef<(() => void) | null>(null);

  // Compute deterministic 3D coordinates for every feasible QPU
  const plotData = useMemo(() => {
    const valid = feasible
      .map((score) => ({ score, sys: sysById.get(score.systemId) }))
      .filter((x): x is { score: CatalogCircuitScore; sys: QpuCatalogSystem } => Boolean(x.sys));

    if (valid.length === 0) {
      return { nodes: [] as NodePlot[], frontierNodes: [] as NodePlot[], minCost: 1, maxCost: 10, yLo: 0.85 };
    }

    const minCost = Math.max(1e-4, Math.min(...valid.map((v) => v.score.costPerRunUsd), 1));
    const maxCost = Math.max(...valid.map((v) => v.score.costPerRunUsd), minCost * 10);
    const minP = Math.min(...valid.map((v) => v.score.successProbability), 0.9);
    const yLo = Math.max(0, Math.floor(minP * 20) / 20 - 0.04);

    const minQ = Math.max(4, Math.min(...valid.map((v) => v.sys.physicalQubits)));
    const maxQ = Math.max(...valid.map((v) => v.sys.physicalQubits), minQ * 4);

    const logMinC = Math.log10(minCost);
    const logMaxC = Math.log10(maxCost);
    const logMinQ = Math.log10(minQ);
    const logMaxQ = Math.log10(maxQ);

    const nodes: NodePlot[] = valid.map(({ score, sys }) => {
      const tx = logMaxC > logMinC ? (Math.log10(Math.max(score.costPerRunUsd, minCost)) - logMinC) / (logMaxC - logMinC) : 0.5;
      const ty = Math.min(1, Math.max(0, (score.successProbability - yLo) / Math.max(1e-5, 1 - yLo)));
      const tz = logMaxQ > logMinQ ? (Math.log10(Math.max(sys.physicalQubits, minQ)) - logMinQ) / (logMaxQ - logMinQ) : 0.5;

      return {
        score,
        sys,
        selected: selectedIds.includes(sys.id),
        pos: new THREE.Vector3(
          (tx - 0.5) * 9.2,
          0.35 + ty * 3.85,
          (0.5 - tz) * 5.6,
        ),
      };
    });

    const frontierNodes = nodes
      .filter((n) => n.score.onFrontier)
      .sort((a, b) => a.score.costPerRunUsd - b.score.costPerRunUsd);

    return { nodes, frontierNodes, minCost, maxCost, yLo };
  }, [feasible, selectedIds, sysById]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSwGl = detectSoftwareGl();
    const width = Math.max(300, container.clientWidth);
    const height = Math.max(260, container.clientHeight);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x080b12, 0.022);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 80);
    camera.position.copy(_defaultCamPos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSwGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSwGl ? 1 : 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 6.2;
    controls.maxDistance = 19;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.minPolarAngle = Math.PI * 0.14;
    controls.target.copy(_defaultTarget);
    controls.update();

    let userInteracting = false;
    const onStartInteract = () => {
      userInteracting = true;
    };
    const onEndInteract = () => {
      userInteracting = false;
    };
    controls.addEventListener('start', onStartInteract);
    controls.addEventListener('end', onEndInteract);

    // Subtle studio lighting
    const keyLight = new THREE.DirectionalLight(0xeef4ff, 1.45);
    keyLight.position.set(8, 12, 9);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0x38bdf8, 6.5, 22);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    const warmAccentLight = new THREE.PointLight(0xff4d00, 5.2, 18);
    warmAccentLight.position.set(5, 3.2, 4);
    scene.add(warmAccentLight);

    // Disposables tracking
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // Floor platform + precision coordinate grid
    const floorGeo = track(new THREE.PlaneGeometry(11.4, 7.6));
    const floorMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0b0e16,
        roughness: 0.35,
        metalness: 0.4,
        transparent: true,
        opacity: 0.88,
      }),
    );
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Custom grid lines on floor (X = Cost, Z = Qubit Scale)
    const gridPts: number[] = [];
    const xCols = 8;
    const zRows = 5;
    for (let i = 0; i <= xCols; i++) {
      const x = -5.2 + (i / xCols) * 10.4;
      gridPts.push(x, 0.008, -3.3, x, 0.008, 3.3);
    }
    for (let j = 0; j <= zRows; j++) {
      const z = -3.3 + (j / zRows) * 6.6;
      gridPts.push(-5.2, 0.008, z, 5.2, 0.008, z);
    }
    const gridGeo = track(new THREE.BufferGeometry());
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPts, 3));
    const gridMat = track(
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.075 }),
    );
    scene.add(new THREE.LineSegments(gridGeo, gridMat));

    // Back vertical fidelity reference planes (subtle elevation lines)
    const yLinesPts: number[] = [];
    for (let k = 1; k <= 3; k++) {
      const y = 0.35 + (k / 3) * 3.85;
      yLinesPts.push(-5.2, y, -3.3, 5.2, y, -3.3);
    }
    const yLinesGeo = track(new THREE.BufferGeometry());
    yLinesGeo.setAttribute('position', new THREE.Float32BufferAttribute(yLinesPts, 3));
    const yLinesMat = track(
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.14 }),
    );
    scene.add(new THREE.LineSegments(yLinesGeo, yLinesMat));

    // Outer frame rails
    const railPts = [
      -5.2, 0.014, 3.3, 5.2, 0.014, 3.3,
      -5.2, 0.014, -3.3, -5.2, 0.014, 3.3,
      -5.2, 0.014, -3.3, -5.2, 4.35, -3.3,
    ];
    const railGeo = track(new THREE.BufferGeometry());
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPts, 3));
    const railMat = track(
      new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.32 }),
    );
    scene.add(new THREE.LineSegments(railGeo, railMat));

    // 3D Pareto Frontier Ribbon + Translucent Vertical Curtain
    if (plotData.frontierNodes.length >= 2) {
      const curvePts = plotData.frontierNodes.map((n) => n.pos.clone());
      const curve = new THREE.CatmullRomCurve3(curvePts, false, 'centripetal', 0.4);
      const tubeGeo = track(new THREE.TubeGeometry(curve, 48, 0.045, 10, false));
      const tubeMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xff6e30,
          emissive: 0xff4d00,
          emissiveIntensity: 0.75,
          roughness: 0.25,
          metalness: 0.5,
        }),
      );
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));

      // Vertical translucent curtain under the Pareto curve
      const samples = curve.getPoints(40);
      const curtainPos: number[] = [];
      const curtainIdx: number[] = [];
      samples.forEach((pt, idx) => {
        curtainPos.push(pt.x, pt.y, pt.z);
        curtainPos.push(pt.x, 0.02, pt.z);
        if (idx < samples.length - 1) {
          const a = idx * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          curtainIdx.push(a, b, c, b, d, c);
        }
      });
      const curtainGeo = track(new THREE.BufferGeometry());
      curtainGeo.setAttribute('position', new THREE.Float32BufferAttribute(curtainPos, 3));
      curtainGeo.setIndex(curtainIdx);
      curtainGeo.computeVertexNormals();
      const curtainMat = track(
        new THREE.MeshBasicMaterial({
          color: 0xff4d00,
          transparent: true,
          opacity: 0.11,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      scene.add(new THREE.Mesh(curtainGeo, curtainMat));
    }

    // Shared node geometries
    const coreOctaGeo = track(new THREE.OctahedronGeometry(0.24, 1));
    const standardSphereGeo = track(new THREE.SphereGeometry(0.17, 18, 18));
    const haloGeo = track(new THREE.TorusGeometry(0.36, 0.02, 10, 32));
    const baseRingGeo = track(new THREE.RingGeometry(0.11, 0.19, 24));
    const hitGeo = track(new THREE.SphereGeometry(0.42, 12, 12));
    const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));

    const interactiveMeshes: THREE.Mesh[] = [];
    const nodeGroups: Array<{
      data: NodePlot;
      beaconGroup: THREE.Group;
      halo?: THREE.Mesh;
      baseRing: THREE.Mesh;
    }> = [];

    plotData.nodes.forEach((data) => {
      const { pos, selected, score } = data;
      const isFrontier = score.onFrontier;

      // Vertical drop stem to floor
      const stemGeo = track(new THREE.BufferGeometry());
      stemGeo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([pos.x, 0.015, pos.z, pos.x, pos.y, pos.z], 3),
      );
      const stemMat = track(
        new THREE.LineBasicMaterial({
          color: selected ? 0xff6e30 : isFrontier ? 0x38bdf8 : 0x64748b,
          transparent: true,
          opacity: selected ? 0.65 : isFrontier ? 0.42 : 0.22,
        }),
      );
      scene.add(new THREE.Line(stemGeo, stemMat));

      // Floor anchor ring
      const baseRingMat = track(
        new THREE.MeshBasicMaterial({
          color: selected ? 0xff4d00 : isFrontier ? 0x38bdf8 : 0x64748b,
          transparent: true,
          opacity: selected ? 0.8 : isFrontier ? 0.5 : 0.25,
          side: THREE.DoubleSide,
        }),
      );
      const baseRing = new THREE.Mesh(baseRingGeo, baseRingMat);
      baseRing.rotation.x = -Math.PI / 2;
      baseRing.position.set(pos.x, 0.016, pos.z);
      scene.add(baseRing);

      // Node Beacon Group
      const beaconGroup = new THREE.Group();
      beaconGroup.position.copy(pos);

      const coreMat = track(
        new THREE.MeshStandardMaterial({
          color: selected ? 0xff5a14 : isFrontier ? 0xe6f6ff : 0x8b95a9,
          emissive: selected ? 0xff4d00 : isFrontier ? 0x38bdf8 : 0x1e293b,
          emissiveIntensity: selected ? 0.85 : isFrontier ? 0.45 : 0.15,
          roughness: 0.22,
          metalness: 0.72,
        }),
      );
      const coreMesh = new THREE.Mesh(
        selected || isFrontier ? coreOctaGeo : standardSphereGeo,
        coreMat,
      );
      beaconGroup.add(coreMesh);

      let halo: THREE.Mesh | undefined;
      if (selected || isFrontier) {
        const haloMat = track(
          new THREE.MeshStandardMaterial({
            color: selected ? 0xff6e30 : 0x7dd3fc,
            emissive: selected ? 0xff4d00 : 0x38bdf8,
            emissiveIntensity: selected ? 0.65 : 0.35,
            roughness: 0.25,
            metalness: 0.8,
          }),
        );
        halo = new THREE.Mesh(haloGeo, haloMat);
        halo.rotation.x = Math.PI * 0.38;
        beaconGroup.add(halo);
      }

      // Invisible generous raycast target
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.userData = { systemId: data.sys.id };
      beaconGroup.add(hitMesh);
      interactiveMeshes.push(hitMesh);

      scene.add(beaconGroup);
      nodeGroups.push({ data, beaconGroup, halo, baseRing });
    });

    // Camera reset helper
    let resettingCam = false;
    resetCamRef.current = () => {
      resettingCam = true;
    };

    // Raycasting pointer events
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const pickHit = (ev: PointerEvent): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, false);
      if (hits.length > 0) {
        return String(hits[0].object.userData.systemId ?? '');
      }
      return null;
    };

    const onPointerMove = (ev: PointerEvent) => {
      const hitId = pickHit(ev);
      if (hitId !== localHoverId) {
        setLocalHoverId(hitId);
        onHoverRef.current(hitId);
      }
      renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
      resettingCam = false;
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (dist > 6) return;
      const hitId = pickHit(ev);
      if (hitId) {
        const sys = sysById.get(hitId);
        if (sys) onToggleRef.current(sys);
      }
    };

    const onPointerLeave = () => {
      setLocalHoverId(null);
      onHoverRef.current(null);
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    // ResizeObserver
    let viewW = width;
    let viewH = height;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(260, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
        if (w !== viewW || h !== viewH) {
          viewW = w;
          viewH = h;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      }
    });
    ro.observe(container);

    // Render loop with fence-sync pacing on software GL
    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    let prevTime = performance.now();
    let labelTick = 0;
    const gl = renderer.getContext();

    const animate = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - prevTime) / 1000);
      prevTime = now;
      const t = now * 0.001;

      if (resettingCam) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _defaultCamPos.x, 5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _defaultCamPos.y, 5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _defaultCamPos.z, 5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _defaultTarget.x, 5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _defaultTarget.y, 5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _defaultTarget.z, 5, dt);
        if (camera.position.distanceTo(_defaultCamPos) < 0.06) resettingCam = false;
      } else if (autoOrbitRef.current && !userInteracting && !activeHoverRef.current) {
        const angle = dt * 0.14;
        const offset = camera.position.clone().sub(controls.target);
        offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle);
        camera.position.copy(controls.target).add(offset);
      }

      controls.update();

      const curHover = activeHoverRef.current;
      for (const item of nodeGroups) {
        const isHov = curHover === item.data.sys.id;
        const targetS = isHov ? 1.42 : item.data.selected ? 1.16 : 1.0;
        _targetScale.set(targetS, targetS, targetS);
        item.beaconGroup.scale.lerp(_targetScale, Math.min(1, dt * 10));
        item.beaconGroup.position.y =
          item.data.pos.y + Math.sin(t * 1.8 + item.data.pos.x) * 0.035;
        if (item.halo) {
          item.halo.rotation.z = t * (item.data.selected ? 0.9 : 0.45);
        }
      }

      renderer.render(scene, camera);

      // Update projected labels at ~15 Hz to keep React overhead near zero
      labelTick += dt;
      if (labelTick >= 0.065) {
        labelTick = 0;
        const nextLabels: ProjectedLabel[] = [];
        for (const item of nodeGroups) {
          const isHov = curHover === item.data.sys.id;
          if (!item.data.selected && !item.data.score.onFrontier && !isHov) continue;
          _proj.copy(item.beaconGroup.position);
          _proj.y += 0.45;
          _proj.project(camera);
          if (_proj.z > 1) continue;
          const x = (_proj.x * 0.5 + 0.5) * viewW;
          const y = (-_proj.y * 0.5 + 0.5) * viewH;
          if (x < 12 || x > viewW - 12 || y < 12 || y > viewH - 12) continue;
          nextLabels.push({
            id: item.data.sys.id,
            name: item.data.sys.name.replace(/\s*\([^)]*\)/, ''),
            x,
            y,
            opacity: isHov || item.data.selected ? 1 : 0.78,
            selected: item.data.selected,
            onFrontier: item.data.score.onFrontier,
          });
        }
        setLabels(nextLabels);
      }

      if (isSwGl) {
        gl.finish();
        timerId = window.setTimeout(() => {
          rafId = requestAnimationFrame(animate);
        }, 160);
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      ro.disconnect();
      controls.removeEventListener('start', onStartInteract);
      controls.removeEventListener('end', onEndInteract);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      disposables.forEach((d) => d.dispose());
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [plotData, sysById]);

  const hoveredScore = activeHoverId
    ? feasible.find((s) => s.systemId === activeHoverId) ?? null
    : null;
  const hoveredSys = hoveredScore ? sysById.get(hoveredScore.systemId) ?? null : null;

  return (
    <div className="relative h-full min-h-[230px] md:h-[330px] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#080B12]">
      {/* WebGL Mount */}
      <div ref={containerRef} className="h-full w-full" />

      {/* Projected crisp 3D labels (zero backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {labels.map((lbl) => (
          <div
            key={lbl.id}
            style={{
              transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0) translate(-50%, -100%)`,
              opacity: lbl.opacity,
            }}
            className={`absolute left-0 top-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] whitespace-nowrap ${
              lbl.selected
                ? 'border border-[#ff4d00]/60 bg-[#1a0f0a]/90 text-white font-semibold'
                : 'border border-white/[0.12] bg-[#090c14]/85 text-[#D6DAE6]'
            }`}
          >
            {lbl.name}
          </div>
        ))}
      </div>

      {/* Top-Left Axis Legend */}
      <div className="pointer-events-none absolute left-3 top-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[9.5px] text-[#7D8496]">
        <span>X: Cost ({fmtUsd(plotData.minCost)}–{fmtUsd(plotData.maxCost)})</span>
        <span>·</span>
        <span>Y: Fidelity ({Math.round(plotData.yLo * 100)}–100%)</span>
        <span>·</span>
        <span>Z: Qubit Scale</span>
      </div>

      {/* Top-Right Compact Viewport Controls */}
      <div className="absolute right-2.5 top-2 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setAutoOrbit((v) => !v)}
          title={autoOrbit ? 'Pause camera orbit' : 'Resume camera orbit'}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] bg-[#0B0E16]/90 text-[#9BA1B0] transition-colors hover:border-white/25 hover:text-white"
        >
          {autoOrbit ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={() => resetCamRef.current?.()}
          title="Reset 3D camera view"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] bg-[#0B0E16]/90 text-[#9BA1B0] transition-colors hover:border-white/25 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>

      {/* Bottom-Left Legend */}
      <div className="pointer-events-none absolute bottom-2.5 left-3 flex items-center gap-3 font-mono text-[9.5px] text-[#8B91A2]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#ff4d00]" />
          Active Mesh
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-cyan-300" />
          Pareto Frontier
        </span>
        <span className="hidden sm:inline text-[#687082]">Drag to orbit · Click node to select</span>
      </div>

      {/* Hover Readout Card (solid dark, zero backdrop-blur) */}
      {hoveredScore && hoveredSys && (
        <div className="pointer-events-none absolute bottom-2.5 right-3 rounded-lg border border-white/[0.15] bg-[#0B0E16]/95 px-3 py-2 font-mono text-[10.5px] tabular-nums text-[#C8CDD9] shadow-xl">
          <div className="mb-0.5 flex items-center justify-between gap-3">
            <span className="font-sans text-xs font-semibold text-white">{hoveredSys.name}</span>
            <span className="text-[10px] text-[#7D8496]">{hoveredSys.physicalQubits}Q</span>
          </div>
          <div>
            {(hoveredScore.successProbability * 100).toFixed(1)}% error-free ·{' '}
            {fmtUsd(hoveredScore.costPerRunUsd)}/run
          </div>
          <div className="text-emerald-300">
            {Math.round(hoveredScore.goodShotsPerUsd).toLocaleString('en-US')} good shots / $
          </div>
        </div>
      )}
    </div>
  );
};
