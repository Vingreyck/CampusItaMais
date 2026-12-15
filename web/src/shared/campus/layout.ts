/**
 * PLANTA REAL do Campus Prof. Alberto Carvalho (UFS · Itabaiana/SE).
 *
 * Fontes:
 *  - "Levantamento Planialtimétrico Semi-cadastral" (UFS, out/2021, escala 1/500, SAD69 / UTM 24S):
 *    contorno do terreno (vértices V1–V5), muro, cerca, prédios, vias, árvores e mobiliário.
 *  - "Guia de Localização no nosso Campus" (2023): nomes atuais dos blocos e contêineres.
 *  - Imagem de satélite: o antigo ginásio virou o Auditório (com "UFS" pintado no telhado) e há placas solares nos telhados.
 *
 * Sistema de coordenadas (metros): origem no ponto UTM E 671130 / N 8818825, girado 2,6° para alinhar
 * com o campus (a avenida fica na horizontal). X cresce para leste; Z cresce para o sul (avenida).
 * Alturas não constam do levantamento: foram estimadas pelo número de pavimentos (guia 2023).
 */

export interface Rect {
  x: number;
  z: number;
  w: number; // largura (eixo X)
  d: number; // profundidade (eixo Z)
}

export type Pt = [x: number, z: number];

/** Retângulo a partir das bordas medidas na planta. */
function R(x0: number, x1: number, z0: number, z1: number): Rect {
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
}

export type RoofKind = 'flat' | 'solar' | 'gable-x' | 'gable-z' | 'hip' | 'arch-x' | 'glass';

export interface BuildingDef {
  id: string;
  name: string;
  parts: Rect[];
  h: number;
  floors?: number;
  roof?: RoofKind;
  roofColor: string;
  /** Altura da cumeeira acima das paredes (telhados inclinados). */
  rise?: number;
  /** Letreiro pintado no telhado (lado da avenida). */
  roofText?: string;
  kind?: 'block' | 'tower' | 'tank' | 'container' | 'canopy';
  rot?: number;
  /** Construção vizinha (fora do campus), desenhada em tom neutro. */
  context?: boolean;
}

// ───────────────────────────── Terreno ─────────────────────────────

/** Vértices oficiais do terreno (quadro de coordenadas do levantamento). Área 20.621,63 m². */
export const LOT: Pt[] = [
  [-136.38, 37.85], // V1 · esquina da avenida, lado oeste
  [-146.59, -40.7], // V2
  [92.82, -41.48], // V3
  [105.16, -26.12], // V4 · portão lateral (Estrada do Sítio Porto)
  [144.13, 37.79], // V5 · esquina da avenida, lado leste
];

/** Muro de 2,50 m (oeste e norte). */
export const WALL: Pt[] = [LOT[0], LOT[1], LOT[2]];

/** Cerca (leste e frente), com a abertura da entrada principal. */
export const FENCES: Pt[][] = [
  [LOT[3], LOT[4], [-4.1, 37.82]],
  [[-13.1, 37.83], LOT[0]],
];

export const CAMPUS_CENTER = { x: -1, z: -1.5 };
/** Retângulo que envolve o terreno + avenida (enquadramento da câmera). */
export const CAMPUS_BOUNDS = { minX: -147, maxX: 145, minZ: -42, maxZ: 56 };

// ───────────────────────────── Prédios ─────────────────────────────

const SOLAR = '#2b3a55';

