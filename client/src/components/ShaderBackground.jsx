import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uVelocity;
  uniform float uPulse;
  uniform vec2 uMouse;
  varying vec2 vUv;
  varying float vElevation;
  varying float vMouseDist;

  void main() {
    vUv = uv;
    vec3 pos = position;

    float wave1 = sin(pos.x * 5.0 + uTime * 0.7) * cos(pos.y * 4.0 + uTime * 0.5) * 0.09;
    float wave2 = sin((pos.x - pos.y) * 7.5 - uTime * 0.45) * 0.04;
    float bend = sin(uv.y * 3.14159265) * uVelocity * 0.16;

    // Interactive cursor proximity ripple in UV space
    vec2 mouseUv = uMouse * 0.5 + 0.5;
    float dist = distance(uv, mouseUv);
    float ripple = exp(-dist * 4.5) * (0.14 + uPulse * 0.18) * cos(dist * 14.0 - uTime * 4.0);

    float elevation = wave1 + wave2 + bend + ripple;
    pos.z += elevation;

    vElevation = elevation;
    vMouseDist = dist;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uScrollProgress;
  uniform float uVelocity;
  uniform float uPulse;
  uniform vec2 uMouse;
  varying vec2 vUv;
  varying float vElevation;
  varying float vMouseDist;

  void main() {
    vec2 uv = vUv;
    float t = uTime * 0.15;
    float scrollShift = uScrollProgress * 0.75;

    float n1 = sin(uv.x * 3.2 + t + scrollShift + uMouse.x * 0.4)
             * cos(uv.y * 2.8 - t * 0.8 + uMouse.y * 0.4);
    float n2 = sin((uv.x + uv.y) * 2.5 - t * 0.6 + scrollShift * 1.2);
    float blend = clamp(0.5 + 0.3 * n1 + 0.2 * n2, 0.0, 1.0);

    vec3 colA = vec3(0.059, 0.463, 0.431);
    vec3 colB = vec3(0.016, 0.471, 0.341);
    vec3 colC = vec3(0.055, 0.455, 0.565);

    vec3 color = mix(colA, colB, blend);
    color = mix(color, colC, smoothstep(0.1, 0.95, uScrollProgress) * 0.5);

    // Highlight wave crests and cursor proximity
    float crest = smoothstep(0.02, 0.18, vElevation) * 0.22;
    float cursorGlow = exp(-vMouseDist * 4.0) * (0.18 + uPulse * 0.2);
    color += vec3(0.30, 0.85, 0.70) * (crest + cursorGlow);

    float velGlow = clamp(abs(uVelocity) * 0.08, 0.0, 0.14);
    float alpha = clamp(0.18 + crest * 0.45 + cursorGlow * 0.4 + velGlow, 0.14, 0.42);
    gl_FragColor = vec4(color, alpha);
  }
`;

function CameraRig({ mouseRef, scrollProgressRef, velocityRef, reducedMotionRef }) {
  const { camera } = useThree();
  const lookTarget = useMemo(() => new THREE.Vector3(0, 0, 0), []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const lerpFactor = 1 - Math.exp(-5 * dt);

    if (reducedMotionRef.current) {
      camera.position.lerp(new THREE.Vector3(0, 0, 3), lerpFactor);
      camera.lookAt(lookTarget);
      return;
    }

    const targetX = mouseRef.current.x * 0.38;
    const targetY = mouseRef.current.y * 0.24 - (scrollProgressRef.current ?? 0) * 0.2;
    const velOffset = THREE.MathUtils.clamp(Math.abs(velocityRef.current ?? 0) * 0.08, 0, 0.25);
    const targetZ = 3.0 + velOffset;

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetX, lerpFactor);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, lerpFactor);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetZ, lerpFactor);
    camera.lookAt(lookTarget);
  });

  return null;
}

function ShaderPlane({ scrollProgressRef, velocityRef, reducedMotionRef, mouseRef, pulseRef }) {
  const meshRef = useRef(null);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uScrollProgress: { value: 0 },
      uVelocity: { value: 0 },
      uPulse: { value: 0 },
      uMouse: { value: new THREE.Vector2(0, 0) },
    }),
    []
  );

  useEffect(() => {
    const mesh = meshRef.current;
    return () => {
      if (mesh) {
        mesh.geometry?.dispose();
        mesh.material?.dispose();
      }
    };
  }, []);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const mat = mesh.material;

    const dt = Math.min(delta, 0.05);
    const lerpFactor = 1 - Math.exp(-6 * dt);

    if (!reducedMotionRef.current) {
      mat.uniforms.uTime.value += dt;
      pulseRef.current = Math.max(0, pulseRef.current - dt * 1.8);
    } else {
      pulseRef.current = 0;
    }

    const targetScroll = scrollProgressRef.current ?? 0;
    const clampedVel = THREE.MathUtils.clamp(velocityRef.current ?? 0, -2.5, 2.5);

    mat.uniforms.uScrollProgress.value = THREE.MathUtils.lerp(
      mat.uniforms.uScrollProgress.value,
      targetScroll,
      lerpFactor
    );
    mat.uniforms.uVelocity.value = THREE.MathUtils.lerp(
      mat.uniforms.uVelocity.value,
      reducedMotionRef.current ? 0 : clampedVel,
      lerpFactor
    );
    mat.uniforms.uPulse.value = THREE.MathUtils.lerp(
      mat.uniforms.uPulse.value,
      pulseRef.current,
      lerpFactor
    );
    mat.uniforms.uMouse.value.x = THREE.MathUtils.lerp(
      mat.uniforms.uMouse.value.x,
      reducedMotionRef.current ? 0 : mouseRef.current.x,
      lerpFactor
    );
    mat.uniforms.uMouse.value.y = THREE.MathUtils.lerp(
      mat.uniforms.uMouse.value.y,
      reducedMotionRef.current ? 0 : mouseRef.current.y,
      lerpFactor
    );
  });

  return (
    <mesh ref={meshRef} position={[0, -0.35, -0.8]} rotation={[-0.58, 0, 0]} scale={[8, 6, 1]}>
      <planeGeometry args={[1, 1, 64, 64]} />
      <shaderMaterial
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}

function FloatingShapes({ scrollProgressRef, velocityRef, reducedMotionRef, mouseRef, pulseRef }) {
  const icoRef = useRef(null);
  const torusRef = useRef(null);
  const octaRef = useRef(null);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (reducedMotionRef.current) return;

    const velBoost = 1 + THREE.MathUtils.clamp(Math.abs(velocityRef.current ?? 0), 0, 2.5) * 1.4;
    const scrollAngle = (scrollProgressRef.current ?? 0) * Math.PI * 1.5;
    const mx = mouseRef.current.x;
    const my = mouseRef.current.y;
    const pulseScale = 1 + (pulseRef.current ?? 0) * 0.14;

    if (icoRef.current) {
      icoRef.current.rotation.x += dt * 0.25 * velBoost;
      icoRef.current.rotation.y += dt * 0.35 * velBoost;
      icoRef.current.position.x = THREE.MathUtils.lerp(icoRef.current.position.x, -2.0 + mx * 0.25, dt * 3);
      icoRef.current.position.y = THREE.MathUtils.lerp(icoRef.current.position.y, 0.85 + my * 0.2, dt * 3);
      icoRef.current.scale.setScalar(pulseScale);
    }

    if (torusRef.current) {
      torusRef.current.rotation.x = 0.6 + scrollAngle * 0.5 + my * 0.3;
      torusRef.current.rotation.y += dt * 0.3 * velBoost;
      torusRef.current.position.x = THREE.MathUtils.lerp(torusRef.current.position.x, 2.1 + mx * 0.3, dt * 3);
      torusRef.current.position.y = THREE.MathUtils.lerp(torusRef.current.position.y, -0.55 + my * 0.22, dt * 3);
      torusRef.current.scale.setScalar(pulseScale);
    }

    if (octaRef.current) {
      octaRef.current.rotation.y -= dt * 0.4 * velBoost;
      octaRef.current.rotation.z = scrollAngle * 0.4 + mx * 0.25;
      octaRef.current.position.x = THREE.MathUtils.lerp(octaRef.current.position.x, 1.55 - mx * 0.18, dt * 3);
      octaRef.current.position.y = THREE.MathUtils.lerp(octaRef.current.position.y, 1.05 - my * 0.18, dt * 3);
    }
  });

  // Motion lives entirely in the useFrame above so prefers-reduced-motion can
  // freeze every shape through reducedMotionRef (drei's <Float> would keep
  // animating on its own clock regardless).
  return (
    <>
      <mesh ref={icoRef} position={[-2.0, 0.85, -0.4]}>
        <icosahedronGeometry args={[0.52, 1]} />
        <meshStandardMaterial
          color="#0f766e"
          emissive="#0f766e"
          emissiveIntensity={0.35}
          wireframe
          transparent
          opacity={0.42}
        />
      </mesh>

      <mesh ref={torusRef} position={[2.1, -0.55, -0.6]}>
        <torusGeometry args={[0.45, 0.14, 16, 48]} />
        <meshStandardMaterial
          color="#047857"
          emissive="#047857"
          emissiveIntensity={0.3}
          wireframe
          transparent
          opacity={0.36}
        />
      </mesh>

      <mesh ref={octaRef} position={[1.55, 1.05, -1.2]}>
        <octahedronGeometry args={[0.36, 0]} />
        <meshStandardMaterial
          color="#0e7490"
          emissive="#0e7490"
          emissiveIntensity={0.35}
          wireframe
          transparent
          opacity={0.34}
        />
      </mesh>
    </>
  );
}

function DepthParticles({ mouseRef, scrollProgressRef, reducedMotionRef }) {
  const pointsRef = useRef(null);

  const geometry = useMemo(() => {
    const count = 110;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 9;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 6;
      positions[i * 3 + 2] = -Math.random() * 3.0 + 0.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useFrame((_, delta) => {
    const pts = pointsRef.current;
    if (!pts || reducedMotionRef.current) return;
    const dt = Math.min(delta, 0.05);
    pts.rotation.y = THREE.MathUtils.lerp(pts.rotation.y, mouseRef.current.x * 0.14, dt * 2.5);
    pts.rotation.x = THREE.MathUtils.lerp(
      pts.rotation.x,
      -mouseRef.current.y * 0.1 + (scrollProgressRef.current ?? 0) * 0.35,
      dt * 2.5
    );
  });

  return (
    <points ref={pointsRef} geometry={geometry}>
      <pointsMaterial size={0.035} color="#14b8a6" transparent opacity={0.45} sizeAttenuation />
    </points>
  );
}

/**
 * Full-viewport fixed 3D shader & interactive geometry overlay behind the application UI.
 */
export default function ShaderBackground({ scrollProgressRef, velocityRef, reducedMotionRef }) {
  const mouseRef = useRef({ x: 0, y: 0 });
  const pulseRef = useRef(0);

  useEffect(() => {
    const onPointerMove = (e) => {
      mouseRef.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouseRef.current.y = -((e.clientY / window.innerHeight) * 2 - 1);
    };
    const onPointerDown = () => {
      pulseRef.current = 1.0;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  return (
    <div className="shader-bg-canvas" aria-hidden="true">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 0, 3], fov: 45 }}
        gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
      >
        <ambientLight intensity={0.8} />
        <directionalLight position={[3, 4, 5]} intensity={1.2} />
        <CameraRig
          mouseRef={mouseRef}
          scrollProgressRef={scrollProgressRef}
          velocityRef={velocityRef}
          reducedMotionRef={reducedMotionRef}
        />
        <ShaderPlane
          scrollProgressRef={scrollProgressRef}
          velocityRef={velocityRef}
          reducedMotionRef={reducedMotionRef}
          mouseRef={mouseRef}
          pulseRef={pulseRef}
        />
        <FloatingShapes
          scrollProgressRef={scrollProgressRef}
          velocityRef={velocityRef}
          reducedMotionRef={reducedMotionRef}
          mouseRef={mouseRef}
          pulseRef={pulseRef}
        />
        <DepthParticles
          mouseRef={mouseRef}
          scrollProgressRef={scrollProgressRef}
          reducedMotionRef={reducedMotionRef}
        />
      </Canvas>
    </div>
  );
}
