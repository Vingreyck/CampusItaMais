import * as THREE from 'three';

/**
 * Texturas procedurais (desenhadas em canvas): nada de imagens externas para baixar.
 * Cada textura é criada uma única vez e reaproveitada.
 */

const cache = new Map<string, THREE.Texture>();

function make(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  cache.set(key, t);
  return t;
}

function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Paralelepípedo: blocos em fiadas desencontradas. 1 repetição = 2 m. */
export function cobbleTexture() {
  return make('cobble', 256, 256, (g) => {
    const r = rng(11);
    g.fillStyle = '#7f786d';
    g.fillRect(0, 0, 256, 256);
    const rows = 8;
    const bh = 256 / rows;
    for (let y = 0; y < rows; y++) {
      const bw = 256 / 5;
      const off = (y % 2) * (bw / 2);
      for (let i = -1; i < 6; i++) {
        const v = 150 + Math.floor(r() * 34);
        g.fillStyle = `rgb(${v + 8},${v + 2},${v - 8})`;
        g.beginPath();
        g.roundRect(i * bw + off + 2, y * bh + 2, bw - 4, bh - 4, 5);
        g.fill();
      }
    }
  });
}

/** Asfalto com granulação leve. 1 repetição = 8 m. */
export function asphaltTexture() {
  return make('asphalt', 256, 256, (g) => {
    const r = rng(5);
    g.fillStyle = '#7b8189';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const v = 105 + Math.floor(r() * 50);
      g.fillStyle = `rgba(${v},${v + 3},${v + 8},0.5)`;
      g.fillRect(r() * 256, r() * 256, 2, 2);
    }
  });
}

/** Piso cimentado com juntas. 1 repetição = 4 m. */
export function concreteTexture() {
  return make('concrete', 128, 128, (g) => {
    const r = rng(3);
    g.fillStyle = '#ece6dc';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 500; i++) {
      const v = 210 + Math.floor(r() * 30);
      g.fillStyle = `rgba(${v},${v - 4},${v - 12},0.6)`;
      g.fillRect(r() * 128, r() * 128, 2, 2);
    }
    g.strokeStyle = 'rgba(150,140,125,0.45)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 128, 128);
  });
}

/** Placas solares: células azul-escuras com moldura clara. 1 repetição = 1 placa (≈ 1 × 2 m). */
export function solarTexture() {
  return make('solar', 64, 128, (g) => {
    g.fillStyle = '#c9d1db';
    g.fillRect(0, 0, 64, 128);
    g.fillStyle = '#1d2f52';
    g.fillRect(3, 3, 58, 122);
    g.strokeStyle = 'rgba(120,150,200,0.35)';
    g.lineWidth = 1;
    for (let x = 3; x < 61; x += 58 / 6) {
      g.beginPath();
      g.moveTo(x, 3);
      g.lineTo(x, 125);
      g.stroke();
    }
    for (let y = 3; y < 125; y += 122 / 10) {
      g.beginPath();
      g.moveTo(3, y);
      g.lineTo(61, y);
      g.stroke();
    }
    const grad = g.createLinearGradient(0, 0, 64, 128);
    grad.addColorStop(0, 'rgba(255,255,255,0.18)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(3, 3, 58, 122);
  });
}

/** Telha metálica ondulada (linhas na direção da água). 1 repetição = 2 m. */
export function metalRoofTexture() {
  return make('metal', 64, 64, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 64, 64);
    for (let x = 0; x < 64; x += 8) {
      g.fillStyle = 'rgba(0,0,0,0.10)';
      g.fillRect(x, 0, 3, 64);
    }
  });
}

/** Lateral de contêiner (frisos verticais). */
export function containerTexture() {
  return make('container', 64, 32, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 64, 32);
    for (let x = 0; x < 64; x += 6) {
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(x, 0, 2, 32);
    }
  });
}

/** Letreiro pintado no telhado (transparente fora das letras). */
export function roofTextTexture(text: string) {
  return make(
    `text:${text}`,
    1024,
    512,
    (g) => {
      g.clearRect(0, 0, 1024, 512);
      g.fillStyle = 'rgba(70,82,96,0.92)';
      g.font = '900 400px "Inter", "Segoe UI", Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 512, 280, 960);
    },
    false,
  );
}
