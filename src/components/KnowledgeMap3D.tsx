import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Compass, ExternalLink, Pause, Play, RotateCcw } from 'lucide-react';
import type { KnowledgeGraph } from '../engine/knowledgeGraphEngine';
import { WIKI_DOMAIN_META } from '../engine/leanWikiEngine';
import type { WikiDomainId } from '../types/workbench';

export interface KnowledgeMap3DProps {
  graph: KnowledgeGraph;
  onOpenNode: (nodeId: string) => void;
  onQueueDomain?: (domain: WikiDomainId, label: string) => void;
  onFocusDomain?: (domain: WikiDomainId | 'all') => void;
}

interface Node3DData {
  id: string;
  kind: 'domain' | 'paper' | 'report';
  label: string;
  shortLabel: string;
  detail: string;
  domain?: WikiDomainId;
  flagged: boolean;
  pos: THREE.Vector3;
  baseRadius: number;
  colorHex: string;
}

const DOMAIN_HEX: Record<WikiDomainId, string> = {
  q15_core: '#34D399',
  quantum_control: '#FF6E30',
  dynamical_physics: '#38BDF8',
  robotics_control: '#A78BFA',
  materials_lattice: '#FB7185',
};

const REPORT_HEX = '#FBBF24';
const FLAGGED_HEX = '#F43F5E';

// Module-scope reusable scratch objects (zero GC in render loop)
const _proj = new THREE.Vector3();
const _targetScale = new THREE.Vector3();
const _curveMid = new THREE.Vector3();
const _defaultCamPos = new THREE.Vector3(0, 11.5, 22.0);
const _defaultTarget = new THREE.Vector3(0, 0, 0);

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

/** Procedural soft radial glow sprite texture (0 external network assets). */
function createGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.65)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.14)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const maybeGeom = (obj as THREE.Mesh).geometry;
    if (maybeGeom) geometries.add(maybeGeom);
    const maybeMat = (obj as THREE.Mesh).material;
    if (Array.isArray(maybeMat)) {
      maybeMat.forEach((m) => materials.add(m));
    } else if (maybeMat) {
      materials.add(maybeMat);
    }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
}

/**
 * Deterministic 3D orbital constellation layout:
 * - Domain hubs sit on an elevated tilted ring around the central origin.
 * - Verified articles orbit their domain hub in a 3D golden-angle Fibonacci shell.
 * - Research reports float along an outer beacon ring.
 */
