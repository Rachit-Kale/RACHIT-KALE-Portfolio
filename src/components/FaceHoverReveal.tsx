import { useEffect, useRef, useState, CSSProperties } from "react";
import * as THREE from "three";

export interface FaceHoverRevealProps {
    src: string;
    alt?: string;
    /** Visual look outside the hover reveal: 'color' shows natural muted portrait, 'halftone' shows light editorial dots */
    baseMode?: "color" | "halftone";
    /** Radius of the main reveal lens in normalized height units */
    revealRadius?: number;
    /** Intensity of subtle film grain inside the revealed grayscale portrait */
    grain?: number;
    /** Optional bottom gradient fade for mobile composition */
    bottomFade?: boolean;
    /** Enable gentle 3D tilt/parallax response to cursor movement */
    tilt3D?: boolean;
    className?: string;
    style?: CSSProperties;
}

const TRAIL_COUNT = 5;

const VERTEX_SHADER = /* glsl */ `
  uniform vec2 uMouse;
  uniform vec2 uVelocity;
  uniform float uHover;
  uniform float uTime;
  uniform float uTilt;

  varying vec2 vUv;
  varying float vElevation;

  void main() {
    vUv = uv;
    vec3 pos = position;

    // Smooth proximity bulge toward the camera under the cursor
    float dist = distance(uv, uMouse);
    float bulge = exp(-dist * dist * 11.0) * uHover;

    // Pin bottom edge so cutout portrait stays grounded
    float pin = smoothstep(0.0, 0.28, uv.y);

    // Subtle organic breathing motion
    float breathe = sin(uTime * 1.1 + uv.y * 2.5) * 0.004 * uHover;

    float zOffset = (bulge * 0.095 + breathe) * pin * uTilt;
    pos.z += zOffset;

    // Very gentle horizontal/vertical shear following velocity
    pos.xy += uVelocity * bulge * 0.018 * pin * uTilt;

    vElevation = bulge * pin;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uTexture;
  uniform vec2 uResolution;
  uniform vec2 uImageSize;
  uniform vec2 uMouse;
  uniform vec2 uVelocity;
  uniform vec2 uTrail[${TRAIL_COUNT}];
  uniform float uTrailStrength[${TRAIL_COUNT}];
  uniform float uHover;
  uniform float uTime;
  uniform float uRevealRadius;
  uniform int uBaseMode;
  uniform float uGrain;
  uniform float uBottomFade;

  varying vec2 vUv;
  varying float vElevation;

  // Hash & smooth 2D value noise for organic liquid mask edge
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.02;
      a *= 0.5;
    }
    return v;
  }

  // Polynomial smooth min for liquid-like merging of cursor trail blobs
  float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
    return min(a, b) - h * h * k * 0.25;
  }

  // Exact match to CSS object-cover object-top (flipY = true)
  vec2 coverTopUv(vec2 uv) {
    float ia = uImageSize.x / max(uImageSize.y, 1.0);
    float pa = uResolution.x / max(uResolution.y, 1.0);
    if (pa > ia) {
      float scaleY = ia / pa;
      return vec2(uv.x, 1.0 - (1.0 - uv.y) * scaleY);
    } else {
      float scaleX = pa / ia;
      return vec2((uv.x - 0.5) * scaleX + 0.5, uv.y);
    }
  }

  // Cinematic Leica-inspired grayscale grading
  vec3 toCinematicGray(vec3 rgb, vec2 uv) {
    // Rich skin-flattering luminance weights
    float lum = dot(rgb, vec3(0.26, 0.59, 0.15));

    // Gentle S-curve contrast without crushing shadows to black
    float sCurve = mix(lum, lum * lum * (3.0 - 2.0 * lum), 0.62);
    float graded = clamp(mix(0.035, 0.99, sCurve), 0.0, 1.0);

    // Subtle cool-silver selenium darkroom tint
    vec3 silver = graded * vec3(0.985, 0.992, 1.012);

    // Delicate studio key-light falloff around cursor
    float lightDist = length((uv - uMouse) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0));
    float keyLight = 1.0 + exp(-lightDist * lightDist * 6.5) * 0.095 * uHover;
    silver *= keyLight;

    // Fine animated analog film grain
    float grainVal = (hash21(uv * uResolution * 0.55 + fract(uTime * 17.3)) - 0.5) * uGrain;
    return clamp(silver + grainVal, 0.0, 1.0);
  }

  // Light editorial halftone base (never turns black)
  vec3 toEditorialHalftone(vec3 rgb, vec2 st) {
    float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
    float ang = 0.785398; // 45 deg
    mat2 r = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    vec2 cell = fract(r * st * 86.0) - 0.5;
    float d = length(cell);
    float radius = sqrt(clamp(1.0 - lum, 0.0, 1.0)) * 0.64;
    float w = 0.08;
    float dotMask = smoothstep(radius + w, radius - w, d);
    vec3 paper = vec3(0.98, 0.98, 0.98);
    vec3 ink = vec3(0.14, 0.14, 0.15);
    return mix(paper, ink, dotMask * 0.88);
  }

  void main() {
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 aspectVec = vec2(aspect, 1.0);
    vec2 st = vUv * aspectVec;

    // Gentle parallax UV drift on hover
    vec2 parallax = (uMouse - 0.5) * 0.016 * uHover * smoothstep(0.0, 0.35, vUv.y);
    vec2 baseUv = clamp(coverTopUv(vUv - parallax), 0.001, 0.999);

    vec4 baseTex = texture2D(uTexture, baseUv);
    if (baseTex.a < 0.004) {
      discard;
    }

     // Organic domain-warped coordinates so the silhouette flows like liquid ink / ferrofluid
    vec2 toMouse = (vUv - uMouse) * aspectVec;
    float velMag = length(uVelocity);
    vec2 velDir = velMag > 0.02 ? uVelocity / velMag : vec2(1.0, 0.0);

    // Subtle directional squash-and-stretch along cursor movement
    float stretch = min(velMag * 0.18, 0.28) * uHover;
    vec2 alongVel = velDir * dot(toMouse, velDir);
    vec2 perpVel = toMouse - alongVel;
    vec2 shapedDelta = alongVel / (1.0 + stretch) + perpVel * (1.0 + stretch * 0.35);

    // Two-stage FBM domain warp for rich, random, continuously morphing liquid contours
    vec2 warp1 = vec2(
      fbm(st * 3.1 + vec2(uTime * 0.38, -uTime * 0.29)),
      fbm(st * 3.1 + vec2(-uTime * 0.24, uTime * 0.35) + vec2(4.7, 1.3))
    ) - 0.5;

    vec2 warp2 = vec2(
      fbm(st * 5.8 + warp1 * 2.1 + vec2(-uTime * 0.52, uTime * 0.44)),
      fbm(st * 5.8 + warp1 * 2.1 + vec2(uTime * 0.36, -uTime * 0.48) + vec2(8.2, 3.1))
    ) - 0.5;

    vec2 warpedDelta = shapedDelta + (warp1 * 0.2 + warp2 * 0.095) * (0.65 + 0.35 * uHover);

    // Rotating asymmetric polar harmonic lobes (breaks any remaining roundness)
    float ang = dot(warpedDelta, warpedDelta) > 1e-6 ? atan(warpedDelta.y, warpedDelta.x) : 0.0;
    float lobeMod =
      1.0 +
      0.22 * sin(ang * 2.0 + uTime * 1.1) +
      0.16 * sin(ang * 3.0 - uTime * 0.85 + 1.4) +
      0.10 * sin(ang * 5.0 + uTime * 1.35 + 2.8) +
      0.06 * sin(ang * 7.0 - uTime * 0.72 + 4.1);

    float mainRadius = uRevealRadius * mix(0.25, 0.88, uHover) * lobeMod;
    float field = length(warpedDelta) - mainRadius;

    // 3 orbiting satellite liquid droplets that bud out and merge via smooth min
    vec2 dropOffset1 = vec2(cos(uTime * 0.92), sin(uTime * 1.27)) * (uRevealRadius * 0.62);
    vec2 dropOffset2 = vec2(cos(-uTime * 0.74 + 2.1), sin(uTime * 0.88 + 0.7)) * (uRevealRadius * 0.72);
    vec2 dropOffset3 = vec2(sin(uTime * 1.15 + 4.2), cos(-uTime * 0.67 + 1.8)) * (uRevealRadius * 0.56);

    float d1 = length(warpedDelta - dropOffset1) - (uRevealRadius * 0.34 * uHover);
    float d2 = length(warpedDelta - dropOffset2) - (uRevealRadius * 0.29 * uHover);
    float d3 = length(warpedDelta - dropOffset3) - (uRevealRadius * 0.25 * uHover);

    field = smin(field, d1, 0.12);
    field = smin(field, d2, 0.12);
    field = smin(field, d3, 0.1);

    // Merge trailing liquid wake droplets smoothly along cursor history
    for (int i = 0; i < ${TRAIL_COUNT}; i++) {
      float strength = uTrailStrength[i];
      if (strength > 0.01) {
        vec2 toTrail = (vUv - uTrail[i]) * aspectVec + warp1 * 0.13 + warp2 * 0.05;
        float tr = uRevealRadius * (0.38 + 0.34 * strength) * (1.0 - float(i) * 0.11);
        float dTrail = length(toTrail) - tr;
        field = smin(field, dTrail, 0.13);
      }
    }

    // Fine organic edge ripple so the meniscus stays alive
    float ripple = (fbm(st * 8.5 + warp1 * 1.4 - vec2(uTime * 0.6, -uTime * 0.45)) - 0.5) * 0.028;
    field += ripple * uHover;

    // Crisp-yet-silky liquid meniscus transition
    float feather = max(0.02, uRevealRadius * 0.12);
    float reveal = (1.0 - smoothstep(-feather, feather, field)) * uHover;
    reveal = clamp(reveal, 0.0, 1.0);

    // Delicate luminous optical rim hugging the liquid contour
    float rim = smoothstep(0.05, 0.45, reveal) * (1.0 - smoothstep(0.55, 0.95, reveal));

    // Subtle glass refraction along the liquid wave boundary
    vec2 dir = length(warpedDelta) > 1e-4 ? normalize(warpedDelta) : vec2(0.0);
    vec2 refractShift = (dir * 0.65 + warp2 * 2.2) * rim * (0.009 + min(velMag * 0.008, 0.008)) * uHover / aspectVec;
    vec2 sharpUv = clamp(coverTopUv(vUv - parallax - refractShift), 0.001, 0.999);
    vec4 sharpTex = texture2D(uTexture, sharpUv);

    // Very subtle lens depth inside the liquid reveal
    vec2 zoomOffset = (vUv - uMouse) * 0.02 * reveal * uHover;
    vec2 grayUv = clamp(coverTopUv(vUv - parallax - refractShift - zoomOffset), 0.001, 0.999);
    vec4 grayTex = texture2D(uTexture, grayUv);

    // Base appearance (outside the hover reveal)
    vec3 baseColor;
    if (uBaseMode == 1) {
      vec3 ht = toEditorialHalftone(baseTex.rgb, st);
      baseColor = mix(ht, baseTex.rgb, 0.06);
    } else {
      // Natural editorial color portrait gently harmonized with light portfolio canvas
      float l = dot(baseTex.rgb, vec3(0.299, 0.587, 0.114));
      baseColor = mix(vec3(l), baseTex.rgb, 0.92);
      baseColor = clamp((baseColor - 0.5) * 1.04 + 0.51, 0.0, 1.0);
    }

    // Revealed face: crisp cinematic grayscale
    vec3 grayColor = toCinematicGray(grayTex.rgb, vUv);

    // Combine base and revealed grayscale portrait seamlessly
    vec3 finalRgb = mix(baseColor, grayColor, reveal);

    // Soft silver-glass sheen along the liquid transition contour
    finalRgb += vec3(0.92, 0.95, 1.0) * rim * 0.115 * uHover;

    // Slight elevation highlight where the face gently lifts
    finalRgb += vec3(0.03) * vElevation * uHover;

    float outAlpha = mix(baseTex.a, max(baseTex.a, sharpTex.a), reveal * 0.85);
    if (uBottomFade > 0.5) {
      outAlpha *= smoothstep(0.0, 0.35, vUv.y);
    }

    gl_FragColor = vec4(finalRgb, outAlpha);
  }
`;

