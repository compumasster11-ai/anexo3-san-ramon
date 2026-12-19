import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const CREST_URL = '/assets/aistudio/INSIGNIA_db8811a1.png';

interface FloatingItem {
  group: THREE.Group;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  floatAmp: number;
  floatSpeed: number;
  rotSpeedX: number;
  rotSpeedY: number;
  rotSpeedZ: number;
  phase: number;
}

interface ParticleSeed {
  x: number;
  y: number;
  z: number;
  speed: number;
  drift: number;
  phase: number;
  scale: number;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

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

function createProceduralFallbackCrestTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 110, 12, 128, 128, 120);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(1, '#0369a1');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 92px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SR', 128, 132);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrestMedallionGroup(
  crestTexture: THREE.Texture,
  goldMat: THREE.Material,
  celesteMat: THREE.Material,
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] }
): THREE.Group {
  const group = new THREE.Group();

  // Primary silhouette: brushed gold beveled coin body
  const rimGeo = new THREE.CylinderGeometry(1.18, 1.18, 0.14, 48);
  rimGeo.rotateX(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, goldMat);
  group.add(rim);

  // Secondary ring: outer satin celeste collar
  const outerRingGeo = new THREE.TorusGeometry(1.24, 0.055, 16, 48);
  const outerRing = new THREE.Mesh(outerRingGeo, celesteMat);
  group.add(outerRing);

  // Inner recessed white disc
  const discGeo = new THREE.CylinderGeometry(1.06, 1.06, 0.15, 48);
  discGeo.rotateX(Math.PI / 2);
  const discMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.05,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  group.add(disc);

  // Front & back textured emblem faces
  const faceGeo = new THREE.PlaneGeometry(1.52, 1.86);
  const faceMat = new THREE.MeshStandardMaterial({
    map: crestTexture,
    transparent: true,
    roughness: 0.35,
    metalness: 0.08,
    alphaTest: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const frontFace = new THREE.Mesh(faceGeo, faceMat);
  frontFace.position.z = 0.082;
  group.add(frontFace);

  const backFace = new THREE.Mesh(faceGeo, faceMat);
  backFace.position.z = -0.082;
  backFace.rotation.y = Math.PI;
  group.add(backFace);

  // Accent orbital halo around medallion
  const haloGeo = new THREE.TorusGeometry(1.56, 0.018, 12, 64);
  const halo = new THREE.Mesh(haloGeo, goldMat);
  halo.rotation.set(0.35, 0.2, 0);
  group.add(halo);

  disposables.geometries.push(rimGeo, outerRingGeo, discGeo, faceGeo, haloGeo);
  disposables.materials.push(discMat, faceMat);

  return group;
}

function createBookGroup(
  coverColor: number,
  goldMat: THREE.Material,
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] }
): THREE.Group {
  const group = new THREE.Group();

  const coverMat = new THREE.MeshStandardMaterial({
    color: coverColor,
    roughness: 0.55,
    metalness: 0.12,
  });
  const pageMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.85,
    metalness: 0.0,
  });

  // Back cover
  const coverGeo = new THREE.BoxGeometry(1.35, 1.75, 0.08);
  const backCover = new THREE.Mesh(coverGeo, coverMat);
  backCover.position.z = -0.14;
  group.add(backCover);

  // Front cover
  const frontCover = new THREE.Mesh(coverGeo, coverMat);
  frontCover.position.z = 0.14;
  group.add(frontCover);

  // Pages block
  const pagesGeo = new THREE.BoxGeometry(1.24, 1.65, 0.22);
  const pages = new THREE.Mesh(pagesGeo, pageMat);
  pages.position.x = 0.03;
  group.add(pages);

  // Spine
  const spineGeo = new THREE.BoxGeometry(0.12, 1.75, 0.36);
  const spine = new THREE.Mesh(spineGeo, coverMat);
  spine.position.x = -0.66;
  group.add(spine);

  // Gold bookmark ribbon & spine stripe
  const stripeGeo = new THREE.BoxGeometry(0.135, 0.08, 0.38);
  const stripeTop = new THREE.Mesh(stripeGeo, goldMat);
  stripeTop.position.set(-0.66, 0.52, 0);
  group.add(stripeTop);

  const stripeBot = new THREE.Mesh(stripeGeo, goldMat);
  stripeBot.position.set(-0.66, -0.52, 0);
  group.add(stripeBot);

  disposables.geometries.push(coverGeo, pagesGeo, spineGeo, stripeGeo);
  disposables.materials.push(coverMat, pageMat);

  return group;
}

