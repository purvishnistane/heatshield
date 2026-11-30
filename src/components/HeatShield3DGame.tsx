import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Droplets,
  Gamepad2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Umbrella,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import type { SiteRecord } from '../types/heatshield';
import {
  createInitialGameState,
  stepHeatGame,
  type DeployTool,
  type HeatGameState,
} from '../utils/heatGameEngine';

interface HeatShield3DGameProps {
  sites: SiteRecord[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  autostartFullscreen?: boolean;
}

function createYardGroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d6c6ae';
    ctx.fillRect(0, 0, 512, 512);

    // Concrete slab grid lines
    ctx.strokeStyle = 'rgba(100, 88, 74, 0.25)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    // Fine aggregate speckle
    for (let i = 0; i < 900; i += 1) {
      const x = (i * 73) % 512;
      const y = (i * 137) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(120, 100, 80, 0.16)' : 'rgba(255, 245, 225, 0.18)';
      ctx.fillRect(x, y, 2, 2);
    }

    // Safety yellow lane markings
    ctx.strokeStyle = 'rgba(234, 179, 8, 0.55)';
    ctx.setLineDash([18, 14]);
    ctx.lineWidth = 6;
    ctx.strokeRect(26, 26, 460, 460);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function buildWorkerCrewGroup(colorHex: number): THREE.Group {
  const group = new THREE.Group();

  // Safety ring telegraph around crew
  const ringGeo = new THREE.RingGeometry(1.5, 1.85, 28);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.78,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.name = 'heatRing';
  group.add(ring);

  // Two stylized articulated worker figures
  const offsets = [-0.55, 0.55];
  const vestMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.55, metalness: 0.1 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xa16b47, roughness: 0.75 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.15 });
  const pantMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.8 });

  offsets.forEach((ox, idx) => {
    const worker = new THREE.Group();
    worker.position.set(ox, 0, idx === 0 ? -0.2 : 0.25);

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.85, 0.32), pantMat);
    legs.position.y = 0.42;
    legs.castShadow = true;
    worker.add(legs);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.36), vestMat);
    torso.position.y = 1.22;
    torso.castShadow = true;
    worker.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), skinMat);
    head.position.y = 1.8;
    worker.add(head);

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      helmetMat,
    );
    helmet.position.y = 1.84;
    worker.add(helmet);

    group.add(worker);
  });

  return group;
}

function buildTowerCraneGroup(): THREE.Group {
  const crane = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.55 });
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.7, metalness: 0.35 });

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.8, 3.2), baseMat);
  plinth.position.y = 0.4;
  crane.add(plinth);

  const mast = new THREE.Mesh(new THREE.BoxGeometry(1.1, 11.5, 1.1), steelMat);
  mast.position.y = 6.2;
  mast.castShadow = true;
  crane.add(mast);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 1.5), baseMat);
  cab.position.set(0, 12.2, 0.3);
  crane.add(cab);

  const jib = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.65, 0.75), steelMat);
  jib.position.set(2.4, 12.7, 0);
  jib.castShadow = true;
  crane.add(jib);

  const counterweight = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.1, 1.2), baseMat);
  counterweight.position.set(-3.2, 12.5, 0);
  crane.add(counterweight);

  return crane;
}

function buildSafetyRoverGroup(): THREE.Group {
  const rover = new THREE.Group();
  const chassisMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.35, metalness: 0.3 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.6, metalness: 0.4 });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.85,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.55, 1.55), chassisMat);
  body.position.y = 0.5;
  body.castShadow = true;
  rover.add(body);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.9), trimMat);
  canopy.position.y = 0.96;
  rover.add(canopy);

  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.25, 12), beaconMat);
  beacon.position.y = 1.28;
  rover.add(beacon);

  const wheelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.22, 14);
  const wheelOffsets: Array<[number, number]> = [
    [-0.68, -0.52],
    [0.68, -0.52],
    [-0.68, 0.52],
    [0.68, 0.52],
  ];
  for (const [wx, wz] of wheelOffsets) {
    const w = new THREE.Mesh(wheelGeo, trimMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.26, wz);
    rover.add(w);
  }

  return rover;
}

