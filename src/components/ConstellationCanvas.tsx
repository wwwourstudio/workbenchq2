import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { webgpuPipelineCache } from '../engine/webgpuPipelineCache';
import type { StitchedHilbertPlan } from '../engine/stitchedHilbertEngine';
import type { BlackHoleLink } from '../engine/surpriseSpacetime';
import { isSoftwareWebGL } from '../lib/webglCapability';
import { TileFrame4D, TileStatus } from '../types/workbench';
import { useModulePolicy } from './JepaModuleShell';

export type CameraPreset = 'perspective' | 'top' | 'front' | 'focus' | 'reset';

interface ConstellationCanvasProps {
  tiles: TileFrame4D[];
  selectedTileId: number | null;
  onSelectTile: (tileId: number) => void;
  statusFilter: 'all' | TileStatus;
  viewMode3D: boolean;
  epsQ15?: number;
  maxResyncTicks?: number;
  slabSliceT?: number | null;
  slabExplode?: number; // 0..1 vertical separation of 4D t-slabs
  autoOrbit?: boolean;
  snapshotSeq?: number;
  onSnapshotReady?: (dataUrl: string) => void;
  onUserInteract?: () => void;
  heroMode?: boolean;
  hideInternalHud?: boolean;
  externalCameraCommand?: { preset: CameraPreset; seq: number } | null;
  externalRicciOverlay?: boolean;
  heightClass?: string;
  stitchedPlan?: StitchedHilbertPlan | null;
  showSchmidtSeams?: boolean;
  trajectoryHistory?: Array<{ tick: number; tiles: TileFrame4D[] }>;
  showTrajectories?: boolean;
  showJepaTrajectory?: boolean;
  blackHoleLinks?: BlackHoleLink[];
  showBlackHoleLinks?: boolean;
  orbitSpeed?: number;
}

const STATUS_LIST: readonly TileStatus[] = [
  'nominal',
  'divergent',
  'resync',
  'anchored',
  'rolled_back',
];

const STATUS_COLORS: Record<TileStatus, string> = {
  nominal: '#94A3B8',
  divergent: '#FF4D00',
  resync: '#F59E0B',
  anchored: '#34D399',
  rolled_back: '#FB7185',
};

const STATUS_INDEX: Record<TileStatus, number> = {
  nominal: 0,
  divergent: 1,
  resync: 2,
  anchored: 3,
  rolled_back: 4,
};

const STATUS_RGB: ReadonlyArray<readonly [number, number, number]> = STATUS_LIST.map((st) => {
  const c = new THREE.Color(STATUS_COLORS[st]);
  return [c.r, c.g, c.b] as const;
});

const MAX_NODE_CAPACITY = 4096;
const MAX_STRUT_CAPACITY = 4096;
const MAX_ANCHOR_CAPACITY = 512;
const MAX_SLAB_FRAMES = 8;
const MAX_VECTOR_CAPACITY = 16;
const MAX_TRAJ_PATHS = 6;
const MAX_TRAJ_POINTS = 24;
const MAX_WAYPOINT_CAPACITY = MAX_TRAJ_PATHS * MAX_TRAJ_POINTS;
const MAX_BH_ARCS = 6;
const BH_ARC_SEGMENTS = 24;
const JEPA_LOOKAHEAD_STEPS = 5;

function computeBlochDirection(
  tile: TileFrame4D,
  eps: number,
  outDir: THREE.Vector3,
): { thetaRad: number; phiRad: number } {
  const normAmp = Math.max(-1, Math.min(1, tile.actualQ15 / 32768));
  const thetaRad = (1 - normAmp) * 0.5 * Math.PI * 0.88 + 0.18;
  const resNorm = (tile.actualQ15 - tile.predQ15) / Math.max(1, eps);
  const phiRad = resNorm * 1.45 + tile.coord[3] * 0.72 + tile.tileId * 0.41;
  const sinT = Math.sin(thetaRad);
  outDir.set(sinT * Math.cos(phiRad), Math.cos(thetaRad), sinT * Math.sin(phiRad)).normalize();
  return { thetaRad, phiRad };
}

function nextPow2(n: number, min: number, max: number): number {
  let cap = min;
  while (cap < n && cap < max) {
    cap <<= 1;
  }
  return Math.min(max, cap);
}

// Pre-allocated scratch math helpers (zero per-frame GC allocations)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();
const _frustum = new THREE.Frustum();
const _projScreenMatrix = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();
const _coordIdxMap = new Map<number, number>();

function packCoordKey(x: number, y: number, z: number, t: number): number {
  return ((t & 0xff) * 16777216) + ((x & 0xff) << 16) + ((y & 0xff) << 8) + (z & 0xff);
}

/**
 * Unified 3-stop Ricci / surprise thermal ramp in sRGB [0..1]:
 * 0.00 -> #475569 (deep optical slate, flat)
 * 0.45 -> #94A3B8 (silver-slate, rising curvature)
 * 1.00 -> #FF4D00 (WorkBenchQ molten orange, peak deficit)
 */
function sampleRicciSrgb(heatRaw: number): [number, number, number] {
  const h = Math.max(0, Math.min(1, heatRaw));
  if (h < 0.45) {
    const u = h / 0.45;
    return [
      0.278 + u * (0.58 - 0.278),
      0.333 + u * (0.639 - 0.333),
      0.412 + u * (0.722 - 0.412),
    ];
  }
  const u = (h - 0.45) / 0.55;
  return [
    0.58 + u * (1.0 - 0.58),
    0.639 + u * (0.302 - 0.639),
    0.722 + u * (0.0 - 0.722),
  ];
}

function ricciHeatCss(res: number, eps: number): string {
  const heat = Math.min(1, res / Math.max(1, eps * 2.5));
  const [r, g, b] = sampleRicciSrgb(heat);
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}

