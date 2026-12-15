import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  BLEACHERS,
  CARS,
  FENCES,
  FLAGPOLES,
  LOT,
  PALMS,
  PARKING_LOTS,
  STAGE,
  SURFACES,
  TREES_BIG,
  TREES_SMALL,
  WALL,
  type Pt,
  type Surface,
} from './layout';
import { asphaltTexture, cobbleTexture, concreteTexture } from './textures';

/** Polígono plano no chão. A forma usa (x, -z) porque o plano é deitado com rotation-x = -90°. */
function shapeOf(poly: Pt[]) {
  const s = new THREE.Shape();
  poly.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  s.closePath();
  return s;
}

const SURFACE_Y: Record<Surface['kind'], number> = { asphalt: 0.03, cobble: 0.04, sidewalk: 0.06, concrete: 0.07 };

function useSurfaceMaterials() {
  return useMemo(() => {
    const cobble = cobbleTexture();
    cobble.repeat.set(1 / 2.2, 1 / 2.2);
    const asphalt = asphaltTexture();
    asphalt.repeat.set(1 / 8, 1 / 8);
    const concrete = concreteTexture();
    concrete.repeat.set(1 / 3, 1 / 3);
    return {
      cobble: new THREE.MeshStandardMaterial({ map: cobble, roughness: 0.95 }),
      asphalt: new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.9 }),
      sidewalk: new THREE.MeshStandardMaterial({ map: concrete, color: '#e6e1d8', roughness: 0.95 }),
      concrete: new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.92 }),
    } satisfies Record<Surface['kind'], THREE.Material>;
  }, []);
}

export function Ground() {
  const lot = useMemo(() => shapeOf(LOT), []);
  const mats = useSurfaceMaterials();
  const surfaces = useMemo(() => SURFACES.map((s) => ({ kind: s.kind, geo: new THREE.ShapeGeometry(shapeOf(s.poly)) })), []);

  return (
    <group>
      {/* Entorno */}
      <mesh rotation-x={-Math.PI / 2} position-y={-0.2} receiveShadow>
        <circleGeometry args={[1400, 64]} />
        <meshStandardMaterial color="#dcdcc6" roughness={1} />
      </mesh>
      {/* Terreno do campus (vértices oficiais V1–V5) */}
      <mesh rotation-x={-Math.PI / 2} position-y={0} receiveShadow>
        <shapeGeometry args={[lot]} />
        <meshStandardMaterial color="#c6deaa" roughness={1} />
      </mesh>

      {surfaces.map((s, i) => (
        <mesh key={i} geometry={s.geo} material={mats[s.kind]} rotation-x={-Math.PI / 2} position-y={SURFACE_Y[s.kind]} receiveShadow />
      ))}

      <ParkingLines />
      <Walls />
      <Fences />
      <Stage />
      <Flagpoles />
      <Trees />
      <Palms />
      <Cars />
    </group>
  );
}

/** Faixas de vagas. */
function ParkingLines() {
  const lines = useMemo(() => {
    const out: { x: number; z: number; d: number }[] = [];
    for (const p of PARKING_LOTS) for (let x = p.x0; x <= p.x1 + 0.01; x += 2.6) out.push({ x, z: p.z + (p.dir * p.depth) / 2, d: p.depth });
    return out;
  }, []);
  return (
    <>
      {lines.map((l, i) => (
        <mesh key={i} position={[l.x, 0.05, l.z]}>
          <boxGeometry args={[0.12, 0.02, l.d]} />
          <meshBasicMaterial color="#f1f5f9" />
        </mesh>
      ))}
    </>
  );
}

function segment([ax, az]: Pt, [bx, bz]: Pt) {
  const len = Math.hypot(bx - ax, bz - az);
  return { x: (ax + bx) / 2, z: (az + bz) / 2, len, rot: -Math.atan2(bz - az, bx - ax) };
}