function buildLayout3D(graph: KnowledgeGraph): {
  nodes: Node3DData[];
  byId: Map<string, Node3DData>;
  adjacency: Map<string, Set<string>>;
} {
  const flaggedSet = new Set(graph.contradictions.flatMap((c) => c.nodeIds));
  const domains = graph.nodes.filter((n) => n.kind === 'domain');
  const nodes: Node3DData[] = [];
  const byId = new Map<string, Node3DData>();

  const hubRadius = Math.max(6.0, Math.min(8.8, 5.0 + domains.length * 0.55));
  domains.forEach((d, i) => {
    const angle = (i / Math.max(1, domains.length)) * Math.PI * 2 - Math.PI / 2;
    const yWave = Math.sin(angle * 2 + 0.4) * 1.15;
    const pos = new THREE.Vector3(
      Math.cos(angle) * hubRadius,
      yWave,
      Math.sin(angle) * hubRadius,
    );
    const domainSlug = d.id.startsWith('domain:')
      ? (d.id.slice('domain:'.length) as WikiDomainId)
      : undefined;
    const colorHex = domainSlug ? DOMAIN_HEX[domainSlug] : '#FF6E30';
    const item: Node3DData = {
      id: d.id,
      kind: 'domain',
      label: d.label,
      shortLabel: domainSlug ? WIKI_DOMAIN_META[domainSlug].shortLabel : d.label,
      detail: d.detail,
      domain: domainSlug,
      flagged: false,
      pos,
      baseRadius: 0.48 + Math.min(0.24, d.weight * 0.03),
      colorHex,
    };
    nodes.push(item);
    byId.set(item.id, item);
  });

  // Group articles per domain in a golden-angle 3D Fibonacci shell around each hub
  const perDomain = new Map<string, number>();
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (const n of graph.nodes) {
    if (n.kind !== 'paper') continue;
    const domId = `domain:${n.domain}`;
    const hub = byId.get(domId);
    const idx = perDomain.get(domId) ?? 0;
    perDomain.set(domId, idx + 1);

    const shellR = 1.9 + (idx % 3) * 0.68 + Math.floor(idx / 9) * 0.6;
    const theta = idx * goldenAngle;
    const phi = Math.acos(1 - 2 * (((idx % 9) + 0.5) / 9));
    const offset = new THREE.Vector3(
      Math.sin(phi) * Math.cos(theta) * shellR,
      Math.cos(phi) * shellR * 0.82,
      Math.sin(phi) * Math.sin(theta) * shellR,
    );
    const center = hub ? hub.pos : new THREE.Vector3(0, 0, 0);
    const pos = center.clone().add(offset);
    const colorHex = n.domain ? DOMAIN_HEX[n.domain] : '#38BDF8';
    const item: Node3DData = {
      id: n.id,
      kind: 'paper',
      label: n.label,
      shortLabel: n.label.length > 28 ? `${n.label.slice(0, 26)}…` : n.label,
      detail: n.detail,
      domain: n.domain,
      flagged: flaggedSet.has(n.id),
      pos,
      baseRadius: 0.21 + Math.min(0.11, n.weight * 0.018),
      colorHex,
    };
    nodes.push(item);
    byId.set(item.id, item);
  }

  // Reports on outer rim ring
  const reports = graph.nodes.filter((n) => n.kind === 'report');
  const rimRadius = hubRadius + 4.0;
  reports.forEach((n, i) => {
    const angle = (i / Math.max(1, reports.length)) * Math.PI * 2 + 0.3;
    const pos = new THREE.Vector3(
      Math.cos(angle) * rimRadius,
      Math.cos(angle * 3) * 1.4,
      Math.sin(angle) * rimRadius,
    );
    const item: Node3DData = {
      id: n.id,
      kind: 'report',
      label: n.label,
      shortLabel: n.label.length > 26 ? `${n.label.slice(0, 24)}…` : n.label,
      detail: n.detail,
      domain: n.domain,
      flagged: false,
      pos,
      baseRadius: 0.2,
      colorHex: REPORT_HEX,
    };
    nodes.push(item);
    byId.set(item.id, item);
  });

  const adjacency = new Map<string, Set<string>>();
  for (const e of graph.edges) {
    if (!adjacency.has(e.source)) adjacency.set(e.source, new Set());
    if (!adjacency.has(e.target)) adjacency.set(e.target, new Set());
    adjacency.get(e.source)!.add(e.target);
    adjacency.get(e.target)!.add(e.source);
  }

  return { nodes, byId, adjacency };
}

