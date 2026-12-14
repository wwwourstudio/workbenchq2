import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { webgpuPipelineCache } from '../engine/webgpuPipelineCache';
import { isSoftwareWebGL } from '../lib/webglCapability';
import { TileFrame4D, TileStatus } from '../types/workbench';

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
  heroMode?: boolean;
  hideInternalHud?: boolean;
  externalCameraCommand?: { preset: CameraPreset; seq: number } | null;
  externalRicciOverlay?: boolean;
  heightClass?: string;
}

const STATUS_LIST: readonly TileStatus[] = [
  'nominal',
  'divergent',
  'resync',
  'anchored',
  'rolled_back',
];

const STATUS_COLORS: Record<TileStatus, string> = {
  nominal: '#D4D4DC',
  divergent: '#ff4d00',
  resync: '#ff6e30',
  anchored: '#83A793',
  rolled_back: '#AA816B',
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

function ricciHeatCss(res: number, eps: number): string {
  const heat = Math.min(1, res / Math.max(1, eps * 2.5));
  const r = Math.round((0.18 + heat * 0.82) * 255);
  const g = Math.round((0.35 + (1 - heat) * 0.45) * 255);
  const b = Math.round((0.9 - heat * 0.72) * 255);
  return `rgb(${r}, ${g}, ${b})`;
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
  heroMode = false,
  hideInternalHud = false,
  externalCameraCommand = null,
  externalRicciOverlay,
  heightClass = 'h-[420px]',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const canvas2DRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('perspective');
  const [showRicciOverlay, setShowRicciOverlay] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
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
    heroMode,
    showRicciOverlay: effectiveRicciOverlay,
    onSelectTile,
    onSnapshotReady,
  });
  dataRef.current = {
    filtered: filteredTiles,
    selectedTileId,
    epsQ15,
    maxResyncTicks,
    slabExplode,
    autoOrbit,
    heroMode,
    showRicciOverlay: effectiveRicciOverlay,
    onSelectTile,
    onSnapshotReady,
  };

  const sceneHandlersRef = useRef<{
    syncInstances: () => void;
    applyPreset: (preset: CameraPreset) => void;
    setAutoOrbit: (enabled: boolean) => void;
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
    renderer.domElement.className = 'block h-full w-full cursor-crosshair touch-none';
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = dataRef.current.heroMode ? 0x050505 : 0x07070a;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.072);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, currentWidth / currentHeight, 0.1, 80);
    camera.position.set(3.0, 2.25, 3.75);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.minDistance = 0.9;
    controls.maxDistance = 12.5;
    controls.enablePan = !dataRef.current.heroMode;
    controls.autoRotate = (dataRef.current.heroMode || dataRef.current.autoOrbit) && !isSoftwareGl;
    controls.autoRotateSpeed = 0.65;

    // Warm key + cool sky/ground fill + rim accent
    const hemi = new THREE.HemisphereLight(0x9ec5ff, 0x1a1412, 0.58);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff0dd, 1.4);
    keyLight.position.set(4.5, 6.0, 4.0);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xff6b35, 0.68);
    rimLight.position.set(-4.0, -2.0, -3.5);
    scene.add(rimLight);

    // Subtle ground reference grid in instrument mode
    const gridHelper = new THREE.GridHelper(5.2, 16, 0x2a2a36, 0x16161e);
    gridHelper.position.y = -1.55;
    gridHelper.visible = !dataRef.current.heroMode;
    scene.add(gridHelper);

    // Pre-allocated 4D Temporal Slab reference frames (shown when slabExplode > 0.08)
    const slabFrameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(2.68, 0.01, 2.68));
    const slabFrameMat = new THREE.LineBasicMaterial({
      color: 0x6b7280,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const slabFrames: THREE.LineSegments[] = [];
    for (let s = 0; s < MAX_SLAB_FRAMES; s++) {
      const frame = new THREE.LineSegments(slabFrameGeo, slabFrameMat);
      frame.visible = false;
      scene.add(frame);
      slabFrames.push(frame);
    }

    // Shared GPU geometries & materials for hardware-instanced nodes, anchor rings, and Regge struts
    const nodeGeo = new THREE.IcosahedronGeometry(0.056, 1);
    const nodeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.45,
      clearcoat: 0.5,
    });

    // Dedicated composite metallic diamond-ring badge for 50Q physical anchors
    const anchorRingGeo = new THREE.TorusGeometry(0.095, 0.0085, 6, 4);
    const anchorRingMat = new THREE.MeshStandardMaterial({
      color: 0x83a793,
      roughness: 0.25,
      metalness: 0.72,
      transparent: true,
      opacity: 0.85,
    });

    const strutGeo = new THREE.CylinderGeometry(0.0044, 0.0044, 1, 4, 1, true);
    const regStrutMat = new THREE.MeshBasicMaterial({
      color: 0x6b7280,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const wormStrutMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });

    // Selection reticle assembly (inner crisp halo + outer subtle precision ring)
    const haloGroup = new THREE.Group();
    const haloGeo = new THREE.TorusGeometry(0.115, 0.012, 10, 32);
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const haloInner = new THREE.Mesh(haloGeo, haloMat);
    const haloOuterGeo = new THREE.TorusGeometry(0.165, 0.0045, 8, 36);
    const haloOuterMat = new THREE.MeshBasicMaterial({
      color: 0xa8836f,
      transparent: true,
      opacity: 0.75,
    });
    const haloOuter = new THREE.Mesh(haloOuterGeo, haloOuterMat);
    haloGroup.add(haloInner, haloOuter);
    haloGroup.visible = false;
    scene.add(haloGroup);

    // Dynamic capacity buffers + InstancedMeshes
    let nodeCapacity = nextPow2(Math.max(512, dataRef.current.filtered.length), 512, MAX_NODE_CAPACITY);
    let strutCapacity = nextPow2(Math.max(512, dataRef.current.filtered.length * 2), 512, MAX_STRUT_CAPACITY);

    const createNodeInstanced = (cap: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(nodeGeo, nodeMat, cap);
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
      mesh.setColorAt(0, _color.setHex(0xb68d76));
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
    let regStrutInstanced = createRegStrutInstanced(strutCapacity);
    let wormStrutInstanced = createWormStrutInstanced(strutCapacity);
    scene.add(nodeInstanced);
    scene.add(anchorInstanced);
    scene.add(regStrutInstanced);
    scene.add(wormStrutInstanced);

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

    let dataDirty = true;
    let fullUploadActive = false;
    const lastViewProj = new Float32Array(16);
    lastViewProj[0] = Number.NaN;

    const pushStrut = (
      aIdx: number,
      bIdx: number,
      ricciOn: boolean,
      eps: number,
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
      _vec3C.set(1, len, 1);
      _mat4.compose(_vec3A, _quat, _vec3C);

      const isHot = nodeIsHot[aIdx] !== 0 || nodeIsHot[bIdx] !== 0;
      if (isHot) {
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
          // Ricci heat: muted sage-grey (cool) to brick clay (hot), linear sRGB
          wormColorsSrc[colOff] = 0.2 + heat * 0.36;
          wormColorsSrc[colOff + 1] = 0.25 - heat * 0.1;
          wormColorsSrc[colOff + 2] = 0.22 - heat * 0.12;
        } else {
          // #ff4d00 (accent-muted family) in linear sRGB; the bright accent is reserved for hover/focus
          wormColorsSrc[colOff] = 0.468;
          wormColorsSrc[colOff + 1] = 0.266;
          wormColorsSrc[colOff + 2] = 0.181;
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

    const syncInstances = () => {
      const {
        filtered,
        selectedTileId: selId,
        epsQ15: eps,
        maxResyncTicks: maxR,
        slabExplode: explodeRaw,
        heroMode: hero,
        showRicciOverlay: ricciOn,
      } = dataRef.current;

      const explode = Math.max(0, Math.min(1, explodeRaw));
      const count = Math.min(MAX_NODE_CAPACITY, filtered.length);
      ensureNodeCapacity(count);

      const edgeAnchorCount = Math.min(count, 1024);
      const maxExpectedStruts = edgeAnchorCount * 2;
      ensureStrutCapacity(Math.min(MAX_STRUT_CAPACITY, maxExpectedStruts));

      totalNodes = count;
      totalRegStruts = 0;
      totalWormStruts = 0;
      hasSelectedHalo = false;

      let maxCoord = 1;
      let minT = Infinity;
      let maxT = -Infinity;
      for (let i = 0; i < count; i++) {
        const c = filtered[i].coord;
        if (c[0] > maxCoord) maxCoord = c[0];
        if (c[1] > maxCoord) maxCoord = c[1];
        if (c[2] > maxCoord) maxCoord = c[2];
        if (c[3] < minT) minT = c[3];
        if (c[3] > maxT) maxT = c[3];
      }
      const spanT = Number.isFinite(minT) && maxT > minT ? maxT - minT : 0;

      // Update translucent 4D t-slab reference frames when exploded
      for (let s = 0; s < MAX_SLAB_FRAMES; s++) {
        slabFrames[s].visible = false;
      }
      if (!hero && explode > 0.08 && spanT > 0) {
        const distinctSlabs = Math.min(MAX_SLAB_FRAMES, spanT + 1);
        for (let s = 0; s < distinctSlabs; s++) {
          const frac = distinctSlabs > 1 ? s / (distinctSlabs - 1) - 0.5 : 0;
          slabFrames[s].position.set(0, frac * explode * 2.55, 0);
          slabFrames[s].visible = true;
        }
        gridHelper.position.y = -1.55 - explode * 0.55;
      } else {
        gridHelper.position.y = -1.55;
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
          x = (t.coord[0] / maxCoord - 0.5) * 2.45;
          const intraSlabSpan = spanT > 0 ? 2.1 - explode * 1.45 : 2.1;
          const slabOffset =
            spanT > 0 ? ((t.coord[3] - minT) / spanT - 0.5) * explode * 2.55 : 0;
          y = (t.coord[1] / maxCoord - 0.5) * intraSlabSpan + slabOffset;
          z = (t.coord[2] / maxCoord - 0.5) * 2.45;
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
            ? 1.78
            : isAnchor
            ? 1.42
            : t.status !== 'nominal'
            ? 1.32
            : 0.9;

        nodePosX[i] = x;
        nodePosY[i] = y;
        nodePosZ[i] = z;
        nodeBoundR[i] = 0.062 * scale;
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

        // Place distinct diamond collar around 50Q physical anchors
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
          _color.setRGB(0.24 + heat * 0.4, 0.3 - heat * 0.02, 0.36 - heat * 0.16);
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
        latticeSphere.radius = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.18;
      } else {
        latticeSphere.center.set(0, 0, 0);
        latticeSphere.radius = 0.25;
      }

      // Build instanced Regge regular & wormhole struts across full lattice (strided if >1024 tiles)
      if (count > 1) {
        const stride = count > 1024 ? Math.ceil(count / 1024) : 1;
        for (let i = 0; i < count; i += stride) {
          const b1 = (i + stride) % count;
          const b2 = (i + 7 * stride) % count;
          pushStrut(i, b1, ricciOn, eps);
          if (b2 !== b1 && b2 !== i) {
            pushStrut(i, b2, ricciOn, eps);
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

          if (nodeInstanced.instanceColor) {
            const nodeDstCol = nodeInstanced.instanceColor.array as Float32Array;
            nodeDstCol.set(nodeColorsSrc.subarray(0, totalNodes * 3));
            nodeInstanced.instanceColor.clearUpdateRanges();
            nodeInstanced.instanceColor.addUpdateRange(0, totalNodes * 3);
            nodeInstanced.instanceColor.needsUpdate = true;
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

      // Fast Path C: partial frustum intersection -> per-instance sphere culling & packed GPU upload
      fullUploadActive = false;

      const nodeDstMat = nodeInstanced.instanceMatrix.array as Float32Array;
      const nodeDstCol = nodeInstanced.instanceColor
        ? (nodeInstanced.instanceColor.array as Float32Array)
        : null;
      let visNodes = 0;
      for (let i = 0; i < totalNodes; i++) {
        _sphere.center.set(nodePosX[i], nodePosY[i], nodePosZ[i]);
        _sphere.radius = nodeBoundR[i];
        if (!_frustum.intersectsSphere(_sphere)) continue;

        const srcMatOff = i * 16;
        const dstMatOff = visNodes * 16;
        nodeDstMat.set(nodeMatricesSrc.subarray(srcMatOff, srcMatOff + 16), dstMatOff);
        if (nodeDstCol) {
          const srcColOff = i * 3;
          const dstColOff = visNodes * 3;
          nodeDstCol[dstColOff] = nodeColorsSrc[srcColOff];
          nodeDstCol[dstColOff + 1] = nodeColorsSrc[srcColOff + 1];
          nodeDstCol[dstColOff + 2] = nodeColorsSrc[srcColOff + 2];
        }
        visibleNodeMap[visNodes] = i;
        visNodes += 1;
      }

      nodeInstanced.count = visNodes;
      nodeInstanced.visible = visNodes > 0;
      if (visNodes > 0) {
        nodeInstanced.instanceMatrix.clearUpdateRanges();
        nodeInstanced.instanceMatrix.addUpdateRange(0, visNodes * 16);
        nodeInstanced.instanceMatrix.needsUpdate = true;
        if (nodeInstanced.instanceColor) {
          nodeInstanced.instanceColor.clearUpdateRanges();
          nodeInstanced.instanceColor.addUpdateRange(0, visNodes * 3);
          nodeInstanced.instanceColor.needsUpdate = true;
        }
        nodeInstanced.computeBoundingSphere();
      }

      const regDstMat = regStrutInstanced.instanceMatrix.array as Float32Array;
      let visReg = 0;
      for (let i = 0; i < totalRegStruts; i++) {
        _sphere.center.set(regMidX[i], regMidY[i], regMidZ[i]);
        _sphere.radius = regBoundR[i];
        if (!_frustum.intersectsSphere(_sphere)) continue;

        const srcOff = i * 16;
        regDstMat.set(regMatricesSrc.subarray(srcOff, srcOff + 16), visReg * 16);
        visReg += 1;
      }
      regStrutInstanced.count = visReg;
      regStrutInstanced.visible = visReg > 0;
      if (visReg > 0) {
        regStrutInstanced.instanceMatrix.clearUpdateRanges();
        regStrutInstanced.instanceMatrix.addUpdateRange(0, visReg * 16);
        regStrutInstanced.instanceMatrix.needsUpdate = true;
        regStrutInstanced.computeBoundingSphere();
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
        wormDstMat.set(wormMatricesSrc.subarray(srcMatOff, srcMatOff + 16), visWorm * 16);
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
        wormStrutInstanced.computeBoundingSphere();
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
    const camTargetPos = new THREE.Vector3(3.0, 2.25, 3.75);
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
        const delta = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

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

        controls.update();
        cullToFrustum();
        if (haloGroup.visible) {
          haloGroup.lookAt(camera.position);
        }
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (disposed || contextLost) return;
          const shouldContinueLoop =
            (dataRef.current.heroMode || dataRef.current.autoOrbit) &&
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
        camTargetPos.set(0.01, 4.7, 0.01);
      } else if (preset === 'front') {
        camLookTarget.set(0, 0, 0);
        camTargetPos.set(0, 0.35, 4.55);
      } else {
        camLookTarget.set(0, 0, 0);
        camTargetPos.set(3.0, 2.25, 3.75);
      }
      camTransition.active = true;
      requestRender();
    };

    const handleControlStart = () => {
      camTransition.active = false;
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

    // Throttled pointermove hover raycast & click pick against frustum-culled instances
    let lastMoveMs = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (!nodeInstanced.visible || nodeInstanced.count === 0) {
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
      const hits = _raycaster.intersectObject(nodeInstanced, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const origIdx = visibleNodeMap[hits[0].instanceId];
        if (origIdx >= 0 && origIdx < totalNodes) {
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
      if (lastHoverSigRef.current !== '') {
        lastHoverSigRef.current = '';
        setHoveredInfo(null);
      }
    };

    const onPointerLeave = () => {
      if (lastHoverSigRef.current !== '') {
        lastHoverSigRef.current = '';
        setHoveredInfo(null);
      }
    };

    const onClick = (e: MouseEvent) => {
      const dragDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (dragDist > 6) return; // Ignore orbit/pan release
      if (!nodeInstanced.visible || nodeInstanced.count === 0) return;
      const rect = getCanvasRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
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
      setAutoOrbit: (enabled: boolean) => {
        if (disposed) return;
        controls.autoRotate = (dataRef.current.heroMode || enabled) && !isSoftwareGl;
        if (controls.autoRotate) {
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

    // Eagerly warm critical WebGPU compute shader modules from IndexedDB in parallel
    // so heavy 3D Regge lattice ticks never stall waiting on WGSL module creation.
    void webgpuPipelineCache.prewarmPriority('critical');

    // Pre-compile ALL 3D Regge lattice WebGL shader programs upfront — including materials
    // for currently hidden overlays (Ricci curvature struts, temporal slab frames, anchor rings,
    // and selection halo) — eliminating first-toggle mid-simulation shader stutter.
    if (!isSoftwareGl) {
      const prevNodeVis = nodeInstanced.visible;
      const prevNodeCount = nodeInstanced.count;
      const prevAnchorVis = anchorInstanced.visible;
      const prevAnchorCount = anchorInstanced.count;
      const prevRegVis = regStrutInstanced.visible;
      const prevRegCount = regStrutInstanced.count;
      const prevWormVis = wormStrutInstanced.visible;
      const prevWormCount = wormStrutInstanced.count;
      const prevSlabVis = slabFrames[0]?.visible ?? false;
      const prevHaloVis = haloGroup.visible;

      nodeInstanced.visible = true;
      nodeInstanced.count = Math.max(1, prevNodeCount);
      anchorInstanced.visible = true;
      anchorInstanced.count = Math.max(1, prevAnchorCount);
      regStrutInstanced.visible = true;
      regStrutInstanced.count = Math.max(1, prevRegCount);
      wormStrutInstanced.visible = true;
      wormStrutInstanced.count = Math.max(1, prevWormCount);
      if (slabFrames[0]) slabFrames[0].visible = true;
      haloGroup.visible = true;

      const restoreVisibility = () => {
        if (disposed) return;
        nodeInstanced.visible = prevNodeVis;
        nodeInstanced.count = prevNodeCount;
        anchorInstanced.visible = prevAnchorVis;
        anchorInstanced.count = prevAnchorCount;
        regStrutInstanced.visible = prevRegVis;
        regStrutInstanced.count = prevRegCount;
        wormStrutInstanced.visible = prevWormVis;
        wormStrutInstanced.count = prevWormCount;
        if (slabFrames[0]) slabFrames[0].visible = prevSlabVis;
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
      anchorInstanced.dispose();
      regStrutInstanced.dispose();
      wormStrutInstanced.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      anchorRingGeo.dispose();
      anchorRingMat.dispose();
      strutGeo.dispose();
      regStrutMat.dispose();
      wormStrutMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      haloOuterGeo.dispose();
      haloOuterMat.dispose();
      slabFrameGeo.dispose();
      slabFrameMat.dispose();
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

  // Sync updated tiles / highlights / 4D slab explode / Ricci heatmap without tearing down WebGL context
  useEffect(() => {
    if (viewMode3D) {
      sceneHandlersRef.current.syncInstances();
    }
  }, [filteredTiles, selectedTileId, epsQ15, maxResyncTicks, slabExplode, effectiveRicciOverlay, viewMode3D]);

  // Sync Auto-Orbit toggle without tearing down WebGL context
  useEffect(() => {
    if (viewMode3D) {
      sceneHandlersRef.current.setAutoOrbit(autoOrbit);
    }
  }, [autoOrbit, viewMode3D]);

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

  // 2D Matrix Heatmap fallback when viewMode3D === false (with Ricci heatmap & anchor badges)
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

      ctx.fillStyle = '#07070A';
      ctx.fillRect(0, 0, w, h);

      const cols = Math.max(4, Math.ceil(Math.sqrt(Math.max(1, filtered.length))));
      const rows = Math.max(1, Math.ceil(filtered.length / cols));
      const pad = 16;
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
        const rw = Math.max(2, cellW - 2);
        const rh = Math.max(2, cellH - 2);
        const res = Math.abs(t.actualQ15 - t.predQ15);
        const isAnchor = t.status === 'anchored' || t.anchorSourceQubit !== null;

        if (ricciOn) {
          ctx.fillStyle = ricciHeatCss(res, eps);
        } else if (t.status === 'nominal') {
          ctx.fillStyle = isAnchor
            ? 'rgba(131,167,147,0.52)'
            : `rgba(212,212,220,${Math.min(0.28, 0.07 + res / 1100)})`;
        } else {
          ctx.fillStyle = STATUS_COLORS[t.status];
        }
        ctx.fillRect(cx + 1, cy + 1, rw, rh);

        // Corner diamond accent on 50Q physical anchor cells
        if (isAnchor && rw >= 8 && rh >= 8) {
          ctx.fillStyle = '#9ABFAA';
          ctx.fillRect(cx + rw - 4, cy + 2, 3, 3);
        }

        if (showIds) {
          ctx.fillStyle = t.status === 'nominal' && !ricciOn ? 'rgba(255,255,255,0.65)' : '#09090D';
          ctx.fillText(`#${t.tileId}`, cx + 1 + rw * 0.5, cy + 1 + rh * 0.5);
        }

        if (selId === t.tileId) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.strokeRect(cx + 1, cy + 1, rw, rh);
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
    const pad = 16;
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
      if (lastHoverSigRef.current !== '') {
        lastHoverSigRef.current = '';
        setHoveredInfo(null);
      }
      return;
    }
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

  const handle2DPointerLeave = () => {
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
    <div className={`relative w-full overflow-hidden bg-[#07070A] ${heightClass}`}>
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
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-3 rounded border border-white/[0.08] bg-[#09090D]/90 px-2.5 py-1.5 font-mono text-[11px] text-[#8E8E98]">
          <span className="inline-flex items-center gap-1.5 text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden="true" />
            Nominal
          </span>
          <span className="inline-flex items-center gap-1.5 text-emphasis">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-muted" aria-hidden="true" />
            Divergent
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-400">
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
        </div>
      )}

      {/* Collapsible Bottom Instrument Dock (Zero Center Occlusion) */}
      {viewMode3D && !heroMode && !hideInternalHud && (
        <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1 rounded border border-white/[0.1] bg-[#0B0B10]/95 px-2.5 py-0.5 font-mono text-[10px] text-[#8E8E98] hover:text-white"
          >
            {dockCollapsed ? 'Show Controls' : 'Hide Controls'}
          </button>

          {!dockCollapsed && (
            <div className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#0B0B10]/95 px-2.5 py-1.5 font-mono text-[11px]">
              {(['perspective', 'top', 'front', 'focus', 'reset'] as CameraPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => selectPreset(p)}
                  className={`rounded px-2 py-0.5 capitalize transition-colors ${
                    cameraPreset === p
                      ? 'bg-control text-white'
                      : 'text-[#8E8E98] hover:text-white'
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
                    ? 'border border-amber-500/40 bg-amber-500/20 text-amber-300'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {showRicciOverlay ? 'Regge Ricci: ON' : 'Regge Ricci Overlay'}
              </button>
            </div>
          )}
        </div>
      )}

      {hoveredInfo && (
        <div
          className="pointer-events-none absolute z-20 rounded-md border border-white/[0.16] bg-[#0B0B10]/95 px-2.5 py-1.5 font-mono text-[11px] text-white tabular-nums shadow-xl"
          style={{
            left: Math.max(8, Math.min(hoveredInfo.x + 14, Math.max(8, hoveredInfo.containerWidth - 236))),
            top: Math.max(8, hoveredInfo.y - 54),
          }}
        >
          <div className="flex items-center gap-1.5">
            <span className="font-semibold">Tile #{hoveredInfo.tileId}</span>
            <span className="text-[#7E8494]">
              ({hoveredInfo.coord[0]},{hoveredInfo.coord[1]},{hoveredInfo.coord[2]},t{hoveredInfo.coord[3]})
            </span>
            {hoveredInfo.isAnchor && <span className="text-emerald-400">50Q</span>}
          </div>
          <div className="text-[#9AA0B0]">
            <span className="capitalize text-white">{hoveredInfo.status.replace('_', ' ')}</span>
            {' · '}|res| {hoveredInfo.residual} Q15 ({Math.round(hoveredInfo.thresholdProximity * 100)}%)
          </div>
        </div>
      )}
    </div>
  );
};