/** Muro de 2,50 m (oeste e norte). */
function Walls() {
  const segs = useMemo(() => WALL.slice(1).map((p, i) => segment(WALL[i], p)), []);
  return (
    <>
      {segs.map((s, i) => (
        <mesh key={i} position={[s.x, 1.25, s.z]} rotation-y={s.rot} castShadow receiveShadow>
          <boxGeometry args={[s.len + 0.4, 2.5, 0.4]} />
          <meshStandardMaterial color="#d9d1c2" roughness={0.95} />
        </mesh>
      ))}
    </>
  );
}

/** Cerca (leste e frente): mourões + tela semitransparente. */
function Fences() {
  const { segs, posts } = useMemo(() => {
    const segs: ReturnType<typeof segment>[] = [];
    const posts: Pt[] = [];
    for (const line of FENCES) {
      for (let i = 1; i < line.length; i++) {
        const s = segment(line[i - 1], line[i]);
        segs.push(s);
        const n = Math.max(1, Math.round(s.len / 3));
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          posts.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]);
        }
      }
    }
    return { segs, posts };
  }, []);
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    posts.forEach(([x, z], i) => {
      o.position.set(x, 1, z);
      o.updateMatrix();
      ref.current!.setMatrixAt(i, o.matrix);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [posts]);
  return (
    <>
      <instancedMesh ref={ref} args={[undefined, undefined, posts.length]} castShadow>
        <boxGeometry args={[0.14, 2, 0.14]} />
        <meshStandardMaterial color="#475569" roughness={0.6} />
      </instancedMesh>
      {segs.map((s, i) => (
        <mesh key={i} position={[s.x, 1, s.z]} rotation-y={s.rot}>
          <boxGeometry args={[s.len, 1.9, 0.04]} />
          <meshStandardMaterial color="#64748b" transparent opacity={0.22} depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}

/** Palco ao ar livre (losango "UFS") com arquibancada. */
function Stage() {
  const steps = useMemo(
    () =>
      BLEACHERS.flatMap((ring, k) =>
        ring.slice(1).map((p, i) => ({ ...segment(ring[i], p), h: 0.45 * (BLEACHERS.length - k) })),
      ),
    [],
  );
  return (
    <group>
      <mesh position={[STAGE.x, 0.3, STAGE.z]} rotation-y={Math.PI / 4} castShadow receiveShadow>
        <boxGeometry args={[STAGE.half * Math.SQRT2, 0.6, STAGE.half * Math.SQRT2]} />
        <meshStandardMaterial color="#f1ece2" roughness={0.9} />
      </mesh>
      {steps.map((s, i) => (
        <mesh key={i} position={[s.x, s.h / 2, s.z]} rotation-y={s.rot} castShadow receiveShadow>
          <boxGeometry args={[s.len + 1, s.h, 1.1]} />
          <meshStandardMaterial color="#e7e0d3" roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

function Flagpoles() {
  return (
    <>
      {FLAGPOLES.map((f, i) => (
        <group key={i} position={[f.x, 0, f.z]}>
          <mesh position-y={4.5} castShadow>
            <cylinderGeometry args={[0.07, 0.09, 9, 8]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position={[0.75, 8.2, 0]} castShadow>
            <boxGeometry args={[1.4, 0.95, 0.03]} />
            <meshStandardMaterial color={f.color} roughness={0.8} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </>
  );
}

const TREE_COLORS = ['#5f9a5f', '#6fa36b', '#4f8a57', '#7db46f', '#5e9562'];

/** Variação determinística por posição (as árvores ficam sempre iguais). */
function jitter(x: number, z: number, k: number) {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

function Trees() {
  const all = useMemo(
    () => [
      ...TREES_BIG.map(([x, z]) => ({ x, z, s: 1.45 + jitter(x, z, 1) * 0.35 })),
      ...TREES_SMALL.map(([x, z]) => ({ x, z, s: 0.75 + jitter(x, z, 1) * 0.25 })),
    ],
    [],
  );
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    all.forEach((t, i) => {
      o.rotation.set(0, 0, 0);
      o.position.set(t.x, 1.3 * t.s, t.z);
      o.scale.set(0.3 * t.s, 2.6 * t.s, 0.3 * t.s);
      o.updateMatrix();
      trunks.current!.setMatrixAt(i, o.matrix);

      const r = jitter(t.x, t.z, 2) * Math.PI;
      o.position.set(t.x, 3.9 * t.s, t.z);
      o.rotation.set(r, r * 2, 0);
      o.scale.set(2.4 * t.s, 2 * t.s, 2.4 * t.s);
      o.updateMatrix();
      crowns.current!.setMatrixAt(i, o.matrix);
      crowns.current!.setColorAt(i, c.set(TREE_COLORS[Math.floor(jitter(t.x, t.z, 3) * TREE_COLORS.length)]));
    });
    trunks.current!.instanceMatrix.needsUpdate = true;
    crowns.current!.instanceMatrix.needsUpdate = true;
    if (crowns.current!.instanceColor) crowns.current!.instanceColor.needsUpdate = true;
  }, [all]);

  return (
    <>
      <instancedMesh ref={trunks} args={[undefined, undefined, all.length]} castShadow>
        <cylinderGeometry args={[1, 1, 1, 6]} />
        <meshStandardMaterial color="#8a6c4f" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, all.length]} castShadow receiveShadow>
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial flatShading roughness={0.95} />
      </instancedMesh>
    </>
  );
}

/** Coqueiros: tronco fino e alto + folhas em leque. */
function Palms() {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const leaves = useRef<THREE.InstancedMesh>(null);
  const LEAVES = 7;

  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    PALMS.forEach(([x, z], i) => {
      const h = 7 + jitter(x, z, 4) * 2.5;
      o.rotation.set(0, 0, 0);
      o.position.set(x, h / 2, z);
      o.scale.set(0.22, h, 0.22);
      o.updateMatrix();
      trunks.current!.setMatrixAt(i, o.matrix);
      for (let k = 0; k < LEAVES; k++) {
        const a = (k / LEAVES) * Math.PI * 2 + jitter(x, z, 5);
        o.position.set(x + Math.cos(a) * 1.5, h - 0.35, z + Math.sin(a) * 1.5);
        o.rotation.set(0, -a, -0.42);
        o.scale.set(3.2, 0.1, 0.75);
        o.updateMatrix();
        leaves.current!.setMatrixAt(i * LEAVES + k, o.matrix);
      }
    });
    trunks.current!.instanceMatrix.needsUpdate = true;
    leaves.current!.instanceMatrix.needsUpdate = true;
  }, []);

  return (
    <>
      <instancedMesh ref={trunks} args={[undefined, undefined, PALMS.length]} castShadow>
        <cylinderGeometry args={[0.8, 1, 1, 6]} />
        <meshStandardMaterial color="#9c8466" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={leaves} args={[undefined, undefined, PALMS.length * LEAVES]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#5d9b4f" roughness={0.9} />
      </instancedMesh>
    </>
  );
}

function Cars() {
  const bodies = useRef<THREE.InstancedMesh>(null);
  const cabins = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    CARS.forEach((car, i) => {
      o.rotation.set(0, car.r, 0);
      o.position.set(car.x, 0.75, car.z);
      o.scale.set(1.8, 1.1, 4.2);
      o.updateMatrix();
      bodies.current!.setMatrixAt(i, o.matrix);
      bodies.current!.setColorAt(i, c.set(car.c));
      o.position.set(car.x, 1.6, car.z);
      o.scale.set(1.6, 0.8, 2.2);
      o.updateMatrix();
      cabins.current!.setMatrixAt(i, o.matrix);
    });
    bodies.current!.instanceMatrix.needsUpdate = true;
    cabins.current!.instanceMatrix.needsUpdate = true;
    if (bodies.current!.instanceColor) bodies.current!.instanceColor.needsUpdate = true;
  }, []);

  return (
    <>
      <instancedMesh ref={bodies} args={[undefined, undefined, CARS.length]} castShadow>
        <boxGeometry />
        <meshStandardMaterial roughness={0.4} metalness={0.3} />
      </instancedMesh>
      <instancedMesh ref={cabins} args={[undefined, undefined, CARS.length]}>
        <boxGeometry />
        <meshStandardMaterial color="#334155" roughness={0.2} metalness={0.5} />
      </instancedMesh>
    </>
  );
}