export const KnowledgeMap3D: React.FC<KnowledgeMap3DProps> = ({
  graph,
  onOpenNode,
  onQueueDomain,
  onFocusDomain,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedDomain, setFocusedDomain] = useState<WikiDomainId | 'all'>('all');
  const [paused, setPaused] = useState(false);

  const selectedIdRef = useRef<string | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const focusedDomainRef = useRef<WikiDomainId | 'all'>('all');
  const pausedRef = useRef(false);

  const onOpenNodeRef = useRef(onOpenNode);
  onOpenNodeRef.current = onOpenNode;

  // Refs to Three.js scene controllers for decoupled rebuilds & camera glides
  const sceneCtrlRef = useRef<{
    scene: THREE.Scene;
    constellationGroup: THREE.Group;
    glowTexture: THREE.CanvasTexture;
    reticleGroup: THREE.Group;
    nodeMeshes: THREE.Mesh[];
    nodeVisuals: Map<
      string,
      {
        group: THREE.Group;
        core: THREE.Mesh;
        ringA?: THREE.Mesh;
        ringB?: THREE.Mesh;
        halo: THREE.Sprite;
        baseScale: number;
        baseHaloOpacity: number;
        node: Node3DData;
      }
    >;
    edgeVisuals: Array<{
      line: THREE.Line;
      source: string;
      target: string;
      sourceDomain?: WikiDomainId;
      targetDomain?: WikiDomainId;
      baseOpacity: number;
    }>;
    glideTo?: { pos: THREE.Vector3; target: THREE.Vector3 } | null;
    resetView: () => void;
    focusOnPoint: (target: THREE.Vector3, distance?: number) => void;
  } | null>(null);

  // Direct DOM refs for 60fps 2D projected labels (zero React setState in rAF loop)
  const labelRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const setLabelRef = useCallback(
    (id: string) => (el: HTMLButtonElement | null) => {
      if (el) labelRefs.current.set(id, el);
      else labelRefs.current.delete(id);
    },
    [],
  );

  const layout = useMemo(() => buildLayout3D(graph), [graph]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);
  useEffect(() => {
    hoveredIdRef.current = hoveredId;
  }, [hoveredId]);
  useEffect(() => {
    focusedDomainRef.current = focusedDomain;
  }, [focusedDomain]);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const domainHubs = useMemo(
    () => layout.nodes.filter((n) => n.kind === 'domain' && n.domain),
    [layout],
  );

  // Labels shown as clean projected anchors: domain hubs + currently hovered/selected satellite
  const projectedLabelNodes = useMemo(() => {
    const out = [...domainHubs];
    const extraIds = new Set<string>();
    if (selectedId) extraIds.add(selectedId);
    if (hoveredId) extraIds.add(hoveredId);
    for (const id of extraIds) {
      const node = layout.byId.get(id);
      if (node && node.kind !== 'domain') out.push(node);
    }
    return out;
  }, [domainHubs, layout.byId, selectedId, hoveredId]);

  const handleDomainFocus = useCallback(
    (domain: WikiDomainId | 'all') => {
      setFocusedDomain(domain);
      onFocusDomain?.(domain);
      const ctrl = sceneCtrlRef.current;
      if (!ctrl) return;
      if (domain === 'all') {
        ctrl.resetView();
        return;
      }
      const hub = layoutRef.current.byId.get(`domain:${domain}`);
      if (hub) {
        setSelectedId(hub.id);
        ctrl.focusOnPoint(hub.pos, 11.5);
      }
    },
    [onFocusDomain],
  );

  // Effect 1: Mount WebGLRenderer, Lights, RoomEnvironment, OrbitControls, and rAF loop once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    const isSoftware = detectSoftwareGl();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftware,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftware ? 1 : 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0E1016');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 160);
    camera.position.copy(_defaultCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.minDistance = 6;
    controls.maxDistance = 42;
    controls.maxPolarAngle = Math.PI * 0.85;
    controls.target.copy(_defaultTarget);

    // Three-point scientific lighting aligned to dark sidebar slate-navy
    const hemi = new THREE.HemisphereLight(0xe2e6f0, 0x101218, 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1e6, 2.0);
    keyLight.position.set(12, 18, 12);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xa8b2c7, 1.05);
    rimLight.position.set(-14, 7, -14);
    scene.add(rimLight);

    const glowTexture = createGlowTexture();

    // Polar Celestial Astrolabe floor & subtle starfield (persistent)
    const ambientGroup = new THREE.Group();
    scene.add(ambientGroup);

    const ringRadii = [4.5, 8.2, 12.2, 16.0];
    for (const r of ringRadii) {
      const ringGeo = new THREE.TorusGeometry(r, 0.014, 8, 96);
      ringGeo.rotateX(Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: r === 8.2 ? 0xff6e30 : 0x2c303c,
        transparent: true,
        opacity: r === 8.2 ? 0.16 : 0.12,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = -2.8;
      ambientGroup.add(ring);
    }

    // Fine radial astrolabe spokes
    const spokePositions: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      spokePositions.push(Math.cos(a) * 2.5, -2.8, Math.sin(a) * 2.5);
      spokePositions.push(Math.cos(a) * 16.0, -2.8, Math.sin(a) * 16.0);
    }
    const spokeGeo = new THREE.BufferGeometry();
    spokeGeo.setAttribute('position', new THREE.Float32BufferAttribute(spokePositions, 3));
    ambientGroup.add(
      new THREE.LineSegments(
        spokeGeo,
        new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.35 }),
      ),
    );

    // Subtle deep-space dust stars
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const r = 20 + ((i * 73) % 32);
      const theta = i * 2.39996;
      const y = (((i * 37) % 100) / 100 - 0.5) * 26;
      starPos[i * 3] = Math.cos(theta) * r;
      starPos[i * 3 + 1] = y;
      starPos[i * 3 + 2] = Math.sin(theta) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.24,
      map: glowTexture,
      transparent: true,
      opacity: 0.45,
      color: 0xcbd5e1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    ambientGroup.add(new THREE.Points(starGeo, starMat));

    // Selection reticle (dual orbital arc + beacon ring)
    const reticleGroup = new THREE.Group();
    reticleGroup.visible = false;
    const retRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.65, 0.022, 12, 48),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.9 }),
    );
    retRing1.rotation.x = Math.PI / 2;
    const retRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.84, 0.014, 10, 48),
      new THREE.MeshBasicMaterial({ color: 0xff6e30, transparent: true, opacity: 0.75 }),
    );
    retRing2.rotation.x = Math.PI / 3;
    reticleGroup.add(retRing1, retRing2);
    scene.add(reticleGroup);

    const constellationGroup = new THREE.Group();
    scene.add(constellationGroup);

    const ctrl = {
      scene,
      constellationGroup,
      glowTexture,
      reticleGroup,
      nodeMeshes: [] as THREE.Mesh[],
      nodeVisuals: new Map<
        string,
        {
          group: THREE.Group;
          core: THREE.Mesh;
          ringA?: THREE.Mesh;
          ringB?: THREE.Mesh;
          halo: THREE.Sprite;
          baseScale: number;
          baseHaloOpacity: number;
          node: Node3DData;
        }
      >(),
      edgeVisuals: [] as Array<{
        line: THREE.Line;
        source: string;
        target: string;
        sourceDomain?: WikiDomainId;
        targetDomain?: WikiDomainId;
        baseOpacity: number;
      }>,
      glideTo: null as { pos: THREE.Vector3; target: THREE.Vector3 } | null,
      resetView: () => {
        ctrl.glideTo = {
          pos: _defaultCamPos.clone(),
          target: _defaultTarget.clone(),
        };
      },
      focusOnPoint: (target: THREE.Vector3, distance = 11.5) => {
        const dir = target.clone().normalize();
        if (dir.lengthSq() < 0.01) dir.set(0, 0.4, 1).normalize();
        const camPos = target
          .clone()
          .add(new THREE.Vector3(dir.x * distance * 0.85, distance * 0.45, dir.z * distance * 0.85));
        ctrl.glideTo = { pos: camPos, target: target.clone() };
      },
    };
    sceneCtrlRef.current = ctrl;

    // Stop camera glide if user grabs orbit controls
    const onControlStart = () => {
      ctrl.glideTo = null;
    };
    controls.addEventListener('start', onControlStart);

    // Raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const pickAt = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(ctrl.nodeMeshes, false);
      return (hits[0]?.object.userData?.nodeId as string | undefined) ?? null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const id = pickAt(e.clientX, e.clientY);
      renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
      if (id !== hoveredIdRef.current) {
        hoveredIdRef.current = id;
        setHoveredId(id);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const id = pickAt(e.clientX, e.clientY);
      setSelectedId(id);
      selectedIdRef.current = id;
      if (id) {
        const n = layoutRef.current.byId.get(id);
        if (n?.kind === 'domain' && n.domain) {
          focusedDomainRef.current = n.domain;
          setFocusedDomain(n.domain);
        }
      }
    };
    const onDoubleClick = (e: MouseEvent) => {
      const id = pickAt(e.clientX, e.clientY);
      if (id) onOpenNodeRef.current(id);
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

    const onResize = () => {
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    const clock = new THREE.Clock();
    let rafId = 0;
    let disposed = false;

    const frame = () => {
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;

      if (!pausedRef.current) {
        constellationGroup.rotation.y += dt * 0.042;
      }

      // Smooth camera glide when focusing domain or resetting
      if (ctrl.glideTo) {
        camera.position.lerp(ctrl.glideTo.pos, 0.08);
        controls.target.lerp(ctrl.glideTo.target, 0.08);
        if (
          camera.position.distanceTo(ctrl.glideTo.pos) < 0.08 &&
          controls.target.distanceTo(ctrl.glideTo.target) < 0.08
        ) {
          ctrl.glideTo = null;
        }
      }

      controls.update();

      const activeFocus = focusedDomainRef.current;
      const selId = selectedIdRef.current;
      const hovId = hoveredIdRef.current;
      const highlightId = hovId ?? selId;
      const neighbors = highlightId ? layoutRef.current.adjacency.get(highlightId) : undefined;

      // Animate domain gyroscopes, hover/selection scale, and domain focus dimming
      ctrl.nodeVisuals.forEach((v, id) => {
        if (v.ringA && !pausedRef.current) {
          v.ringA.rotation.z += dt * 0.55;
          v.ringA.rotation.x += dt * 0.22;
        }
        if (v.ringB && !pausedRef.current) {
          v.ringB.rotation.y -= dt * 0.42;
        }

        const isSel = id === selId;
        const isHov = id === hovId;
        const isNeighbor = Boolean(highlightId && (id === highlightId || neighbors?.has(id)));
        const matchesDomain =
          activeFocus === 'all' || v.node.domain === activeFocus || isNeighbor;

        const scaleMult = isSel ? 1.38 : isHov ? 1.24 : isNeighbor ? 1.12 : matchesDomain ? 1.0 : 0.72;
        _targetScale.setScalar(scaleMult);
        v.core.scale.lerp(_targetScale, 0.16);

        const haloPulse = v.node.flagged ? 0.16 * Math.sin(elapsed * 4.2) : 0;
        const targetHaloOp =
          (isSel || isHov ? 0.72 : matchesDomain ? v.baseHaloOpacity : 0.08) + haloPulse;
        v.halo.material.opacity += (targetHaloOp - v.halo.material.opacity) * 0.16;

        const coreMat = v.core.material as THREE.MeshPhysicalMaterial;
        const targetMatOpacity = matchesDomain ? 1.0 : 0.28;
        if (coreMat.transparent !== (targetMatOpacity < 0.99)) {
          coreMat.transparent = targetMatOpacity < 0.99;
        }
        coreMat.opacity += (targetMatOpacity - coreMat.opacity) * 0.14;
      });

      // Animate edge brightness on hover/selection/focus
      for (const ev of ctrl.edgeVisuals) {
        const isConnected =
          Boolean(highlightId) && (ev.source === highlightId || ev.target === highlightId);
        const matchesFocus =
          activeFocus === 'all' ||
          ev.sourceDomain === activeFocus ||
          ev.targetDomain === activeFocus;
        const targetOp = highlightId
          ? isConnected
            ? Math.min(0.95, ev.baseOpacity * 2.4)
            : 0.06
          : matchesFocus
          ? ev.baseOpacity
          : 0.06;
        const mat = ev.line.material as THREE.LineBasicMaterial;
        mat.opacity += (targetOp - mat.opacity) * 0.16;
      }

      // Position & spin selection reticle around selected node
      const selVisual = selId ? ctrl.nodeVisuals.get(selId) : undefined;
      if (selVisual) {
        reticleGroup.visible = true;
        selVisual.group.getWorldPosition(reticleGroup.position);
        const rScale = selVisual.node.baseRadius * 2.1;
        reticleGroup.scale.setScalar(rScale);
        reticleGroup.rotation.y += dt * 1.1;
      } else {
        reticleGroup.visible = false;
      }

      renderer.render(scene, camera);

      // Direct DOM 2D label projection (zero React setState!)
      constellationGroup.updateMatrixWorld();
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      labelRefs.current.forEach((el, id) => {
        const node = layoutRef.current.byId.get(id);
        if (!node) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
        _proj.copy(node.pos).applyMatrix4(constellationGroup.matrixWorld);
        _proj.y += node.baseRadius * 1.35 + 0.18;
        _proj.project(camera);
        if (_proj.z > 1 || _proj.z < -1) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
        const x = (_proj.x * 0.5 + 0.5) * cw;
        const y = (-_proj.y * 0.5 + 0.5) * ch;
        const inBounds = x > 36 && x < cw - 36 && y > 28 && y < ch - 28;
        const isPriority = id === selId || id === hovId;
        const matchesFocus = activeFocus === 'all' || node.domain === activeFocus || isPriority;
        const op = !inBounds ? 0 : isPriority ? 1 : matchesFocus ? 0.92 : 0.25;

        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        el.style.opacity = op.toFixed(2);
        el.style.pointerEvents = op > 0.35 ? 'auto' : 'none';
      });

      if (isSoftware) {
        setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(frame);
        }, 40);
      } else {
        rafId = requestAnimationFrame(frame);
      }
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      controls.dispose();
      disposeObjectTree(scene);
      glowTexture.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneCtrlRef.current = null;
    };
  }, []);

  // Effect 2: Rebuild constellation nodes & curved splines when graph updates without tearing down WebGL
  useEffect(() => {
    const ctrl = sceneCtrlRef.current;
    if (!ctrl) return;

    const { constellationGroup, glowTexture } = ctrl;
    // Dispose old constellation children cleanly
    while (constellationGroup.children.length > 0) {
      const child = constellationGroup.children[0];
      constellationGroup.remove(child);
      disposeObjectTree(child);
    }
    ctrl.nodeMeshes = [];
    ctrl.nodeVisuals.clear();
    ctrl.edgeVisuals = [];

    // Build shared curved filaments
    for (const e of graph.edges) {
      const a = layout.byId.get(e.source);
      const b = layout.byId.get(e.target);
      if (!a || !b) continue;

      _curveMid.copy(a.pos).add(b.pos).multiplyScalar(0.5);
      const dist = a.pos.distanceTo(b.pos);
      const lift = e.relation === 'in_domain' ? 0.32 : Math.min(2.2, dist * 0.22);
      _curveMid.y += lift;

      const curve = new THREE.QuadraticBezierCurve3(a.pos, _curveMid.clone(), b.pos);
      const pts = curve.getPoints(16);
      const geo = new THREE.BufferGeometry().setFromPoints(pts);

      const baseHex =
        e.relation === 'contradicts'
          ? FLAGGED_HEX
          : e.relation === 'derived_from'
          ? REPORT_HEX
          : e.relation === 'shares_theorem'
          ? '#38BDF8'
          : a.domain
          ? DOMAIN_HEX[a.domain]
          : '#64748B';

      const baseOpacity =
        e.relation === 'contradicts'
          ? 0.85
          : e.relation === 'derived_from'
          ? 0.58
          : e.relation === 'shares_theorem'
          ? 0.62
          : 0.34;

      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({
          color: baseHex,
          transparent: true,
          opacity: baseOpacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      constellationGroup.add(line);
      ctrl.edgeVisuals.push({
        line,
        source: e.source,
        target: e.target,
        sourceDomain: a.domain,
        targetDomain: b.domain,
        baseOpacity,
      });
    }

    // Build node assemblies
    for (const n of layout.nodes) {
      const group = new THREE.Group();
      group.position.copy(n.pos);

      const color = new THREE.Color(n.flagged ? FLAGGED_HEX : n.colorHex);
      let coreGeo: THREE.BufferGeometry;
      if (n.kind === 'domain') {
        coreGeo = new THREE.OctahedronGeometry(n.baseRadius, 0);
      } else if (n.kind === 'report') {
        coreGeo = new THREE.OctahedronGeometry(n.baseRadius, 0);
        coreGeo.scale(0.82, 1.48, 0.82);
      } else {
        coreGeo = new THREE.SphereGeometry(n.baseRadius, 24, 24);
      }

      const coreMat = new THREE.MeshPhysicalMaterial({
        color,
        emissive: color,
        emissiveIntensity: n.kind === 'domain' ? 0.55 : n.flagged ? 0.65 : 0.32,
        roughness: n.kind === 'domain' ? 0.14 : 0.22,
        metalness: n.kind === 'domain' ? 0.28 : 0.14,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
      });

      const core = new THREE.Mesh(coreGeo, coreMat);
      core.userData.nodeId = n.id;
      group.add(core);
      ctrl.nodeMeshes.push(core);

      let ringA: THREE.Mesh | undefined;
      let ringB: THREE.Mesh | undefined;

      if (n.kind === 'domain') {
        ringA = new THREE.Mesh(
          new THREE.TorusGeometry(n.baseRadius * 1.48, 0.022, 12, 64),
          new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.25,
            metalness: 0.86,
            roughness: 0.2,
          }),
        );
        ringA.rotation.x = Math.PI / 3;
        ringA.rotation.y = Math.PI / 5;
        group.add(ringA);

        ringB = new THREE.Mesh(
          new THREE.TorusGeometry(n.baseRadius * 1.82, 0.015, 10, 64),
          new THREE.MeshStandardMaterial({
            color: 0xe2e8f0,
            metalness: 0.9,
            roughness: 0.24,
            transparent: true,
            opacity: 0.55,
          }),
        );
        ringB.rotation.x = -Math.PI / 4;
        group.add(ringB);
      } else if (n.flagged) {
        ringA = new THREE.Mesh(
          new THREE.TorusGeometry(n.baseRadius * 1.75, 0.024, 10, 40),
          new THREE.MeshBasicMaterial({ color: FLAGGED_HEX, transparent: true, opacity: 0.9 }),
        );
        ringA.rotation.x = Math.PI / 2;
        group.add(ringA);
      }

      const baseHaloOpacity = n.kind === 'domain' ? 0.45 : n.flagged ? 0.5 : 0.24;
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture,
          color,
          transparent: true,
          opacity: baseHaloOpacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      const haloSize = n.kind === 'domain' ? n.baseRadius * 4.8 : n.baseRadius * 3.8;
      halo.scale.set(haloSize, haloSize, 1);
      group.add(halo);

      constellationGroup.add(group);
      ctrl.nodeVisuals.set(n.id, {
        group,
        core,
        ringA,
        ringB,
        halo,
        baseScale: 1,
        baseHaloOpacity,
        node: n,
      });
    }
  }, [layout, graph.edges]);

  const selected = selectedId ? layout.byId.get(selectedId) ?? null : null;

  return (
    <div className="relative h-full min-h-[260px] md:h-[480px] lg:h-[520px] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#07090F]">
      <div ref={mountRef} className="h-full w-full" aria-label="Interactive 3D knowledge constellation" />

      {/* Direct-DOM projected 3D labels (zero per-frame React re-render overhead) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {projectedLabelNodes.map((n) => {
          const isSelected = n.id === selectedId;
          const isHovered = n.id === hoveredId;
          return (
            <button
              key={n.id}
              ref={setLabelRef(n.id)}
              type="button"
              onClick={() => {
                setSelectedId(n.id);
                if (n.kind === 'domain' && n.domain) {
                  handleDomainFocus(n.domain);
                } else {
                  sceneCtrlRef.current?.focusOnPoint(n.pos, 9.5);
                }
              }}
              style={{ opacity: 0, left: 0, top: 0 }}
              className={`absolute flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors will-change-transform ${
                isSelected || isHovered
                  ? 'z-20 border-white/30 bg-[#0D111C]/95 text-white shadow-lg'
                  : n.kind === 'domain'
                  ? 'z-10 border-white/[0.12] bg-[#0B0E17]/85 text-[#E5E7EB]'
                  : 'z-10 border-white/[0.1] bg-[#0B0E17]/88 text-[#CBD5E1]'
              }`}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: n.flagged ? FLAGGED_HEX : n.colorHex }}
              />
              <span className="max-w-[180px] truncate">{n.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Top HUD: Domain Focus Strip + Orbit Controls */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0B0E17]/85 p-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() => handleDomainFocus('all')}
            className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
              focusedDomain === 'all'
                ? 'bg-white/[0.14] text-white'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            All ({graph.nodes.filter((n) => n.kind === 'paper').length})
          </button>
          {domainHubs.map((hub) => {
            if (!hub.domain) return null;
            const active = focusedDomain === hub.domain;
            const count = graph.domainCounts[hub.domain] ?? 0;
            return (
              <button
                key={hub.id}
                type="button"
                onClick={() => handleDomainFocus(active ? 'all' : hub.domain!)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white/[0.14] text-white'
                    : 'text-[#94A3B8] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: hub.colorHex }}
                />
                <span>{hub.shortLabel}</span>
                <span className="font-mono text-[10px] text-[#7E889B] tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0B0E17]/85 p-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white"
            title={paused ? 'Resume rotation' : 'Pause rotation'}
            aria-label={paused ? 'Resume rotation' : 'Pause rotation'}
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            <span className="hidden sm:inline">{paused ? 'Rotate' : 'Pause'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              handleDomainFocus('all');
            }}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white"
            title="Reset camera view"
            aria-label="Reset camera view"
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* Bottom Legend (when nothing selected) or Floating Node Inspector */}
      {selected ? (
        <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-md rounded-xl border border-white/[0.14] bg-[#0D111C]/95 p-3 shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#94A3B8]">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: selected.flagged ? FLAGGED_HEX : selected.colorHex }}
                />
                <span>
                  {selected.kind === 'domain'
                    ? 'Domain Hub'
                    : selected.kind === 'report'
                    ? 'Research Report'
                    : 'Verified Article'}
                </span>
                {selected.flagged && (
                  <span className="text-rose-400">· Contradiction detected</span>
                )}
              </div>
              <div className="mt-1 truncate text-[13px] font-semibold text-white">
                {selected.label}
              </div>
              <div className="mt-0.5 truncate font-mono text-[11px] text-[#94A3B8]">
                {selected.detail}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="shrink-0 rounded-md px-2 py-1 text-[11px] text-[#94A3B8] hover:bg-white/[0.06] hover:text-white"
            >
              Close
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenNode(selected.id)}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-2.5 text-[11.5px] font-medium text-white transition-colors hover:bg-[#ff621f]"
            >
              <ExternalLink className="h-3 w-3" />
              <span>
                {selected.kind === 'domain'
                  ? 'Filter library'
                  : selected.kind === 'report'
                  ? 'Open report'
                  : 'Open article'}
              </span>
            </button>
            {selected.kind === 'domain' && selected.domain && onQueueDomain && (
              <button
                type="button"
                onClick={() => onQueueDomain(selected.domain!, selected.label)}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 text-[11.5px] font-medium text-[#E2E8F0] hover:bg-white/[0.09] hover:text-white"
              >
                <Compass className="h-3 w-3 text-[#ff6e30]" />
                <span>Queue campaign</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8A94A6]">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/[0.08] bg-[#0B0E17]/80 px-2.5 py-1 backdrop-blur-sm">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rotate-45 bg-[#FF6E30]" />
              Domain hub
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
              Verified article
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-1.5 rotate-45 bg-[#FBBF24]" />
              Report
            </span>
            {graph.contradictions.length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-rose-300">
                <span className="h-2 w-2 rounded-full bg-[#F43F5E]" />
                Conflict
              </span>
            )}
          </div>
          <span className="hidden sm:inline rounded-lg border border-white/[0.08] bg-[#0B0E17]/80 px-2.5 py-1 backdrop-blur-sm">
            Drag to orbit · Scroll to zoom · Click to inspect · Double-click to open
          </span>
        </div>
      )}
    </div>
  );
};