function buildShadeCanopyProp(): THREE.Group {
  const g = new THREE.Group();
  const tarpMat = new THREE.MeshStandardMaterial({
    color: 0x059669,
    roughness: 0.55,
    transparent: true,
    opacity: 0.9,
  });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x44403c, metalness: 0.5 });

  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 3.4), tarpMat);
  roof.position.y = 2.7;
  roof.castShadow = true;
  g.add(roof);

  const corners: Array<[number, number]> = [
    [-1.5, -1.5],
    [1.5, -1.5],
    [-1.5, 1.5],
    [1.5, 1.5],
  ];
  for (const [cx, cz] of corners) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.7, 8), poleMat);
    pole.position.set(cx, 1.35, cz);
    g.add(pole);
  }
  return g;
}

function buildWaterCoolerProp(): THREE.Group {
  const g = new THREE.Group();
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.35 });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.52, 1.2, 16), drumMat);
  drum.position.y = 0.6;
  drum.castShadow = true;
  g.add(drum);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.57, 0.57, 0.14, 16), lidMat);
  lid.position.y = 1.24;
  g.add(lid);
  return g;
}

export function HeatShield3DGame({
  sites,
  selectedSiteId,
  onSelectSite,
  autostartFullscreen = false,
}: HeatShield3DGameProps) {
  const activeSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? sites[0],
    [sites, selectedSiteId],
  );

  const [isFullscreen, setIsFullscreen] = useState(autostartFullscreen);
  const [muted, setMuted] = useState(false);
  const [hudState, setHudState] = useState<HeatGameState>(() => {
    const initial = createInitialGameState(activeSite?.ambientTempC ?? 43.4);
    if (autostartFullscreen) {
      initial.phase = 'playing';
    }
    return initial;
  });

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const gameStateRef = useRef<HeatGameState>(hudState);
  const mutedRef = useRef<boolean>(muted);
  mutedRef.current = muted;

  const keysRef = useRef<Record<string, boolean>>({});
  const pendingActionRef = useRef<boolean>(false);
  const pendingToolRef = useRef<DeployTool | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const playSound = useCallback((kind: 'deploy' | 'alert' | 'victory') => {
    if (mutedRef.current) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime;
      if (kind === 'deploy') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(780, now + 0.12);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.start(now);
        osc.stop(now + 0.15);
      } else if (kind === 'alert') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.linearRampToValueAtTime(220, now + 0.25);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.start(now);
        osc.stop(now + 0.29);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523, now);
        osc.frequency.setValueAtTime(659, now + 0.1);
        osc.frequency.setValueAtTime(784, now + 0.2);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.start(now);
        osc.stop(now + 0.4);
      }
    } catch {
      // Ignore audio errors when autoplay is blocked.
    }
  }, []);

  const startGame = useCallback(() => {
    const fresh = createInitialGameState(activeSite?.ambientTempC ?? 43.4);
    fresh.phase = 'playing';
    gameStateRef.current = fresh;
    setHudState(fresh);
    setIsFullscreen(true);
  }, [activeSite?.ambientTempC]);

  const togglePause = useCallback(() => {
    const cur = gameStateRef.current;
    if (cur.phase === 'playing') {
      const paused = { ...cur, phase: 'paused' as const };
      gameStateRef.current = paused;
      setHudState(paused);
    } else if (cur.phase === 'paused') {
      const resumed = { ...cur, phase: 'playing' as const };
      gameStateRef.current = resumed;
      setHudState(resumed);
    }
  }, []);

  const exitFullscreenGame = useCallback(() => {
    const cur = gameStateRef.current;
    const reset = createInitialGameState(activeSite?.ambientTempC ?? 43.4);
    reset.phase = cur.phase === 'playing' ? 'title' : cur.phase;
    gameStateRef.current = reset;
    setHudState(reset);
    setIsFullscreen(false);
    delete document.body.dataset.state;
  }, [activeSite?.ambientTempC]);

  // Mirror game state cleanly on document.body.dataset.state during fullscreen play
  useEffect(() => {
    if (!isFullscreen) {
      delete document.body.dataset.state;
      return;
    }
    const mapped =
      hudState.phase === 'victory' ? 'gameover' : hudState.phase;
    document.body.dataset.state = mapped;
    return () => {
      delete document.body.dataset.state;
    };
  }, [isFullscreen, hudState.phase]);

  // Keyboard bindings for 3D Field Game
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const key = e.key.toLowerCase();
      keysRef.current[key] = true;

      if (key === 'm') {
        setMuted((prev) => !prev);
      }
      if (key === '1') pendingToolRef.current = 'shade';
      if (key === '2') pendingToolRef.current = 'water';
      if (key === '3') pendingToolRef.current = 'whistle';

      if (key === ' ' || key === 'enter') {
        const phase = gameStateRef.current.phase;
        if (isFullscreen && phase === 'title') {
          e.preventDefault();
          startGame();
        } else if (phase === 'playing' && key === ' ') {
          e.preventDefault();
          pendingActionRef.current = true;
        }
      }

      if (key === 'escape' || key === 'p') {
        if (isFullscreen && (gameStateRef.current.phase === 'playing' || gameStateRef.current.phase === 'paused')) {
          e.preventDefault();
          togglePause();
        }
      }
    }

    function onKeyUp(e: KeyboardEvent) {
      keysRef.current[e.key.toLowerCase()] = false;
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isFullscreen, startGame, togglePause]);

  // Three.js Scene + Render Loop
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const width = Math.max(320, host.clientWidth || 960);
    const height = Math.max(280, host.clientHeight || 520);

    // Detect software GL (SwiftShader in headless verification)
    const probeCanvas = document.createElement('canvas');
    const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    let isSoftwareGl = false;
    if (probeGl) {
      const dbg = probeGl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const rendererStr = String(probeGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rendererStr);
      }
    }

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xfde68a);
    scene.fog = new THREE.FogExp2(0xfef3c7, 0.015);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.55;

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 160);
    camera.position.set(0, 18, 22);
    camera.lookAt(0, 0, 0);

    // Three-point outdoor Ahmedabad afternoon lighting
    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x92400e, 0.85);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7ed, 2.2);
    sun.position.set(16, 26, 12);
    sun.castShadow = !isSoftwareGl;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 70;
    const d = 18;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    scene.add(sun);

    // Ground slab
    const groundTex = createYardGroundTexture();
    groundTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const groundGeo = new THREE.PlaneGeometry(34, 34);
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.88,
      metalness: 0.04,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Landmark Tower Crane at back corner
    const crane = buildTowerCraneGroup();
    crane.position.set(-11, 0, -11);
    scene.add(crane);

    // Perimeter safety barriers
    const barrierGeo = new THREE.BoxGeometry(3.5, 0.7, 0.45);
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.5 });
    for (let i = -12; i <= 12; i += 6) {
      const bTop = new THREE.Mesh(barrierGeo, barrierMat);
      bTop.position.set(i, 0.35, -15.6);
      scene.add(bTop);
      const bBot = new THREE.Mesh(barrierGeo, barrierMat);
      bBot.position.set(i, 0.35, 15.6);
      scene.add(bBot);
    }

    // Player Safety Rover
    const rover = buildSafetyRoverGroup();
    scene.add(rover);

    // Crew Groups synced to crew IDs
    const crewMeshes: Record<string, THREE.Group> = {};
    const crewColors = [0xf97316, 0xf59e0b, 0x84cc16, 0x10b981];
    gameStateRef.current.crews.forEach((crew, idx) => {
      const g = buildWorkerCrewGroup(crewColors[idx % crewColors.length]);
      g.position.set(crew.x, 0, crew.z);
      scene.add(g);
      crewMeshes[crew.id] = g;
    });

    // Dynamic props pool
    const propMeshes: Record<string, THREE.Group> = {};

    // Pooled InstancedMesh heat shimmer / cooling particles (48 particles)
    const PARTICLE_COUNT = 48;
    const particleGeo = new THREE.OctahedronGeometry(0.16, 0);
    const particleMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.55,
    });
    const particles = new THREE.InstancedMesh(particleGeo, particleMat, PARTICLE_COUNT);
    scene.add(particles);
    const dummy = new THREE.Object3D();

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const clickTarget = new THREE.Vector3();
    let clickMoveActive = false;

    function handlePointerDown(ev: PointerEvent) {
      if (gameStateRef.current.phase !== 'playing') return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(ground);
      if (hits.length > 0) {
        clickTarget.copy(hits[0].point);
        clickMoveActive = true;
      }
    }
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);

    function handleResize() {
      if (!host) return;
      const w = Math.max(320, host.clientWidth);
      const h = Math.max(280, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', handleResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let rafId = 0;
    let lastTime = performance.now();
    let hudSyncAccum = 0;
    let disposed = false;

    const afterDraw = (cb: FrameRequestCallback) => {
      if (disposed) return;
      rafId = requestAnimationFrame(cb);
    };

    function tick(now: number) {
      if (disposed) return;
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;

      const cur = gameStateRef.current;

      if (cur.phase === 'playing') {
        let moveX = 0;
        let moveZ = 0;
        if (keysRef.current['w'] || keysRef.current['arrowup']) moveZ -= 1;
        if (keysRef.current['s'] || keysRef.current['arrowdown']) moveZ += 1;
        if (keysRef.current['a'] || keysRef.current['arrowleft']) moveX -= 1;
        if (keysRef.current['d'] || keysRef.current['arrowright']) moveX += 1;

        if (moveX !== 0 || moveZ !== 0) {
          clickMoveActive = false;
        } else if (clickMoveActive) {
          const dx = clickTarget.x - cur.playerX;
          const dz = clickTarget.z - cur.playerZ;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.4) {
            clickMoveActive = false;
          } else {
            moveX = dx / dist;
            moveZ = dz / dist;
          }
        }

        const selectTool = pendingToolRef.current ?? undefined;
        pendingToolRef.current = null;
        const triggerAction = pendingActionRef.current;
        pendingActionRef.current = false;

        const { next, deployed, collapsedCrewId } = stepHeatGame(cur, rawDt, {
          moveX,
          moveZ,
          selectTool,
          triggerAction,
        });
        gameStateRef.current = next;

        if (deployed) playSound('deploy');
        if (collapsedCrewId) playSound('alert');
        if (next.phase === 'victory') playSound('victory');

        hudSyncAccum += Math.min(rawDt, 0.05);
        if (hudSyncAccum >= 0.1 || next.phase !== cur.phase || deployed || collapsedCrewId) {
          hudSyncAccum = 0;
          setHudState(next);
        }
      } else {
        // Gentle orbital showcase camera in Title / Twin Inspection mode
        const angle = now * 0.00018;
        camera.position.set(Math.sin(angle) * 23, 16, Math.cos(angle) * 23);
        camera.lookAt(0, 1, 0);
      }

      const activeState = gameStateRef.current;

      // Sync Rover transform & camera follow when playing
      rover.position.set(activeState.playerX, 0, activeState.playerZ);
      if (activeState.phase === 'playing') {
        camera.position.lerp(
          new THREE.Vector3(activeState.playerX * 0.45, 18.5, activeState.playerZ * 0.45 + 21),
          0.08,
        );
        camera.lookAt(activeState.playerX * 0.35, 0.5, activeState.playerZ * 0.35);
      }

      // Sync Crew stress colors
      activeState.crews.forEach((crew) => {
        const g = crewMeshes[crew.id];
        if (!g) return;
        const ring = g.getObjectByName('heatRing') as THREE.Mesh | undefined;
        if (ring && ring.material instanceof THREE.MeshBasicMaterial) {
          if (crew.exhausted) {
            ring.material.color.setHex(0x64748b);
          } else if (crew.heat >= 72) {
            ring.material.color.setHex(0xdc2626);
          } else if (crew.heat >= 45 || crew.hazard !== 'none') {
            ring.material.color.setHex(0xf97316);
          } else {
            ring.material.color.setHex(0x10b981);
          }
          const pulse = crew.hazard !== 'none' ? 1 + Math.sin(now * 0.009) * 0.12 : 1;
          ring.scale.set(pulse, pulse, 1);
        }
        g.scale.y = crew.exhausted ? 0.45 : 1;
      });

      // Sync deployed props
      const activeIds = new Set(activeState.props.map((p) => p.id));
      for (const id of Object.keys(propMeshes)) {
        if (!activeIds.has(id)) {
          scene.remove(propMeshes[id]);
          delete propMeshes[id];
        }
      }
      for (const p of activeState.props) {
        if (!propMeshes[p.id]) {
          const propGroup = p.kind === 'shade' ? buildShadeCanopyProp() : buildWaterCoolerProp();
          propGroup.position.set(p.x, 0, p.z);
          scene.add(propGroup);
          propMeshes[p.id] = propGroup;
        }
      }

      // Animate heat particles
      for (let i = 0; i < PARTICLE_COUNT; i += 1) {
        const px = ((i * 7.3) % 28) - 14;
        const pz = ((i * 11.7) % 28) - 14;
        const py = ((now * 0.0012 + i * 0.45) % 4.5) + 0.3;
        dummy.position.set(px, py, pz);
        dummy.rotation.y = now * 0.002 + i;
        dummy.updateMatrix();
        particles.setMatrixAt(i, dummy.matrix);
      }
      particles.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);
      afterDraw(tick);
    }

    afterDraw(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
      groundTex.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [isFullscreen, playSound]);

  return (
    <div className={isFullscreen ? 'fixed inset-0 z-50 bg-stone-950' : 'space-y-4'}>
      {/* Embedded Tab Header when not fullscreen */}
      {!isFullscreen && (
        <section className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              3D Site Digital Twin & Field Safety Simulator
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Interactive Three.js simulation of {activeSite?.name} ({activeSite?.ambientTempC}°C ambient). Deploy shade canopies, ORS hydration, and rest breaks before heat exhaustion hits crews.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select site climate for 3D simulator"
              value={activeSite?.id ?? ''}
              onChange={(e) => onSelectSite(e.target.value)}
              className="rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs font-medium text-stone-900 focus:border-orange-500 focus:outline-none"
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.ambientTempC}°C)
                </option>
              ))}
            </select>
            <button
              type="button"
              data-start="true"
              onClick={startGame}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 whitespace-nowrap"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Launch Full-Viewport Game</span>
            </button>
          </div>
        </section>
      )}

      {/* 3D Canvas Viewport */}
      <div
        className={
          isFullscreen
            ? 'relative h-screen w-screen overflow-hidden bg-stone-950'
            : 'relative h-[540px] w-full overflow-hidden rounded-2xl border border-stone-300/80 bg-stone-900 shadow-lg'
        }
      >
        <div ref={canvasHostRef} className="h-full w-full" />

        {/* Title Screen Overlay */}
        {hudState.phase === 'title' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-stone-950/72 p-6 text-center text-white backdrop-blur-sm">
            <div className="max-w-md space-y-5">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-orange-400/50 bg-orange-600/20">
                <svg
                  viewBox="0 0 48 48"
                  className="h-10 w-10 text-orange-400"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M24 5L39 11V22C39 32.5 32.5 40.5 24 43.5C15.5 40.5 9 32.5 9 22V11L24 5Z"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    fill="rgba(234,88,12,0.22)"
                  />
                  <circle cx="24" cy="23" r="6" fill="#fb923c" />
                </svg>
              </div>
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-orange-400">
                  Field Operations Simulator
                </div>
                <h3 className="mt-1 font-display text-3xl font-bold tracking-tight text-white">
                  HeatShield Rescue 3D
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-stone-300">
                  Pilot the Safety Rover across an active worksite yard during a {hudState.ambientTempC}°C heatwave. Intercept solar spikes, depleted water tanks, and overwork spirals for 75 seconds.
                </p>
              </div>

              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  data-start="true"
                  onClick={startGame}
                  className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-orange-500 whitespace-nowrap"
                >
                  <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                  <span>Start Shift Simulation</span>
                </button>
                {isFullscreen && (
                  <button
                    type="button"
                    onClick={exitFullscreenGame}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-stone-600 bg-stone-900/90 px-4 py-2.5 text-xs font-medium text-stone-200 hover:bg-stone-800 whitespace-nowrap"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Exit</span>
                  </button>
                )}
              </div>

              <p className="font-mono text-[11px] text-stone-400">
                WASD / Click Move · 1 Shade · 2 Water · 3 Whistle · Space Deploy · Esc Pause
              </p>
            </div>
          </div>
        )}

        {/* Active Playing HUD */}
        {hudState.phase === 'playing' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4">
            {/* Minimal Corner Telemetry Strips */}
            <div className="flex items-start justify-between gap-4">
              <div className="rounded-xl border border-stone-700/70 bg-stone-950/80 px-3.5 py-2 text-white backdrop-blur-md">
                <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                  <span>
                    <span className="text-stone-400">SCORE </span>
                    <span className="font-bold text-orange-400">{hudState.score}</span>
                  </span>
                  <span>
                    <span className="text-stone-400">COMPLIANCE </span>
                    <span className="font-bold text-emerald-400">{hudState.compliancePct}%</span>
                  </span>
                  <span>
                    <span className="text-stone-400">SHIFT </span>
                    <span className="font-bold text-white">
                      {Math.max(0, Math.ceil(hudState.shiftDurationSeconds - hudState.elapsedSeconds))}s
                    </span>
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-stone-300">{hudState.lastEventText}</div>
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute sound' : 'Mute sound'}
                  className="rounded-xl border border-stone-700/80 bg-stone-950/80 p-2 text-stone-200 backdrop-blur-md hover:bg-stone-800"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={togglePause}
                  aria-label="Pause game"
                  className="rounded-xl border border-stone-700/80 bg-stone-950/80 p-2 text-stone-200 backdrop-blur-md hover:bg-stone-800"
                >
                  <Pause className="h-4 w-4" />
                </button>
                {isFullscreen && (
                  <button
                    type="button"
                    onClick={exitFullscreenGame}
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-700/80 bg-stone-950/80 px-2.5 py-1.5 text-xs font-medium text-stone-200 backdrop-blur-md hover:bg-stone-800"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Dashboard</span>
                  </button>
                )}
              </div>
            </div>

            {/* Bottom Corner Crew Status + Compact Action Bar */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {hudState.crews.map((crew) => (
                  <div
                    key={crew.id}
                    className="w-36 rounded-xl border border-stone-700/70 bg-stone-950/80 px-2.5 py-1.5 text-[11px] text-white backdrop-blur-md"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span className="truncate">{crew.label}</span>
                      <span
                        className={`font-mono ${
                          crew.exhausted
                            ? 'text-stone-400'
                            : crew.heat >= 70
                              ? 'text-red-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {crew.exhausted ? 'DOWN' : `${Math.round(crew.heat)}%`}
                      </span>
                    </div>
                    <div className="mt-1 flex justify-between font-mono text-[10px] text-stone-400">
                      <span>H2O {Math.round(crew.hydration)}%</span>
                      <span>
                        {crew.hazard === 'solar_spike'
                          ? 'SOLAR!'
                          : crew.hazard === 'water_depletion'
                            ? 'DRY!'
                            : crew.hazard === 'overwork_spiral'
                              ? 'REST!'
                              : 'OK'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-stone-700/80 bg-stone-950/85 p-1.5 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => {
                    pendingToolRef.current = 'shade';
                    pendingActionRef.current = true;
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    hudState.selectedTool === 'shade'
                      ? 'bg-orange-600 text-white'
                      : 'text-stone-200 hover:bg-stone-800'
                  }`}
                >
                  <Umbrella className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>[1] Shade</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pendingToolRef.current = 'water';
                    pendingActionRef.current = true;
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    hudState.selectedTool === 'water'
                      ? 'bg-amber-600 text-white'
                      : 'text-stone-200 hover:bg-stone-800'
                  }`}
                >
                  <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>[2] ORS</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pendingToolRef.current = 'whistle';
                    pendingActionRef.current = true;
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    hudState.selectedTool === 'whistle'
                      ? 'bg-emerald-600 text-white'
                      : 'text-stone-200 hover:bg-stone-800'
                  }`}
                >
                  <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>[3] Break</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pause / Victory / Game Over Modal */}
        {(hudState.phase === 'paused' ||
          hudState.phase === 'victory' ||
          hudState.phase === 'gameover') && (
          <div className="absolute inset-0 flex items-center justify-center bg-stone-950/78 p-6 text-center text-white backdrop-blur-sm">
            <div className="w-full max-w-sm space-y-4 rounded-2xl border border-stone-700/80 bg-stone-900/90 p-6 backdrop-blur-md">
              <Shield className="mx-auto h-8 w-8 text-orange-400" aria-hidden="true" />
              <h3 className="font-display text-xl font-bold">
                {hudState.phase === 'paused'
                  ? 'Shift Paused'
                  : hudState.phase === 'victory'
                    ? 'Shift Complete — Crews Protected'
                    : 'Heatwave Incident — Shift Halted'}
              </h3>
              <p className="text-xs text-stone-300">
                Final Score: <span className="font-mono font-bold text-orange-400">{hudState.score}</span> · Compliance:{' '}
                <span className="font-mono font-bold text-emerald-400">{hudState.compliancePct}%</span> · Interventions:{' '}
                <span className="font-mono font-bold">{hudState.interventionsCount}</span>
              </p>

              <div className="flex flex-col gap-2 pt-2">
                {hudState.phase === 'paused' ? (
                  <button
                    type="button"
                    onClick={togglePause}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-500"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Resume Shift</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={startGame}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-500"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{hudState.phase === 'paused' ? 'Restart Shift' : 'Play Again'}</span>
                </button>
                {isFullscreen && (
                  <button
                    type="button"
                    onClick={exitFullscreenGame}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-stone-600 bg-stone-800 px-4 py-2 text-xs font-medium text-stone-200 hover:bg-stone-700"
                  >
                    <span>Return to HeatShield Dashboard</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
