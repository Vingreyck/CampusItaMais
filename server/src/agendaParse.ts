/**
 * Cadastro rápido da agenda: entende frases como
 *   "amanhã 14h DIACI"
 *   "sexta às 9 reunião com o Prof. João sobre o refeitório"
 *   "hoje 10h30 CTI; 15h SECOMI"            (várias de uma vez)
 *   "amanhã 9h DIACI, 14h Coordenação de Física e 16h Reitoria"   (ditado)
 * Sem IA: regras simples, rápidas e previsíveis. A data padrão é hoje.
 */
import { canonical, KNOWN_SECTORS, mentions, sectorsIn } from './sectors';

export interface ParsedMeeting {
  date: string;
  time: string;
  withWhom: string;
  sector: string;
  notes: string;
  raw: string;
}

/** Minúsculas e sem acento, com o MESMO comprimento do original (para recortar o texto original pelas posições). */
function fold(s: string) {
  let out = '';
  for (const ch of s) {
    const f = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    out += f.length === ch.length ? f : ch.toLowerCase().slice(0, ch.length).padEnd(ch.length, ' ');
  }
  return out;
}

export function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const pad = (n: number) => String(n).padStart(2, '0');
const isValidDate = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const WEEKDAYS: Record<string, number> = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
const DATE_WORDS = String.raw`(?:depois de amanha|amanha|hoje|(?:(?:na|no|nesta|neste|esta|este|proxima|proximo)\s+)?(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:[- ]feira)?|dia\s+\d{1,2}(?:\/\d{1,2}(?:\/\d{2,4})?)?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)`;
const TIME_START = String.raw`(?:(?:as|a partir das)\s+\d{1,2}|\d{1,2}\s*(?:h|:)\s*\d{0,2}|meio[- ]dia)`;

type Range = [number, number];

/** Separa várias reuniões ditadas numa frase só: quebra em ; e linhas, e em "," / " e " quando o que vem depois começa com data ou hora. */
function splitSegments(text: string): string[] {
  const parts: string[] = [];
  for (const line of text.split(/[\n;]+/)) {
    const f = fold(line);
    const re = new RegExp(String.raw`\s*(?:,|\.|\be\b)\s*(?=(?:${DATE_WORDS}|${TIME_START})\b)`, 'g');
    let last = 0;
    for (const m of f.matchAll(re)) {
      if (m.index! > last) parts.push(line.slice(last, m.index));
      last = m.index! + m[0].length;
    }
    parts.push(line.slice(last));
  }
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}

