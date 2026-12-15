import { memo, useMemo, useState } from 'react';
import { Html, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { BUILDINGS, type BuildingDef, type Rect } from './layout';
import { containerTexture, metalRoofTexture, roofTextTexture, solarTexture } from './textures';

export const Buildings = memo(function Buildings({ showLabels }: { showLabels: boolean }) {
  const [hovered, setHovered] = useState<string | null>(null);
  return (
    <group>
      {BUILDINGS.map((b) => (
        <group
          key={b.id}
          onPointerOver={
            showLabels
              ? (e) => {
                  e.stopPropagation();
                  setHovered(b.id);
                }
              : undefined
          }
          onPointerOut={showLabels ? () => setHovered((h) => (h === b.id ? null : h)) : undefined}
        >
          <Building b={b} highlighted={hovered === b.id} />
          {showLabels && hovered === b.id && <Label b={b} />}
        </group>
      ))}
    </group>
  );
});

function bbox(parts: Rect[]) {
  const x0 = Math.min(...parts.map((p) => p.x - p.w / 2));
  const x1 = Math.max(...parts.map((p) => p.x + p.w / 2));
  const z0 = Math.min(...parts.map((p) => p.z - p.d / 2));
  const z1 = Math.max(...parts.map((p) => p.z + p.d / 2));
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
}

function Label({ b }: { b: BuildingDef }) {
  const c = bbox(b.parts);
  return (
    <Html position={[c.x, b.h + (b.rise ?? 0) + 4, c.z]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <div
        className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-semibold tracking-wide shadow-lg backdrop-blur ${
          b.context ? 'bg-white/85 text-slate-600' : 'bg-slate-900/80 text-white'
        }`}
      >
        {b.name}
      </div>
    </Html>
  );
}

function Building({ b, highlighted }: { b: BuildingDef; highlighted: boolean }) {
  switch (b.kind) {
    case 'tower':
      return <WaterTower b={b} />;
    case 'tank':
      return <Tanks b={b} />;
    case 'container':
      return <Containers b={b} highlighted={highlighted} />;
    case 'canopy':
      return <Canopy b={b} highlighted={highlighted} />;
    default:
      return (
        <>
          {b.parts.map((p, i) => (
            <Block key={i} b={b} p={p} highlighted={highlighted} />
          ))}
        </>
      );
  }
}

const WALL = '#f4f1ea';
const WALL_CONTEXT = '#e6e3da';
const GLASS = '#58738a';

function Block({ b, p, highlighted }: { b: BuildingDef; p: Rect; highlighted: boolean }) {
  const floors = b.floors ?? Math.max(1, Math.round(b.h / 4));
  const fh = b.h / floors;
  const wall = highlighted ? '#ffffff' : b.context ? WALL_CONTEXT : WALL;
  const glass = b.roof === 'glass';
  return (
    <group position={[p.x, 0, p.z]} rotation-y={b.rot ?? 0}>
      {glass ? (
        <mesh position-y={b.h / 2} castShadow receiveShadow>
          <boxGeometry args={[p.w, b.h, p.d]} />
          <meshStandardMaterial color="#e6f3ec" transparent opacity={0.55} roughness={0.15} metalness={0.1} />
        </mesh>
      ) : (
        <RoundedBox args={[p.w, b.h, p.d]} radius={0.3} smoothness={2} position-y={b.h / 2} castShadow receiveShadow>
          <meshStandardMaterial color={wall} roughness={0.85} />
        </RoundedBox>
      )}

      {/* Faixas de janelas por pavimento */}
      {!glass &&
        !b.context &&
        Array.from({ length: floors }, (_, i) => (
          <mesh key={i} position-y={i * fh + fh * 0.55}>
            <boxGeometry args={[p.w + 0.1, fh * (b.id === 'auditorio' ? 0.16 : 0.34), p.d + 0.1]} />
            <meshStandardMaterial color={GLASS} metalness={0.55} roughness={0.16} envMapIntensity={1.6} />
          </mesh>
        ))}

      <Roof b={b} p={p} />
    </group>
  );
}

function Roof({ b, p }: { b: BuildingDef; p: Rect }) {
  const roof = b.roof ?? 'flat';
  const rise = b.rise ?? 2;
  const over = 0.6; // beiral

  if (roof === 'gable-x' || roof === 'gable-z' || roof === 'glass') {
    const alongX = roof === 'gable-x' || (roof === 'glass' && p.w >= p.d);
    return (
      <group position-y={b.h}>
        <Gable length={(alongX ? p.w : p.d) + over} span={(alongX ? p.d : p.w) + over} rise={rise} alongX={alongX} color={b.roofColor} glass={roof === 'glass'} />
        {b.roofText && alongX && <RoofText text={b.roofText} length={p.w} span={p.d + over} rise={rise} />}
      </group>
    );
  }

  if (roof === 'hip') {
    // Pirâmide: o cone de 4 lados é girado 45° (vira um quadrado de lado √2) e só depois esticado para o retângulo.
    return (
      <group position-y={b.h + rise / 2} scale={[(p.w + over) / Math.SQRT2, 1, (p.d + over) / Math.SQRT2]}>
        <mesh rotation-y={Math.PI / 4} castShadow receiveShadow>
          <coneGeometry args={[1, rise, 4, 1]} />
          <meshStandardMaterial color={b.roofColor} roughness={0.75} flatShading />
        </mesh>
      </group>
    );
  }

  if (roof === 'arch-x') {
    return (
      <group position-y={b.h} scale={[1, rise / ((p.d + over) / 2), 1]}>
        <mesh rotation-z={Math.PI / 2} castShadow receiveShadow>
          <cylinderGeometry args={[(p.d + over) / 2, (p.d + over) / 2, p.w + over, 40, 1, false, 0, Math.PI]} />
          <meshStandardMaterial color={b.roofColor} roughness={0.55} metalness={0.2} side={THREE.DoubleSide} />
        </mesh>
      </group>
    );
  }

  // Laje plana (com ou sem placas solares)
  return (
    <group position-y={b.h}>
      <mesh position-y={0.25} castShadow receiveShadow>
        <boxGeometry args={[p.w + 0.5, 0.5, p.d + 0.5]} />
        <meshStandardMaterial color={roof === 'solar' ? '#c6ccd2' : b.roofColor} roughness={0.75} />
      </mesh>
      {roof === 'solar' && <SolarField w={p.w - 1.4} d={p.d - 1.4} />}
      {roof === 'flat' && !b.context && p.w * p.d > 250 && (
        <mesh position={[p.w * 0.22, 1.1, -p.d * 0.15]} castShadow>
          <boxGeometry args={[3, 1.3, 2.4]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.6} />
        </mesh>
      )}
    </group>
  );
}

/** Placas solares levemente inclinadas sobre a laje. */
function SolarField({ w, d }: { w: number; d: number }) {
  const tex = useMemo(() => {
    const t = solarTexture().clone();
    t.repeat.set(Math.max(1, Math.round(w / 1.05)), Math.max(1, Math.round(d / 2.1)));
    t.needsUpdate = true;
    return t;
  }, [w, d]);
  if (w <= 0 || d <= 0) return null;
  return (
    <mesh position-y={0.56} rotation-x={-Math.PI / 2} receiveShadow>
      <planeGeometry args={[w, d]} />
      <meshStandardMaterial map={tex} roughness={0.28} metalness={0.45} envMapIntensity={1.4} />
    </mesh>
  );
}

/** Telhado de duas águas (prisma triangular). */
function Gable({ length, span, rise, alongX, color, glass }: { length: number; span: number; rise: number; alongX: boolean; color: string; glass?: boolean }) {
  const geo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-span / 2, 0);
    s.lineTo(span / 2, 0);
    s.lineTo(0, rise);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false });
    g.translate(0, 0, -length / 2);
    return g;
  }, [length, span, rise]);
  const tex = useMemo(() => {
    const t = metalRoofTexture().clone();
    t.repeat.set(length / 2, 1);
    t.needsUpdate = true;
    return t;
  }, [length]);
  return (
    <mesh geometry={geo} rotation-y={alongX ? Math.PI / 2 : 0} castShadow receiveShadow>
      {glass ? (
        <meshStandardMaterial color={color} transparent opacity={0.6} roughness={0.15} />
      ) : (
        <meshStandardMaterial color={color} map={tex} roughness={0.6} metalness={0.25} />
      )}
    </mesh>
  );
}

/** Letreiro pintado na água sul do telhado (voltada para a avenida). */
function RoofText({ text, length, span, rise }: { text: string; length: number; span: number; rise: number }) {
  const half = span / 2;
  const slope = Math.hypot(half, rise);
  const alpha = Math.atan2(rise, half);
  const tex = roofTextTexture(text);
  const n = new THREE.Vector3(0, half, rise).normalize().multiplyScalar(0.04);
  return (
    <mesh position={[0, rise / 2 + n.y, half / 2 + n.z]} rotation-x={-(Math.PI / 2 - alpha)}>
      <planeGeometry args={[length * 0.86, slope * 0.92]} />
      <meshStandardMaterial map={tex} transparent depthWrite={false} roughness={0.7} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

/** Estrutura aberta: cobertura sobre pilares (passarelas, portaria). */
function Canopy({ b, highlighted }: { b: BuildingDef; highlighted: boolean }) {
  return (
    <>
      {b.parts.map((p, i) => {
        const nx = Math.max(2, Math.round(p.w / 5) + 1);
        const nz = Math.max(2, Math.round(p.d / 5) + 1);
        const posts: [number, number][] = [];
        for (let a = 0; a < nx; a++)
          for (const c of [0, nz - 1]) posts.push([-p.w / 2 + 0.4 + (a * (p.w - 0.8)) / (nx - 1), -p.d / 2 + 0.4 + (c * (p.d - 0.8)) / Math.max(1, nz - 1)]);
        return (
          <group key={i} position={[p.x, 0, p.z]}>
            {posts.map(([x, z], k) => (
              <mesh key={k} position={[x, b.h / 2, z]} castShadow>
                <boxGeometry args={[0.35, b.h, 0.35]} />
                <meshStandardMaterial color="#e5e7eb" roughness={0.7} />
              </mesh>
            ))}
            <mesh position-y={b.h + 0.2} castShadow receiveShadow>
              <boxGeometry args={[p.w + 0.6, 0.4, p.d + 0.6]} />
              <meshStandardMaterial color={highlighted ? '#ffffff' : b.roofColor} roughness={0.6} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

function Containers({ b, highlighted }: { b: BuildingDef; highlighted: boolean }) {
  const tex = containerTexture();
  return (
    <>
      {b.parts.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]}>
          <mesh position-y={b.h / 2} castShadow receiveShadow>
            <boxGeometry args={[p.w, b.h, p.d]} />
            <meshStandardMaterial color={highlighted ? '#ffffff' : b.roofColor} map={tex} roughness={0.55} metalness={0.25} />
          </mesh>
          <mesh position-y={b.h * 0.18}>
            <boxGeometry args={[p.w + 0.04, 0.35, p.d + 0.04]} />
            <meshStandardMaterial color="#1f5f9e" roughness={0.5} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function WaterTower({ b }: { b: BuildingDef }) {
  const p = b.parts[0];
  const legH = b.h * 0.62;
  return (
    <group position={[p.x, 0, p.z]}>
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz], i) => (
        <mesh key={i} position={[sx * 1.4, legH / 2, sz * 1.4]} castShadow>
          <boxGeometry args={[0.35, legH, 0.35]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.6} />
        </mesh>
      ))}
      <mesh position-y={legH + 2} castShadow receiveShadow>
        <cylinderGeometry args={[2.2, 2.2, 4, 6]} />
        <meshStandardMaterial color="#e8eef3" roughness={0.5} metalness={0.2} flatShading />
      </mesh>
      <mesh position-y={legH + 4.5} castShadow>
        <coneGeometry args={[2.4, 1, 6]} />
        <meshStandardMaterial color={b.roofColor} roughness={0.5} flatShading />
      </mesh>
    </group>
  );
}

/** Reservatórios horizontais (cilindros brancos deitados). */
function Tanks({ b }: { b: BuildingDef }) {
  return (
    <>
      {b.parts.map((p, i) => (
        <group key={i} position={[p.x, p.d / 2 + 0.3, p.z]} rotation-y={b.rot ?? 0}>
          <mesh rotation-z={Math.PI / 2} castShadow receiveShadow>
            <capsuleGeometry args={[p.d / 2, p.w - p.d, 6, 20]} />
            <meshStandardMaterial color={b.roofColor} roughness={0.35} metalness={0.15} />
          </mesh>
        </group>
      ))}
    </>
  );
}