export const ConstellationCanvas: React.FC<ConstellationCanvasProps> = ({
  tiles,
  selectedTileId,
  onSelectTile,
  statusFilter,
  viewMode3D,
  epsQ15 = 128,
  maxResyncTicks = 32,
  slabSliceT = null,
  slabExplode = 0,
  autoOrbit = false,
  snapshotSeq = 0,
  onSnapshotReady,
  onUserInteract,
  heroMode = false,
  hideInternalHud = false,
  externalCameraCommand = null,
  externalRicciOverlay,
  heightClass = 'h-[420px]',
  stitchedPlan = null,
  showSchmidtSeams = true,
  trajectoryHistory = [],
  showTrajectories = true,
  showJepaTrajectory = true,
  blackHoleLinks = [],
  showBlackHoleLinks = true,
  orbitSpeed = 1,
}) => {
  const viewportPolicy = useModulePolicy('viewport');
  const mountRef = useRef<HTMLDivElement | null>(null);
  const canvas2DRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('perspective');
  const [showRicciOverlay, setShowRicciOverlay] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [perfHud, setPerfHud] = useState<{ fps: number; lod: 'crystal' | 'fast-60' | 'ultra-60' }>({
    fps: 60,
    lod: 'crystal',
  });
  const [hoveredInfo, setHoveredInfo] = useState<{
    tileId: number;
    coord: [number, number, number, number];
    x: number;
    y: number;
    containerWidth: number;
    status: TileStatus;
    residual: number;
    isAnchor: boolean;
    thresholdProximity: number;
    blochThetaDeg?: number;
    blochPhiDeg?: number;
    waypointTick?: number;
  } | null>(null);
  const lastHoverSigRef = useRef<string>('');
  const lastSnapshotSeqRef = useRef<number>(snapshotSeq);
  const effectiveRicciOverlay = externalRicciOverlay ?? showRicciOverlay;

  const filteredTiles = useMemo(() => {
    const hasSlabMatch = slabSliceT !== null && tiles.some((x) => x.coord[3] === slabSliceT);
    if (statusFilter === 'all' && !hasSlabMatch) return tiles;
    return tiles.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (hasSlabMatch && t.coord[3] !== slabSliceT) return false;
      return true;
    });
  }, [tiles, statusFilter, slabSliceT]);

  // Mutable refs so React UI updates never tear down or reset WebGL renderer
  const dataRef = useRef({
    filtered: filteredTiles,
    selectedTileId,
    epsQ15,
    maxResyncTicks,
    slabExplode,
    autoOrbit,
    orbitSpeed,
    heroMode,
    showRicciOverlay: effectiveRicciOverlay,
    stitchedPlan,
    showSchmidtSeams,
    trajectoryHistory,
    showTrajectories,
    showJepaTrajectory,
    blackHoleLinks,
    showBlackHoleLinks,
    reducedMotion: viewportPolicy.motionMode === 'reduced',
    onSelectTile,
    onSnapshotReady,
    onUserInteract,
  });
  dataRef.current = {
    filtered: filteredTiles,
    selectedTileId,
    epsQ15,
    maxResyncTicks,
    slabExplode,
    autoOrbit,
    orbitSpeed,
    heroMode,
    showRicciOverlay: effectiveRicciOverlay,
    stitchedPlan,
    showSchmidtSeams,
    trajectoryHistory,
    showTrajectories,
    showJepaTrajectory,
    blackHoleLinks,
    showBlackHoleLinks,
    reducedMotion: viewportPolicy.motionMode === 'reduced',
    onSelectTile,
    onSnapshotReady,
    onUserInteract,
  };

  const sceneHandlersRef = useRef<{
    syncInstances: () => void;
    applyPreset: (preset: CameraPreset) => void;
    setAutoOrbit: (enabled: boolean, speed?: number) => void;
    captureSnapshot: () => string | null;
  }>({
    syncInstances: () => {},
    applyPreset: () => {},
    setAutoOrbit: () => {},
    captureSnapshot: () => null,
  });

  // Live 3D Three.js Scene Lifecycle
  useEffect(() => {
    if (!viewMode3D) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = isSoftwareWebGL();
    let currentWidth = Math.max(240, Math.floor(container.clientWidth || 640));
    let currentHeight = Math.max(220, Math.floor(container.clientHeight || 400));
    let currentDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    let pendingWidth = currentWidth;
    let pendingHeight = currentHeight;
    let resizeDirty = false;
    let cachedCanvasRect: DOMRect | null = null;
    let rectDirty = true;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(currentDpr);
    renderer.setSize(currentWidth, currentHeight, false);
    renderer.domElement.className = 'block h-full w-full cursor-grab active:cursor-grabbing touch-none';
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = dataRef.current.heroMode ? 0x0d0f14 : 0x0f1117;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.056);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, currentWidth / currentHeight, 0.1, 80);
    camera.position.set(3.05, 2.25, 3.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.minDistance = 0.9;
    controls.maxDistance = 12.5;
    controls.enablePan = !dataRef.current.heroMode;
    controls.autoRotate = (dataRef.current.heroMode || dataRef.current.autoOrbit) && !isSoftwareGl;
    controls.autoRotateSpeed = 0.65 * Math.max(0.25, dataRef.current.orbitSpeed || 1);
    let currentOrbitSpeed = controls.autoRotate ? controls.autoRotateSpeed : 0;
    let targetOrbitSpeed = currentOrbitSpeed;

    // Optical-Crystal Dark Studio Lighting (warm key + slate bounce + molten orange rim)
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x0b0e16, 0.85);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.85);
    keyLight.position.set(4.8, 6.6, 4.4);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x94a3b8, 0.55);
    fillLight.position.set(-3.8, 3.2, 4.0);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xff4d00, 1.35);
    rimLight.position.set(-4.4, -1.6, -4.0);
    scene.add(rimLight);
    const emeraldAccentLight = new THREE.PointLight(0x34d399, 0.9, 10, 1.6);
    emeraldAccentLight.position.set(2.4, -0.8, -2.6);
    scene.add(emeraldAccentLight);

    // Custom GLSL Quantum Phase-Wave Optical Pedestal Disc
    const groundUniforms = {
      uTime: { value: 0 },
      uPulseEnergy: { value: 0.35 },
    };
    const groundDiscGeo = new THREE.CircleGeometry(3.45, 72);
    const groundDiscMat = new THREE.ShaderMaterial({
      uniforms: groundUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uPulseEnergy;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;
          float radialFade = smoothstep(1.0, 0.18, r);
          float ring1 = smoothstep(0.018, 0.0, abs(fract(r * 4.0 - uTime * 0.16) - 0.5));
          float ring2 = smoothstep(0.012, 0.0, abs(r - 0.72));
          float ring3 = smoothstep(0.010, 0.0, abs(r - 0.96));
          float wave = 0.5 + 0.5 * sin(r * 22.0 - uTime * 2.4);
          vec3 baseNavy = vec3(0.055, 0.070, 0.112);
          vec3 slateGlow = vec3(0.24, 0.33, 0.50);
          vec3 orangeGlow = vec3(1.0, 0.34, 0.05);
          vec3 col = baseNavy;
          col += slateGlow * (ring1 * 0.28 + ring2 * 0.34 + ring3 * 0.45);
          col += orangeGlow * (ring1 * wave * 0.24 * uPulseEnergy);
          float alpha = (0.42 + ring1 * 0.22 + ring2 * 0.24 + ring3 * 0.35) * radialFade;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const groundDisc = new THREE.Mesh(groundDiscGeo, groundDiscMat);
    groundDisc.rotation.x = -Math.PI / 2;
    groundDisc.position.y = -1.625;
    groundDisc.visible = !dataRef.current.heroMode;
    scene.add(groundDisc);

    const gridHelper = new THREE.GridHelper(5.4, 16, 0x263147, 0x151a27);
    gridHelper.position.y = -1.62;
    gridHelper.visible = !dataRef.current.heroMode;
    const applyGridMat = (m: THREE.Material) => {
      m.polygonOffset = true;
      m.polygonOffsetFactor = 1;
      m.transparent = true;
      m.opacity = 0.48;
    };
    if (Array.isArray(gridHelper.material)) {
      gridHelper.material.forEach(applyGridMat);
    } else {
      applyGridMat(gridHelper.material);
    }
    scene.add(gridHelper);

    // Stratified Smoked-Glass 4D Temporal Slab Frames & Plates (crisp wafer layers)
    const slabFrameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(2.68, 0.012, 2.68));
    const slabFrameMat = new THREE.LineBasicMaterial({
      color: 0x3b4d70,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const slabPlateGeo = new THREE.PlaneGeometry(2.66, 2.66);
    const slabPlateMat = new THREE.MeshPhysicalMaterial({
      color: 0x0d1526,
      roughness: 0.18,
      metalness: 0.12,
      clearcoat: 0.85,
      transparent: true,
      opacity: 0.07,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const slabFrames: THREE.LineSegments[] = [];
    const slabPlates: THREE.Mesh[] = [];
    for (let s = 0; s < MAX_SLAB_FRAMES; s++) {
      const frame = new THREE.LineSegments(slabFrameGeo, slabFrameMat);
      frame.visible = false;
      scene.add(frame);
      slabFrames.push(frame);

      const plate = new THREE.Mesh(slabPlateGeo, slabPlateMat);
      plate.rotation.x = -Math.PI / 2;
      plate.visible = false;
      scene.add(plate);
      slabPlates.push(plate);
    }

    // Refined Optical Schmidt Entanglement Cut Membranes (subtle frosted divider with crisp hairline edge)
    const MAX_SCHMIDT_SEAMS = 7;
    const seamPlaneGeo = new THREE.PlaneGeometry(2.74, 2.38);
    const seamUniformsList: Array<{ uTime: { value: number }; uColor: { value: THREE.Color }; uEntropy: { value: number } }> = [];
    const seamMeshes: THREE.Mesh[] = [];
    for (let s = 0; s < MAX_SCHMIDT_SEAMS; s++) {
      const uniforms = {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x2dd4bf) },
        uEntropy: { value: 0.4 },
      };
      const seamMat = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uEntropy;
          varying vec2 vUv;
          void main() {
            vec2 edgeDist = min(vUv, 1.0 - vUv);
            float border = smoothstep(0.022, 0.0, min(edgeDist.x, edgeDist.y));
            float scan = 0.5 + 0.5 * sin((vUv.y * 18.0) - uTime * (1.1 + uEntropy * 0.9));
            float gridX = smoothstep(0.014, 0.0, abs(fract(vUv.x * 6.0) - 0.5));
            float gridY = smoothstep(0.014, 0.0, abs(fract(vUv.y * 6.0) - 0.5));
            float interior = (0.018 + scan * 0.014 + (gridX + gridY) * 0.016) * (0.65 + uEntropy * 0.25);
            float alpha = clamp(interior + border * 0.26, 0.0, 0.34);
            vec3 col = uColor * (0.72 + border * 0.38);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      const seamMesh = new THREE.Mesh(seamPlaneGeo, seamMat);
      seamMesh.visible = false;
      scene.add(seamMesh);
      seamUniformsList.push(uniforms);
      seamMeshes.push(seamMesh);
    }

    // Precision Optical Array Qubits:
    // 1. Low-profile chamfered hexagonal/octagonal dielectric lens resonator
    const nodeGeo = new THREE.CylinderGeometry(0.042, 0.050, 0.024, 8);
    const nodeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      ior: 1.48,
      thickness: isSoftwareGl ? 0 : 0.3,
      transmission: isSoftwareGl ? 0 : 0.45,
      transparent: true,
      opacity: isSoftwareGl ? 0.88 : 0.92,
      envMapIntensity: 1.45,
    });

    // 2. Calm Phase Core (subtle breathing oscillation, never frantic tumbling)
    const coreUniforms = { uTime: { value: 0 } };
    const coreGeo = new THREE.OctahedronGeometry(0.019, 0);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
    });
    if (!isSoftwareGl) {
      coreMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = coreUniforms.uTime;
        shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float phaseRate = uTime * (0.28 + mod(float(gl_InstanceID), 5.0) * 0.05);
          float cs = cos(phaseRate);
          float sn = sin(phaseRate);
          transformed.xz = mat2(cs, -sn, sn, cs) * transformed.xz;`,
        );
      };
      coreMat.customProgramCacheKey = () => 'wb-core-gpu-calm-v2';
    }

    // 3. Crisp emerald octagonal collar for 50Q physical anchors
    const anchorRingGeo = new THREE.TorusGeometry(0.082, 0.0065, 8, 8);
    const anchorRingMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x064e3b,
      emissiveIntensity: 0.45,
      roughness: 0.2,
      metalness: 0.82,
      transparent: true,
      opacity: 0.9,
    });

    const strutGeo = new THREE.CylinderGeometry(0.0032, 0.0032, 1, 5, 1, true);
    const regStrutMat = new THREE.MeshBasicMaterial({
      color: 0x2d4061,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const wormStrutMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });

    // Selection reticle assembly (precision dual optical ring + WorkBenchQ orange beacon)
    const haloGroup = new THREE.Group();
    const haloGeo = new THREE.TorusGeometry(0.132, 0.011, 10, 36);
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const haloInner = new THREE.Mesh(haloGeo, haloMat);
    const haloOuterGeo = new THREE.TorusGeometry(0.192, 0.006, 8, 40);
    const haloOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff4d00,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
    });
    const haloOuter = new THREE.Mesh(haloOuterGeo, haloOuterMat);
    haloGroup.add(haloInner, haloOuter);
    haloGroup.visible = false;
    scene.add(haloGroup);

    // Dynamic capacity buffers + InstancedMeshes
    let nodeCapacity = nextPow2(Math.max(512, dataRef.current.filtered.length), 512, MAX_NODE_CAPACITY);
    let strutCapacity = nextPow2(Math.max(512, dataRef.current.filtered.length * 4), 512, MAX_STRUT_CAPACITY);

    const createNodeInstanced = (cap: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(nodeGeo, nodeMat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, _color.setHex(0xffffff));
      if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = true;
      return mesh;
    };

    const createCoreInstanced = (cap: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(coreGeo, coreMat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, _color.setHex(0xffffff));
      if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = true;
      return mesh;
    };

    const createRegStrutInstanced = (cap: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(strutGeo, regStrutMat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = true;
      return mesh;
    };

    const createWormStrutInstanced = (cap: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(strutGeo, wormStrutMat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, _color.setHex(0xff4d00));
      if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = true;
      return mesh;
    };

    const anchorInstanced = new THREE.InstancedMesh(anchorRingGeo, anchorRingMat, MAX_ANCHOR_CAPACITY);
    anchorInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    anchorInstanced.count = 0;
    anchorInstanced.frustumCulled = false;

    let nodeInstanced = createNodeInstanced(nodeCapacity);
    let coreInstanced = createCoreInstanced(nodeCapacity);
    let regStrutInstanced = createRegStrutInstanced(strutCapacity);
    let wormStrutInstanced = createWormStrutInstanced(strutCapacity);
    scene.add(coreInstanced);
    scene.add(nodeInstanced);
    scene.add(anchorInstanced);
    scene.add(regStrutInstanced);
    scene.add(wormStrutInstanced);

    // 4. Precision State Vector Needles & Focused Multi-Tick Trajectory Arcs + JEPA Lookahead + ER=EPR Bridges
    const vectorShaftGeo = new THREE.CylinderGeometry(0.0024, 0.0024, 1, 6, 1, true);
    const vectorTipGeo = new THREE.ConeGeometry(0.0085, 0.022, 8);
    const vectorMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const vectorShaftInstanced = new THREE.InstancedMesh(vectorShaftGeo, vectorMat, MAX_VECTOR_CAPACITY);
    vectorShaftInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    vectorShaftInstanced.setColorAt(0, _color.setHex(0x38bdf8));
    if (vectorShaftInstanced.instanceColor) vectorShaftInstanced.instanceColor.setUsage(THREE.DynamicDrawUsage);
    vectorShaftInstanced.count = 0;
    vectorShaftInstanced.frustumCulled = false;

    const vectorTipInstanced = new THREE.InstancedMesh(vectorTipGeo, vectorMat, MAX_VECTOR_CAPACITY);
    vectorTipInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    vectorTipInstanced.setColorAt(0, _color.setHex(0x38bdf8));
    if (vectorTipInstanced.instanceColor) vectorTipInstanced.instanceColor.setUsage(THREE.DynamicDrawUsage);
    vectorTipInstanced.count = 0;
    vectorTipInstanced.frustumCulled = false;

    const waypointGeo = new THREE.SphereGeometry(0.011, 8, 8);
    const waypointMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
    });
    const waypointInstanced = new THREE.InstancedMesh(waypointGeo, waypointMat, MAX_WAYPOINT_CAPACITY);
    waypointInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    waypointInstanced.setColorAt(0, _color.setHex(0xff8a4c));
    if (waypointInstanced.instanceColor) waypointInstanced.instanceColor.setUsage(THREE.DynamicDrawUsage);
    waypointInstanced.count = 0;
    waypointInstanced.frustumCulled = false;

    const trajLineMat = new THREE.LineBasicMaterial({
      color: 0xff7a3d,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const jepaLineMat = new THREE.LineDashedMaterial({
      color: 0x34d399,
      dashSize: 0.04,
      gapSize: 0.025,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const bhArcMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });

    const actualTrajLines: THREE.Line[] = [];
    const actualTrajArrays: Float32Array[] = [];
    const jepaTrajLines: THREE.Line[] = [];
    const jepaTrajArrays: Float32Array[] = [];
    for (let p = 0; p < MAX_TRAJ_PATHS; p++) {
      const aArr = new Float32Array(MAX_TRAJ_POINTS * 3);
      const aGeo = new THREE.BufferGeometry();
      aGeo.setAttribute('position', new THREE.BufferAttribute(aArr, 3));
      aGeo.setDrawRange(0, 0);
      const aLine = new THREE.Line(aGeo, trajLineMat);
      aLine.visible = false;
      aLine.frustumCulled = false;
      scene.add(aLine);
      actualTrajLines.push(aLine);
      actualTrajArrays.push(aArr);

      const jArr = new Float32Array((JEPA_LOOKAHEAD_STEPS + 1) * 3);
      const jGeo = new THREE.BufferGeometry();
      jGeo.setAttribute('position', new THREE.BufferAttribute(jArr, 3));
      jGeo.setDrawRange(0, 0);
      const jLine = new THREE.Line(jGeo, jepaLineMat);
      jLine.visible = false;
      jLine.frustumCulled = false;
      scene.add(jLine);
      jepaTrajLines.push(jLine);
      jepaTrajArrays.push(jArr);
    }

    const bhArcLines: THREE.Line[] = [];
    const bhArcArrays: Float32Array[] = [];
    for (let b = 0; b < MAX_BH_ARCS; b++) {
      const bArr = new Float32Array((BH_ARC_SEGMENTS + 1) * 3);
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.BufferAttribute(bArr, 3));
      bGeo.setDrawRange(0, 0);
      const bLine = new THREE.Line(bGeo, bhArcMat);
      bLine.visible = false;
      bLine.frustumCulled = false;
      scene.add(bLine);
      bhArcLines.push(bLine);
      bhArcArrays.push(bArr);
    }

    scene.add(vectorShaftInstanced);
    scene.add(vectorTipInstanced);
    scene.add(waypointInstanced);

    const waypointTileId = new Int32Array(MAX_WAYPOINT_CAPACITY);
    const waypointTickVal = new Int32Array(MAX_WAYPOINT_CAPACITY);
    const waypointActualQ15 = new Int32Array(MAX_WAYPOINT_CAPACITY);
    const waypointPredQ15 = new Int32Array(MAX_WAYPOINT_CAPACITY);
    const waypointThetaDeg = new Float32Array(MAX_WAYPOINT_CAPACITY);
    const waypointPhiDeg = new Float32Array(MAX_WAYPOINT_CAPACITY);
    const waypointCoordX = new Uint16Array(MAX_WAYPOINT_CAPACITY);
    const waypointCoordY = new Uint16Array(MAX_WAYPOINT_CAPACITY);
    const waypointCoordZ = new Uint16Array(MAX_WAYPOINT_CAPACITY);
    const waypointCoordT = new Uint16Array(MAX_WAYPOINT_CAPACITY);
    let totalWaypoints = 0;

    // Flat TypedArrays for precomputed geometry + zero-GC frustum culling & raycasting
    let nodePosX = new Float32Array(nodeCapacity);
    let nodePosY = new Float32Array(nodeCapacity);
    let nodePosZ = new Float32Array(nodeCapacity);
    let nodeBoundR = new Float32Array(nodeCapacity);
    let nodeMatricesSrc = new Float32Array(nodeCapacity * 16);
    let nodeColorsSrc = new Float32Array(nodeCapacity * 3);
    let visibleNodeMap = new Int32Array(nodeCapacity);
    let nodeTileId = new Int32Array(nodeCapacity);
    let nodeCoordX = new Uint16Array(nodeCapacity);
    let nodeCoordY = new Uint16Array(nodeCapacity);
    let nodeCoordZ = new Uint16Array(nodeCapacity);
    let nodeCoordT = new Uint16Array(nodeCapacity);
    let nodeStatusIdx = new Uint8Array(nodeCapacity);
    let nodeRes = new Float32Array(nodeCapacity);
    let nodeProx = new Float32Array(nodeCapacity);
    let nodeIsAnchor = new Uint8Array(nodeCapacity);
    let nodeIsHot = new Uint8Array(nodeCapacity);

    let regMidX = new Float32Array(strutCapacity);
    let regMidY = new Float32Array(strutCapacity);
    let regMidZ = new Float32Array(strutCapacity);
    let regBoundR = new Float32Array(strutCapacity);
    let regMatricesSrc = new Float32Array(strutCapacity * 16);

    let wormMidX = new Float32Array(strutCapacity);
    let wormMidY = new Float32Array(strutCapacity);
    let wormMidZ = new Float32Array(strutCapacity);
    let wormBoundR = new Float32Array(strutCapacity);
    let wormMatricesSrc = new Float32Array(strutCapacity * 16);
    let wormColorsSrc = new Float32Array(strutCapacity * 3);

    const ensureNodeCapacity = (needed: number) => {
      if (needed <= nodeCapacity) return;
      nodeCapacity = nextPow2(needed, 512, MAX_NODE_CAPACITY);
      scene.remove(nodeInstanced);
      nodeInstanced.dispose();
      nodeInstanced = createNodeInstanced(nodeCapacity);
      scene.add(nodeInstanced);

      scene.remove(coreInstanced);
      coreInstanced.dispose();
      coreInstanced = createCoreInstanced(nodeCapacity);
      scene.add(coreInstanced);

      nodePosX = new Float32Array(nodeCapacity);
      nodePosY = new Float32Array(nodeCapacity);
      nodePosZ = new Float32Array(nodeCapacity);
      nodeBoundR = new Float32Array(nodeCapacity);
      nodeMatricesSrc = new Float32Array(nodeCapacity * 16);
      nodeColorsSrc = new Float32Array(nodeCapacity * 3);
      visibleNodeMap = new Int32Array(nodeCapacity);
      nodeTileId = new Int32Array(nodeCapacity);
      nodeCoordX = new Uint16Array(nodeCapacity);
      nodeCoordY = new Uint16Array(nodeCapacity);
      nodeCoordZ = new Uint16Array(nodeCapacity);
      nodeCoordT = new Uint16Array(nodeCapacity);
      nodeStatusIdx = new Uint8Array(nodeCapacity);
      nodeRes = new Float32Array(nodeCapacity);
      nodeProx = new Float32Array(nodeCapacity);
      nodeIsAnchor = new Uint8Array(nodeCapacity);
      nodeIsHot = new Uint8Array(nodeCapacity);
    };

    const ensureStrutCapacity = (needed: number) => {
      if (needed <= strutCapacity) return;
      strutCapacity = nextPow2(needed, 512, MAX_STRUT_CAPACITY);
      scene.remove(regStrutInstanced);
      regStrutInstanced.dispose();
      regStrutInstanced = createRegStrutInstanced(strutCapacity);
      scene.add(regStrutInstanced);

      scene.remove(wormStrutInstanced);
      wormStrutInstanced.dispose();
      wormStrutInstanced = createWormStrutInstanced(strutCapacity);
      scene.add(wormStrutInstanced);

      regMidX = new Float32Array(strutCapacity);
      regMidY = new Float32Array(strutCapacity);
      regMidZ = new Float32Array(strutCapacity);
      regBoundR = new Float32Array(strutCapacity);
      regMatricesSrc = new Float32Array(strutCapacity * 16);

      wormMidX = new Float32Array(strutCapacity);
      wormMidY = new Float32Array(strutCapacity);
      wormMidZ = new Float32Array(strutCapacity);
      wormBoundR = new Float32Array(strutCapacity);
      wormMatricesSrc = new Float32Array(strutCapacity * 16);
      wormColorsSrc = new Float32Array(strutCapacity * 3);
    };

    let totalNodes = 0;
    let totalRegStruts = 0;
    let totalWormStruts = 0;
    let hasSelectedHalo = false;
    let haloInitialized = false;
    const selectedPos = new THREE.Vector3();
    const latticeSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2.5);

    // Adaptive 60 FPS High-Density LOD state: eliminates extra PBR transmission refraction pass
    // above 384 tiles or when frame delta exceeds 18.5 ms, and collapses duplicate inner-core pass >1024 tiles.
    let activeLod: 'crystal' | 'fast-60' | 'ultra-60' = isSoftwareGl ? 'fast-60' : 'crystal';
    let useCorePass = true;
    let ewmaFrameMs = 16.6;
    let lastPerfReportMs = performance.now();

    const applyDensityLod = (nodeCount: number, frameMs: number) => {
      let nextLod: 'crystal' | 'fast-60' | 'ultra-60' = 'crystal';
      if (isSoftwareGl) {
        nextLod = nodeCount > 1024 ? 'ultra-60' : 'fast-60';
      } else if (nodeCount > 1024 || frameMs > 22.0) {
        nextLod = 'ultra-60';
      } else if (nodeCount > 384 || frameMs > 18.5) {
        nextLod = 'fast-60';
      }

      if (nextLod === activeLod) return;
      activeLod = nextLod;
      const wantTransmission = nextLod === 'crystal' && !isSoftwareGl;
      nodeMat.transmission = wantTransmission ? 0.62 : 0;
      nodeMat.thickness = wantTransmission ? 0.45 : 0;
      nodeMat.opacity = wantTransmission ? 0.94 : 0.90;
      nodeMat.needsUpdate = true;

      useCorePass = nextLod !== 'ultra-60';
      if (!useCorePass) {
        coreInstanced.visible = false;
        coreInstanced.count = 0;
      }

      const maxDpr = isSoftwareGl ? 1 : nextLod === 'ultra-60' ? 1.5 : 2;
      const clampedDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      if (clampedDpr !== currentDpr) {
        currentDpr = clampedDpr;
        renderer.setPixelRatio(currentDpr);
        renderer.setSize(currentWidth, currentHeight, false);
      }
      dataDirty = true;
    };

    let dataDirty = true;
    let fullUploadActive = false;
    const lastViewProj = new Float32Array(16);
    lastViewProj[0] = Number.NaN;

    const pushStrut = (
      aIdx: number,
      bIdx: number,
      ricciOn: boolean,
      eps: number,
      isTemporalLink = false,
    ) => {
      const ax = nodePosX[aIdx];
      const ay = nodePosY[aIdx];
      const az = nodePosZ[aIdx];
      const bx = nodePosX[bIdx];
      const by = nodePosY[bIdx];
      const bz = nodePosZ[bIdx];
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < 1e-4) return;

      const mx = (ax + bx) * 0.5;
      const my = (ay + by) * 0.5;
      const mz = (az + bz) * 0.5;

      _vec3A.set(mx, my, mz);
      _vec3B.set(dx / len, dy / len, dz / len);
      _quat.setFromUnitVectors(_upAxis, _vec3B);
      _vec3C.set(isTemporalLink ? 1.3 : 1, len, isTemporalLink ? 1.3 : 1);
      _mat4.compose(_vec3A, _quat, _vec3C);

      const isHot = nodeIsHot[aIdx] !== 0 || nodeIsHot[bIdx] !== 0 || isTemporalLink;
      if (isHot || ricciOn) {
        if (totalWormStruts >= strutCapacity) return;
        const w = totalWormStruts;
        wormMidX[w] = mx;
        wormMidY[w] = my;
        wormMidZ[w] = mz;
        wormBoundR[w] = len * 0.5 + 0.015;
        wormMatricesSrc.set(_mat4.elements, w * 16);
        const colOff = w * 3;
        if (ricciOn) {
          const avgRes = (nodeRes[aIdx] + nodeRes[bIdx]) * 0.5;
          const heat = Math.min(1, avgRes / Math.max(1, eps * 2.5));
          const [sr, sg, sb] = sampleRicciSrgb(heat);
          _color.setRGB(sr, sg, sb, THREE.SRGBColorSpace);
          wormColorsSrc[colOff] = _color.r;
          wormColorsSrc[colOff + 1] = _color.g;
          wormColorsSrc[colOff + 2] = _color.b;
        } else if (isTemporalLink && nodeIsHot[aIdx] === 0 && nodeIsHot[bIdx] === 0) {
          // Calm vertical temporal tether: refined optical slate-silver
          _color.setRGB(0.45, 0.56, 0.74, THREE.SRGBColorSpace);
          wormColorsSrc[colOff] = _color.r;
          wormColorsSrc[colOff + 1] = _color.g;
          wormColorsSrc[colOff + 2] = _color.b;
        } else {
          // Hot / anchor / divergent filament: WorkBenchQ orange
          _color.setRGB(1.0, 0.34, 0.04, THREE.SRGBColorSpace);
          wormColorsSrc[colOff] = _color.r;
          wormColorsSrc[colOff + 1] = _color.g;
          wormColorsSrc[colOff + 2] = _color.b;
        }
        totalWormStruts += 1;
      } else {
        if (totalRegStruts >= strutCapacity) return;
        const r = totalRegStruts;
        regMidX[r] = mx;
        regMidY[r] = my;
        regMidZ[r] = mz;
        regBoundR[r] = len * 0.5 + 0.015;
        regMatricesSrc.set(_mat4.elements, r * 16);
        totalRegStruts += 1;
      }
    };

    let smoothedExplode = Math.max(0, Math.min(1, dataRef.current.slabExplode));

    const syncInstances = () => {
      const {
        filtered,
        selectedTileId: selId,
        epsQ15: eps,
        maxResyncTicks: maxR,
        heroMode: hero,
        showRicciOverlay: ricciOn,
      } = dataRef.current;

      const explode = smoothedExplode;
      const count = Math.min(MAX_NODE_CAPACITY, filtered.length);
      ensureNodeCapacity(count);
      ensureStrutCapacity(Math.min(MAX_STRUT_CAPACITY, Math.max(512, count * 4)));

      totalNodes = count;
      totalRegStruts = 0;
      totalWormStruts = 0;
      hasSelectedHalo = false;
      _coordIdxMap.clear();

      let maxCoordX = 1;
      let maxCoordY = 1;
      let maxCoordZ = 1;
      let minT = Infinity;
      let maxT = -Infinity;
      for (let i = 0; i < count; i++) {
        const c = filtered[i].coord;
        if (c[0] > maxCoordX) maxCoordX = c[0];
        if (c[1] > maxCoordY) maxCoordY = c[1];
        if (c[2] > maxCoordZ) maxCoordZ = c[2];
        if (c[3] < minT) minT = c[3];
        if (c[3] > maxT) maxT = c[3];
      }
      const spanT = Number.isFinite(minT) && maxT > minT ? maxT - minT : 0;

      // Render stratified smoked-glass 4D t-slabs whenever multiple t-slices are visible
      const slabSpanY = 0.72 + explode * 1.98;
      for (let s = 0; s < MAX_SLAB_FRAMES; s++) {
        slabFrames[s].visible = false;
        slabPlates[s].visible = false;
      }
      if (!hero && spanT > 0) {
        const distinctSlabs = Math.min(MAX_SLAB_FRAMES, spanT + 1);
        for (let s = 0; s < distinctSlabs; s++) {
          const frac = distinctSlabs > 1 ? s / (distinctSlabs - 1) - 0.5 : 0;
          const planeY = frac * slabSpanY;
          slabFrames[s].position.set(0, planeY, 0);
          slabFrames[s].visible = true;
          slabPlates[s].position.set(0, planeY, 0);
          slabPlates[s].visible = true;
        }
        const gridY = -1.62 - explode * 0.48;
        gridHelper.position.y = gridY;
        groundDisc.position.y = gridY - 0.005;
      } else {
        gridHelper.position.y = -1.62;
        groundDisc.position.y = -1.625;
      }

      // Update Refined Optical Schmidt Entanglement Seam Membranes for Stitched Hilbert Space
      const plan = dataRef.current.stitchedPlan;
      const showSeams = !hero && dataRef.current.showSchmidtSeams && Boolean(plan?.config.enabled);
      for (let s = 0; s < MAX_SCHMIDT_SEAMS; s++) {
        const seam = showSeams && plan ? plan.seams[s] : undefined;
        const mesh = seamMeshes[s];
        if (!seam) {
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        const offset = seam.planeOffsetNorm * 1.16;
        if (seam.axis === 'x') {
          mesh.position.set(offset, 0, 0);
          mesh.rotation.set(0, Math.PI / 2, 0);
        } else if (seam.axis === 'z') {
          mesh.position.set(0, 0, offset);
          mesh.rotation.set(0, 0, 0);
        } else if (seam.axis === 'y' || seam.axis === 't') {
          mesh.position.set(0, offset * 0.78, 0);
          mesh.rotation.set(-Math.PI / 2, 0, 0);
        } else {
          // Spectral diagonal min-cut membrane
          mesh.position.set(offset * 0.72, 0, offset * 0.72);
          mesh.rotation.set(0, Math.PI / 4, 0);
        }
        const u = seamUniformsList[s];
        u.uEntropy.value = Math.min(1.6, seam.entropyBits);
        if (seam.seamFidelityPct < 90) {
          u.uColor.value.setHex(0xff5a1f);
        } else if (seam.truncationError > 0.03) {
          u.uColor.value.setHex(0xf59e0b);
        } else {
          u.uColor.value.setHex(0x2dd4bf);
        }
      }

      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;
      const goldenAngle = Math.PI * (1 + Math.sqrt(5));
      const invEps = 1 / Math.max(1, eps);
      const invMaxR = 1 / Math.max(1, maxR);
      const invRicci = 1 / Math.max(1, eps * 2.5);
      let anchorCount = 0;
      const anchorDstMat = anchorInstanced.instanceMatrix.array as Float32Array;

      for (let i = 0; i < count; i++) {
        const t = filtered[i];
        _coordIdxMap.set(packCoordKey(t.coord[0], t.coord[1], t.coord[2], t.coord[3]), i);

        let x: number;
        let y: number;
        let z: number;

        if (hero) {
          const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(1, count));
          const theta = goldenAngle * i;
          const rOff = t.status === 'nominal' ? 1.38 : 1.5;
          x = Math.cos(theta) * Math.sin(phi) * rOff;
          y = Math.sin(theta) * Math.sin(phi) * rOff;
          z = Math.cos(phi) * rOff;
        } else {
          x = (t.coord[0] / maxCoordX - 0.5) * 2.36;
          // Stratified optical layers: keep intra-slab height compact when multiple t-slabs coexist so adjacent wafers never collide
          const intraSlabSpan = spanT > 0 ? Math.max(0.24, 0.88 - explode * 0.62) : 1.75;
          const tNorm = spanT > 0 ? (t.coord[3] - minT) / spanT - 0.5 : 0;
          const slabOffset = spanT > 0 ? tNorm * slabSpanY : 0;
          y = (t.coord[1] / maxCoordY - 0.5) * intraSlabSpan + slabOffset;
          z = (t.coord[2] / maxCoordZ - 0.5) * 2.36;
        }

        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;

        const res = Math.abs(t.actualQ15 - t.predQ15);
        const isAnchor = t.status === 'anchored' || t.anchorSourceQubit !== null;
        const prox = Math.max(res * invEps, t.ticksSinceAnchor * invMaxR);
        const scale =
          t.tileId === selId
            ? 1.82
            : isAnchor
            ? 1.44
            : t.status !== 'nominal'
            ? 1.38
            : 0.92;

        nodePosX[i] = x;
        nodePosY[i] = y;
        nodePosZ[i] = z;
        nodeBoundR[i] = 0.064 * scale;
        nodeTileId[i] = t.tileId;
        nodeCoordX[i] = t.coord[0];
        nodeCoordY[i] = t.coord[1];
        nodeCoordZ[i] = t.coord[2];
        nodeCoordT[i] = t.coord[3];
        nodeStatusIdx[i] = STATUS_INDEX[t.status] ?? 0;
        nodeRes[i] = res;
        nodeProx[i] = prox;
        nodeIsAnchor[i] = isAnchor ? 1 : 0;
        nodeIsHot[i] = t.status !== 'nominal' || isAnchor ? 1 : 0;

        _vec3A.set(x, y, z);
        _quat.identity();
        _vec3B.set(scale, scale, scale);
        _mat4.compose(_vec3A, _quat, _vec3B);
        nodeMatricesSrc.set(_mat4.elements, i * 16);

        // Place distinct octagonal emerald collar around 50Q physical anchors
        if (isAnchor && !hero && anchorCount < MAX_ANCHOR_CAPACITY) {
          _quat.setFromAxisAngle(_upAxis, Math.PI * 0.25);
          _vec3B.set(1, 1, 1);
          _mat4.compose(_vec3A, _quat, _vec3B);
          anchorDstMat.set(_mat4.elements, anchorCount * 16);
          anchorCount += 1;
        }

        const colOff = i * 3;
        if (ricciOn) {
          const heat = Math.min(1, res * invRicci);
          const [sr, sg, sb] = sampleRicciSrgb(heat);
          _color.setRGB(sr, sg, sb, THREE.SRGBColorSpace);
          nodeColorsSrc[colOff] = _color.r;
          nodeColorsSrc[colOff + 1] = _color.g;
          nodeColorsSrc[colOff + 2] = _color.b;
        } else {
          const rgbIdx = isAnchor && t.status === 'nominal' ? 3 : STATUS_INDEX[t.status] ?? 0;
          const rgb = STATUS_RGB[rgbIdx];
          nodeColorsSrc[colOff] = rgb[0];
          nodeColorsSrc[colOff + 1] = rgb[1];
          nodeColorsSrc[colOff + 2] = rgb[2];
        }

        if (t.tileId === selId) {
          hasSelectedHalo = true;
          selectedPos.set(x, y, z);
        }
      }

      anchorInstanced.count = anchorCount;
      anchorInstanced.visible = anchorCount > 0;
      if (anchorCount > 0) {
        anchorInstanced.instanceMatrix.clearUpdateRanges();
        anchorInstanced.instanceMatrix.addUpdateRange(0, anchorCount * 16);
        anchorInstanced.instanceMatrix.needsUpdate = true;
      }

      if (count > 0) {
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const dx = maxX - cx;
        const dy = maxY - cy;
        const dz = maxZ - cz;
        latticeSphere.center.set(cx, cy, cz);
        latticeSphere.radius = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.22;
      } else {
        latticeSphere.center.set(0, 0, 0);
        latticeSphere.radius = 0.25;
      }

      // Build clean 4D spatial lattice neighbor struts (+x, +y, +z) + cross-slab causal t-filaments (+t)
      applyDensityLod(count, ewmaFrameMs);
      if (count > 1) {
        const stride = count > 512 ? Math.ceil(count / 512) : 1;
        let linkedSpatial = 0;
        for (let i = 0; i < count; i += stride) {
          const c = filtered[i].coord;
          const nx = _coordIdxMap.get(packCoordKey(c[0] + 1, c[1], c[2], c[3]));
          const ny = _coordIdxMap.get(packCoordKey(c[0], c[1] + 1, c[2], c[3]));
          const nz = _coordIdxMap.get(packCoordKey(c[0], c[1], c[2] + 1, c[3]));
          if (nx !== undefined) {
            pushStrut(i, nx, ricciOn, eps, false);
            linkedSpatial += 1;
          }
          if (ny !== undefined) {
            pushStrut(i, ny, ricciOn, eps, false);
            linkedSpatial += 1;
          }
          if (nz !== undefined) {
            pushStrut(i, nz, ricciOn, eps, false);
            linkedSpatial += 1;
          }

          if (explode > 0.08 || ricciOn || nodeIsHot[i] !== 0) {
            const nt = _coordIdxMap.get(packCoordKey(c[0], c[1], c[2], c[3] + 1));
            if (nt !== undefined) {
              pushStrut(i, nt, ricciOn, eps, true);
              linkedSpatial += 1;
            }
          }
        }

        // Fallback if user filtered to sparse disjoint subset (e.g. only Divergent tiles)
        if (linkedSpatial === 0) {
          for (let i = 0; i < count - 1; i++) {
            pushStrut(i, i + 1, ricciOn, eps, true);
          }
        }
      }

      if (!hasSelectedHalo) {
        haloGroup.visible = false;
        haloInitialized = false;
      } else {
        if (!haloInitialized) {
          haloGroup.position.copy(selectedPos);
          haloInitialized = true;
        }
        haloGroup.visible = true;
      }

      // Build Qubit State Vector Arrows & Interactive Multi-Tick Trajectory Ribbons + JEPA Lookahead
      const {
        trajectoryHistory: trajHist,
        showTrajectories: showTraj,
        showJepaTrajectory: showJepaPath,
      } = dataRef.current;

      for (let p = 0; p < MAX_TRAJ_PATHS; p++) {
        actualTrajLines[p].visible = false;
        jepaTrajLines[p].visible = false;
      }
      totalWaypoints = 0;

      for (let b = 0; b < MAX_BH_ARCS; b++) {
        bhArcLines[b].visible = false;
      }

      if (!hero && dataRef.current.showBlackHoleLinks && dataRef.current.blackHoleLinks.length > 0 && count > 0) {
        const idxByTileId = new Map<number, number>();
        for (let i = 0; i < count; i++) idxByTileId.set(nodeTileId[i], i);
        let arcIdx = 0;
        for (const link of dataRef.current.blackHoleLinks) {
          if (arcIdx >= MAX_BH_ARCS) break;
          const ia = idxByTileId.get(link.tileA);
          const ib = idxByTileId.get(link.tileB);
          if (ia === undefined || ib === undefined) continue;
          const ax = nodePosX[ia];
          const ay = nodePosY[ia];
          const az = nodePosZ[ia];
          const bx = nodePosX[ib];
          const by = nodePosY[ib];
          const bz = nodePosZ[ib];
          const dist = Math.hypot(bx - ax, by - ay, bz - az);
          const mx = (ax + bx) * 0.5;
          const my = Math.max(ay, by) + Math.max(0.28, dist * 0.34);
          const mz = (az + bz) * 0.5;
          const arr = bhArcArrays[arcIdx];
          for (let seg = 0; seg <= BH_ARC_SEGMENTS; seg++) {
            const u = seg / BH_ARC_SEGMENTS;
            const omt = 1 - u;
            arr[seg * 3] = omt * omt * ax + 2 * omt * u * mx + u * u * bx;
            arr[seg * 3 + 1] = omt * omt * ay + 2 * omt * u * my + u * u * by;
            arr[seg * 3 + 2] = omt * omt * az + 2 * omt * u * mz + u * u * bz;
          }
          const line = bhArcLines[arcIdx];
          (line.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
          line.geometry.setDrawRange(0, BH_ARC_SEGMENTS + 1);
          line.visible = true;
          arcIdx += 1;
        }
      }

      if (!hero && showTraj && count > 0) {
        // Focused State Vector Needles: Selected tile + top hot/divergent/anchored tiles only (clean optical sightlines)
        const vecIndices: number[] = [];
        let selIdx = -1;
        for (let i = 0; i < count; i++) {
          if (nodeTileId[i] === selId) {
            selIdx = i;
            vecIndices.push(i);
            break;
          }
        }
        const hotRanked = [];
        for (let i = 0; i < count; i++) {
          if (i === selIdx) continue;
          if (nodeIsHot[i] !== 0) hotRanked.push(i);
        }
        hotRanked.sort((a, b) => nodeRes[b] - nodeRes[a]);
        for (let i = 0; i < hotRanked.length && vecIndices.length < MAX_VECTOR_CAPACITY; i++) {
          vecIndices.push(hotRanked[i]);
        }

        const shaftDstMat = vectorShaftInstanced.instanceMatrix.array as Float32Array;
        const tipDstMat = vectorTipInstanced.instanceMatrix.array as Float32Array;
        const shaftDstCol = vectorShaftInstanced.instanceColor
          ? (vectorShaftInstanced.instanceColor.array as Float32Array)
          : null;
        const tipDstCol = vectorTipInstanced.instanceColor
          ? (vectorTipInstanced.instanceColor.array as Float32Array)
          : null;

        let vCount = 0;
        for (let k = 0; k < vecIndices.length; k++) {
          const i = vecIndices[k];
          const t = filtered[i];
          computeBlochDirection(t, eps, _vec3B);
          const isSelectedTile = t.tileId === selId;
          const isHotTile = nodeIsHot[i] !== 0;
          const vecLen = isSelectedTile ? 0.27 : isHotTile ? 0.21 : 0.145;
          const bx = nodePosX[i];
          const by = nodePosY[i];
          const bz = nodePosZ[i];

          _quat.setFromUnitVectors(_upAxis, _vec3B);
          _vec3A.set(
            bx + _vec3B.x * (vecLen * 0.5),
            by + _vec3B.y * (vecLen * 0.5),
            bz + _vec3B.z * (vecLen * 0.5),
          );
          _vec3C.set(isSelectedTile ? 1.5 : 1.0, vecLen, isSelectedTile ? 1.5 : 1.0);
          _mat4.compose(_vec3A, _quat, _vec3C);
          shaftDstMat.set(_mat4.elements, vCount * 16);

          _vec3A.set(
            bx + _vec3B.x * (vecLen + 0.015),
            by + _vec3B.y * (vecLen + 0.015),
            bz + _vec3B.z * (vecLen + 0.015),
          );
          _vec3C.set(isSelectedTile ? 1.35 : 0.95, isSelectedTile ? 1.35 : 0.95, isSelectedTile ? 1.35 : 0.95);
          _mat4.compose(_vec3A, _quat, _vec3C);
          tipDstMat.set(_mat4.elements, vCount * 16);

          const res = nodeRes[i];
          if (res > eps) {
            _color.setRGB(1.0, 0.32, 0.05, THREE.SRGBColorSpace);
          } else if (nodeIsAnchor[i] !== 0) {
            _color.setRGB(0.20, 0.84, 0.60, THREE.SRGBColorSpace);
          } else if (isSelectedTile) {
            _color.setRGB(0.95, 0.97, 1.0, THREE.SRGBColorSpace);
          } else {
            _color.setRGB(0.22, 0.74, 0.97, THREE.SRGBColorSpace);
          }
          if (shaftDstCol) {
            shaftDstCol[vCount * 3] = _color.r;
            shaftDstCol[vCount * 3 + 1] = _color.g;
            shaftDstCol[vCount * 3 + 2] = _color.b;
          }
          if (tipDstCol) {
            tipDstCol[vCount * 3] = _color.r;
            tipDstCol[vCount * 3 + 1] = _color.g;
            tipDstCol[vCount * 3 + 2] = _color.b;
          }
          vCount += 1;
        }
        vectorShaftInstanced.count = vCount;
        vectorShaftInstanced.visible = vCount > 0;
        vectorTipInstanced.count = vCount;
        vectorTipInstanced.visible = vCount > 0;
        if (vCount > 0) {
          vectorShaftInstanced.instanceMatrix.clearUpdateRanges();
          vectorShaftInstanced.instanceMatrix.addUpdateRange(0, vCount * 16);
          vectorShaftInstanced.instanceMatrix.needsUpdate = true;
          vectorTipInstanced.instanceMatrix.clearUpdateRanges();
          vectorTipInstanced.instanceMatrix.addUpdateRange(0, vCount * 16);
          vectorTipInstanced.instanceMatrix.needsUpdate = true;
          if (vectorShaftInstanced.instanceColor) {
            vectorShaftInstanced.instanceColor.clearUpdateRanges();
            vectorShaftInstanced.instanceColor.addUpdateRange(0, vCount * 3);
            vectorShaftInstanced.instanceColor.needsUpdate = true;
          }
          if (vectorTipInstanced.instanceColor) {
            vectorTipInstanced.instanceColor.clearUpdateRanges();
            vectorTipInstanced.instanceColor.addUpdateRange(0, vCount * 3);
            vectorTipInstanced.instanceColor.needsUpdate = true;
          }
        }

        // Select up to MAX_TRAJ_PATHS (8) focus tiles for full multi-tick phase-space ribbons
        const trackedIndices: number[] = [];
        if (selIdx >= 0) trackedIndices.push(selIdx);
        // Sort remaining candidates by descending residual so hottest trajectories render clearly
        const hotCandidates = vecIndices
          .filter((idx) => idx !== selIdx)
          .sort((a, b) => nodeRes[b] - nodeRes[a]);
        for (let k = 0; k < hotCandidates.length && trackedIndices.length < MAX_TRAJ_PATHS; k++) {
          trackedIndices.push(hotCandidates[k]);
        }

        const wpDstMat = waypointInstanced.instanceMatrix.array as Float32Array;
        const wpDstCol = waypointInstanced.instanceColor
          ? (waypointInstanced.instanceColor.array as Float32Array)
          : null;

        for (let p = 0; p < trackedIndices.length; p++) {
          const i = trackedIndices[p];
          const curTile = filtered[i];
          const bx = nodePosX[i];
          const by = nodePosY[i];
          const bz = nodePosZ[i];
          const posArr = actualTrajArrays[p];
          let ptsCount = 0;

          if (trajHist.length > 0) {
            const histStart = Math.max(0, trajHist.length - MAX_TRAJ_POINTS);
            for (let h = histStart; h < trajHist.length && ptsCount < MAX_TRAJ_POINTS; h++) {
              const snap = trajHist[h];
              const match = snap.tiles.find((ft) => ft.tileId === curTile.tileId) ?? curTile;
              const ageFrac = (ptsCount + 1) / Math.max(1, trajHist.length - histStart);
              const radius = 0.08 + ageFrac * 0.17;
              const { thetaRad, phiRad } = computeBlochDirection(match, eps, _vec3B);
              const px = bx + _vec3B.x * radius;
              const py = by + _vec3B.y * radius;
              const pz = bz + _vec3B.z * radius;
              posArr[ptsCount * 3] = px;
              posArr[ptsCount * 3 + 1] = py;
              posArr[ptsCount * 3 + 2] = pz;

              if (totalWaypoints < MAX_WAYPOINT_CAPACITY) {
                const wpScale = ptsCount === trajHist.length - histStart - 1 ? 1.35 : 0.72 + ageFrac * 0.45;
                _vec3A.set(px, py, pz);
                _quat.identity();
                _vec3C.set(wpScale, wpScale, wpScale);
                _mat4.compose(_vec3A, _quat, _vec3C);
                wpDstMat.set(_mat4.elements, totalWaypoints * 16);
                const wpRes = Math.abs(match.actualQ15 - match.predQ15);
                if (wpRes > eps) {
                  _color.setRGB(1.0, 0.36, 0.08, THREE.SRGBColorSpace);
                } else {
                  _color.setRGB(0.32, 0.78, 0.96, THREE.SRGBColorSpace);
                }
                if (wpDstCol) {
                  wpDstCol[totalWaypoints * 3] = _color.r;
                  wpDstCol[totalWaypoints * 3 + 1] = _color.g;
                  wpDstCol[totalWaypoints * 3 + 2] = _color.b;
                }
                waypointTileId[totalWaypoints] = curTile.tileId;
                waypointTickVal[totalWaypoints] = snap.tick;
                waypointActualQ15[totalWaypoints] = match.actualQ15;
                waypointPredQ15[totalWaypoints] = match.predQ15;
                waypointThetaDeg[totalWaypoints] = (thetaRad * 180) / Math.PI;
                waypointPhiDeg[totalWaypoints] = (((phiRad * 180) / Math.PI) % 360 + 360) % 360;
                waypointCoordX[totalWaypoints] = curTile.coord[0];
                waypointCoordY[totalWaypoints] = curTile.coord[1];
                waypointCoordZ[totalWaypoints] = curTile.coord[2];
                waypointCoordT[totalWaypoints] = curTile.coord[3];
                totalWaypoints += 1;
              }
              ptsCount += 1;
            }
          }

          if (ptsCount >= 2) {
            const line = actualTrajLines[p];
            const posAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
            posAttr.needsUpdate = true;
            line.geometry.setDrawRange(0, ptsCount);
            line.visible = true;
          }

          // JEPA predicted future state trajectory arc (damped convergence from actualQ15 -> predQ15)
          if (showJepaPath) {
            const jArr = jepaTrajArrays[p];
            const { thetaRad: baseTheta, phiRad: basePhi } = computeBlochDirection(curTile, eps, _vec3B);
            const tipRadius = 0.25;
            jArr[0] = bx + _vec3B.x * tipRadius;
            jArr[1] = by + _vec3B.y * tipRadius;
            jArr[2] = bz + _vec3B.z * tipRadius;
            const targetNorm = Math.max(-1, Math.min(1, curTile.predQ15 / 32768));
            const targetTheta = (1 - targetNorm) * 0.5 * Math.PI * 0.88 + 0.18;
            const targetPhi = curTile.coord[3] * 0.72 + curTile.tileId * 0.41;

            for (let stepIdx = 1; stepIdx <= JEPA_LOOKAHEAD_STEPS; stepIdx++) {
              const u = stepIdx / JEPA_LOOKAHEAD_STEPS;
              const th = baseTheta + (targetTheta - baseTheta) * u;
              const ph = basePhi + (targetPhi - basePhi) * u;
              const rProj = tipRadius + u * 0.12;
              const sinTh = Math.sin(th);
              jArr[stepIdx * 3] = bx + sinTh * Math.cos(ph) * rProj;
              jArr[stepIdx * 3 + 1] = by + Math.cos(th) * rProj;
              jArr[stepIdx * 3 + 2] = bz + sinTh * Math.sin(ph) * rProj;
            }
            const jLine = jepaTrajLines[p];
            const jPosAttr = jLine.geometry.getAttribute('position') as THREE.BufferAttribute;
            jPosAttr.needsUpdate = true;
            jLine.geometry.setDrawRange(0, JEPA_LOOKAHEAD_STEPS + 1);
            jLine.computeLineDistances();
            jLine.visible = true;
          }
        }

        waypointInstanced.count = totalWaypoints;
        waypointInstanced.visible = totalWaypoints > 0;
        if (totalWaypoints > 0) {
          waypointInstanced.instanceMatrix.clearUpdateRanges();
          waypointInstanced.instanceMatrix.addUpdateRange(0, totalWaypoints * 16);
          waypointInstanced.instanceMatrix.needsUpdate = true;
          if (waypointInstanced.instanceColor) {
            waypointInstanced.instanceColor.clearUpdateRanges();
            waypointInstanced.instanceColor.addUpdateRange(0, totalWaypoints * 3);
            waypointInstanced.instanceColor.needsUpdate = true;
          }
        }
      } else {
        vectorShaftInstanced.count = 0;
        vectorShaftInstanced.visible = false;
        vectorTipInstanced.count = 0;
        vectorTipInstanced.visible = false;
        waypointInstanced.count = 0;
        waypointInstanced.visible = false;
      }

      dataDirty = true;
      fullUploadActive = false;
    };

    const cullToFrustum = () => {
      camera.updateMatrixWorld();
      _projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

      const elems = _projScreenMatrix.elements;
      let camMoved = dataDirty;
      if (!camMoved) {
        for (let k = 0; k < 16; k++) {
          if (Math.abs(elems[k] - lastViewProj[k]) > 1e-6) {
            camMoved = true;
            break;
          }
        }
      }
      if (!camMoved) return;

      lastViewProj.set(elems);
      _frustum.setFromProjectionMatrix(_projScreenMatrix);

      if (totalNodes === 0) {
        nodeInstanced.count = 0;
        nodeInstanced.visible = false;
        coreInstanced.count = 0;
        coreInstanced.visible = false;
        regStrutInstanced.count = 0;
        regStrutInstanced.visible = false;
        wormStrutInstanced.count = 0;
        wormStrutInstanced.visible = false;
        haloGroup.visible = false;
        dataDirty = false;
        fullUploadActive = false;
        return;
      }

      // Coarse whole-lattice sphere test against all 6 frustum planes
      let minPlaneDist = Infinity;
      const planes = _frustum.planes;
      for (let p = 0; p < 6; p++) {
        const d = planes[p].distanceToPoint(latticeSphere.center);
        if (d < -latticeSphere.radius) {
          nodeInstanced.count = 0;
          nodeInstanced.visible = false;
          coreInstanced.count = 0;
          coreInstanced.visible = false;
          regStrutInstanced.count = 0;
          regStrutInstanced.visible = false;
          wormStrutInstanced.count = 0;
          wormStrutInstanced.visible = false;
          haloGroup.visible = false;
          dataDirty = false;
          fullUploadActive = false;
          return;
        }
        if (d < minPlaneDist) minPlaneDist = d;
      }

      if (minPlaneDist >= latticeSphere.radius) {
        if (!fullUploadActive || dataDirty) {
          const nodeDstMat = nodeInstanced.instanceMatrix.array as Float32Array;
          nodeDstMat.set(nodeMatricesSrc.subarray(0, totalNodes * 16));
          nodeInstanced.instanceMatrix.clearUpdateRanges();
          nodeInstanced.instanceMatrix.addUpdateRange(0, totalNodes * 16);
          nodeInstanced.instanceMatrix.needsUpdate = true;

          const coreDstMat = coreInstanced.instanceMatrix.array as Float32Array;
          if (useCorePass) {
            coreDstMat.set(nodeMatricesSrc.subarray(0, totalNodes * 16));
            coreInstanced.instanceMatrix.clearUpdateRanges();
            coreInstanced.instanceMatrix.addUpdateRange(0, totalNodes * 16);
            coreInstanced.instanceMatrix.needsUpdate = true;
          }

          if (nodeInstanced.instanceColor) {
            const nodeDstCol = nodeInstanced.instanceColor.array as Float32Array;
            nodeDstCol.set(nodeColorsSrc.subarray(0, totalNodes * 3));
            nodeInstanced.instanceColor.clearUpdateRanges();
            nodeInstanced.instanceColor.addUpdateRange(0, totalNodes * 3);
            nodeInstanced.instanceColor.needsUpdate = true;
          }

          if (useCorePass && coreInstanced.instanceColor) {
            const coreDstCol = coreInstanced.instanceColor.array as Float32Array;
            coreDstCol.set(nodeColorsSrc.subarray(0, totalNodes * 3));
            coreInstanced.instanceColor.clearUpdateRanges();
            coreInstanced.instanceColor.addUpdateRange(0, totalNodes * 3);
            coreInstanced.instanceColor.needsUpdate = true;
          }

          for (let i = 0; i < totalNodes; i++) {
            visibleNodeMap[i] = i;
          }
          nodeInstanced.count = totalNodes;
          nodeInstanced.visible = true;
          if (!nodeInstanced.boundingSphere) {
            nodeInstanced.boundingSphere = new THREE.Sphere();
          }
          nodeInstanced.boundingSphere.copy(latticeSphere);

          coreInstanced.count = useCorePass ? totalNodes : 0;
          coreInstanced.visible = useCorePass;
          if (useCorePass) {
            if (!coreInstanced.boundingSphere) {
              coreInstanced.boundingSphere = new THREE.Sphere();
            }
            coreInstanced.boundingSphere.copy(latticeSphere);
          }

          if (totalRegStruts > 0) {
            const regDstMat = regStrutInstanced.instanceMatrix.array as Float32Array;
            regDstMat.set(regMatricesSrc.subarray(0, totalRegStruts * 16));
            regStrutInstanced.instanceMatrix.clearUpdateRanges();
            regStrutInstanced.instanceMatrix.addUpdateRange(0, totalRegStruts * 16);
            regStrutInstanced.instanceMatrix.needsUpdate = true;
            regStrutInstanced.count = totalRegStruts;
            regStrutInstanced.visible = true;
            if (!regStrutInstanced.boundingSphere) {
              regStrutInstanced.boundingSphere = new THREE.Sphere();
            }
            regStrutInstanced.boundingSphere.copy(latticeSphere);
          } else {
            regStrutInstanced.count = 0;
            regStrutInstanced.visible = false;
          }

          if (totalWormStruts > 0) {
            const wormDstMat = wormStrutInstanced.instanceMatrix.array as Float32Array;
            wormDstMat.set(wormMatricesSrc.subarray(0, totalWormStruts * 16));
            wormStrutInstanced.instanceMatrix.clearUpdateRanges();
            wormStrutInstanced.instanceMatrix.addUpdateRange(0, totalWormStruts * 16);
            wormStrutInstanced.instanceMatrix.needsUpdate = true;

            if (wormStrutInstanced.instanceColor) {
              const wormDstCol = wormStrutInstanced.instanceColor.array as Float32Array;
              wormDstCol.set(wormColorsSrc.subarray(0, totalWormStruts * 3));
              wormStrutInstanced.instanceColor.clearUpdateRanges();
              wormStrutInstanced.instanceColor.addUpdateRange(0, totalWormStruts * 3);
              wormStrutInstanced.instanceColor.needsUpdate = true;
            }
            wormStrutInstanced.count = totalWormStruts;
            wormStrutInstanced.visible = true;
            if (!wormStrutInstanced.boundingSphere) {
              wormStrutInstanced.boundingSphere = new THREE.Sphere();
            }
            wormStrutInstanced.boundingSphere.copy(latticeSphere);
          } else {
            wormStrutInstanced.count = 0;
            wormStrutInstanced.visible = false;
          }
          fullUploadActive = true;
        }
        haloGroup.visible = hasSelectedHalo;
        dataDirty = false;
        return;
      }

      // Partial frustum intersection -> per-instance sphere culling & packed GPU upload
      fullUploadActive = false;

      const nodeDstMat = nodeInstanced.instanceMatrix.array as Float32Array;
      const nodeDstCol = nodeInstanced.instanceColor
        ? (nodeInstanced.instanceColor.array as Float32Array)
        : null;
      const coreDstMat = coreInstanced.instanceMatrix.array as Float32Array;
      const coreDstCol = coreInstanced.instanceColor
        ? (coreInstanced.instanceColor.array as Float32Array)
        : null;
      let visNodes = 0;
      for (let i = 0; i < totalNodes; i++) {
        _sphere.center.set(nodePosX[i], nodePosY[i], nodePosZ[i]);
        _sphere.radius = nodeBoundR[i];
        if (!_frustum.intersectsSphere(_sphere)) continue;

        const srcMatOff = i * 16;
        const dstMatOff = visNodes * 16;
        if (useCorePass) {
          for (let m = 0; m < 16; m++) {
            const v = nodeMatricesSrc[srcMatOff + m];
            nodeDstMat[dstMatOff + m] = v;
            coreDstMat[dstMatOff + m] = v;
          }
        } else {
          for (let m = 0; m < 16; m++) {
            nodeDstMat[dstMatOff + m] = nodeMatricesSrc[srcMatOff + m];
          }
        }
        if (nodeDstCol || (useCorePass && coreDstCol)) {
          const srcColOff = i * 3;
          const dstColOff = visNodes * 3;
          const r = nodeColorsSrc[srcColOff];
          const g = nodeColorsSrc[srcColOff + 1];
          const b = nodeColorsSrc[srcColOff + 2];
          if (nodeDstCol) {
            nodeDstCol[dstColOff] = r;
            nodeDstCol[dstColOff + 1] = g;
            nodeDstCol[dstColOff + 2] = b;
          }
          if (useCorePass && coreDstCol) {
            coreDstCol[dstColOff] = r;
            coreDstCol[dstColOff + 1] = g;
            coreDstCol[dstColOff + 2] = b;
          }
        }
        visibleNodeMap[visNodes] = i;
        visNodes += 1;
      }

      nodeInstanced.count = visNodes;
      nodeInstanced.visible = visNodes > 0;
      coreInstanced.count = useCorePass ? visNodes : 0;
      coreInstanced.visible = useCorePass && visNodes > 0;
      if (visNodes > 0) {
        nodeInstanced.instanceMatrix.clearUpdateRanges();
        nodeInstanced.instanceMatrix.addUpdateRange(0, visNodes * 16);
        nodeInstanced.instanceMatrix.needsUpdate = true;
        if (nodeInstanced.instanceColor) {
          nodeInstanced.instanceColor.clearUpdateRanges();
          nodeInstanced.instanceColor.addUpdateRange(0, visNodes * 3);
          nodeInstanced.instanceColor.needsUpdate = true;
        }
        if (!nodeInstanced.boundingSphere) nodeInstanced.boundingSphere = new THREE.Sphere();
        nodeInstanced.boundingSphere.copy(latticeSphere);

        if (useCorePass) {
          coreInstanced.instanceMatrix.clearUpdateRanges();
          coreInstanced.instanceMatrix.addUpdateRange(0, visNodes * 16);
          coreInstanced.instanceMatrix.needsUpdate = true;
          if (coreInstanced.instanceColor) {
            coreInstanced.instanceColor.clearUpdateRanges();
            coreInstanced.instanceColor.addUpdateRange(0, visNodes * 3);
            coreInstanced.instanceColor.needsUpdate = true;
          }
          if (!coreInstanced.boundingSphere) coreInstanced.boundingSphere = new THREE.Sphere();
          coreInstanced.boundingSphere.copy(latticeSphere);
        }
      }

      const regDstMat = regStrutInstanced.instanceMatrix.array as Float32Array;
      let visReg = 0;
      for (let i = 0; i < totalRegStruts; i++) {
        _sphere.center.set(regMidX[i], regMidY[i], regMidZ[i]);
        _sphere.radius = regBoundR[i];
        if (!_frustum.intersectsSphere(_sphere)) continue;

        const srcOff = i * 16;
        const dstOff = visReg * 16;
        for (let m = 0; m < 16; m++) {
          regDstMat[dstOff + m] = regMatricesSrc[srcOff + m];
        }
        visReg += 1;
      }
      regStrutInstanced.count = visReg;
      regStrutInstanced.visible = visReg > 0;
      if (visReg > 0) {
        regStrutInstanced.instanceMatrix.clearUpdateRanges();
        regStrutInstanced.instanceMatrix.addUpdateRange(0, visReg * 16);
        regStrutInstanced.instanceMatrix.needsUpdate = true;
        if (!regStrutInstanced.boundingSphere) regStrutInstanced.boundingSphere = new THREE.Sphere();
        regStrutInstanced.boundingSphere.copy(latticeSphere);
      }

      const wormDstMat = wormStrutInstanced.instanceMatrix.array as Float32Array;
      const wormDstCol = wormStrutInstanced.instanceColor
        ? (wormStrutInstanced.instanceColor.array as Float32Array)
        : null;
      let visWorm = 0;
      for (let i = 0; i < totalWormStruts; i++) {
        _sphere.center.set(wormMidX[i], wormMidY[i], wormMidZ[i]);
        _sphere.radius = wormBoundR[i];
        if (!_frustum.intersectsSphere(_sphere)) continue;

        const srcMatOff = i * 16;
        const dstMatOff = visWorm * 16;
        for (let m = 0; m < 16; m++) {
          wormDstMat[dstMatOff + m] = wormMatricesSrc[srcMatOff + m];
        }
        if (wormDstCol) {
          const srcColOff = i * 3;
          const dstColOff = visWorm * 3;
          wormDstCol[dstColOff] = wormColorsSrc[srcColOff];
          wormDstCol[dstColOff + 1] = wormColorsSrc[srcColOff + 1];
          wormDstCol[dstColOff + 2] = wormColorsSrc[srcColOff + 2];
        }
        visWorm += 1;
      }
      wormStrutInstanced.count = visWorm;
      wormStrutInstanced.visible = visWorm > 0;
      if (visWorm > 0) {
        wormStrutInstanced.instanceMatrix.clearUpdateRanges();
        wormStrutInstanced.instanceMatrix.addUpdateRange(0, visWorm * 16);
        wormStrutInstanced.instanceMatrix.needsUpdate = true;
        if (wormStrutInstanced.instanceColor) {
          wormStrutInstanced.instanceColor.clearUpdateRanges();
          wormStrutInstanced.instanceColor.addUpdateRange(0, visWorm * 3);
          wormStrutInstanced.instanceColor.needsUpdate = true;
        }
        if (!wormStrutInstanced.boundingSphere) wormStrutInstanced.boundingSphere = new THREE.Sphere();
        wormStrutInstanced.boundingSphere.copy(latticeSphere);
      }

      if (hasSelectedHalo) {
        _sphere.center.copy(selectedPos);
        _sphere.radius = 0.18;
        haloGroup.visible = _frustum.intersectsSphere(_sphere);
      } else {
        haloGroup.visible = false;
      }

      dataDirty = false;
    };

    // Smooth camera preset & look-target damping + GPU sync lifecycle
    const camTargetPos = new THREE.Vector3(3.05, 2.25, 3.8);
    const camLookTarget = new THREE.Vector3(0, 0, 0);
    const camTransition = { active: false };
    let disposed = false;
    let contextLost = false;
    let isContainerVisible = true;
    let rafId = 0;
    let timeoutId = 0;
    let activeSync: WebGLSync | null = null;
    let activeGl: WebGL2RenderingContext | null = null;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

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
        const now = performance.now();
        const rawDeltaMs = Math.max(4, Math.min(120, now - lastTime));
        ewmaFrameMs = ewmaFrameMs * 0.88 + rawDeltaMs * 0.12;
        const delta = Math.min(0.05, rawDeltaMs / 1000);
        lastTime = now;
        if (now - lastPerfReportMs > 650) {
          lastPerfReportMs = now;
          applyDensityLod(totalNodes, ewmaFrameMs);
          const nextFps = Math.min(120, Math.max(1, Math.round(1000 / Math.max(8, ewmaFrameMs))));
          setPerfHud((prev) =>
            prev.fps === nextFps && prev.lod === activeLod ? prev : { fps: nextFps, lod: activeLod },
          );
        }

        if (camTransition.active) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetPos.x, 7.5, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetPos.y, 7.5, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetPos.z, 7.5, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, camLookTarget.x, 8.5, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, camLookTarget.y, 8.5, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, camLookTarget.z, 8.5, delta);
          if (
            camera.position.distanceTo(camTargetPos) < 0.02 &&
            controls.target.distanceTo(camLookTarget) < 0.015
          ) {
            camera.position.copy(camTargetPos);
            controls.target.copy(camLookTarget);
            camTransition.active = false;
          } else {
            renderDirty = true;
          }
        }

        // Smoothly damp 4D slab explode transitions instead of hard snapping
        const targetExplode = Math.max(0, Math.min(1, dataRef.current.slabExplode));
        if (Math.abs(smoothedExplode - targetExplode) > 0.002) {
          smoothedExplode = THREE.MathUtils.damp(smoothedExplode, targetExplode, 10.5, delta);
          syncInstances();
          renderDirty = true;
        } else if (smoothedExplode !== targetExplode) {
          smoothedExplode = targetExplode;
          syncInstances();
        }

        // Smoothly damp selection reticle to selected tile position
        if (hasSelectedHalo && haloGroup.visible) {
          const dist = haloGroup.position.distanceTo(selectedPos);
          if (dist > 0.004 && !isSoftwareGl) {
            haloGroup.position.x = THREE.MathUtils.damp(haloGroup.position.x, selectedPos.x, 14, delta);
            haloGroup.position.y = THREE.MathUtils.damp(haloGroup.position.y, selectedPos.y, 14, delta);
            haloGroup.position.z = THREE.MathUtils.damp(haloGroup.position.z, selectedPos.z, 14, delta);
            renderDirty = true;
          } else if (dist > 0.0001) {
            haloGroup.position.copy(selectedPos);
          }
        }

        if (resizeDirty) {
          resizeDirty = false;
          const nextDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
          if (
            pendingWidth !== currentWidth ||
            pendingHeight !== currentHeight ||
            nextDpr !== currentDpr
          ) {
            currentWidth = pendingWidth;
            currentHeight = pendingHeight;
            currentDpr = nextDpr;
            camera.aspect = currentWidth / currentHeight;
            camera.updateProjectionMatrix();
            renderer.setPixelRatio(currentDpr);
            renderer.setSize(currentWidth, currentHeight, false);
            lastViewProj[0] = Number.NaN;
          }
        }

        // Smoothly damp GPU orbital rotation speed without frame snap
        if (!isSoftwareGl && !dataRef.current.reducedMotion) {
          const wantOrbit = (dataRef.current.heroMode || dataRef.current.autoOrbit) && !camTransition.active;
          targetOrbitSpeed = wantOrbit ? 0.65 * Math.max(0.25, dataRef.current.orbitSpeed || 1) : 0;
          currentOrbitSpeed = THREE.MathUtils.damp(currentOrbitSpeed, targetOrbitSpeed, 5.2, delta);
          controls.autoRotate = currentOrbitSpeed > 0.015;
          controls.autoRotateSpeed = currentOrbitSpeed;
        } else {
          controls.autoRotate = false;
        }

        controls.update();
        cullToFrustum();

        // Advance GPU phase-core crystal shader, optical-crystal pedestal & Schmidt seam membranes
        if (!dataRef.current.reducedMotion) {
          const tSec = now * 0.001;
          coreUniforms.uTime.value = tSec;
          groundUniforms.uTime.value = tSec;
          const targetPulse = Math.min(1, totalWormStruts / Math.max(24, totalNodes * 0.6));
          groundUniforms.uPulseEnergy.value = THREE.MathUtils.damp(
            groundUniforms.uPulseEnergy.value,
            0.22 + targetPulse * 0.78,
            4.0,
            delta,
          );
          for (let s = 0; s < seamUniformsList.length; s++) {
            if (seamMeshes[s].visible) {
              seamUniformsList[s].uTime.value = tSec;
            }
          }
          if (haloGroup.visible) {
            haloInner.rotation.y = tSec * 0.55;
            haloOuter.rotation.z = tSec * 0.95;
          }
        }

        if (haloGroup.visible) {
          haloGroup.lookAt(camera.position);
        }
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (disposed || contextLost) return;
          const shouldContinueLoop =
            !dataRef.current.reducedMotion &&
            !isSoftwareGl &&
            isContainerVisible &&
            !document.hidden;
          if (renderDirty || shouldContinueLoop) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const applyPreset = (preset: CameraPreset) => {
      if (preset === 'focus' && hasSelectedHalo) {
        camLookTarget.copy(selectedPos);
        camTargetPos.set(selectedPos.x + 1.15, selectedPos.y + 0.8, selectedPos.z + 1.35);
      } else if (preset === 'top') {
        camLookTarget.set(0, 0, 0);
        camTargetPos.set(0.01, 4.75, 0.01);
      } else if (preset === 'front') {
        camLookTarget.set(0, 0, 0);
        camTargetPos.set(0, 0.35, 4.55);
      } else {
        camLookTarget.set(0, 0, 0);
        camTargetPos.set(3.05, 2.25, 3.8);
      }
      camTransition.active = true;
      requestRender();
    };

    const handleControlStart = () => {
      camTransition.active = false;
      dataRef.current.onUserInteract?.();
    };
    const handleControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', handleControlChange);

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
      resizeDirty = true;
      rectDirty = true;
      lastViewProj[0] = Number.NaN;
      syncInstances();
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const onVisibilityChange = () => {
      if (!document.hidden && isContainerVisible) {
        requestRender();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const invalidateRect = () => {
      rectDirty = true;
    };
    window.addEventListener('scroll', invalidateRect, { capture: true, passive: true });
    window.addEventListener('resize', invalidateRect, { passive: true });

    const getCanvasRect = (): DOMRect => {
      if (rectDirty || !cachedCanvasRect) {
        cachedCanvasRect = renderer.domElement.getBoundingClientRect();
        rectDirty = false;
      }
      return cachedCanvasRect;
    };

    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const wasVisible = isContainerVisible;
        isContainerVisible = entry.isIntersecting;
        if (isContainerVisible) rectDirty = true;
        if (!wasVisible && isContainerVisible && !document.hidden) {
          requestRender();
        }
      },
      { threshold: 0.05 },
    );
    io.observe(container);

    // Drag threshold so orbiting/panning never misfires a tile selection click
    let pointerDownX = 0;
    let pointerDownY = 0;
    const onPointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };

    // Throttled pointermove hover raycast & dynamic cursor feedback (nodes + interactive trajectory waypoints)
    let lastMoveMs = 0;
    const onPointerMove = (e: PointerEvent) => {
      const hasNodes = nodeInstanced.visible && nodeInstanced.count > 0;
      const hasWaypoints = waypointInstanced.visible && waypointInstanced.count > 0;
      if (!hasNodes && !hasWaypoints) {
        renderer.domElement.style.cursor = 'grab';
        if (lastHoverSigRef.current !== '') {
          lastHoverSigRef.current = '';
          setHoveredInfo(null);
        }
        return;
      }
      const now = performance.now();
      if (now - lastMoveMs < 36) return;
      lastMoveMs = now;
      const rect = getCanvasRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);

      const wpHits = hasWaypoints ? _raycaster.intersectObject(waypointInstanced, false) : [];
      if (wpHits.length > 0 && wpHits[0].instanceId !== undefined) {
        const wIdx = wpHits[0].instanceId;
        if (wIdx >= 0 && wIdx < totalWaypoints) {
          renderer.domElement.style.cursor = 'pointer';
          const tileId = waypointTileId[wIdx];
          const wTick = waypointTickVal[wIdx];
          const wAct = waypointActualQ15[wIdx];
          const wPred = waypointPredQ15[wIdx];
          const res = Math.abs(wAct - wPred);
          const lx = Math.round(e.clientX - rect.left);
          const ly = Math.round(e.clientY - rect.top);
          const sig = `wp:${tileId}:${wTick}:${res}:${Math.round(lx / 2)}:${Math.round(ly / 2)}`;
          if (sig !== lastHoverSigRef.current) {
            lastHoverSigRef.current = sig;
            setHoveredInfo({
              tileId,
              coord: [waypointCoordX[wIdx], waypointCoordY[wIdx], waypointCoordZ[wIdx], waypointCoordT[wIdx]],
              x: lx,
              y: ly,
              containerWidth: rect.width,
              status: res > dataRef.current.epsQ15 ? 'divergent' : 'nominal',
              residual: res,
              isAnchor: false,
              thresholdProximity: res / Math.max(1, dataRef.current.epsQ15),
              blochThetaDeg: Math.round(waypointThetaDeg[wIdx]),
              blochPhiDeg: Math.round(waypointPhiDeg[wIdx]),
              waypointTick: wTick,
            });
          }
          return;
        }
      }

      const hits = hasNodes ? _raycaster.intersectObject(nodeInstanced, false) : [];
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const origIdx = visibleNodeMap[hits[0].instanceId];
        if (origIdx >= 0 && origIdx < totalNodes) {
          renderer.domElement.style.cursor = 'pointer';
          const tileId = nodeTileId[origIdx];
          const status = STATUS_LIST[nodeStatusIdx[origIdx]] ?? 'nominal';
          const res = nodeRes[origIdx];
          const isAnchor = nodeIsAnchor[origIdx] !== 0;
          const prox = nodeProx[origIdx];
          const lx = Math.round(e.clientX - rect.left);
          const ly = Math.round(e.clientY - rect.top);
          const sig = `${tileId}:${status}:${res}:${Math.round(lx / 2)}:${Math.round(ly / 2)}`;
          if (sig !== lastHoverSigRef.current) {
            lastHoverSigRef.current = sig;
            setHoveredInfo({
              tileId,
              coord: [nodeCoordX[origIdx], nodeCoordY[origIdx], nodeCoordZ[origIdx], nodeCoordT[origIdx]],
              x: lx,
              y: ly,
              containerWidth: rect.width,
              status,
              residual: res,
              isAnchor,
              thresholdProximity: prox,
            });
          }
          return;
        }
      }
      renderer.domElement.style.cursor = 'grab';
      if (lastHoverSigRef.current !== '') {
        lastHoverSigRef.current = '';
        setHoveredInfo(null);
      }
    };

    const onPointerLeave = () => {
      renderer.domElement.style.cursor = 'grab';
      if (lastHoverSigRef.current !== '') {
        lastHoverSigRef.current = '';
        setHoveredInfo(null);
      }
    };

    const onClick = (e: MouseEvent) => {
      const dragDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (dragDist > 6) return;
      const rect = getCanvasRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);

      if (waypointInstanced.visible && waypointInstanced.count > 0) {
        const wpHits = _raycaster.intersectObject(waypointInstanced, false);
        if (wpHits.length > 0 && wpHits[0].instanceId !== undefined) {
          const wIdx = wpHits[0].instanceId;
          if (wIdx >= 0 && wIdx < totalWaypoints) {
            dataRef.current.onSelectTile(waypointTileId[wIdx]);
            return;
          }
        }
      }
      if (!nodeInstanced.visible || nodeInstanced.count === 0) return;
      const hits = _raycaster.intersectObject(nodeInstanced, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const origIdx = visibleNodeMap[hits[0].instanceId];
        if (origIdx >= 0 && origIdx < totalNodes) {
          dataRef.current.onSelectTile(nodeTileId[origIdx]);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('click', onClick);

    const ro = new ResizeObserver((entries) => {
      if (disposed) return;
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(200, Math.floor(entry.contentRect.width));
      const h = Math.max(200, Math.floor(entry.contentRect.height));
      rectDirty = true;
      if (w === currentWidth && h === currentHeight && !resizeDirty) return;
      pendingWidth = w;
      pendingHeight = h;
      resizeDirty = true;
      requestRender();
    });
    ro.observe(container);

    sceneHandlersRef.current = {
      syncInstances: () => {
        if (!disposed) {
          syncInstances();
          requestRender();
        }
      },
      applyPreset,
      setAutoOrbit: (enabled: boolean, speed?: number) => {
        if (disposed) return;
        const speedMul = Math.max(0.25, speed ?? dataRef.current.orbitSpeed ?? 1);
        targetOrbitSpeed = (dataRef.current.heroMode || enabled) && !isSoftwareGl ? 0.65 * speedMul : 0;
        if (targetOrbitSpeed > 0) {
          requestRender();
        }
      },
      captureSnapshot: () => {
        if (disposed || contextLost) return null;
        controls.update();
        cullToFrustum();
        renderer.render(scene, camera);
        try {
          return renderer.domElement.toDataURL('image/png');
        } catch {
          return null;
        }
      },
    };

    syncInstances();
    cullToFrustum();
    void webgpuPipelineCache.prewarmPriority('critical');

    if (!isSoftwareGl) {
      const prevNodeVis = nodeInstanced.visible;
      const prevNodeCount = nodeInstanced.count;
      const prevCoreVis = coreInstanced.visible;
      const prevCoreCount = coreInstanced.count;
      const prevAnchorVis = anchorInstanced.visible;
      const prevAnchorCount = anchorInstanced.count;
      const prevRegVis = regStrutInstanced.visible;
      const prevRegCount = regStrutInstanced.count;
      const prevWormVis = wormStrutInstanced.visible;
      const prevWormCount = wormStrutInstanced.count;
      const prevSlabVis = slabFrames[0]?.visible ?? false;
      const prevPlateVis = slabPlates[0]?.visible ?? false;
      const prevSeamVis = seamMeshes[0]?.visible ?? false;
      const prevHaloVis = haloGroup.visible;

      nodeInstanced.visible = true;
      nodeInstanced.count = Math.max(1, prevNodeCount);
      coreInstanced.visible = true;
      coreInstanced.count = Math.max(1, prevCoreCount);
      anchorInstanced.visible = true;
      anchorInstanced.count = Math.max(1, prevAnchorCount);
      regStrutInstanced.visible = true;
      regStrutInstanced.count = Math.max(1, prevRegCount);
      wormStrutInstanced.visible = true;
      wormStrutInstanced.count = Math.max(1, prevWormCount);
      if (slabFrames[0]) slabFrames[0].visible = true;
      if (slabPlates[0]) slabPlates[0].visible = true;
      if (seamMeshes[0]) seamMeshes[0].visible = true;
      haloGroup.visible = true;

      const restoreVisibility = () => {
        if (disposed) return;
        nodeInstanced.visible = prevNodeVis;
        nodeInstanced.count = prevNodeCount;
        coreInstanced.visible = prevCoreVis;
        coreInstanced.count = prevCoreCount;
        anchorInstanced.visible = prevAnchorVis;
        anchorInstanced.count = prevAnchorCount;
        regStrutInstanced.visible = prevRegVis;
        regStrutInstanced.count = prevRegCount;
        wormStrutInstanced.visible = prevWormVis;
        wormStrutInstanced.count = prevWormCount;
        if (slabFrames[0]) slabFrames[0].visible = prevSlabVis;
        if (slabPlates[0]) slabPlates[0].visible = prevPlateVis;
        if (seamMeshes[0]) seamMeshes[0].visible = prevSeamVis;
        haloGroup.visible = prevHaloVis;
      };

      const maybeCompileAsync = (
        renderer as THREE.WebGLRenderer & {
          compileAsync?: (s: THREE.Object3D, c: THREE.Camera) => Promise<THREE.Object3D>;
        }
      ).compileAsync;

      if (typeof maybeCompileAsync === 'function') {
        void maybeCompileAsync
          .call(renderer, scene, camera)
          .catch(() => {
            if (!disposed && !contextLost) {
              renderer.compile(scene, camera);
            }
          })
          .finally(() => {
            restoreVisibility();
            if (!disposed && !contextLost) {
              cullToFrustum();
              requestRender();
            }
          });
      } else {
        renderer.compile(scene, camera);
        restoreVisibility();
        requestRender();
      }
    } else {
      requestRender();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      clearPendingSync();
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('scroll', invalidateRect, { capture: true });
      window.removeEventListener('resize', invalidateRect);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', handleControlChange);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('click', onClick);
      controls.dispose();
      nodeInstanced.dispose();
      coreInstanced.dispose();
      anchorInstanced.dispose();
      regStrutInstanced.dispose();
      wormStrutInstanced.dispose();
      vectorShaftInstanced.dispose();
      vectorTipInstanced.dispose();
      waypointInstanced.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      anchorRingGeo.dispose();
      anchorRingMat.dispose();
      strutGeo.dispose();
      regStrutMat.dispose();
      wormStrutMat.dispose();
      vectorShaftGeo.dispose();
      vectorTipGeo.dispose();
      vectorMat.dispose();
      waypointGeo.dispose();
      waypointMat.dispose();
      trajLineMat.dispose();
      jepaLineMat.dispose();
      bhArcMat.dispose();
      for (let p = 0; p < actualTrajLines.length; p++) {
        actualTrajLines[p].geometry.dispose();
      }
      for (let p = 0; p < jepaTrajLines.length; p++) {
        jepaTrajLines[p].geometry.dispose();
      }
      for (let b = 0; b < bhArcLines.length; b++) {
        bhArcLines[b].geometry.dispose();
      }
      haloGeo.dispose();
      haloMat.dispose();
      haloOuterGeo.dispose();
      haloOuterMat.dispose();
      slabFrameGeo.dispose();
      slabFrameMat.dispose();
      slabPlateGeo.dispose();
      slabPlateMat.dispose();
      seamPlaneGeo.dispose();
      for (let s = 0; s < seamMeshes.length; s++) {
        (seamMeshes[s].material as THREE.Material).dispose();
      }
      groundDiscGeo.dispose();
      groundDiscMat.dispose();
      envTex.dispose();
      renderer.dispose();
      container.replaceChildren();
      sceneHandlersRef.current = {
        syncInstances: () => {},
        applyPreset: () => {},
        setAutoOrbit: () => {},
        captureSnapshot: () => null,
      };
    };
  }, [viewMode3D]);

  // Sync updated tiles / highlights / 4D slab explode / Ricci heatmap / Schmidt seams / Trajectories without tearing down WebGL context
  useEffect(() => {
    if (viewMode3D) {
      sceneHandlersRef.current.syncInstances();
    }
  }, [
    filteredTiles,
    selectedTileId,
    epsQ15,
    maxResyncTicks,
    slabExplode,
    effectiveRicciOverlay,
    stitchedPlan,
    showSchmidtSeams,
    trajectoryHistory,
    showTrajectories,
    showJepaTrajectory,
    blackHoleLinks,
    showBlackHoleLinks,
    viewMode3D,
  ]);

  // Sync Auto-Orbit toggle & speed without tearing down WebGL context
  useEffect(() => {
    if (viewMode3D) {
      sceneHandlersRef.current.setAutoOrbit(autoOrbit, orbitSpeed);
    }
  }, [autoOrbit, orbitSpeed, viewMode3D]);

  // Apply external camera preset commands without tearing down WebGL context
  useEffect(() => {
    if (!externalCameraCommand || !viewMode3D) return;
    const preset = externalCameraCommand.preset;
    setCameraPreset(preset === 'reset' ? 'perspective' : preset);
    sceneHandlersRef.current.applyPreset(preset);
  }, [externalCameraCommand, viewMode3D]);

  // Trigger PNG snapshot capture for either 3D WebGL or 2D Matrix mode
  useEffect(() => {
    if (snapshotSeq === lastSnapshotSeqRef.current) return;
    lastSnapshotSeqRef.current = snapshotSeq;
    let url: string | null = null;
    if (viewMode3D) {
      url = sceneHandlersRef.current.captureSnapshot();
    } else if (canvas2DRef.current) {
      try {
        url = canvas2DRef.current.toDataURL('image/png');
      } catch {
        url = null;
      }
    }
    if (url && dataRef.current.onSnapshotReady) {
      dataRef.current.onSnapshotReady(url);
    }
  }, [snapshotSeq, viewMode3D]);

  // 2D Matrix Heatmap fallback when viewMode3D === false (with midnight-blue blueprint background & unified ramp)
  useEffect(() => {
    if (viewMode3D) return;
    const canvas = canvas2DRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf2DId = 0;
    let pendingW2D = Math.max(200, Math.floor(canvas.clientWidth || 640));
    let pendingH2D = Math.max(200, Math.floor(canvas.clientHeight || 400));

    const draw2D = () => {
      raf2DId = 0;
      const {
        filtered,
        selectedTileId: selId,
        epsQ15: eps,
        showRicciOverlay: ricciOn,
      } = dataRef.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = pendingW2D;
      const h = pendingH2D;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Dark sidebar slate-navy background + subtle coordinate grid
      ctx.fillStyle = '#0F1117';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;
      for (let gx = 24; gx < w; gx += 32) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 24; gy < h; gy += 32) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const cols = Math.max(4, Math.ceil(Math.sqrt(Math.max(1, filtered.length))));
      const rows = Math.max(1, Math.ceil(filtered.length / cols));
      const pad = 14;
      const cellW = Math.max(6, (w - pad * 2) / cols);
      const cellH = Math.max(6, (h - pad * 2) / rows);
      const showIds = cellW >= 34 && cellH >= 24;

      if (showIds) {
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
      }

      for (let idx = 0; idx < filtered.length; idx++) {
        const t = filtered[idx];
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = pad + col * cellW;
        const cy = pad + row * cellH;
        const rw = Math.max(2, cellW - 2.5);
        const rh = Math.max(2, cellH - 2.5);
        const res = Math.abs(t.actualQ15 - t.predQ15);
        const isAnchor = t.status === 'anchored' || t.anchorSourceQubit !== null;

        if (ricciOn) {
          ctx.fillStyle = ricciHeatCss(res, eps);
        } else if (t.status === 'nominal') {
          ctx.fillStyle = isAnchor
            ? 'rgba(52, 211, 153, 0.45)'
            : `rgba(180, 188, 204, ${Math.min(0.24, 0.07 + res / 1100)})`;
        } else {
          ctx.fillStyle = STATUS_COLORS[t.status];
        }

        if (typeof ctx.roundRect === 'function' && rw >= 8 && rh >= 8) {
          ctx.beginPath();
          ctx.roundRect(cx + 1, cy + 1, rw, rh, 3);
          ctx.fill();
        } else {
          ctx.fillRect(cx + 1, cy + 1, rw, rh);
        }

        if (isAnchor && rw >= 8 && rh >= 8) {
          ctx.fillStyle = '#34D399';
          ctx.fillRect(cx + rw - 4, cy + 2, 3, 3);
        }

        if (showIds) {
          ctx.fillStyle = t.status === 'nominal' && !ricciOn ? 'rgba(226,232,240,0.75)' : '#090D18';
          ctx.fillText(`#${t.tileId}`, cx + 1 + rw * 0.5, cy + 1 + rh * 0.5);
        }

        if (selId === t.tileId) {
          ctx.strokeStyle = '#FF4D00';
          ctx.lineWidth = 2;
          ctx.strokeRect(cx + 0.5, cy + 0.5, rw + 1, rh + 1);
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1;
          ctx.strokeRect(cx + 2, cy + 2, Math.max(1, rw - 2), Math.max(1, rh - 2));
        }
      }
    };

    const schedule2DDraw = () => {
      if (raf2DId !== 0) return;
      raf2DId = requestAnimationFrame(draw2D);
    };

    schedule2DDraw();
    const ro2D = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(200, Math.floor(entry.contentRect.width));
      const h = Math.max(200, Math.floor(entry.contentRect.height));
      if (w === pendingW2D && h === pendingH2D) return;
      pendingW2D = w;
      pendingH2D = h;
      schedule2DDraw();
    });
    ro2D.observe(canvas);
    return () => {
      cancelAnimationFrame(raf2DId);
      ro2D.disconnect();
    };
  }, [viewMode3D, filteredTiles, selectedTileId, epsQ15, effectiveRicciOverlay]);

  const resolve2DTileAt = (clientX: number, clientY: number, el: HTMLCanvasElement) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || filteredTiles.length === 0) return null;
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const cols = Math.max(4, Math.ceil(Math.sqrt(Math.max(1, filteredTiles.length))));
    const rows = Math.max(1, Math.ceil(filteredTiles.length / cols));
    const pad = 14;
    const cellW = Math.max(6, (rect.width - pad * 2) / cols);
    const cellH = Math.max(6, (rect.height - pad * 2) / rows);
    const col = Math.floor((lx - pad) / cellW);
    const row = Math.floor((ly - pad) / cellH);
    const idx = row * cols + col;
    if (col < 0 || col >= cols || row < 0 || row >= rows) return null;
    const tile = filteredTiles[idx];
    if (!tile) return null;
    return { tile, lx, ly, width: rect.width };
  };

  const handle2DClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = resolve2DTileAt(e.clientX, e.clientY, e.currentTarget);
    if (hit) {
      onSelectTile(hit.tile.tileId);
    }
  };

  const handle2DPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const hit = resolve2DTileAt(e.clientX, e.clientY, e.currentTarget);
    if (!hit) {
      e.currentTarget.style.cursor = 'crosshair';
      if (lastHoverSigRef.current !== '') {
        lastHoverSigRef.current = '';
        setHoveredInfo(null);
      }
      return;
    }
    e.currentTarget.style.cursor = 'pointer';
    const t = hit.tile;
    const res = Math.abs(t.actualQ15 - t.predQ15);
    const isAnchor = t.status === 'anchored' || t.anchorSourceQubit !== null;
    const prox = Math.max(res / Math.max(1, epsQ15), t.ticksSinceAnchor / Math.max(1, maxResyncTicks));
    const sig = `2d:${t.tileId}:${t.status}:${res}:${Math.round(hit.lx / 4)}:${Math.round(hit.ly / 4)}`;
    if (sig !== lastHoverSigRef.current) {
      lastHoverSigRef.current = sig;
      setHoveredInfo({
        tileId: t.tileId,
        coord: t.coord,
        x: Math.round(hit.lx),
        y: Math.round(hit.ly),
        containerWidth: hit.width,
        status: t.status,
        residual: res,
        isAnchor,
        thresholdProximity: prox,
      });
    }
  };

  const handle2DPointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.style.cursor = 'crosshair';
    if (lastHoverSigRef.current !== '') {
      lastHoverSigRef.current = '';
      setHoveredInfo(null);
    }
  };

  const selectPreset = (preset: CameraPreset) => {
    setCameraPreset(preset === 'reset' ? 'perspective' : preset);
    sceneHandlersRef.current.applyPreset(preset);
  };

  return (
    <div className={`relative w-full overflow-hidden bg-[#0F1117] ${heightClass}`}>
      {/* Isolated WebGL mount container outside sibling HUD */}
      {viewMode3D ? (
        <div ref={mountRef} className="h-full w-full" />
      ) : (
        <canvas
          ref={canvas2DRef}
          onClick={handle2DClick}
          onPointerMove={handle2DPointerMove}
          onPointerLeave={handle2DPointerLeave}
          className="block h-full w-full cursor-crosshair"
        />
      )}

      {/* Minimal top-left static legend (no backdrop-filter over WebGL) */}
      {!heroMode && !hideInternalHud && (
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-3 rounded border border-white/[0.08] bg-[#111319]/92 px-2.5 py-1.5 font-mono text-[11px] text-[#8E95A6]">
          <span className="inline-flex items-center gap-1.5 text-slate-200">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-300" aria-hidden="true" />
            Nominal
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#ff6e30]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
            Divergent
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
            Resync
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-[2px] bg-emerald-400" aria-hidden="true" />
            50Q Anchor
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-400">
            <span className="h-1.5 w-1.5 rounded-[2px] bg-rose-400" aria-hidden="true" />
            Rollback
          </span>
          {viewMode3D && (
            <>
              <span className="h-3 w-px bg-white/[0.1]" aria-hidden="true" />
              <span className="tabular-nums text-emerald-300">
                {perfHud.fps} FPS · {perfHud.lod === 'crystal' ? 'PBR Crystal' : perfHud.lod === 'fast-60' ? '60FPS Fast' : '60FPS Ultra'}
              </span>
            </>
          )}
        </div>
      )}

      {/* Collapsible Bottom Instrument Dock (Zero Center Occlusion) */}
      {viewMode3D && !heroMode && !hideInternalHud && (
        <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1 rounded border border-white/[0.1] bg-[#13151B]/95 px-2.5 py-0.5 font-mono text-[10px] text-[#8E95A6] hover:text-white"
          >
            {dockCollapsed ? 'Show Controls' : 'Hide Controls'}
          </button>

          {!dockCollapsed && (
            <div className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#13151B]/95 px-2.5 py-1.5 font-mono text-[11px]">
              {(['perspective', 'top', 'front', 'focus', 'reset'] as CameraPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => selectPreset(p)}
                  className={`rounded px-2 py-0.5 capitalize transition-colors ${
                    cameraPreset === p
                      ? 'bg-[#ff4d00] text-white'
                      : 'text-[#8E95A6] hover:text-white'
                  }`}
                >
                  {p === 'top' ? 't-Slab Top' : p === 'front' ? 'Front Lattice' : p}
                </button>
              ))}
              <span className="h-3 w-px shrink-0 bg-white/[0.12]" aria-hidden="true" />
              <button
                type="button"
                onClick={() => setShowRicciOverlay((v) => !v)}
                className={`rounded px-2 py-0.5 transition-colors ${
                  showRicciOverlay
                    ? 'border border-[#ff4d00]/50 bg-[#ff4d00]/20 text-[#ff8a4c]'
                    : 'text-[#8E95A6] hover:text-white'
                }`}
              >
                {showRicciOverlay ? 'Ricci: ON' : 'Ricci Heatmap'}
              </button>
            </div>
          )}
        </div>
      )}

      {hoveredInfo && (
        <div
          className="pointer-events-none absolute z-20 rounded-md border border-white/[0.14] bg-[#14161E]/95 px-2.5 py-1.5 font-mono text-[11px] text-white tabular-nums shadow-xl"
          style={{
            left: Math.max(8, Math.min(hoveredInfo.x + 14, Math.max(8, hoveredInfo.containerWidth - 236))),
            top: Math.max(8, hoveredInfo.y - 54),
          }}
        >
          <div className="flex items-center gap-1.5">
            <span className="font-semibold">Tile #{hoveredInfo.tileId}</span>
            <span className="text-[#8E95A6]">
              ({hoveredInfo.coord[0]},{hoveredInfo.coord[1]},{hoveredInfo.coord[2]},t{hoveredInfo.coord[3]})
            </span>
            {hoveredInfo.isAnchor && <span className="text-emerald-400">50Q</span>}
          </div>
          <div className="text-[#A4B0C8]">
            <span className="capitalize text-white">{hoveredInfo.status.replace('_', ' ')}</span>
            {' · '}|res| {hoveredInfo.residual} Q15 ({Math.round(hoveredInfo.thresholdProximity * 100)}%)
          </div>
          {hoveredInfo.waypointTick !== undefined && (
            <div className="mt-0.5 text-[10px] text-emerald-300">
              Vec t{hoveredInfo.waypointTick} · θ={hoveredInfo.blochThetaDeg}° φ={hoveredInfo.blochPhiDeg}°
            </div>
          )}
        </div>
      )}
    </div>
  );
};
