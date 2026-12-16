import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Network, Radar, RotateCcw, Zap } from 'lucide-react';
import { isSoftwareWebGL } from '../lib/webglCapability';
import { MeshSupercomputerState, SuperQpuPatch } from '../engine/meshSupercomputerEngine';
import { useModulePolicy } from './JepaModuleShell';

interface MeshNeuralTopologyCanvasProps {
  superState: MeshSupercomputerState;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onSyncAllOnline: () => void;
  onOpenQpuWizard: () => void;
  onOpenMatchmaker?: () => void;
}

const MAX_QPU_INSTANCES = 32;
const MAX_HUB_INSTANCES = 8;
const MAX_LINK_INSTANCES = 160;
const MAX_PULSE_INSTANCES = 160;

// Pre-allocated scratch math helpers (zero per-frame allocations)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _mat4 = new THREE.Matrix4();
const _projScreenMatrix = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 2.3);
const _focusTarget = new THREE.Vector3();
const _color = new THREE.Color();
const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

function patchColorHex(patch: SuperQpuPatch): string {
  if (patch.thresholdBreached) return '#AA816B';
  if (patch.violatedCount > 0 || patch.recoveringTicks > 0) return '#ff6e30';
  if (patch.status === 'offline' || patch.status === 'degraded') return '#6F737A';
  if (patch.logicalParity === 1) return '#ff4d00';
  return '#83A793';
}