export function FaceHoverReveal({
    src,
    alt = "Portrait",
    baseMode = "color",
    revealRadius = 0.28,
    grain = 0.032,
    bottomFade = false,
    tilt3D = true,
    className = "",
    style,
}: FaceHoverRevealProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [webglReady, setWebglReady] = useState(false);

    const propsRef = useRef({ baseMode, revealRadius, grain, bottomFade, tilt3D });
    propsRef.current = { baseMode, revealRadius, grain, bottomFade, tilt3D };

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const reducedMotion =
            typeof window !== "undefined" &&
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

        let renderer: THREE.WebGLRenderer;
        try {
            renderer = new THREE.WebGLRenderer({
                antialias: true,
                alpha: true,
                premultipliedAlpha: false,
                powerPreference: "high-performance",
            });
        } catch {
            return;
        }

        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        renderer.domElement.style.display = "block";
        renderer.domElement.setAttribute("aria-hidden", "true");
        container.appendChild(renderer.domElement);

        const scene = new THREE.Scene();

        // Camera distance tuned so plane height matches frustum cleanly
        const fov = 32;
        const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 20);
        const camZ = 3.2;
        camera.position.z = camZ;

        const trailVectors = Array.from({ length: TRAIL_COUNT }, () => new THREE.Vector2(0.5, 0.6));
        const trailStrengths = new Float32Array(TRAIL_COUNT);

        const uniforms = {
            uTexture: { value: null as THREE.Texture | null },
            uResolution: { value: new THREE.Vector2(1, 1) },
            uImageSize: { value: new THREE.Vector2(1, 1) },
            uMouse: { value: new THREE.Vector2(0.5, 0.62) },
            uVelocity: { value: new THREE.Vector2(0, 0) },
            uTrail: { value: trailVectors },
            uTrailStrength: { value: trailStrengths },
            uHover: { value: 0 },
            uTime: { value: 0 },
            uRevealRadius: { value: propsRef.current.revealRadius },
            uBaseMode: { value: propsRef.current.baseMode === "halftone" ? 1 : 0 },
            uGrain: { value: propsRef.current.grain },
            uBottomFade: { value: propsRef.current.bottomFade ? 1 : 0 },
            uTilt: { value: reducedMotion || !propsRef.current.tilt3D ? 0 : 1 },
        };

        const geometry = new THREE.PlaneGeometry(1, 1, 48, 48);
        const material = new THREE.ShaderMaterial({
            vertexShader: VERTEX_SHADER,
            fragmentShader: FRAGMENT_SHADER,
            uniforms,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: THREE.NormalBlending,
        });

        const mesh = new THREE.Mesh(geometry, material);
        scene.add(mesh);

        let disposed = false;
        let textureLoaded = false;
        let activeTexture: THREE.Texture | null = null;

        const fitPlaneToCamera = (width: number, height: number) => {
            const aspect = width / Math.max(height, 1);
            camera.aspect = aspect;
            camera.updateProjectionMatrix();
            const visibleHeight = 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * camZ;
            const visibleWidth = visibleHeight * aspect;
            // Slightly scale up only when tilting so edges never expose background
            mesh.scale.set(visibleWidth, visibleHeight, 1);
            uniforms.uResolution.value.set(width, height);
        };

        const resize = () => {
            const w = container.clientWidth || 1;
            const h = container.clientHeight || 1;
            renderer.setSize(w, h, false);
            fitPlaneToCamera(w, h);
        };

        resize();
        const ro = new ResizeObserver(resize);
        ro.observe(container);

        // Load portrait texture cleanly
        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin("anonymous");
        loader.load(
            src,
            (tex) => {
                if (disposed) {
                    tex.dispose();
                    return;
                }
                tex.colorSpace = THREE.NoColorSpace;
                tex.wrapS = THREE.ClampToEdgeWrapping;
                tex.wrapT = THREE.ClampToEdgeWrapping;
                tex.minFilter = THREE.LinearFilter;
                tex.magFilter = THREE.LinearFilter;
                tex.generateMipmaps = false;

                activeTexture = tex;
                uniforms.uTexture.value = tex;
                const img = tex.image as HTMLImageElement;
                if (img && img.naturalWidth && img.naturalHeight) {
                    uniforms.uImageSize.value.set(img.naturalWidth, img.naturalHeight);
                }
                textureLoaded = true;
                setWebglReady(true);
            },
            undefined,
            () => {
                // Keep fallback <img> visible if texture fails to load
                if (!disposed) setWebglReady(false);
            }
        );

        // Interaction physics state
        const targetMouse = new THREE.Vector2(0.5, 0.62);
        const smoothMouse = new THREE.Vector2(0.5, 0.62);
        const prevMouse = new THREE.Vector2(0.5, 0.62);
        const velocity = new THREE.Vector2(0, 0);
        let targetHover = 0;
        let smoothHover = 0;
        let trailTimer = 0;
        let hasEnteredOnce = false;
        let smoothRotX = 0;
        let smoothRotY = 0;

        const updatePointer = (clientX: number, clientY: number, isEnter = false) => {
            const rect = container.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const nx = THREE.MathUtils.clamp((clientX - rect.left) / rect.width, 0, 1);
            const ny = THREE.MathUtils.clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
            targetMouse.set(nx, ny);
            if (isEnter || !hasEnteredOnce) {
                smoothMouse.set(nx, ny);
                prevMouse.set(nx, ny);
                for (let i = 0; i < TRAIL_COUNT; i++) {
                    trailVectors[i].set(nx, ny);
                    trailStrengths[i] = i === 0 ? 0.65 : 0;
                }
                hasEnteredOnce = true;
            }
            targetHover = 1;
        };

        const onPointerEnter = (e: PointerEvent) => {
            if (e.pointerType === "mouse" || e.pointerType === "pen") {
                updatePointer(e.clientX, e.clientY, true);
            }
        };
        const onPointerMove = (e: PointerEvent) => {
            updatePointer(e.clientX, e.clientY, false);
        };
        const onPointerLeave = () => {
            targetHover = 0;
        };
        const onContextLost = (e: Event) => {
            e.preventDefault();
            setWebglReady(false);
        };

        container.addEventListener("pointerenter", onPointerEnter, { passive: true });
        container.addEventListener("pointermove", onPointerMove, { passive: true });
        container.addEventListener("pointerleave", onPointerLeave, { passive: true });
        container.addEventListener("pointercancel", onPointerLeave, { passive: true });
        renderer.domElement.addEventListener("webglcontextlost", onContextLost);

        let rafId = 0;
        let lastTime = performance.now();
        let elapsed = 0;

        const animate = (now: number) => {
            rafId = requestAnimationFrame(animate);
            const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
            lastTime = now;
            elapsed += dt;

            const { baseMode: mode, revealRadius: rad, grain: g, bottomFade: bf, tilt3D: tilt } =
                propsRef.current;

            uniforms.uBaseMode.value = mode === "halftone" ? 1 : 0;
            uniforms.uRevealRadius.value = rad;
            uniforms.uGrain.value = g;
            uniforms.uBottomFade.value = bf ? 1 : 0;
            uniforms.uTilt.value = reducedMotion || !tilt ? 0 : 1;

            if (!textureLoaded) return;

            // Silky frame-rate-independent damping
            const mouseEase = 1 - Math.exp(-dt * (reducedMotion ? 20 : 10.5));
            smoothMouse.lerp(targetMouse, mouseEase);

            // Compute smoothed velocity vector for liquid drag & refraction
            const vx = (smoothMouse.x - prevMouse.x) / dt;
            const vy = (smoothMouse.y - prevMouse.y) / dt;
            prevMouse.copy(smoothMouse);
            const velEase = 1 - Math.exp(-dt * 8.0);
            velocity.x += (THREE.MathUtils.clamp(vx, -2.5, 2.5) - velocity.x) * velEase;
            velocity.y += (THREE.MathUtils.clamp(vy, -2.5, 2.5) - velocity.y) * velEase;

            // Cinematic asymmetric hover transition: responsive bloom-in, lingering dissolve-out
            const hoverTau = targetHover > smoothHover ? 0.19 : 0.42;
            smoothHover += (targetHover - smoothHover) * (1 - Math.exp(-dt / hoverTau));

            // Update organic trailing ink wake
            trailTimer += dt;
            if (trailTimer >= 0.032) {
                trailTimer = 0;
                for (let i = TRAIL_COUNT - 1; i > 0; i--) {
                    trailVectors[i].copy(trailVectors[i - 1]);
                    trailStrengths[i] = trailStrengths[i - 1] * 0.84;
                }
                trailVectors[0].copy(smoothMouse);
                trailStrengths[0] = smoothHover * Math.min(1, 0.35 + velocity.length() * 0.45);
            } else {
                for (let i = 0; i < TRAIL_COUNT; i++) {
                    trailStrengths[i] *= Math.exp(-dt * 2.2);
                }
            }

            // Gentle 3D tilt following cursor
            const allowTilt = tilt && !reducedMotion;
            const targetRotY = allowTilt ? (smoothMouse.x - 0.5) * 0.075 * smoothHover : 0;
            const targetRotX = allowTilt ? (0.5 - smoothMouse.y) * 0.055 * smoothHover : 0;
            const rotEase = 1 - Math.exp(-dt * 6.5);
            smoothRotX += (targetRotX - smoothRotX) * rotEase;
            smoothRotY += (targetRotY - smoothRotY) * rotEase;
            mesh.rotation.set(smoothRotX, smoothRotY, 0);

            uniforms.uMouse.value.copy(smoothMouse);
            uniforms.uVelocity.value.copy(velocity);
            uniforms.uHover.value = smoothHover;
            uniforms.uTime.value = elapsed;

            renderer.render(scene, camera);
        };

        rafId = requestAnimationFrame(animate);

        return () => {
            disposed = true;
            cancelAnimationFrame(rafId);
            ro.disconnect();
            container.removeEventListener("pointerenter", onPointerEnter);
            container.removeEventListener("pointermove", onPointerMove);
            container.removeEventListener("pointerleave", onPointerLeave);
            container.removeEventListener("pointercancel", onPointerLeave);
            renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
            geometry.dispose();
            material.dispose();
            if (activeTexture) activeTexture.dispose();
            renderer.dispose();
            if (renderer.domElement.parentNode === container) {
                container.removeChild(renderer.domElement);
            }
        };
    }, [src]);

    return (
        <div
            ref={containerRef}
            className={`relative w-full h-full overflow-hidden select-none ${className}`.trim()}
            style={style}
        >
            {/* Seamless fallback image while WebGL/texture initializes or if WebGL is unavailable */}
            <img
                src={src}
                alt={alt}
                className={`pointer-events-none absolute inset-0 w-full h-full object-cover object-top transition-opacity duration-500 ${baseMode === "color" ? "" : "grayscale"
                    } ${webglReady ? "opacity-0" : "opacity-100"}`}
                style={
                    bottomFade
                        ? {
                            maskImage: "linear-gradient(to bottom, black 65%, transparent 100%)",
                            WebkitMaskImage: "linear-gradient(to bottom, black 65%, transparent 100%)",
                        }
                        : undefined
                }
                referrerPolicy="no-referrer"
            />
        </div>
    );
}

export default FaceHoverReveal;