export const BUILDINGS: BuildingDef[] = [
  {
    id: 'bloco-a',
    name: 'Bloco A · Direção e Vice-direção',
    // Prédio 01-A, com dois pátios internos
    parts: [R(79.6, 85.9, -10.2, 29.6), R(92, 102.4, -10.2, 29.6), R(85.9, 92, -10.2, 2.3), R(85.9, 92, 12.1, 14.9), R(85.9, 92, 22.1, 29.6)],
    h: 4.8,
    roof: 'solar',
    roofColor: SOLAR,
  },
  {
    id: 'bloco-b',
    name: 'Bloco B · SAES, NTI e laboratórios',
    parts: [R(28.2, 41.4, -25.7, 2.1)],
    h: 4.8,
    roof: 'solar',
    roofColor: SOLAR,
  },
  {
    id: 'biblioteca',
    name: 'Biblioteca · Mini-auditório',
    parts: [R(28.2, 41.4, 2.1, 29.6)],
    h: 6.6,
    floors: 1,
    roof: 'solar',
    roofColor: SOLAR,
  },
  {
    id: 'biblioteca-anexo',
    name: 'Biblioteca · Mini-auditório',
    parts: [R(41.4, 48.4, 2.1, 29.6)],
    h: 5.6,
    floors: 1,
    roof: 'flat',
    roofColor: '#d9dde1',
  },
  {
    id: 'bloco-c',
    name: 'Bloco C · Salas de aula e laboratórios',
    parts: [R(0.9, 16.1, -25.9, 27)],
    h: 8.4,
    floors: 2,
    roof: 'solar',
    roofColor: SOLAR,
  },
  {
    id: 'bloco-d-salas',
    name: 'Bloco D · Salas de aula',
    parts: [R(-98.3, -80.7, -3.7, 29.1)],
    h: 8.4,
    floors: 2,
    roof: 'gable-z',
    rise: 2.2,
    roofColor: '#8e969e',
  },
  {
    id: 'bloco-d-dep',
    name: 'Bloco D · Departamentos',
    parts: [R(-117, -72.1, -31.4, -9.9)],
    h: 4.8,
    roof: 'solar',
    roofColor: SOLAR,
  },
  {
    id: 'laje-d',
    name: 'Bloco D · Ligação (laje)',
    parts: [R(-98.3, -86.3, -9.9, -3.7)],
    h: 3.6,
    roof: 'flat',
    roofColor: '#c9ccc8',
  },
  {
    id: 'auditorio',
    name: 'Auditório (antigo ginásio)',
    parts: [R(-55.9, -23.7, -14.7, 15.7)],
    h: 9.5,
    floors: 1,
    roof: 'gable-x',
    rise: 3,
    roofColor: '#e9ecef',
    roofText: 'UFS',
  },
  {
    id: 'vestiario',
    name: 'Auditório · Camarins (antigo vestiário)',
    parts: [R(-61.3, -55.9, -6, 6.9)],
    h: 4,
    roof: 'flat',
    roofColor: '#cfd4d8',
  },
  {
    id: 'passarela',
    name: 'Passarela coberta',
    parts: [R(-23.7, 0.9, -3.3, 4.4)],
    h: 4.2,
    kind: 'canopy',
    roofColor: '#b7c0c8',
  },
  {
    id: 'passarela-cb',
    name: 'Passarela coberta',
    parts: [R(16.1, 28.2, 1.9, 4.3)],
    h: 4.2,
    kind: 'canopy',
    roofColor: '#b7c0c8',
  },
  {
    id: 'nippec',
    name: 'NIPPEC · Pós-graduação',
    parts: [R(-62.3, -39.9, -33.7, -24.1)],
    h: 4.5,
    roof: 'hip',
    rise: 2,
    roofColor: '#9aa3ab',
  },
  {
    id: 'estufa',
    name: 'Estufa',
    parts: [R(-36.9, -12.9, -35.9, -26.4)],
    h: 3.4,
    roof: 'glass',
    rise: 1.6,
    roofColor: '#dfeee6',
  },
  {
    id: 'resun',
    name: 'RESUN · Restaurante Universitário',
    // Prédio em anel em volta de um pátio
    parts: [R(-128.9, -120, 5, 27.3), R(-108.9, -105.1, 5, 27.3), R(-120, -108.9, 5, 10), R(-120, -108.9, 24.6, 27.3)],
    h: 4.2,
    roof: 'flat',
    roofColor: '#c7a58c',
  },
  {
    id: 'apoio-resun',
    name: 'Edificação de apoio',
    parts: [R(-111.2, -106.1, 29.5, 34.5)],
    h: 3,
    roof: 'flat',
    roofColor: '#b9bfc5',
  },
  {
    id: 'vivencia',
    name: 'Centro de Vivência · Lanchonete e DCE',
    parts: [R(110, 124.8, 16.1, 30.9)],
    h: 3.8,
    roof: 'hip',
    rise: 3,
    roofColor: '#c8775a',
  },
  {
    id: 'portaria',
    name: 'Portaria principal',
    parts: [R(-13.1, -4.1, 32.3, 37.6)],
    h: 3.2,
    kind: 'canopy',
    roofColor: '#7aa7c7',
  },
  {
    id: 'portaria-lateral',
    name: 'Portaria lateral',
    parts: [R(91.1, 96.1, -30.4, -26.1)],
    h: 3,
    roof: 'flat',
    roofColor: '#7aa7c7',
  },
  {
    id: 'gas',
    name: 'Central de gás',
    parts: [R(20.9, 22.3, -25.9, -15.7)],
    h: 2.2,
    roof: 'flat',
    roofColor: '#c3c8cc',
  },
  {
    id: 'lixo',
    name: 'Abrigo de resíduos',
    parts: [{ x: 105.7, z: -19.6, w: 4.6, d: 3.2 }],
    h: 2.4,
    rot: 0.99,
    roof: 'flat',
    roofColor: '#b6bcc2',
  },
  {
    id: 'reservatorio',
    name: 'Reservatório de água',
    parts: [{ x: -120.9, z: -10.2, w: 4, d: 4 }],
    h: 11,
    kind: 'tower',
    roofColor: '#a7b4c2',
  },
  {
    id: 'reservatorios-cb',
    name: 'Reservatórios',
    parts: [
      { x: 22.4, z: 11.8, w: 5.4, d: 2.4 },
      { x: 22.4, z: 17.3, w: 5.4, d: 2.4 },
    ],
    h: 2.4,
    kind: 'tank',
    rot: -0.55,
    roofColor: '#eef1f4',
  },
  // Contêineres (guia de localização 2023 — posições aproximadas)
  {
    id: 'cont-lab',
    name: 'Contêiner · Laboratório',
    parts: [R(3.9, 9.95, -36.1, -33.66), R(3.9, 9.95, -33.56, -31.12), R(3.9, 9.95, -31.02, -28.58)],
    h: 2.6,
    kind: 'container',
    roofColor: '#e9eef2',
  },
  {
    id: 'cont-sala',
    name: 'Contêiner · Sala de aula',
    parts: [R(29, 38, -36.1, -33.66), R(29, 38, -33.56, -31.12), R(29, 38, -31.02, -28.58)],
    h: 2.6,
    kind: 'container',
    roofColor: '#e9eef2',
  },
  {
    id: 'cont-banheiros',
    name: 'Contêiner · Banheiros',
    parts: [R(22.8, 25.24, -24.2, -15.2), R(25.34, 27.78, -24.2, -15.2)],
    h: 2.6,
    kind: 'container',
    roofColor: '#e9eef2',
  },
  {
    id: 'cont-manutencao',
    name: 'Contêiner · Manutenção',
    parts: [R(80.5, 86.56, -24.3, -21.86)],
    h: 2.6,
    kind: 'container',
    roofColor: '#e9eef2',
  },

  // Vizinhança do outro lado da avenida (volumes ilustrativos, só para contexto)
  { id: 'viz-delegacia', name: 'Delegacia Regional', parts: [R(-20, 6, 64, 76)], h: 3, roof: 'flat', roofColor: '#d6d9dc', context: true },
  { id: 'viz-saude', name: 'Secretaria Municipal de Saúde', parts: [R(20, 48, 64, 78)], h: 3, roof: 'flat', roofColor: '#d6d9dc', context: true },
  {
    id: 'viz-colegio',
    name: 'Colégio Estadual Dr. Augusto César Leite',
    parts: [R(74, 116, 63, 85)],
    h: 4,
    roof: 'arch-x',
    rise: 3,
    roofColor: '#d6d9dc',
    context: true,
  },
  { id: 'viz-colegio-2', name: 'Colégio Estadual Dr. Augusto César Leite', parts: [R(56, 70, 64, 92)], h: 3, roof: 'flat', roofColor: '#d6d9dc', context: true },
  { id: 'viz-leste', name: 'Edificação vizinha', parts: [R(120.5, 135.5, 62, 80), R(135.5, 148, 70.5, 80)], h: 3, roof: 'flat', roofColor: '#d6d9dc', context: true },
];