function createOrbitalCrystalGroup(
  goldMat: THREE.Material,
  crystalMat: THREE.Material,
  wireMat: THREE.Material,
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] }
): THREE.Group {
  const group = new THREE.Group();

  // Core faceted celeste crystal
  const coreGeo = new THREE.OctahedronGeometry(0.75, 0);
  const core = new THREE.Mesh(coreGeo, crystalMat);
  group.add(core);

  // Wireframe geometric shell
  const shellGeo = new THREE.IcosahedronGeometry(1.05, 0);
  const shell = new THREE.Mesh(shellGeo, wireMat);
  group.add(shell);

  // Inner metallic orbital ring
  const ring1Geo = new THREE.TorusGeometry(1.22, 0.025, 12, 56);
  const ring1 = new THREE.Mesh(ring1Geo, goldMat);
  ring1.rotation.set(Math.PI / 3, 0.4, 0);
  group.add(ring1);

  // Outer perpendicular ring
  const ring2Geo = new THREE.TorusGeometry(1.42, 0.018, 12, 56);
  const ring2 = new THREE.Mesh(ring2Geo, crystalMat);
  ring2.rotation.set(-Math.PI / 4, 0.8, 0.2);
  group.add(ring2);

  disposables.geometries.push(coreGeo, shellGeo, ring1Geo, ring2Geo);
  return group;
}

