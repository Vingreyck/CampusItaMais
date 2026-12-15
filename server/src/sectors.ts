/**
 * Identificação de setores citados nas subtarefas (ex.: "Reunião com a DIACI") para montar pautas de reunião.
 * Sem IA: usa siglas em maiúsculas + uma lista de setores conhecidos do campus (guia de localização 2023).
 */

/** Remove acentos e põe em maiúsculas, para comparar sem se importar com grafia. */
export function norm(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

/** Setores/unidades que costumam aparecer em pautas, mesmo que ainda não tenham subtarefa. */
export const KNOWN_SECTORS = ['DIACI', 'DIAESI', 'DIPEXI', 'DIOPI', 'SECI', 'SECOMI', 'COADI', 'CPPGI', 'CTI', 'PROGRAD', 'PROEX', 'REITORIA', 'GESTÃO'];

/** Grafias alternativas/erros de digitação vistos nos dados → sigla oficial. */
const ALIASES: Record<string, string> = { CPGI: 'CPPGI', CPPG: 'CPPGI', COMUNICACAO: 'SECOM', GESTAO: 'GESTÃO', DIRECAO: 'GESTÃO' };

/** Siglas em maiúsculas que NÃO são setores. */
const IGNORE = new Set(['ITA', 'UFS', 'FIM', 'SOBRE', 'ESTA', 'AFINS', 'INTERNO', 'CAMPUS', 'REVISAR', 'DESCUTIR', 'PRO', 'ACAO', 'TODOS', 'PARA', 'COM', 'DOS', 'DAS', 'NOVO', 'NOVA', 'ATE', 'ETC', 'PDF', 'TI', 'SAMU']);

const NAMED = [
  { label: 'REITORIA', re: /\bREITORIA\b/ },
  { label: 'GESTÃO', re: /\b(GESTAO|DIRECAO)\b/ },
];

export function canonical(sector: string) {
  const n = norm(sector).trim();
  return ALIASES[n] ?? n;
}

/** Variantes (já normalizadas) que contam como o mesmo setor. */
export function variantsOf(sector: string) {
  const c = canonical(sector);
  const set = new Set<string>([c, norm(c)]);
  for (const [alias, to] of Object.entries(ALIASES)) if (to === c) set.add(alias);
  return [...set];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Texto cita o setor como palavra inteira? (PROEX não casa com PROEXI.) */
export function mentions(text: string, sector: string) {
  const t = norm(text);
  return variantsOf(sector).some((v) => new RegExp(`(^|[^A-Z0-9])${escapeRe(norm(v))}([^A-Z0-9]|$)`).test(t));
}

/** Setores citados num texto (siglas de 3–8 letras + nomes como Reitoria e Gestão). */
export function sectorsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.normalize('NFC').matchAll(/(?<![A-Za-zÀ-ú0-9])[A-ZÀ-Ú]{3,8}(?![A-Za-zÀ-ú0-9])/g)) {
    const c = canonical(m[0]);
    if (!IGNORE.has(c)) out.add(c);
  }
  const n = norm(text);
  for (const e of NAMED) if (e.re.test(n)) out.add(e.label);
  return [...out];
}

export function isMeeting(text: string) {
  return /REUNI/.test(norm(text));
}

/**
 * Assunto de cada setor (palavras-chave): permite montar a pauta mesmo quando nenhuma subtarefa cita o nome do setor.
 * São sugestões iniciais; o usuário pode editá-las no painel (ficam salvas no banco).
 * Cada palavra casa no início de uma palavra do texto ("reserv" pega "reserva" e "reservas").
 */
export const DEFAULT_AREAS: Record<string, string[]> = {
  DIACI: ['reserva de', 'espaço', 'espaços', 'manutenção', 'limpeza', 'serviços gerais', 'obra', 'reforma', 'patrimônio', 'iluminação', 'segurança', 'vigilância', 'estacionamento', 'transporte', 'frota', 'veículo', 'refeitório', 'auditório', 'salas', 'formando', 'colação'],
  CTI: ['rede', 'wi-fi', 'wifi', 'internet', 'computador', 'laboratório de informática', 'software', 'sistema', 'servidor', 'tecnologia'],
  SECOMI: ['comunicação', 'divulgação', 'site', 'redes sociais', 'imprensa', 'identidade visual'],
  DIPEXI: ['pesquisa', 'extensão', 'pós-graduação', 'iniciação científica', 'grupo de pesquisa'],
  DIAESI: ['assistência estudantil', 'permanência', 'acessibilidade', 'inclusão', 'diversidade', 'bolsa', 'ações afirmativas'],
};

/** Palavras-chave que aparecem no texto (início de palavra, sem acento/caixa). */
export function areaHits(text: string, words: string[]): string[] {
  const t = ` ${norm(text).replace(/[^A-Z0-9]+/g, ' ')} `;
  const hits: string[] = [];
  for (const w of words) {
    const k = norm(w).replace(/[^A-Z0-9]+/g, ' ').trim();
    if (k && t.includes(` ${k}`)) hits.push(w);
  }
  return hits;
}