// ───────────────────────────── Chão: vias, calçadas e estacionamentos ─────────────────────────────

export interface Surface {
  poly: Pt[];
  kind: 'cobble' | 'asphalt' | 'concrete' | 'sidewalk';
}

const rectPoly = (x0: number, x1: number, z0: number, z1: number): Pt[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

export const SURFACES: Surface[] = [
  // Av. Vereador Olímpio Grande (paralelepípedo) e calçadas
  { kind: 'sidewalk', poly: rectPoly(-215, 152, 37.85, 41.8) },
  { kind: 'cobble', poly: rectPoly(-215, 152, 41.8, 55.8) },
  { kind: 'asphalt', poly: rectPoly(152, 215, 41.8, 55.8) },
  { kind: 'sidewalk', poly: rectPoly(-215, 215, 55.8, 59.6) },
  // Rua José Luciano Siqueira
  { kind: 'cobble', poly: rectPoly(-42, -32, 55.8, 140) },
  // Estrada do Sítio Porto (portão lateral)
  { kind: 'asphalt', poly: [[85.9, -62.3], [153.8, 41.8], [162.9, 41.8], [92.3, -66.5]] },
  { kind: 'sidewalk', poly: [[92.82, -41.48], [105.16, -26.12], [144.13, 37.79], [151.4, 37.85], [99.5, -41.5]] },

  // Pisos internos (cimentado / rampas)
  { kind: 'concrete', poly: rectPoly(-13.1, 118, 31.4, 34.4) }, // rampa secundária de acesso à guarita
  { kind: 'concrete', poly: rectPoly(-11.6, -5.6, 4.4, 32.3) }, // rampa principal
  { kind: 'concrete', poly: rectPoly(-8, -4.3, -23.6, -3.3) }, // rampa de acesso ao auditório
  { kind: 'concrete', poly: rectPoly(-62.3, -23.7, -22.9, 18.2) }, // calçada em volta do auditório
  { kind: 'concrete', poly: rectPoly(-100.3, -78.6, -8.9, 30) }, // calçada do Bloco D
  { kind: 'concrete', poly: rectPoly(-74, -62.3, -6, 21) }, // rampa de acesso ao Bloco D
  { kind: 'concrete', poly: rectPoly(-118.5, -70.5, -9.9, -7.6) }, // circulação Departamentos
  { kind: 'concrete', poly: rectPoly(-1.5, 17.5, -27.3, 28.4) }, // calçada do Bloco C
  { kind: 'concrete', poly: rectPoly(26.8, 48.4, -27.3, 31) }, // calçada do Bloco B / Biblioteca
  { kind: 'concrete', poly: rectPoly(41.4, 76.8, -34.8, -23.6) }, // rampas de acesso ao Bloco B
  { kind: 'concrete', poly: rectPoly(41.4, 53.6, -23.6, 2.1) },
  { kind: 'concrete', poly: rectPoly(64.5, 69.3, -24, 33) }, // corredor Bloco B ↔ Bloco A
  { kind: 'concrete', poly: rectPoly(48.4, 79.6, 9.6, 12.1) },
  { kind: 'concrete', poly: rectPoly(48.4, 69.3, 27.4, 29.8) },
  { kind: 'concrete', poly: rectPoly(78.2, 108.6, -12, 31) }, // calçada do Bloco A
  { kind: 'concrete', poly: rectPoly(108.6, 126.5, 30.9, 33) }, // acesso à Vivência
  { kind: 'concrete', poly: rectPoly(96.1, 104.3, -30.4, -26.7) }, // portaria lateral

  // Estacionamentos
  { kind: 'asphalt', poly: rectPoly(2.1, 41, -37.1, -27.3) },
  { kind: 'asphalt', poly: [[76, -29.4], [100.5, -29.4], [104.8, -26.2], [106.2, -22.5], [106.2, -12.4], [78.2, -12.4], [76, -16]] },
  { kind: 'asphalt', poly: rectPoly(-74.5, 2.1, -40.6, -36.6) }, // via de serviço junto ao muro
];

/** Vagas pintadas (linhas) e carros estacionados. */
export const PARKING_LOTS: { x0: number; x1: number; z: number; depth: number; dir: 1 | -1 }[] = [
  { x0: 11, x1: 28, z: -37.1, depth: 5, dir: 1 },
  { x0: 79, x1: 104, z: -12.4, depth: 5, dir: -1 },
];

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CARS = (() => {
  const rand = mulberry32(7);
  const colors = ['#e2e8f0', '#94a3b8', '#ef4444', '#3b82f6', '#f8fafc', '#1e293b', '#f59e0b', '#64748b'];
  const out: { x: number; z: number; r: number; c: string }[] = [];
  for (const p of PARKING_LOTS) {
    for (let x = p.x0 + 1.3; x < p.x1 - 1; x += 2.6) {
      if (rand() < 0.35) continue;
      out.push({ x, z: p.z + p.dir * (p.depth / 2), r: 0, c: colors[Math.floor(rand() * colors.length)] });
    }
  }
  // Carros estacionados em diagonal na avenida, do lado do campus (como na imagem de satélite)
  for (let x = -118; x < 132; x += 3.1) {
    if (x > -15 && x < -2) continue; // em frente à entrada principal
    if (rand() < 0.3) continue;
    out.push({ x, z: 44.4, r: -0.95, c: colors[Math.floor(rand() * colors.length)] });
  }
  return out;
})();

// ───────────────────────────── Vegetação (posições do levantamento) ─────────────────────────────

/** Árvores de copa grande. */
export const TREES_BIG: Pt[] = [
  [120.9, 6.7], [117.9, 2.1], [112.3, -6.9], [109.1, -11.7], [125, 13.2], [129, 19.8], [127.2, 35.8], [120.4, 35.8], [112.5, 35.7],
  [-73.6, -35.7], [-82.2, -35.9], [-92.3, -35.9], [-102.4, -35.7], [-112.9, -35.3],
  [-110.6, -4.7], [-103.3, 0.9], [-103.5, 8.8], [-103.6, 16.6], [-103.6, 25.4],
  [-68, 36], [-80.8, 36.1], [-89.5, 35.9], [-97.9, 36], [-112.5, 35.9], [-130.4, 35.4], [-68, 26.3],
];

/** Coqueiros/palmeiras. */
export const PALMS: Pt[] = [
  [-139.8, -36.1], [-138.4, -24.2], [-137.2, -13.5], [-136.4, -0.9], [-134.8, 11.2], [-133.7, 23.5],
  [-128.4, -7.7], [-128.9, -18.4], [-129.8, -28.7], [-129.2, -37.6], [-122.5, -32.7], [-121.9, -23],
  [102.1, 35.8], [140.1, 35.9], [121.5, 13.1],
];

/** Árvores menores (arborização junto à cerca e pátios). */
export const TREES_SMALL: Pt[] = [
  [-72.6, 35.8], [-65.5, 35.7], [-60.7, 35.7], [-52.7, 35.5], [-49.9, 35.2], [-46, 35.2], [-42.4, 35.1], [-38.5, 35.1],
  [-34.8, 34.9], [-30.5, 34.6], [-26.2, 34.4], [-15, 23.7], [-15, 28.1], [-15.1, 32], [-15.2, 36.1], [-2.2, 37],
  [4, 37.1], [11, 36.3], [17.9, 36.4], [24.6, 36.1], [32.2, 35.7], [36.3, 35.7], [111.5, 37.3], [93.1, 37.2],
  [88.9, 35.5], [85.1, 35.7], [80.3, 36], [75.1, 36.3], [69.9, 36.5], [65.4, 36.5], [42.9, 35.7], [49.7, 35.1],
  [55.7, 35.1], [60.5, 35.8], [51.3, 24.1], [-4.6, -14.8], [-5, -11], [-5.2, -6.5], [60.8, 31.5], [60.7, 23.8],
  [60.9, 19.1], [60.8, 14.8], [74, 20.2], [67.9, 19.1], [61, -0.8], [125.5, 33.2], [137.3, 33.6],
];

// ───────────────────────────── Mobiliário ─────────────────────────────

/** Palco ao ar livre (losango "UFS") com arquibancada em volta. */
export const STAGE = { x: -39.9, z: 24.4, half: 3.95 };
export const BLEACHERS: Pt[][] = [0, 1, 2].map((k) => [
  [-47.6 + 1.1 * k, 23.2],
  [-43.6 + 0.6 * k, 30.9 - 1.1 * k],
  [-35.4 - 0.6 * k, 30.9 - 1.1 * k],
  [-32 - 1.1 * k, 23.2],
]);

/** Mastros das bandeiras. */
export const FLAGPOLES: { x: number; z: number; color: string }[] = [
  { x: -27.1, z: 23.7, color: '#169b62' },
  { x: -24.6, z: 23.7, color: '#f5c518' },
  { x: -22.1, z: 23.7, color: '#1d4ea3' },
  { x: -19.6, z: 23.7, color: '#f8fafc' },
];

// ───────────────────────────── Utilidades ─────────────────────────────

function insidePolygon(x: number, z: number, poly: Pt[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Mantém o ponto dentro do terreno do campus (projeta na divisa mais próxima se cair fora). */
export function clampToCampus(x: number, z: number) {
  if (insidePolygon(x, z, LOT)) return { x, z };
  let best = { x, z, d: Infinity };
  for (let i = 0; i < LOT.length; i++) {
    const [ax, az] = LOT[i];
    const [bx, bz] = LOT[(i + 1) % LOT.length];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const px = ax + t * dx;
    const pz = az + t * dz;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { x: px, z: pz, d };
  }
  // Recua 1,5 m para dentro, em direção ao centro do campus
  const vx = CAMPUS_CENTER.x - best.x;
  const vz = CAMPUS_CENTER.z - best.z;
  const len = Math.hypot(vx, vz) || 1;
  return { x: best.x + (vx / len) * 1.5, z: best.z + (vz / len) * 1.5 };
}