function findDate(f: string, base: string): { date: string; range: Range } | null {
  let m: RegExpMatchArray | null;
  if ((m = f.match(/\bdepois de amanha\b/))) return { date: addDays(base, 2), range: [m.index!, m.index! + m[0].length] };
  if ((m = f.match(/\bamanha\b/))) return { date: addDays(base, 1), range: [m.index!, m.index! + m[0].length] };
  if ((m = f.match(/\bhoje\b/))) return { date: base, range: [m.index!, m.index! + m[0].length] };
  if ((m = f.match(/\b(?:(na|no|nesta|neste|esta|este|proxima|proximo)\s+)?(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:[- ]feira)?\b/))) {
    const target = WEEKDAYS[m[2]];
    let diff = (target - weekday(base) + 7) % 7;
    if (m[1]?.startsWith('proxim') && diff === 0) diff = 7;
    return { date: addDays(base, diff), range: [m.index!, m.index! + m[0].length] };
  }
  if ((m = f.match(/\b(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    const [by] = base.split('-').map(Number);
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : by;
    if (!isValidDate(y, mo, d)) return null;
    let iso = `${y}-${pad(mo)}-${pad(d)}`;
    if (!m[3] && iso < addDays(base, -1)) iso = `${++y}-${pad(mo)}-${pad(d)}`; // "05/01" dito em dezembro = ano que vem
    return { date: iso, range: [m.index!, m.index! + m[0].length] };
  }
  if ((m = f.match(/\bdia\s+(\d{1,2})\b/))) {
    let [y, mo] = base.split('-').map(Number);
    const d = Number(m[1]);
    if (d < Number(base.slice(8, 10))) mo === 12 ? ((mo = 1), y++) : mo++;
    if (!isValidDate(y, mo, d)) return null;
    return { date: `${y}-${pad(mo)}-${pad(d)}`, range: [m.index!, m.index! + m[0].length] };
  }
  return null;
}

function findTime(f: string): { time: string; range: Range } | null {
  let m: RegExpMatchArray | null;
  const tail = (end: number, h: number) => {
    // "2 da tarde", "8 da noite", "9 da manhã"
    const t = f.slice(end).match(/^\s*(?:da|de)\s+(manha|tarde|noite)\b/);
    if (!t) return { end, h };
    return { end: end + t[0].length, h: t[1] !== 'manha' && h < 12 ? h + 12 : h };
  };
  if ((m = f.match(/\b(?:(?:as|a partir das)\s+)?meio[- ]dia(?:\s+e\s+meia)?\b/))) {
    return { time: m[0].includes('meia') ? '12:30' : '12:00', range: [m.index!, m.index! + m[0].length] };
  }
  const patterns = [
    /\b(?:(?:as|a partir das)\s+)?(\d{1,2})\s*(?:h|:)\s*(\d{2})?(?![\d/])(?:\s*(?:hs?|horas?|min)\b)?/,
    /\b(?:(?:as|a partir das)\s+)?(\d{1,2})\s+horas?\b/,
    /\b(?:as|a partir das)\s+(\d{1,2})(?![\d/:h])\b/,
  ];
  for (const re of patterns) {
    m = f.match(re);
    if (!m) continue;
    const r = tail(m.index! + m[0].length, Number(m[1]));
    const min = m[2] ? Number(m[2]) : 0;
    if (r.h > 23 || min > 59) continue;
    return { time: `${pad(r.h)}:${pad(min)}`, range: [m.index!, r.end] };
  }
  return null;
}

const blank = (s: string, [a, b]: Range) => s.slice(0, a) + ' '.repeat(b - a) + s.slice(b);

function cleanWho(s: string) {
  return s
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, '')
    .replace(/^(?:e|às|as)\s+/i, '')
    .replace(/^(?:(?:tenho|terei|marcar|marcada|marcado|agendar)\s+)?(?:(?:uma|a)\s+)?(?:reuni[aã]o|encontro|conversa|visita|audi[eê]ncia)\b\s*/i, '')
    .replace(/^(?:com|c\/)\s+(?:(?:a|o|as|os)\s+)?/i, '')
    .replace(/^(?:a|o)\s+(?=[A-ZÀ-Ú])/, '')
    .replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, '')
    .trim();
}

function detectSector(text: string): string {
  for (const k of KNOWN_SECTORS) if (k.length >= 3 && mentions(text, k)) return canonical(k);
  const found = sectorsIn(text);
  return found.length ? canonical(found[0]) : '';
}

export function parseAgenda(text: string, base: string): ParsedMeeting[] {
  const out: ParsedMeeting[] = [];
  let lastDate = base;
  for (const raw of splitSegments(text.normalize('NFC'))) {
    let work = raw;
    let f = fold(raw);
    const d = findDate(f, base);
    let date = lastDate;
    if (d) {
      date = d.date;
      work = blank(work, d.range);
      f = blank(f, d.range);
    }
    lastDate = date;
    const t = findTime(f);
    let time = '';
    if (t) {
      time = t.time;
      work = blank(work, t.range);
      f = blank(f, t.range);
    }
    // "… sobre o refeitório" vira observação
    let notes = '';
    const about = fold(work).match(/\s(?:sobre|para tratar de|pra tratar de|para falar de|pra falar de|para falar sobre|assunto:?)\s/);
    if (about) {
      notes = cleanWho(work.slice(about.index! + about[0].length)).replace(/^(?:o|a|os|as)\s+/i, '');
      work = work.slice(0, about.index!);
    }
    let withWhom = cleanWho(work);
    const sector = detectSector(withWhom || raw);
    if (!withWhom && sector) withWhom = sector;
    if (!withWhom) continue;
    // Sigla digitada em minúsculas vira a sigla oficial ("diaci" → DIACI); nomes (Reitoria, Gestão) ficam como escritos.
    if (sector && fold(withWhom) === fold(sector) && !/^(REITORIA|GESTÃO)$/.test(sector)) withWhom = sector;
    withWhom = withWhom.charAt(0).toUpperCase() + withWhom.slice(1);
    out.push({ date, time, withWhom: withWhom.slice(0, 160), sector, notes: notes.slice(0, 500), raw: raw.slice(0, 300) });
  }
  return out;
}
