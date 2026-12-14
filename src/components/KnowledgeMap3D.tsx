import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Compass, Pause, Play, RotateCcw } from 'lucide-react';
import type { KnowledgeGraph } from '../engine/knowledgeGraphEngine';
import type { WikiDomainId } from '../types/workbench';

interface KnowledgeMap3DProps {
  graph: KnowledgeGraph;
  onOpenNode: (nodeId: string) => void;
  onQueueDomain?: (domain: WikiDomainId, label: string) => void;
}

interface Node3DData {
  id: string;
  kind: 'domain' | 'paper' | 'report';
  label: string;
  detail: string;
  domain?: WikiDomainId;
  flagged: boolean;
  pos: THREE.Vector3;
  baseRadius: number;
}

interface ProjectedLabel {
  id: string;
  label: string;
  x: number;
  y: number;
  opacity: number;
  selected: boolean;
}

// Module-scope reusable scratch objects (zero GC in render loop)
const _proj = new THREE.Vector3();
const _targetScale = new THREE.Vector3();
const _packetPos = new THREE.Vector3();
const _defaultCamPos = new THREE.Vector3(0, 12.5, 22.5);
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

/**
 * Deterministic 3D spherical-constellation layout:
 * - Domain hubs sit on an elevated tilted ring around the origin.
 * - Verified articles orbit their domain hub in a 3D Fibonacci mini-shell.
 * - Research reports float along an outer halo orbital ring.
 */