export const ThreeBackground: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = false;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdcf1fc);
    scene.fog = new THREE.FogExp2(0xdcf1fc, 0.026);

    const camera = new THREE.PerspectiveCamera(
      46,
      window.innerWidth / window.innerHeight,
      0.1,
      120
    );
    camera.position.set(0, 0.4, 15.5);

    // Studio environment reflections (PMREM + RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Warm/cool balanced institutional lighting
    const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x7dd3fc, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    keyLight.position.set(8, 12, 10);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x0284c7, 0.75);
    rimLight.position.set(-10, -4, -6);
    scene.add(rimLight);

    const disposables: {
      geometries: THREE.BufferGeometry[];
      materials: THREE.Material[];
      textures: THREE.Texture[];
    } = {
      geometries: [],
      materials: [],
      textures: [],
    };

    // Shared PBR materials
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      metalness: 0.9,
      roughness: 0.24,
    });
    const celesteMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      metalness: 0.25,
      roughness: 0.28,
      clearcoat: 0.8,
      clearcoatRoughness: 0.15,
    });
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      metalness: 0.1,
      roughness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x0369a1,
      wireframe: true,
      transparent: true,
      opacity: 0.24,
    });
    disposables.materials.push(goldMat, celesteMat, crystalMat, wireMat);

    // Load real San Ramón crest texture with graceful procedural fallback
    const fallbackTex = createProceduralFallbackCrestTexture();
    disposables.textures.push(fallbackTex);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const crestTexture = fallbackTex;
    const faceMaterialsToUpdate: THREE.MeshStandardMaterial[] = [];

    const floatingItems: FloatingItem[] = [];
    const registerItem = (
      group: THREE.Group,
      x: number,
      y: number,
      z: number,
      scale: number,
      opts: Partial<Omit<FloatingItem, 'group' | 'basePos' | 'baseRot'>> = {}
    ) => {
      group.position.set(x, y, z);
      group.scale.setScalar(scale);
      scene.add(group);
      floatingItems.push({
        group,
        basePos: new THREE.Vector3(x, y, z),
        baseRot: group.rotation.clone(),
        floatAmp: opts.floatAmp ?? 0.35,
        floatSpeed: opts.floatSpeed ?? 0.65,
        rotSpeedX: opts.rotSpeedX ?? 0.08,
        rotSpeedY: opts.rotSpeedY ?? 0.22,
        rotSpeedZ: opts.rotSpeedZ ?? 0.04,
        phase: opts.phase ?? Math.random() * Math.PI * 2,
      });
    };

    const collectFaceMats = (grp: THREE.Group) => {
      grp.traverse((child) => {
        if (
          child instanceof THREE.Mesh &&
          child.material instanceof THREE.MeshStandardMaterial &&
          child.material.map === fallbackTex
        ) {
          faceMaterialsToUpdate.push(child.material);
        }
      });
    };

    // 1. Floating 3D San Ramón Crest Medallions framing left & right flanks
    const leftMedallion = createCrestMedallionGroup(crestTexture, goldMat, celesteMat, disposables);
    leftMedallion.rotation.set(0.12, 0.38, -0.06);
    collectFaceMats(leftMedallion);
    registerItem(leftMedallion, -8.8, 2.3, -1.2, 1.38, {
      floatAmp: 0.42,
      floatSpeed: 0.55,
      rotSpeedX: 0.04,
      rotSpeedY: 0.24,
      rotSpeedZ: 0.02,
      phase: 0.2,
    });

    const rightMedallion = createCrestMedallionGroup(crestTexture, goldMat, celesteMat, disposables);
    rightMedallion.rotation.set(-0.08, -0.45, 0.05);
    collectFaceMats(rightMedallion);
    registerItem(rightMedallion, 8.9, -1.2, -1.8, 1.28, {
      floatAmp: 0.38,
      floatSpeed: 0.62,
      rotSpeedX: 0.05,
      rotSpeedY: -0.22,
      rotSpeedZ: 0.02,
      phase: 2.1,
    });

    const upperBackMedallion = createCrestMedallionGroup(
      crestTexture,
      goldMat,
      celesteMat,
      disposables
    );
    upperBackMedallion.rotation.set(0.08, -0.2, 0.04);
    collectFaceMats(upperBackMedallion);
    registerItem(upperBackMedallion, 5.4, 5.1, -6.5, 1.15, {
      floatAmp: 0.45,
      floatSpeed: 0.45,
      rotSpeedX: 0.03,
      rotSpeedY: 0.18,
      rotSpeedZ: 0.01,
      phase: 4.0,
    });

    // Load actual PNG crest asynchronously and swap onto medallions
    const loader = new THREE.TextureLoader();
    let disposed = false;
    loader.load(
      CREST_URL,
      (tex) => {
        if (disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAniso;
        disposables.textures.push(tex);
        for (const mat of faceMaterialsToUpdate) {
          mat.map = tex;
          mat.needsUpdate = true;
        }
        if (prefersReducedMotion) {
          renderer.render(scene, camera);
        }
      },
      undefined,
      () => {
        // Keep procedural fallback cleanly
      }
    );

    // 2. Floating 3D Academic Books / Folios
    const book1 = createBookGroup(0x0369a1, goldMat, disposables);
    book1.rotation.set(0.45, 0.65, -0.25);
    registerItem(book1, -9.8, -3.2, -2.5, 1.15, {
      floatAmp: 0.36,
      floatSpeed: 0.58,
      rotSpeedX: 0.09,
      rotSpeedY: 0.18,
      rotSpeedZ: 0.05,
      phase: 1.1,
    });

    const book2 = createBookGroup(0x0284c7, goldMat, disposables);
    book2.rotation.set(-0.35, -0.55, 0.28);
    registerItem(book2, 9.6, 3.4, -3.0, 1.1, {
      floatAmp: 0.4,
      floatSpeed: 0.52,
      rotSpeedX: -0.07,
      rotSpeedY: 0.16,
      rotSpeedZ: -0.04,
      phase: 3.4,
    });

    // 3. Floating 3D Orbital Celeste Crystals
    const crystal1 = createOrbitalCrystalGroup(goldMat, crystalMat, wireMat, disposables);
    registerItem(crystal1, -6.2, 5.0, -5.0, 1.05, {
      floatAmp: 0.5,
      floatSpeed: 0.72,
      rotSpeedX: 0.14,
      rotSpeedY: 0.26,
      rotSpeedZ: 0.08,
      phase: 0.7,
    });

    const crystal2 = createOrbitalCrystalGroup(goldMat, crystalMat, wireMat, disposables);
    registerItem(crystal2, 7.6, -4.8, -4.2, 1.0, {
      floatAmp: 0.44,
      floatSpeed: 0.66,
      rotSpeedX: -0.12,
      rotSpeedY: -0.24,
      rotSpeedZ: 0.06,
      phase: 2.8,
    });

    const crystal3 = createOrbitalCrystalGroup(goldMat, crystalMat, wireMat, disposables);
    registerItem(crystal3, -3.8, -5.4, -6.2, 0.9, {
      floatAmp: 0.38,
      floatSpeed: 0.6,
      rotSpeedX: 0.1,
      rotSpeedY: -0.2,
      rotSpeedZ: 0.05,
      phase: 5.0,
    });

    // 4. Flowing Celeste 3D Wave Horizon Mesh
    const waveGeo = new THREE.PlaneGeometry(54, 28, 36, 18);
    waveGeo.rotateX(-Math.PI / 2.25);
    const wavePos = waveGeo.attributes.position as THREE.BufferAttribute;
    const waveBaseY = new Float32Array(wavePos.count);
    for (let i = 0; i < wavePos.count; i++) {
      waveBaseY[i] = wavePos.getY(i);
    }

    const waveMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      roughness: 0.42,
      metalness: 0.18,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
    });
    const waveMesh = new THREE.Mesh(waveGeo, waveMat);
    waveMesh.position.set(0, -6.6, -9);
    scene.add(waveMesh);

    const waveWireMat = new THREE.MeshBasicMaterial({
      color: 0x0284c7,
      wireframe: true,
      transparent: true,
      opacity: 0.14,
    });
    const waveWire = new THREE.Mesh(waveGeo, waveWireMat);
    waveWire.position.set(0, -6.52, -9);
    scene.add(waveWire);

    disposables.geometries.push(waveGeo);
    disposables.materials.push(waveMat, waveWireMat);

    // 5. Instanced Floating Celeste/White/Gold Bokeh Particles
    const particleCount = 56;
    const pGeo = new THREE.SphereGeometry(0.11, 10, 10);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.15,
      transparent: true,
      opacity: 0.72,
    });
    const particles = new THREE.InstancedMesh(pGeo, pMat, particleCount);
    particles.frustumCulled = false;

    const seeds: ParticleSeed[] = [];
    const palette = [0x38bdf8, 0x0284c7, 0xffffff, 0xfde68a];
    for (let i = 0; i < particleCount; i++) {
      const seed: ParticleSeed = {
        x: (Math.random() - 0.5) * 30,
        y: (Math.random() - 0.5) * 16,
        z: -1.5 - Math.random() * 14,
        speed: 0.2 + Math.random() * 0.42,
        drift: 0.25 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
        scale: 0.55 + Math.random() * 1.45,
      };
      seeds.push(seed);
      _dummy.position.set(seed.x, seed.y, seed.z);
      _dummy.scale.setScalar(seed.scale);
      _dummy.updateMatrix();
      particles.setMatrixAt(i, _dummy.matrix);
      _color.setHex(palette[i % palette.length]);
      particles.setColorAt(i, _color);
    }
    particles.instanceMatrix.needsUpdate = true;
    if (particles.instanceColor) particles.instanceColor.needsUpdate = true;
    scene.add(particles);
    disposables.geometries.push(pGeo);
    disposables.materials.push(pMat);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Subtle pointer parallax
    let targetPointerX = 0;
    let targetPointerY = 0;
    let currentCamX = 0;
    let currentCamY = 0.4;

    const handlePointerMove = (e: PointerEvent) => {
      targetPointerX = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      targetPointerY = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      const w = window.innerWidth;
      const h = Math.max(window.innerHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      if (prefersReducedMotion) {
        renderer.render(scene, camera);
      }
    };
    window.addEventListener('resize', handleResize);

    // Animation loop with software WebGL pacing
    let frameId = 0;
    const clock = new THREE.Clock();
    let elapsed = 0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const updateWave = (t: number) => {
      for (let i = 0; i < wavePos.count; i++) {
        const x = wavePos.getX(i);
        const z = wavePos.getZ(i);
        const y =
          waveBaseY[i] +
          Math.sin(x * 0.18 + t * 0.7) * 0.75 +
          Math.cos(z * 0.24 + t * 0.55) * 0.55;
        wavePos.setY(i, y);
      }
      wavePos.needsUpdate = true;
      waveGeo.computeVertexNormals();
    };

    const renderFrame = (dt: number) => {
      elapsed += dt;

      // Camera smooth parallax damping
      currentCamX = THREE.MathUtils.damp(currentCamX, targetPointerX * 1.15, 2.2, dt);
      currentCamY = THREE.MathUtils.damp(currentCamY, 0.4 - targetPointerY * 0.75, 2.2, dt);
      camera.position.x = currentCamX;
      camera.position.y = currentCamY;
      camera.lookAt(0, 0, -3);

      // Animate composite 3D items
      for (let i = 0; i < floatingItems.length; i++) {
        const item = floatingItems[i];
        item.group.position.y =
          item.basePos.y + Math.sin(elapsed * item.floatSpeed + item.phase) * item.floatAmp;
        item.group.position.x =
          item.basePos.x + Math.cos(elapsed * item.floatSpeed * 0.65 + item.phase) * 0.18;
        item.group.rotation.x = item.baseRot.x + Math.sin(elapsed * 0.4 + item.phase) * 0.12;
        item.group.rotation.y = item.baseRot.y + elapsed * item.rotSpeedY;
        item.group.rotation.z = item.baseRot.z + Math.cos(elapsed * 0.35 + item.phase) * 0.08;
      }

      // Animate horizon wave
      updateWave(elapsed);

      // Animate instanced floating bokeh particles
      for (let i = 0; i < particleCount; i++) {
        const seed = seeds[i];
        const yRange = 18;
        const wrappedY = ((((seed.y + elapsed * seed.speed + 9) % yRange) + yRange) % yRange) - 9;
        const x = seed.x + Math.sin(elapsed * 0.45 + seed.phase) * seed.drift;
        _dummy.position.set(x, wrappedY, seed.z);
        _dummy.scale.setScalar(seed.scale * (0.9 + Math.sin(elapsed * 1.3 + seed.phase) * 0.14));
        _dummy.updateMatrix();
        particles.setMatrixAt(i, _dummy.matrix);
      }
      particles.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);
    };

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.08);
      renderFrame(dt);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (prefersReducedMotion) {
      updateWave(0.8);
      renderer.render(scene, camera);
    } else {
      tick();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      envTarget.dispose();
      for (const g of disposables.geometries) g.dispose();
      for (const m of disposables.materials) m.dispose();
      for (const t of disposables.textures) t.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden print:hidden"
    />
  );
};