export const MeshNeuralTopologyCanvas: React.FC<MeshNeuralTopologyCanvasProps> = ({
  superState,
  selectedNodeId,
  onSelectNode,
  onSyncAllOnline,
  onOpenQpuWizard,
  onOpenMatchmaker,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const meshPolicy = useModulePolicy('mesh');
  const [webglLost, setWebglLost] = useState(false);
  const [webglUnsupported, setWebglUnsupported] = useState(false);
  const [showCuts, setShowCuts] = useState(true);
  const [showStabilizerRings, setShowStabilizerRings] = useState(true);
  const [showRadar, setShowRadar] = useState(true);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [hoveredPatchId, setHoveredPatchId] = useState<string | null>(null);

  const selectedPatch = useMemo(
    () => superState.patches.find((p) => p.nodeId === selectedNodeId) ?? superState.patches[0] ?? null,
    [superState.patches, selectedNodeId],
  );

  const hoveredPatch = useMemo(
    () => (hoveredPatchId ? superState.patches.find((p) => p.nodeId === hoveredPatchId) ?? null : null),
    [superState.patches, hoveredPatchId],
  );

  // Latest state refs so React updates never tear down the WebGL context
  const liveRef = useRef({
    superState,
    selectedNodeId,
    showCuts,
    showStabilizerRings,
    showRadar,
    autoOrbit,
    reducedMotion: meshPolicy.motionMode === 'reduced',
    onSelectNode,
  });
  liveRef.current = {
    superState,
    selectedNodeId,
    showCuts,
    showStabilizerRings,
    showRadar,
    autoOrbit,
    reducedMotion: meshPolicy.motionMode === 'reduced',
    onSelectNode,
  };

  const hoveredIdRef = useRef<string | null>(null);
  const focusStateRef = useRef<{ active: boolean; x: number; y: number; z: number; nodeId: string | null }>({
    active: false,
    x: 0,
    y: 0,
    z: 0,
    nodeId: null,
  });

  useEffect(() => {
    if (!selectedNodeId) return;
    const p = superState.patches.find((item) => item.nodeId === selectedNodeId);
    if (!p) return;
    if (focusStateRef.current.nodeId !== selectedNodeId) {
      focusStateRef.current = {
        active: true,
        x: p.neuralPosition[0] * 0.42,
        y: p.neuralPosition[1] * 0.42,
        z: p.neuralPosition[2] * 0.42,
        nodeId: selectedNodeId,
      };
    }
  }, [selectedNodeId, superState.patches]);

  const resetCamRef = useRef<() => void>(() => {});

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const software = isSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !software,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnsupported(true);
      return;
    }

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    renderer.setPixelRatio(software ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(canvas);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1218);
    scene.fog = new THREE.FogExp2(0x0f1218, 0.02);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.78;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(280, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 180);
    camera.position.set(16.5, 11.2, 18.5);
    renderer.setSize(width, height, false);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 6.5;
    controls.maxDistance = 42;
    controls.maxPolarAngle = Math.PI * 0.85;
    controls.target.set(0, 0, 0);

    const onControlStart = () => {
      focusStateRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    resetCamRef.current = () => {
      focusStateRef.current.active = false;
      camera.position.set(16.5, 11.2, 18.5);
      controls.target.set(0, 0, 0);
      controls.update();
    };

    // Three-point Studio Lighting (warm key + cool slate fill + optical emerald rim)
    const keyLight = new THREE.DirectionalLight(0xfff1e6, 1.5);
    keyLight.position.set(14, 18, 12);
    scene.add(keyLight);

    const fillLight = new THREE.AmbientLight(0x94a3b8, 0.56);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x34d399, 0.85);
    rimLight.position.set(-16, -8, -14);
    scene.add(rimLight);

    // Subtle spatial ground coordinate grid
    const grid = new THREE.GridHelper(36, 24, 0x262e40, 0x181d28);
    grid.position.y = -4.6;
    scene.add(grid);

    // Central JEPA Latent Hub Ring guide (emerald-slate optical collar)
    const hubRingGeo = new THREE.TorusGeometry(2.6, 0.032, 12, 64);
    const hubRingMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.72,
    });
    const hubRingMesh = new THREE.Mesh(hubRingGeo, hubRingMat);
    hubRingMesh.rotation.x = Math.PI / 2;
    scene.add(hubRingMesh);

    // Instanced Meshes
    const qpuGeo = new THREE.IcosahedronGeometry(0.95, 2);
    const qpuMat = new THREE.MeshStandardMaterial({
      roughness: 0.22,
      metalness: 0.64,
    });
    const qpuMesh = new THREE.InstancedMesh(qpuGeo, qpuMat, MAX_QPU_INSTANCES);
    qpuMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(qpuMesh);

    const haloGeo = new THREE.TorusGeometry(1.55, 0.055, 12, 40);
    const haloMat = new THREE.MeshStandardMaterial({
      roughness: 0.28,
      metalness: 0.74,
    });
    const haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, MAX_QPU_INSTANCES);
    haloMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(haloMesh);

    // 1. Rotating Equatorial Radar Sweep Cones (custom instanced GLSL shader)
    const radarGeo = new THREE.PlaneGeometry(4.8, 4.8);
    radarGeo.rotateX(-Math.PI / 2);
    const radarColorArr = new Float32Array(MAX_QPU_INSTANCES * 3);
    const radarStateArr = new Float32Array(MAX_QPU_INSTANCES * 3); // x: speed, y: phaseOffset, z: opacity
    const radarColorAttr = new THREE.InstancedBufferAttribute(radarColorArr, 3);
    const radarStateAttr = new THREE.InstancedBufferAttribute(radarStateArr, 3);
    radarColorAttr.setUsage(THREE.DynamicDrawUsage);
    radarStateAttr.setUsage(THREE.DynamicDrawUsage);
    radarGeo.setAttribute('aRadarColor', radarColorAttr);
    radarGeo.setAttribute('aRadarState', radarStateAttr);

    const radarUniforms = { uTime: { value: 0 } };
    const radarMat = new THREE.ShaderMaterial({
      uniforms: radarUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aRadarColor;
        attribute vec3 aRadarState;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vState;
        void main() {
          vUv = uv;
          vColor = aRadarColor;
          vState = aRadarState;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vState;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0 || vState.z <= 0.01) discard;
          float angle = atan(p.y, p.x);
          float sweepAngle = uTime * vState.x + vState.y;
          float diff = mod(sweepAngle - angle, 6.2831853);
          float wedge = smoothstep(1.38, 0.0, diff);
          float leadingEdge = smoothstep(0.09, 0.0, diff);
          float ringInner = smoothstep(0.025, 0.0, abs(r - 0.56));
          float ringOuter = smoothstep(0.022, 0.0, abs(r - 0.94));
          float radialMask = smoothstep(0.24, 0.36, r) * (1.0 - smoothstep(0.92, 1.0, r));
          float alpha = ((wedge * 0.34 + leadingEdge * 0.65) * radialMask + (ringInner * 0.16 + ringOuter * 0.28)) * vState.z;
          vec3 col = vColor * (0.9 + leadingEdge * 0.95);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
        }
      `,
    });
    const radarMesh = new THREE.InstancedMesh(radarGeo, radarMat, MAX_QPU_INSTANCES);
    radarMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    radarMesh.frustumCulled = false;
    scene.add(radarMesh);

    // 2. Telemetry-Triggered Expanding Shockwave Pulse Rings (cubic-out wavefront GLSL)
    const shockGeo = new THREE.PlaneGeometry(7.2, 7.2);
    shockGeo.rotateX(-Math.PI / 2);
    const shockColorArr = new Float32Array(MAX_QPU_INSTANCES * 3);
    const shockStateArr = new Float32Array(MAX_QPU_INSTANCES * 2); // x: progress [0..1], y: intensity
    const shockColorAttr = new THREE.InstancedBufferAttribute(shockColorArr, 3);
    const shockStateAttr = new THREE.InstancedBufferAttribute(shockStateArr, 2);
    shockColorAttr.setUsage(THREE.DynamicDrawUsage);
    shockStateAttr.setUsage(THREE.DynamicDrawUsage);
    shockGeo.setAttribute('aShockColor', shockColorAttr);
    shockGeo.setAttribute('aShockState', shockStateAttr);

    const shockMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aShockColor;
        attribute vec2 aShockState;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec2 vState;
        void main() {
          vUv = uv;
          vColor = aShockColor;
          vState = aShockState;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec2 vState;
        void main() {
          float prog = vState.x;
          float intensity = vState.y;
          if (prog <= 0.001 || prog >= 0.999 || intensity <= 0.01) discard;
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float eased = 1.0 - pow(1.0 - prog, 3.0);
          float waveR = mix(0.24, 0.97, eased);
          float ring = exp(-pow((r - waveR) / 0.045, 2.0));
          float trail = smoothstep(waveR - 0.22, waveR, r) * step(r, waveR) * 0.32;
          float fade = pow(1.0 - prog, 1.45);
          float alpha = (ring * 0.82 + trail) * fade * intensity;
          gl_FragColor = vec4(vColor * (1.0 + ring * 0.55), clamp(alpha, 0.0, 0.85));
        }
      `,
    });
    const shockMesh = new THREE.InstancedMesh(shockGeo, shockMat, MAX_QPU_INSTANCES);
    shockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    shockMesh.frustumCulled = false;
    scene.add(shockMesh);

    const hubNodeGeo = new THREE.OctahedronGeometry(0.42, 0);
    const hubNodeMat = new THREE.MeshStandardMaterial({
      roughness: 0.22,
      metalness: 0.68,
    });
    const hubNodeMesh = new THREE.InstancedMesh(hubNodeGeo, hubNodeMat, MAX_HUB_INSTANCES);
    hubNodeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(hubNodeMesh);

    const linkGeo = new THREE.CylinderGeometry(0.045, 0.045, 1, 8);
    const linkMat = new THREE.MeshStandardMaterial({
      roughness: 0.38,
      metalness: 0.5,
      transparent: true,
      opacity: 0.78,
    });
    const linkMesh = new THREE.InstancedMesh(linkGeo, linkMat, MAX_LINK_INSTANCES);
    linkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(linkMesh);

    const pulseGeo = new THREE.SphereGeometry(0.16, 10, 10);
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pulseMesh = new THREE.InstancedMesh(pulseGeo, pulseMat, MAX_PULSE_INSTANCES);
    pulseMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(pulseMesh);

    // Selection marker torus
    const selectGeo = new THREE.TorusGeometry(1.92, 0.06, 12, 48);
    const selectMat = new THREE.MeshBasicMaterial({ color: 0xff4d00 });
    const selectRing = new THREE.Mesh(selectGeo, selectMat);
    selectRing.rotation.x = Math.PI / 2;
    selectRing.visible = false;
    scene.add(selectRing);

    // Pre-allocated telemetry delta tracker (zero per-frame allocations)
    const prevTelemetrySig = new Array<string>(MAX_QPU_INSTANCES).fill('');
    const lastShockStartSec = new Float32Array(MAX_QPU_INSTANCES).fill(-10);
    const lastShockIntensity = new Float32Array(MAX_QPU_INSTANCES).fill(0);
    const SHOCK_DURATION_SEC = 1.55;

    let resizeRafId: number | null = null;
    let pendingW = width;
    let pendingH = height;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        pendingW = Math.max(320, Math.floor(entry.contentRect.width));
        pendingH = Math.max(280, Math.floor(entry.contentRect.height));
      }
      if (resizeRafId === null) {
        resizeRafId = window.requestAnimationFrame(() => {
          resizeRafId = null;
          camera.aspect = pendingW / Math.max(1, pendingH);
          camera.updateProjectionMatrix();
          renderer.setSize(pendingW, pendingH, false);
        });
      }
    });
    ro.observe(container);

    const pickNodeAtEvent = (clientX: number, clientY: number): string | null => {
      const patches = liveRef.current.superState.patches;
      if (patches.length === 0) return null;
      const rect = canvas.getBoundingClientRect();
      _pointer.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      _pointer.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObject(qpuMesh, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const hitPatch = patches[hits[0].instanceId];
        return hitPatch ? hitPatch.nodeId : null;
      }
      return null;
    };

    let downPosX = 0;
    let downPosY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downPosX = e.clientX;
      downPosY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - downPosX;
      const dy = e.clientY - downPosY;
      if (dx * dx + dy * dy > 25) return; // drag orbit, not click
      const hitId = pickNodeAtEvent(e.clientX, e.clientY);
      if (hitId) {
        liveRef.current.onSelectNode(hitId);
      }
    };
    let lastPickMs = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastPickMs < 42) return;
      lastPickMs = now;
      const hitId = pickNodeAtEvent(e.clientX, e.clientY);
      canvas.style.cursor = hitId ? 'pointer' : 'grab';
      if (hoveredIdRef.current !== hitId) {
        hoveredIdRef.current = hitId;
        setHoveredPatchId(hitId);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointermove', onPointerMove);

    let rafId = 0;
    let disposed = false;
    const startMs = performance.now();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const animate = () => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(animate);
      const {
        superState: st,
        selectedNodeId: selId,
        showCuts: drawCuts,
        showStabilizerRings: drawHalos,
        showRadar: drawRadar,
        autoOrbit: orbitEnabled,
        reducedMotion: policyReduced,
      } = liveRef.current;
      const reduced = prefersReducedMotion || policyReduced;
      const tSec = reduced ? 0 : (performance.now() - startMs) * 0.001;
      radarUniforms.uTime.value = tSec;

      if (focusStateRef.current.active && !reduced) {
        _focusTarget.set(focusStateRef.current.x, focusStateRef.current.y, focusStateRef.current.z);
        controls.target.lerp(_focusTarget, 0.12);
        if (controls.target.distanceTo(_focusTarget) < 0.04) {
          focusStateRef.current.active = false;
        }
      }

      controls.autoRotate = orbitEnabled && !reduced;
      controls.autoRotateSpeed = 0.55;
      controls.update();

      // Update camera frustum for instanced spatial culling
      camera.updateMatrixWorld();
      _projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_projScreenMatrix);

      // 1. Central 8-node JEPA Latent Manifold
      const hubCount = MAX_HUB_INSTANCES;
      hubNodeMesh.count = hubCount;
      hubRingMesh.rotation.z = tSec * 0.25;
      for (let h = 0; h < hubCount; h++) {
        const ang = (h / hubCount) * Math.PI * 2 + tSec * 0.35;
        const r = 2.6;
        const latentVal = st.globalLatentHubVectorQ15[h] ?? 0;
        const bob = Math.sin(tSec * 2.1 + h * 0.9) * 0.32 + (latentVal / 32768) * 0.45;
        _vA.set(Math.cos(ang) * r, bob, Math.sin(ang) * r);
        _euler.set(tSec * 0.8 + h, tSec * 0.6, 0);
        _quat.setFromEuler(_euler);
        const s = 0.85 + Math.abs(latentVal) / 48000;
        _scale.set(s, s, s);
        _mat4.compose(_vA, _quat, _scale);
        hubNodeMesh.setMatrixAt(h, _mat4);

        if (st.anyThresholdBreached) _color.setHex(0xf43f5e);
        else if (st.anySyndromeDecoding) _color.setHex(0xf59e0b);
        else if (st.logicalWaveTicksRemaining > 0) _color.setHex(0xff4d00);
        else _color.setHex(0x34d399);
        hubNodeMesh.setColorAt(h, _color);
      }
      hubNodeMesh.instanceMatrix.needsUpdate = true;
      if (hubNodeMesh.instanceColor) hubNodeMesh.instanceColor.needsUpdate = true;

      // 2. QPU Neural Nodes, Stabilizer Halo Rings, Equatorial Radar Sweeps & Telemetry Shockwaves
      const patches = st.patches;
      const nCount = Math.min(MAX_QPU_INSTANCES, patches.length);
      qpuMesh.count = nCount;
      haloMesh.count = drawHalos ? nCount : 0;
      radarMesh.count = drawRadar ? nCount : 0;
      shockMesh.count = drawRadar ? nCount : 0;
      selectRing.visible = false;

      for (let i = 0; i < nCount; i++) {
        const p = patches[i];
        const isSel = p.nodeId === selId;
        const isActiveSynced = p.status === 'synced';
        _vA.set(p.neuralPosition[0], p.neuralPosition[1], p.neuralPosition[2]);
        _sphere.center.copy(_vA);
        const visibleInFrustum = _frustum.intersectsSphere(_sphere);

        // Detect live telemetry update delta per node (plus smooth heartbeat pulse for synced QPUs)
        const sig = `${p.nodeId}|${p.status}|${p.violatedCount}|${p.logicalParity}|${p.thresholdBreached ? 1 : 0}|${p.recoveringTicks}|${st.tick}`;
        if (prevTelemetrySig[i] !== sig) {
          if (prevTelemetrySig[i] !== '' && isActiveSynced) {
            lastShockStartSec[i] = tSec;
            lastShockIntensity[i] =
              p.thresholdBreached || p.violatedCount > 0 || p.logicalParity === 1 ? 1.25 : 0.92;
          }
          prevTelemetrySig[i] = sig;
        } else if (isActiveSynced && !reduced && tSec - lastShockStartSec[i] > 3.2 + (i % 5) * 0.45) {
          // Gentle staggered heartbeat telemetry pulse on live active QPUs
          lastShockStartSec[i] = tSec;
          lastShockIntensity[i] = 0.62;
        }

        if (!visibleInFrustum) {
          _scale.set(0, 0, 0);
          _quat.identity();
          _mat4.compose(_vA, _quat, _scale);
          qpuMesh.setMatrixAt(i, _mat4);
          if (drawHalos) haloMesh.setMatrixAt(i, _mat4);
          if (drawRadar) {
            radarMesh.setMatrixAt(i, _mat4);
            shockMesh.setMatrixAt(i, _mat4);
            radarStateArr[i * 3 + 2] = 0;
            shockStateArr[i * 2] = 0;
            shockStateArr[i * 2 + 1] = 0;
          }
          continue;
        }

        const pulse =
          p.violatedCount > 0 || p.thresholdBreached
            ? 1 + Math.sin(tSec * 7.5 + i) * 0.14
            : 1 + Math.sin(tSec * 2.0 + i) * 0.04;
        const baseScale = (0.85 + Math.min(0.65, Math.sqrt(Math.max(16, p.dataQubitCount)) * 0.12)) * pulse;
        _euler.set(tSec * 0.28 + i, tSec * 0.42 + i * 0.5, 0);
        _quat.setFromEuler(_euler);
        _scale.set(baseScale, baseScale, baseScale);
        _mat4.compose(_vA, _quat, _scale);
        qpuMesh.setMatrixAt(i, _mat4);

        _color.set(patchColorHex(p));
        qpuMesh.setColorAt(i, _color);

        if (isSel) {
          selectRing.visible = true;
          selectRing.position.copy(_vA);
          const selS = 1 + Math.sin(tSec * 4) * 0.06;
          selectRing.scale.set(selS, selS, selS);
        }

        if (drawHalos) {
          _euler.set(Math.PI / 2 + Math.sin(tSec + i) * 0.25, tSec * 0.9 + i, 0);
          _quat.setFromEuler(_euler);
          const haloS = baseScale * (p.violatedCount > 0 ? 1.24 : 1.0);
          _scale.set(haloS, haloS, haloS);
          _mat4.compose(_vA, _quat, _scale);
          haloMesh.setMatrixAt(i, _mat4);
          if (p.thresholdBreached) _color.setHex(0xf43f5e);
          else if (p.violatedCount > 0) _color.setHex(0xf59e0b);
          else if (p.logicalParity === 1) _color.setHex(0xff4d00);
          else _color.setHex(0x34d399);
          haloMesh.setColorAt(i, _color);
        }

        if (drawRadar) {
          // Semantic radar & shockwave color (emerald nominal, amber syndrome, orange logical wave, rose breach)
          if (p.thresholdBreached) _color.setHex(0xf43f5e);
          else if (p.violatedCount > 0 || p.recoveringTicks > 0) _color.setHex(0xf59e0b);
          else if (p.logicalParity === 1 || st.logicalWaveTicksRemaining > 0) _color.setHex(0xff4d00);
          else _color.setHex(0x34d399);

          const cOff = i * 3;
          radarColorArr[cOff] = _color.r;
          radarColorArr[cOff + 1] = _color.g;
          radarColorArr[cOff + 2] = _color.b;

          const sweepSpeed =
            p.thresholdBreached
              ? 3.1
              : p.violatedCount > 0
                ? 2.35
                : st.logicalWaveTicksRemaining > 0
                  ? 2.0
                  : 1.15;
          radarStateArr[cOff] = sweepSpeed;
          radarStateArr[cOff + 1] = i * 1.37;
          radarStateArr[cOff + 2] = isActiveSynced ? (isSel ? 0.95 : 0.72) : 0.0;

          _quat.identity();
          const rScale = 0.85 + Math.min(0.42, baseScale * 0.25);
          _scale.set(rScale, 1, rScale);
          _mat4.compose(_vA, _quat, _scale);
          radarMesh.setMatrixAt(i, _mat4);

          // Expanding shockwave ring driven by telemetry delta elapsed time
          const elapsed = tSec - lastShockStartSec[i];
          const prog =
            !reduced && isActiveSynced && elapsed >= 0 && elapsed < SHOCK_DURATION_SEC
              ? elapsed / SHOCK_DURATION_SEC
              : 0;
          shockColorArr[cOff] = _color.r;
          shockColorArr[cOff + 1] = _color.g;
          shockColorArr[cOff + 2] = _color.b;
          shockStateArr[i * 2] = prog;
          shockStateArr[i * 2 + 1] = prog > 0 ? lastShockIntensity[i] : 0;

          _scale.set(rScale, 1, rScale);
          _mat4.compose(_vA, _quat, _scale);
          shockMesh.setMatrixAt(i, _mat4);
        }
      }
      qpuMesh.instanceMatrix.needsUpdate = true;
      if (qpuMesh.instanceColor) qpuMesh.instanceColor.needsUpdate = true;
      if (drawHalos) {
        haloMesh.instanceMatrix.needsUpdate = true;
        if (haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true;
      }
      if (drawRadar) {
        radarMesh.instanceMatrix.needsUpdate = true;
        radarColorAttr.needsUpdate = true;
        radarStateAttr.needsUpdate = true;
        shockMesh.instanceMatrix.needsUpdate = true;
        shockColorAttr.needsUpdate = true;
        shockStateAttr.needsUpdate = true;
      }

      // 3. Synaptic Coupling Filaments (QPU <-> JEPA Hub + Cross-QPU Entanglement Cuts)
      let linkIdx = 0;
      let pulseIdx = 0;
      const patchById = new Map<string, SuperQpuPatch>();
      for (let i = 0; i < nCount; i++) patchById.set(patches[i].nodeId, patches[i]);

      // 3a. Each QPU -> corresponding JEPA Hub Axis
      for (let i = 0; i < nCount && linkIdx < MAX_LINK_INSTANCES; i++) {
        const p = patches[i];
        const hubIdx = i % MAX_HUB_INSTANCES;
        const ang = (hubIdx / MAX_HUB_INSTANCES) * Math.PI * 2 + tSec * 0.35;
        const r = 2.6;
        const latentVal = st.globalLatentHubVectorQ15[hubIdx] ?? 0;
        const bob = Math.sin(tSec * 2.1 + hubIdx * 0.9) * 0.32 + (latentVal / 32768) * 0.45;

        _vA.set(p.neuralPosition[0], p.neuralPosition[1], p.neuralPosition[2]);
        _vB.set(Math.cos(ang) * r, bob, Math.sin(ang) * r);
        _vDir.subVectors(_vB, _vA);
        const len = _vDir.length();
        if (len > 0.01) {
          _vMid.addVectors(_vA, _vB).multiplyScalar(0.5);
          _vDir.normalize();
          _quat.setFromUnitVectors(_up, _vDir);
          const thick = p.violatedCount > 0 || p.logicalParity === 1 ? 1.65 : 1.0;
          _scale.set(thick, len, thick);
          _mat4.compose(_vMid, _quat, _scale);
          linkMesh.setMatrixAt(linkIdx, _mat4);
          _color.set(patchColorHex(p));
          linkMesh.setColorAt(linkIdx, _color);
          linkIdx += 1;

          if (pulseIdx < MAX_PULSE_INSTANCES && p.status === 'synced') {
            const frac = (tSec * 0.55 + i * 0.19) % 1;
            _vMid.lerpVectors(_vA, _vB, frac);
            _quat.identity();
            _scale.set(1, 1, 1);
            _mat4.compose(_vMid, _quat, _scale);
            pulseMesh.setMatrixAt(pulseIdx, _mat4);
            pulseMesh.setColorAt(pulseIdx, _color);
            pulseIdx += 1;
          }
        }
      }

      // 3b. Cross-QPU Entanglement Cuts & JEPA Neural Synapses
      if (drawCuts) {
        const cuts = st.cuts;
        for (let c = 0; c < cuts.length && linkIdx < MAX_LINK_INSTANCES; c++) {
          const cut = cuts[c];
          const pa = patchById.get(cut.fromNodeId);
          const pb = patchById.get(cut.toNodeId);
          if (!pa || !pb) continue;

          _vA.set(pa.neuralPosition[0], pa.neuralPosition[1], pa.neuralPosition[2]);
          _vB.set(pb.neuralPosition[0], pb.neuralPosition[1], pb.neuralPosition[2]);
          _vDir.subVectors(_vB, _vA);
          const len = _vDir.length();
          if (len > 0.01) {
            _vMid.addVectors(_vA, _vB).multiplyScalar(0.5);
            _vDir.normalize();
            _quat.setFromUnitVectors(_up, _vDir);
            const thick = cut.cutCount > 0 ? 1.85 : 0.9;
            _scale.set(thick, len, thick);
            _mat4.compose(_vMid, _quat, _scale);
            linkMesh.setMatrixAt(linkIdx, _mat4);
            if (cut.activeSyndromeAlert) _color.setHex(0xf59e0b);
            else if (cut.logicalWaveActive) _color.setHex(0xff4d00);
            else if (cut.cutCount > 0) _color.setHex(0x64748b);
            else _color.setHex(0x334155);
            linkMesh.setColorAt(linkIdx, _color);
            linkIdx += 1;

            if (pulseIdx < MAX_PULSE_INSTANCES) {
              const frac = (cut.pulsePhase + tSec * 0.4) % 1;
              _vMid.lerpVectors(_vA, _vB, frac);
              _quat.identity();
              const ps = cut.cutCount > 0 ? 1.25 : 0.85;
              _scale.set(ps, ps, ps);
              _mat4.compose(_vMid, _quat, _scale);
              pulseMesh.setMatrixAt(pulseIdx, _mat4);
              pulseMesh.setColorAt(pulseIdx, _color);
              pulseIdx += 1;
            }
          }
        }
      }

      linkMesh.count = linkIdx;
      linkMesh.instanceMatrix.needsUpdate = true;
      if (linkMesh.instanceColor) linkMesh.instanceColor.needsUpdate = true;

      pulseMesh.count = pulseIdx;
      pulseMesh.instanceMatrix.needsUpdate = true;
      if (pulseMesh.instanceColor) pulseMesh.instanceColor.needsUpdate = true;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (resizeRafId !== null) window.cancelAnimationFrame(resizeRafId);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      pmrem.dispose();
      envTex.dispose();
      qpuGeo.dispose();
      qpuMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      radarGeo.dispose();
      radarMat.dispose();
      radarMesh.dispose();
      shockGeo.dispose();
      shockMat.dispose();
      shockMesh.dispose();
      hubNodeGeo.dispose();
      hubNodeMat.dispose();
      hubRingGeo.dispose();
      hubRingMat.dispose();
      linkGeo.dispose();
      linkMat.dispose();
      pulseGeo.dispose();
      pulseMat.dispose();
      selectGeo.dispose();
      selectMat.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  const statusText = superState.anyThresholdBreached
    ? { glyph: '✖', label: 'Threshold breach detected', cls: 'text-rose-400' }
    : superState.anySyndromeDecoding
      ? {
          glyph: '▲',
          label:
            superState.decoderMode === 'mwpm'
              ? 'Exact MWPM syndrome decoding'
              : 'JEPA syndrome decoding',
          cls: 'text-amber-300',
        }
      : superState.logicalWaveTicksRemaining > 0
        ? { glyph: '◆', label: 'Logical X_L inversion wave', cls: 'text-emphasis' }
        : superState.syncedNodeCount > 0
          ? { glyph: '●', label: 'Unified neural lockstep', cls: 'text-emerald-400' }
          : { glyph: '○', label: 'Mesh cluster offline', cls: 'text-[#8C919F]' };

  return (
    <div className="grid grid-rows-[auto_minmax(260px,1fr)_auto] sm:grid-rows-[auto_minmax(340px,1fr)_auto] h-full min-h-[340px] sm:min-h-[430px] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#101218]">
      {/* Row 1: Dedicated Controls & Active Node Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#13161E] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className={`font-mono text-[11px] font-semibold whitespace-nowrap ${statusText.cls}`}>
            {statusText.glyph} {statusText.label}
          </span>
          <span className="h-3.5 w-px bg-white/15 hidden sm:inline-block" aria-hidden="true" />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowRadar((v) => !v)}
              className={`inline-flex min-h-[34px] sm:min-h-0 items-center gap-1 rounded px-2.5 sm:px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                showRadar
                  ? 'bg-[#ff4d00]/20 text-[#ff8a4c] border border-[#ff4d00]/40'
                  : 'text-[#8C919F] hover:text-white border border-transparent'
              }`}
            >
              <Radar className="h-3 w-3" />
              Radar
            </button>
            <button
              type="button"
              onClick={() => setShowCuts((v) => !v)}
              className={`min-h-[34px] sm:min-h-0 rounded px-2.5 sm:px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                showCuts ? 'bg-white/15 text-white' : 'text-[#8C919F] hover:text-white'
              }`}
            >
              Cuts
            </button>
            <button
              type="button"
              onClick={() => setShowStabilizerRings((v) => !v)}
              className={`min-h-[34px] sm:min-h-0 rounded px-2.5 sm:px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                showStabilizerRings ? 'bg-emerald-500/20 text-emerald-300' : 'text-[#8C919F] hover:text-white'
              }`}
            >
              Rings
            </button>
            <button
              type="button"
              onClick={() => setAutoOrbit((v) => !v)}
              className={`min-h-[34px] sm:min-h-0 rounded px-2.5 sm:px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                autoOrbit ? 'bg-white/15 text-white' : 'text-[#8C919F] hover:text-white'
              }`}
            >
              Orbit
            </button>
            <button
              type="button"
              onClick={() => resetCamRef.current()}
              title="Reset camera view"
              className="inline-flex min-h-[34px] sm:min-h-0 items-center gap-1 rounded px-2.5 sm:px-2 py-0.5 text-[11px] text-[#8C919F] hover:bg-white/10 hover:text-white whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>
        </div>

        {(hoveredPatch || selectedPatch) && (
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#C8CCD6] whitespace-nowrap">
            <span className="font-semibold text-white">
              {(hoveredPatch ?? selectedPatch)!.backendId}
            </span>
            <span aria-hidden="true">·</span>
            <span>d={(hoveredPatch ?? selectedPatch)!.distance}</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-300">|{(hoveredPatch ?? selectedPatch)!.logicalParity}⟩_L</span>
          </div>
        )}
      </div>

      {/* Row 2: Unobstructed 3D WebGL Viewport */}
      <div className="relative h-full min-h-[180px] sm:min-h-[340px] w-full overflow-hidden">
        <div
          ref={mountRef}
          className="h-full w-full"
          aria-label="3D Unified Quantum Mesh Neural Net Topology"
        />

        {/* WebGL Unavailable or Context Lost Graceful Fallback */}
        {(webglUnsupported || webglLost) && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#101218]/95 p-6 text-center">
            <Network className="mb-3 h-8 w-8 text-[#ff6e30]" />
            <div className="text-sm font-semibold text-white">
              {webglLost ? 'WebGL Context Suspended — Recovering Canvas' : '2D Neural Topology Telemetry Mode'}
            </div>
            <p className="mt-1 max-w-md text-xs text-[#8C919F]">
              All {superState.patches.length} online QPUs remain synchronized via the JEPA decoder and 2D stabilizer lattice.
            </p>
          </div>
        )}

        {/* Flat Zero-State Scrim (No nested modal card) */}
        {superState.patches.length === 0 && !webglUnsupported && !webglLost && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#101218]/85 p-6 text-center">
            <div className="max-w-md space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.1] bg-[#161923] text-emphasis">
                <Network className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-white">Mesh Cluster Offline</h3>
                <p className="text-xs leading-relaxed text-[#9AA0B0]">
                  Sync starter processors, attach a custom API endpoint, or pick hardware in the Matchmaker to render the 3D surface-code constellation and inject live Pauli faults.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onSyncAllOnline}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-control px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent whitespace-nowrap"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Sync Cluster QPUs
                </button>
                <button
                  type="button"
                  onClick={onOpenQpuWizard}
                  className="rounded-lg border border-white/15 bg-[#161923] px-3 py-2 text-xs font-medium text-white hover:bg-white/[0.08] whitespace-nowrap"
                >
                  Link Custom QPU
                </button>
                {onOpenMatchmaker && (
                  <button
                    type="button"
                    onClick={onOpenMatchmaker}
                    className="rounded-lg border border-white/[0.1] bg-transparent px-3 py-2 text-xs font-medium text-[#C8CCD8] hover:border-white/25 hover:text-white whitespace-nowrap"
                  >
                    Open Matchmaker
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Row 3: Dedicated Topology Legend Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-t border-white/[0.07] bg-[#13161E] px-3.5 py-2 text-[10.5px] font-mono text-[#C8CCD6]">
        <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1">
          <span className="text-emerald-400">● |0⟩_L Synced + Radar</span>
          <span className="text-emphasis">● |1⟩_L Flipped</span>
          <span className="text-slate-300">● Entanglement Cuts</span>
          <span className="text-amber-300">▲ Syndrome</span>
          <span className="text-rose-400">✖ Breach</span>
        </div>
        <span className="text-[#8C919F] sm:whitespace-nowrap">
          Drag to orbit · Scroll to zoom · Click QPU to inspect
        </span>
      </div>
    </div>
  );
};