function buildLayout3D(graph: KnowledgeGraph): {
  nodes: Node3DData[];
  byId: Map<string, Node3DData>;
} {
  const flaggedSet = new Set(graph.contradictions.flatMap((c) => c.nodeIds));
  const domains = graph.nodes.filter((n) => n.kind === 'domain');
  const nodes: Node3DData[] = [];
  const byId = new Map<string, Node3DData>();

  const hubRadius = Math.max(6.2, Math.min(9.4, 5.2 + domains.length * 0.45));
  domains.forEach((d, i) => {
    const angle = (i / Math.max(1, domains.length)) * Math.PI * 2 - Math.PI / 2;
    const yWave = Math.sin(angle * 2) * 1.45;
    const pos = new THREE.Vector3(
      Math.cos(angle) * hubRadius,
      yWave,
      Math.sin(angle) * hubRadius,
    );
    const domainSlug = d.id.startsWith('domain:')
      ? (d.id.slice('domain:'.length) as WikiDomainId)
      : undefined;
    const item: Node3DData = {
      id: d.id,
      kind: 'domain',
      label: d.label,
      detail: d.detail,
      domain: domainSlug,
      flagged: false,
      pos,
      baseRadius: 0.56 + Math.min(0.32, d.weight * 0.045),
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

    const shellR = 2.0 + (idx % 3) * 0.72 + Math.floor(idx / 9) * 0.65;
    const theta = idx * goldenAngle;
    const phi = Math.acos(1 - 2 * (((idx % 9) + 0.5) / 9));
    const offset = new THREE.Vector3(
      Math.sin(phi) * Math.cos(theta) * shellR,
      Math.cos(phi) * shellR * 0.85,
      Math.sin(phi) * Math.sin(theta) * shellR,
    );
    const center = hub ? hub.pos : new THREE.Vector3(0, 0, 0);
    const pos = center.clone().add(offset);
    const item: Node3DData = {
      id: n.id,
      kind: 'paper',
      label: n.label,
      detail: n.detail,
      domain: n.domain,
      flagged: flaggedSet.has(n.id),
      pos,
      baseRadius: 0.25 + Math.min(0.14, n.weight * 0.025),
    };
    nodes.push(item);
    byId.set(item.id, item);
  }

  // Reports on outer rim ring
  const reports = graph.nodes.filter((n) => n.kind === 'report');
  const rimRadius = hubRadius + 4.4;
  reports.forEach((n, i) => {
    const angle = (i / Math.max(1, reports.length)) * Math.PI * 2 + 0.25;
    const pos = new THREE.Vector3(
      Math.cos(angle) * rimRadius,
      Math.cos(angle * 3) * 1.8,
      Math.sin(angle) * rimRadius,
    );
    const item: Node3DData = {
      id: n.id,
      kind: 'report',
      label: n.label,
      detail: n.detail,
      domain: n.domain,
      flagged: false,
      pos,
      baseRadius: 0.22,
    };
    nodes.push(item);
    byId.set(item.id, item);
  });

  return { nodes, byId };
}

export const KnowledgeMap3D: React.FC<KnowledgeMap3DProps> = ({
  graph,
  onOpenNode,
  onQueueDomain,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const [hovered, setHovered] = useState<Node3DData | null>(null);
  const [selectedDomain, setSelectedDomain] = useState<Node3DData | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [contextLost, setContextLost] = useState(false);

  const layout = useMemo(() => buildLayout3D(graph), [graph]);

  // Refs so React callbacks & state never tear down WebGL
  const onOpenNodeRef = useRef(onOpenNode);
  onOpenNodeRef.current = onOpenNode;
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const selectedDomainRef = useRef<string | null>(null);
  const cameraGoalRef = useRef<{
    cam: THREE.Vector3;
    target: THREE.Vector3;
  } | null>(null);

  const handleResetView = () => {
    selectedDomainRef.current = null;
    setSelectedDomain(null);
    cameraGoalRef.current = {
      cam: _defaultCamPos.clone(),
      target: _defaultTarget.clone(),
    };
  };

  useEffect(() => {
    const mount = canvasMountRef.current;
    const container = containerRef.current;
    if (!mount || !container) return;

    const isSoftwareGl = detectSoftwareGl();
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0a0c12');
    scene.fog = new THREE.FogExp2('#0a0c12', 0.019);

    const width = Math.max(320, mount.clientWidth || 720);
    const height = Math.max(320, mount.clientHeight || 420);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 140);
    camera.position.copy(_defaultCamPos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = false;

    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Studio environment reflections (PMREM + RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Balanced 3-point + hemisphere studio lighting
    const hemi = new THREE.HemisphereLight('#c4d4ff', '#1b1412', 0.72);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight('#fff2e6', 1.45);
    keyLight.position.set(14, 20, 12);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight('#ff4d00', 22, 42, 1.6);
    rimLight.position.set(-10, 6, -12);
    scene.add(rimLight);

    // Orbit controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.enablePan = true;
    controls.minDistance = 6;
    controls.maxDistance = 42;
    controls.maxPolarAngle = Math.PI * 0.85;
    controls.autoRotate = !isSoftwareGl && !reducedMotion && autoRotateRef.current;
    controls.autoRotateSpeed = 0.52;
    controls.target.copy(_defaultTarget);

    // Cancel camera fly-to when user grabs controls
    const onControlStart = () => {
      cameraGoalRef.current = null;
    };
    controls.addEventListener('start', onControlStart);

    // Collect disposable resources
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    // Subtle polar reference grid plane at y = -4.2 (grounded spatial reference)
    const floorGroup = new THREE.Group();
    floorGroup.position.y = -4.2;
    const ringRadii = [4, 8, 12, 16];
    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ff4d00',
        transparent: true,
        opacity: 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ringRadii.forEach((r, idx) => {
      const geo = trackGeo(new THREE.RingGeometry(r - 0.025, r + 0.025, 72));
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, idx === 1 ? ringMat : trackMat(new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.045,
        side: THREE.DoubleSide,
        depthWrite: false,
      })));
      floorGroup.add(mesh);
    });
    // Cross-axis hairlines
    const axisPoints = [
      new THREE.Vector3(-16, 0, 0),
      new THREE.Vector3(16, 0, 0),
      new THREE.Vector3(0, 0, -16),
      new THREE.Vector3(0, 0, 16),
    ];
    const axisGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(axisPoints));
    const axisMat = trackMat(new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.05 }));
    floorGroup.add(new THREE.LineSegments(axisGeo, axisMat));
    scene.add(floorGroup);

    // Ambient starfield dust via InstancedMesh
    const dustCount = 96;
    const dustGeo = trackGeo(new THREE.OctahedronGeometry(0.04, 0));
    const dustMat = trackMat(
      new THREE.MeshBasicMaterial({ color: '#ffd5c2', transparent: true, opacity: 0.28 }),
    );
    const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < dustCount; i++) {
      const a = i * 2.39996;
      const r = 10 + (i % 13) * 1.65;
      const y = ((i * 7) % 19) - 9;
      dummy.position.set(Math.cos(a) * r, y * 0.9, Math.sin(a) * r);
      const s = 0.65 + (i % 4) * 0.25;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      dustMesh.setMatrixAt(i, dummy.matrix);
    }
    dustMesh.instanceMatrix.needsUpdate = true;
    dustMesh.computeBoundingSphere();
    scene.add(dustMesh);

    // Central core beacon (composite 3-part anchor at origin)
    const originGroup = new THREE.Group();
    const coreGeo = trackGeo(new THREE.OctahedronGeometry(0.42, 0));
    const coreMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#ff4d00',
        emissive: '#ff4d00',
        emissiveIntensity: 0.65,
        metalness: 0.35,
        roughness: 0.22,
        clearcoat: 1,
      }),
    );
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    const coreRingGeo = trackGeo(new THREE.TorusGeometry(0.95, 0.018, 12, 48));
    const coreRingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ff8a55',
        metalness: 0.85,
        roughness: 0.25,
        transparent: true,
        opacity: 0.55,
      }),
    );
    const coreRingA = new THREE.Mesh(coreRingGeo, coreRingMat);
    coreRingA.rotation.x = Math.PI / 2.6;
    const coreRingB = new THREE.Mesh(coreRingGeo, coreRingMat);
    coreRingB.rotation.y = Math.PI / 3;
    originGroup.add(coreMesh, coreRingA, coreRingB);
    scene.add(originGroup);

    // Shared geometries for nodes
    const hubCoreGeo = trackGeo(new THREE.IcosahedronGeometry(1, 2));
    const hubCageGeo = trackGeo(new THREE.IcosahedronGeometry(1.32, 1));
    const hubHaloGeo = trackGeo(new THREE.TorusGeometry(1.52, 0.036, 10, 40));
    const hubCapGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 16));
    const paperGeo = trackGeo(new THREE.OctahedronGeometry(1, 0));
    const reportGeo = trackGeo(new THREE.DodecahedronGeometry(1, 0));

    // Shared materials (varied roughness & metalness >= 0.25 contrast)
    const titaniumCageMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#9aa4ba',
        metalness: 0.9,
        roughness: 0.28,
        wireframe: true,
        transparent: true,
        opacity: 0.38,
      }),
    );
    const hubHaloMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ff7a40',
        emissive: '#ff4d00',
        emissiveIntensity: 0.45,
        metalness: 0.85,
        roughness: 0.2,
      }),
    );
    const capMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#d4d8e2',
        metalness: 0.92,
        roughness: 0.18,
      }),
    );

    const interactiveHitTargets: THREE.Object3D[] = [];
    const nodeGroups = new Map<
      string,
      {
        data: Node3DData;
        group: THREE.Group;
        coreMat: THREE.MeshPhysicalMaterial;
        halo?: THREE.Mesh;
        phase: number;
      }
    >();

    // Build all 3D nodes
    layout.nodes.forEach((n, i) => {
      const group = new THREE.Group();
      group.position.copy(n.pos);

      if (n.kind === 'domain') {
        // Composite 4-part Domain Hub: glowing orange core + brushed titanium geodesic cage + spinning halo + polar caps
        const coreMaterial = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: '#ff4d00',
            emissive: '#ff4d00',
            emissiveIntensity: 0.55,
            metalness: 0.25,
            roughness: 0.32,
            clearcoat: 0.9,
          }),
        );
        const core = new THREE.Mesh(hubCoreGeo, coreMaterial);
        core.scale.setScalar(n.baseRadius);
        core.userData.nodeId = n.id;

        const cage = new THREE.Mesh(hubCageGeo, titaniumCageMat);
        cage.scale.setScalar(n.baseRadius);

        const halo = new THREE.Mesh(hubHaloGeo, hubHaloMat);
        halo.scale.setScalar(n.baseRadius);
        halo.rotation.x = Math.PI / 2.2;

        const capTop = new THREE.Mesh(hubCapGeo, capMat);
        capTop.scale.setScalar(n.baseRadius);
        capTop.position.y = n.baseRadius * 1.05;

        const capBot = new THREE.Mesh(hubCapGeo, capMat);
        capBot.scale.setScalar(n.baseRadius);
        capBot.position.y = -n.baseRadius * 1.05;

        // Invisible larger collision proxy for effortless picking
        const hitGeo = trackGeo(new THREE.SphereGeometry(n.baseRadius * 1.85, 10, 10));
        const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
        const hitProxy = new THREE.Mesh(hitGeo, hitMat);
        hitProxy.userData.nodeId = n.id;

        group.add(core, cage, halo, capTop, capBot, hitProxy);
        interactiveHitTargets.push(hitProxy);
        nodeGroups.set(n.id, { data: n, group, coreMat: coreMaterial, halo, phase: i * 0.7 });
      } else {
        const isConflict = n.flagged;
        const isReport = n.kind === 'report';
        const baseColor = isConflict ? '#fb7185' : isReport ? '#7fa4d4' : '#e4e7f0';
        const emissiveColor = isConflict ? '#f43f5e' : isReport ? '#3b82f6' : '#ff6e30';
        const coreMaterial = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: baseColor,
            emissive: emissiveColor,
            emissiveIntensity: isConflict ? 0.85 : isReport ? 0.25 : 0.14,
            metalness: isReport ? 0.55 : 0.72,
            roughness: isConflict ? 0.2 : 0.3,
            clearcoat: 0.75,
          }),
        );
        const mesh = new THREE.Mesh(isReport ? reportGeo : paperGeo, coreMaterial);
        mesh.scale.setScalar(n.baseRadius);
        mesh.userData.nodeId = n.id;

        const hitGeo = trackGeo(new THREE.SphereGeometry(n.baseRadius * 2.2, 8, 8));
        const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
        const hitProxy = new THREE.Mesh(hitGeo, hitMat);
        hitProxy.userData.nodeId = n.id;

        group.add(mesh, hitProxy);
        interactiveHitTargets.push(hitProxy);
        nodeGroups.set(n.id, { data: n, group, coreMat: coreMaterial, phase: i * 0.55 });
      }

      scene.add(group);
    });

    // Build curved QuadraticBezierCurve3 edges & animated photon packets
    const edgeCurves: Array<{ curve: THREE.QuadraticBezierCurve3; conflict: boolean; speed: number; phase: number }> = [];
    const standardLineMat = trackMat(
      new THREE.LineBasicMaterial({
        color: '#ff8a55',
        transparent: true,
        opacity: 0.22,
      }),
    );
    const derivedLineMat = trackMat(
      new THREE.LineBasicMaterial({
        color: '#8ba4c8',
        transparent: true,
        opacity: 0.19,
      }),
    );
    const conflictLineMat = trackMat(
      new THREE.LineBasicMaterial({
        color: '#fb7185',
        transparent: true,
        opacity: 0.78,
      }),
    );

    // Also link domain hubs gently to central origin core
    layout.nodes
      .filter((n) => n.kind === 'domain')
      .forEach((hub, idx) => {
        const mid = hub.pos.clone().multiplyScalar(0.5);
        mid.y += 0.9;
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), mid, hub.pos);
        const pts = curve.getPoints(20);
        const geo = trackGeo(new THREE.BufferGeometry().setFromPoints(pts));
        scene.add(new THREE.Line(geo, standardLineMat));
        edgeCurves.push({ curve, conflict: false, speed: 0.16, phase: idx * 0.21 });
      });

    graph.edges.forEach((edge, idx) => {
      const a = layout.byId.get(edge.source);
      const b = layout.byId.get(edge.target);
      if (!a || !b) return;
      const mid = a.pos.clone().add(b.pos).multiplyScalar(0.5);
      const conflict = edge.relation === 'contradicts';
      mid.y += conflict ? 1.85 : 0.65;
      const curve = new THREE.QuadraticBezierCurve3(a.pos, mid, b.pos);
      const pts = curve.getPoints(conflict ? 26 : 18);
      const geo = trackGeo(new THREE.BufferGeometry().setFromPoints(pts));
      const mat = conflict
        ? conflictLineMat
        : edge.relation === 'derived_from'
        ? derivedLineMat
        : standardLineMat;
      scene.add(new THREE.Line(geo, mat));
      if (conflict || idx % 2 === 0) {
        edgeCurves.push({
          curve,
          conflict,
          speed: conflict ? 0.42 : 0.22,
          phase: (idx * 0.37) % 1,
        });
      }
    });

    // Instanced photon packets moving along edges
    const packetCount = Math.min(48, edgeCurves.length);
    const packetGeo = trackGeo(new THREE.SphereGeometry(0.065, 8, 8));
    const packetMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    const packetMesh = new THREE.InstancedMesh(packetGeo, packetMat, Math.max(1, packetCount));
    packetMesh.frustumCulled = false;
    const orangeColor = new THREE.Color('#ff6e30');
    const roseColor = new THREE.Color('#fb7185');
    for (let i = 0; i < packetCount; i++) {
      packetMesh.setColorAt(i, edgeCurves[i].conflict ? roseColor : orangeColor);
    }
    if (packetMesh.instanceColor) packetMesh.instanceColor.needsUpdate = true;
    if (packetCount > 0) scene.add(packetMesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting state (throttled pointermove + click)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hoveredId: string | null = null;
    let lastRaycastMs = 0;
    let pointerDownPos: { x: number; y: number } | null = null;

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickNodeId = (): string | null => {
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveHitTargets, false);
      if (hits.length === 0) return null;
      return (hits[0].object.userData.nodeId as string | undefined) ?? null;
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycastMs < 36) return;
      lastRaycastMs = now;
      updatePointer(ev);
      const hitId = pickNodeId();
      if (hitId !== hoveredId) {
        hoveredId = hitId;
        renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
        setHovered(hitId ? layout.byId.get(hitId) ?? null : null);
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (!pointerDownPos) return;
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      pointerDownPos = null;
      if (dist > 6) return; // Dragged camera, not a click
      updatePointer(ev);
      const hitId = pickNodeId();
      if (!hitId) return;
      const node = layout.byId.get(hitId);
      if (!node) return;
      if (node.kind === 'domain') {
        selectedDomainRef.current = node.id;
        setSelectedDomain(node);
        // Fly camera smoothly toward the clicked domain hub
        const dir = node.pos.clone().normalize();
        const camDest = node.pos
          .clone()
          .add(dir.multiplyScalar(7.2))
          .add(new THREE.Vector3(0, 3.6, 0));
        cameraGoalRef.current = {
          cam: camDest,
          target: node.pos.clone(),
        };
      } else {
        onOpenNodeRef.current(node.id);
      }
    };

    const onPointerLeave = () => {
      hoveredId = null;
      renderer.domElement.style.cursor = 'grab';
      setHovered(null);
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    // ResizeObserver for crisp container responsiveness
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(260, Math.round(entry.contentRect.width));
      const h = Math.max(260, Math.round(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(mount);

    // Software WebGL fence-sync pacing helper
    let frameId = 0;
    let disposed = false;
    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const domainNodes = layout.nodes.filter((n) => n.kind === 'domain');
    let lastTime = performance.now();
    let elapsed = 0;
    let lastLabelSync = 0;
    const packetDummy = new THREE.Object3D();

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      controls.autoRotate = !isSoftwareGl && !reducedMotion && autoRotateRef.current && !hoveredId;

      // Smooth exponential camera fly-to
      const goal = cameraGoalRef.current;
      if (goal) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, goal.cam.x, 4.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, goal.cam.y, 4.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, goal.cam.z, 4.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, goal.target.x, 5.0, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, goal.target.y, 5.0, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, goal.target.z, 5.0, dt);
        if (
          camera.position.distanceToSquared(goal.cam) < 0.02 &&
          controls.target.distanceToSquared(goal.target) < 0.01
        ) {
          cameraGoalRef.current = null;
        }
      }

      controls.update();

      // Gentle core beacon animation
      if (!reducedMotion) {
        coreMesh.rotation.y += dt * 0.45;
        coreRingA.rotation.z += dt * 0.35;
        coreRingB.rotation.x -= dt * 0.28;
        dustMesh.rotation.y += dt * 0.015;
      }

      // Animate nodes (smooth hover/select scale + subtle orbital breathing)
      nodeGroups.forEach((entry, id) => {
        const isHover = hoveredId === id;
        const isSel = selectedDomainRef.current === id;
        const desiredScale = isHover ? 1.32 : isSel ? 1.18 : 1.0;
        const curScale = THREE.MathUtils.damp(entry.group.scale.x, desiredScale, 9, dt);
        _targetScale.setScalar(curScale);
        entry.group.scale.copy(_targetScale);

        if (!reducedMotion) {
          entry.group.position.y =
            entry.data.pos.y + Math.sin(elapsed * 0.9 + entry.phase) * (entry.data.kind === 'domain' ? 0.14 : 0.09);
          if (entry.halo) {
            entry.halo.rotation.z += dt * (isHover ? 1.6 : 0.45);
          } else {
            entry.group.rotation.y += dt * 0.4;
          }
        }

        const baseEmissive =
          entry.data.kind === 'domain'
            ? 0.55
            : entry.data.flagged
            ? 0.85
            : entry.data.kind === 'report'
            ? 0.25
            : 0.14;
        const targetEmissive = isHover ? 1.45 : isSel ? 1.05 : baseEmissive;
        entry.coreMat.emissiveIntensity = THREE.MathUtils.damp(
          entry.coreMat.emissiveIntensity,
          targetEmissive,
          8,
          dt,
        );
      });

      // Stream photon packets along curved edges
      if (packetCount > 0 && !reducedMotion) {
        for (let i = 0; i < packetCount; i++) {
          const e = edgeCurves[i];
          const t = (elapsed * e.speed + e.phase) % 1;
          e.curve.getPoint(t, _packetPos);
          packetDummy.position.copy(_packetPos);
          packetDummy.scale.setScalar(e.conflict ? 1.35 : 0.9);
          packetDummy.updateMatrix();
          packetMesh.setMatrixAt(i, packetDummy.matrix);
        }
        packetMesh.instanceMatrix.needsUpdate = true;
      }

      renderer.render(scene, camera);

      // Project domain labels to DOM at ~18Hz (clean semantic HTML overlay)
      if (now - lastLabelSync > 55) {
        lastLabelSync = now;
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const nextLabels: ProjectedLabel[] = [];
        for (const d of domainNodes) {
          _proj.copy(d.pos);
          _proj.y += d.baseRadius + 0.72;
          _proj.project(camera);
          if (_proj.z > 1) continue;
          const x = ((_proj.x + 1) / 2) * w;
          const y = ((-_proj.y + 1) / 2) * h;
          const dist = camera.position.distanceTo(d.pos);
          const opacity = THREE.MathUtils.clamp(1.25 - dist / 34, 0.35, 1);
          nextLabels.push({
            id: d.id,
            label: d.label.length > 22 ? `${d.label.slice(0, 21)}…` : d.label,
            x,
            y,
            opacity,
            selected: selectedDomainRef.current === d.id || hoveredId === d.id,
          });
        }
        setLabels(nextLabels);
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      envTarget.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
    };
  }, [layout, graph.edges]);

  return (
    <div
      ref={containerRef}
      className="relative h-[400px] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#0a0c12] sm:h-[460px]"
    >
      {/* Dedicated WebGL mount div */}
      <div
        ref={canvasMountRef}
        className="h-full w-full"
        role="img"
        aria-label={`Interactive 3D knowledge constellation with ${layout.nodes.length} nodes and ${graph.edges.length} links`}
      />

      {/* Semantic depth-faded domain hub labels */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {labels.map((lbl) => (
          <div
            key={lbl.id}
            style={{
              transform: `translate3d(${lbl.x.toFixed(1)}px, ${lbl.y.toFixed(1)}px, 0) translate(-50%, -100%)`,
              opacity: lbl.opacity,
            }}
            className={`absolute left-0 top-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] tracking-tight transition-colors ${
              lbl.selected
                ? 'border border-[#ff4d00]/55 bg-[#12141c]/95 text-white'
                : 'bg-[#0a0c12]/80 text-[#c9cfde]'
            }`}
          >
            {lbl.label}
          </div>
        ))}
      </div>

      {/* Minimal top-left legend (solid/rgba surface — zero backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-3 rounded-lg border border-white/[0.08] bg-[#0d1018]/90 px-2.5 py-1 font-mono text-[10px] text-[#9aa0b0]">
        <span className="flex items-center gap-1.5 text-white">
          <span className="h-2 w-2 rounded-full bg-[#ff4d00]" />
          Domain hub
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rotate-45 bg-[#e4e7f0]" />
          Verified article
        </span>
        <span className="flex items-center gap-1.5 text-[#9ebef0]">
          <span className="h-2 w-2 rounded-sm bg-[#7fa4d4]" />
          Report
        </span>
        <span className="flex items-center gap-1.5 text-rose-400">
          <span className="h-2 w-2 rounded-full bg-rose-400" />
          Conflict
        </span>
      </div>

      {/* Unified bottom control dock (zero backdrop-filter over WebGL) */}
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.09] bg-[#0d1018]/92 px-3 py-2">
        <div className="min-w-0 flex-1 text-[11.5px] text-[#D6DAE6]">
          {hovered ? (
            <span className="block truncate">
              <span className="font-medium text-white">{hovered.label}</span>
              <span className="text-[#8E94A4]"> · {hovered.detail}</span>
            </span>
          ) : selectedDomain ? (
            <span className="block truncate">
              <span className="font-medium text-[#ff6e30]">{selectedDomain.label}</span>
              <span className="text-[#8E94A4]"> · {selectedDomain.detail}</span>
            </span>
          ) : (
            <span className="block truncate text-[#8E94A4]">
              Drag to orbit · Scroll to zoom · Click a domain hub to focus or an article crystal to open
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {selectedDomain?.domain && onQueueDomain && (
            <button
              type="button"
              onClick={() => onQueueDomain(selectedDomain.domain!, selectedDomain.label)}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#ff6e30]/60 bg-[#ff4d00] px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-[#ff5e1a]"
            >
              <Compass className="h-3 w-3" />
              Queue campaign
            </button>
          )}
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#141822] px-2 text-[11px] font-medium text-[#c9cfde] transition-colors hover:border-[#ff4d00]/55 hover:text-white"
            title={autoRotate ? 'Pause orbit rotation' : 'Resume orbit rotation'}
          >
            {autoRotate ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{autoRotate ? 'Orbiting' : 'Paused'}</span>
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#141822] px-2 text-[11px] font-medium text-[#c9cfde] transition-colors hover:border-[#ff4d00]/55 hover:text-white"
            title="Reset 3D camera view"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0a0c12]/95 text-xs text-[#9499A8]">
          WebGL context paused — restoring 3D Knowledge Constellation…
        </div>
      )}
    </div>
  );
};
