/**
 * Gravação de reunião → ata enxuta + mudanças propostas (fase 2 do Meu dia).
 *
 * Fluxo, todo em segundo plano (o celular pode fechar o app):
 *  1. cada trecho enviado durante a reunião é transcrito na hora (Whisper da Groq) e o áudio é apagado;
 *  2. ao encerrar, a transcrição inteira passa pela IA. Se for longa, primeiro cada parte vira uma lista
 *     de pontos relevantes (o plano gratuito da Groq aceita ~8 mil tokens por minuto), depois tudo vira a ata;
 *  3. a IA devolve resumo, decisões, encaminhamentos e as mudanças sugeridas (concluir etapas, novas etapas,
 *     próximas reuniões, lembretes pessoais), que o diretor confirma com um toque.
 */
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { addDays } from './agendaParse';
import { availableModels, chatJson, RateLimitError, transcribe } from './ai/groq';
import { splitAudio } from './audio';
import { env } from './env';
export { cleanSegments } from './ai/groq';
import { db } from './db';
import { agenda, recordingParts, recordings, subtasks, tasks } from './db/schema';
import { KNOWN_SECTORS } from './sectors';
import { HttpError } from './util';

export type Proposal = {
  withWhom: string | null;
  summary: string;
  decisions: string[];
  actions: { what: string; who: string | null; due: string | null }[];
  complete: { subtaskId: string; title: string; taskId: string; taskCode: number; taskTitle: string }[];
  newSteps: { taskId: string; taskCode: number; taskTitle: string; title: string; responsibleName: string; dueDate: string | null }[];
  meetings: { date: string; time: string; withWhom: string; notes: string }[];
  personal: string[];
  tasks: { id: string; code: number; title: string }[];
  ata: string;
};

/** Pausas dos novos envios quando a Groq pede para esperar. Os testes reduzem a escala. */
export const timing = { waitScale: 1, maxAttempts: 8, pieceS: 600 };
const sleep = (s: number) => new Promise((r) => setTimeout(r, Math.max(1, s * 1000 * timing.waitScale)));

const CHUNK = 9000; // ~2,5 mil tokens por parte: cabe com folga no limite gratuito por minuto
const DIRECT_LIMIT = 14000; // transcrição até esse tamanho (~15 min) vai direto para a ata, sem etapa intermediária
const POINTS_BUDGET = 8000; // pontos que cabem no pedido final junto com a pauta e a lista de ações
const TPM = 7200; // tokens por pedido, com folga para o limite gratuito de 8 mil por minuto
const estTokens = (chars: number) => Math.ceil(chars / 3.2);

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const weekday = (iso: string) => WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];

export function extOf(mime: string) {
  if (/mp4|m4a|aac/.test(mime)) return 'm4a';
  if (/ogg/.test(mime)) return 'ogg';
  if (/mpeg|mp3/.test(mime)) return 'mp3';
  if (/wav/.test(mime)) return 'wav';
  return 'webm';
}

/** Corta um texto longo em partes, de preferência no fim de uma frase. */
export function chunkText(text: string, size = CHUNK): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > size) {
    const window = rest.slice(0, size);
    const cut = Math.max(window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '));
    const at = cut > size * 0.6 ? cut + 1 : window.lastIndexOf(' ') > 0 ? window.lastIndexOf(' ') : size;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export type OnWait = (message: string) => Promise<void>;
const hm = (d: Date) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Maceio', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

/**
 * Chama a Groq esperando e repetindo quando o limite estoura (em segundo plano, sem pressa).
 * O limite por minuto passa em segundos; o diário pode levar horas: avisa a hora em que continua e espera.
 */
async function patiently<T>(fn: () => Promise<T>, onWait?: OnWait, attempts = timing.maxAttempts, maxWaitS = 6 * 3600): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof RateLimitError && attempt < attempts && (err.retryAfter || 20) <= maxWaitS) {
        const wait = Math.min(Math.max(err.retryAfter || 20, 5), maxWaitS);
        if (wait > 60) await onWait?.(`Limite gratuito da Groq atingido; continuo sozinho por volta das ${hm(new Date(Date.now() + wait * 1000))}`);
        await sleep(wait);
        continue;
      }
      throw err;
    }
  }
}

// ─────────────────────────── contexto da reunião ───────────────────────────

type Meeting = typeof agenda.$inferSelect;

async function meetingContext(m: Meeting) {
  const [open, subs] = await Promise.all([
    db.select({ id: tasks.id, code: tasks.code, title: tasks.title }).from(tasks).where(ne(tasks.status, 'concluido')).orderBy(asc(tasks.code)),
    db.select({ id: subtasks.id, taskId: subtasks.taskId, title: subtasks.title, done: subtasks.done }).from(subtasks),
  ]);
  const { meetingAgendaItems } = await import('./routes/meuDia');
  const pauta = await meetingAgendaItems(m);
  // Etapas pendentes da pauta ganham apelidos curtos (S1, S2…): a IA erra menos do que com ids longos.
  const refs = new Map<string, { subtaskId: string; title: string; taskId: string; taskCode: number; taskTitle: string }>();
  let n = 0;
  for (const it of pauta) for (const p of it.pending) refs.set(`S${++n}`, { subtaskId: p.id, title: p.title, taskId: it.task.id, taskCode: it.task.code, taskTitle: it.task.title });
  return { open, subs, pauta, refs };
}

/** Vocabulário para o Whisper: siglas, com quem é a reunião e as ações da pauta. */
export async function whisperPrompt(m: Meeting, previousTail: string) {
  const { pauta } = await meetingContext(m).catch(() => ({ pauta: [] as { task: { title: string } }[] }));
  const words = [`Reunião na UFS, Campus Prof. Alberto Carvalho, Itabaiana, com ${m.withWhom}.`, `Setores: ${KNOWN_SECTORS.join(', ')}.`, pauta.slice(0, 6).map((p) => p.task.title).join('; ')];
  const tail = previousTail.slice(-300);
  return [words.join(' '), tail].filter(Boolean).join(' ').slice(0, 800);
}

// ─────────────────────────── IA: pontos → ata ───────────────────────────

const POINTS_SYSTEM = `PONTOS_DA_PARTE. Você recebe um trecho da transcrição automática de uma reunião presencial da Direção do Campus Prof. Alberto Carvalho (UFS Itabaiana). A transcrição tem erros e muita conversa sem importância.
Guarde SÓ o que gera registro ou ação: decisões, encaminhamentos (quem faz o quê, até quando), prazos, datas, valores, números, problemas, impedimentos e novas reuniões combinadas.
Descarte cumprimentos, conversa paralela, repetições, piadas, hesitações e ruído. Não invente nada.
Responda só em JSON: {"pontos": ["frase curta e completa, com quem/quando quando dito"]}. Se nada importar, {"pontos": []}.`;

const CONDENSE_SYSTEM = `CONSOLIDAR_PONTOS. Você recebe pontos já extraídos, em ordem, de vários trechos de uma reunião longa da Direção do Campus Prof. Alberto Carvalho (UFS Itabaiana).
Junte os repetidos, descarte o que foi superado por uma decisão posterior e mantenha decisões, encaminhamentos (quem, o quê, até quando), datas, valores, problemas e novas reuniões combinadas. Não invente nada.
Responda só em JSON: {"pontos": ["frase curta e completa"]}.`;

const ATA_SYSTEM = `ATA_DA_REUNIAO. Você é o secretário da Direção do Campus Prof. Alberto Carvalho (UFS Itabaiana) e recebe a transcrição (ou os pontos já extraídos) de uma reunião presencial gravada no celular.
A transcrição automática tem erros e conversa sem importância: descarte cumprimentos, conversa paralela, repetições e ruído. Fique só com o essencial. Não invente nada que não foi dito; na dúvida, deixe de fora.
Responda SOMENTE com um JSON neste formato:
{
 "com_quem": "com quem foi a reunião (pessoa ou setor), se ficar claro; senão null",
 "resumo": "2 a 4 frases com o essencial",
 "decisoes": ["decisão tomada"],
 "encaminhamentos": [{"o_que": "tarefa", "quem": "pessoa ou setor ou null", "prazo": "AAAA-MM-DD ou null"}],
 "concluir": ["S1"],
 "novas_etapas": [{"codigo": 12, "titulo": "etapa nova, curta, começando com verbo", "quem": "nome ou null", "prazo": "AAAA-MM-DD ou null"}],
 "agenda": [{"data": "AAAA-MM-DD", "hora": "HH:MM ou vazio", "com_quem": "pessoa ou setor", "assunto": "curto"}],
 "pessoal": ["algo que o próprio diretor disse que ele mesmo vai fazer"],
 "acoes_citadas": [12]
}
Regras:
- "concluir": só apelidos S1, S2… da PAUTA que a reunião claramente resolveu (a reunião em si conta como feita se a etapa for "Reunião com …").
- "novas_etapas": só para ações do Painel listadas (use o número ITA). Encaminhamento que não pertence a nenhuma ação fica só em "encaminhamentos".
- "agenda": só reuniões futuras combinadas com data dita ou deduzível ("semana que vem" = 7 dias depois da reunião; "dia 10" = próximo dia 10).
- Listas vazias quando não houver nada. Português do Brasil, frases curtas.`;

const loose = <T extends z.ZodType>(schema: T) => z.array(z.unknown()).catch([]).transform((a) => a.flatMap((x) => (schema.safeParse(x).success ? [schema.parse(x) as z.infer<T>] : [])));
const str = z.string().trim().min(1);
const isoOrNull = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .catch(null);
const AtaSchema = z.object({
  com_quem: z.string().trim().nullable().catch(null),
  resumo: z.string().trim().catch(''),
  decisoes: loose(str),
  encaminhamentos: loose(z.object({ o_que: str, quem: z.string().trim().nullable().catch(null), prazo: isoOrNull })),
  concluir: loose(z.string().trim()),
  novas_etapas: loose(z.object({ codigo: z.coerce.number().int(), titulo: str, quem: z.string().trim().nullable().catch(null), prazo: isoOrNull })),
  agenda: loose(z.object({ data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), hora: z.string().catch(''), com_quem: str, assunto: z.string().catch('') })),
  pessoal: loose(str),
  acoes_citadas: loose(z.coerce.number().int()),
});

export function buildAta(p: Pick<Proposal, 'summary' | 'decisions' | 'actions'>) {
  const parts = [p.summary.trim()];
  if (p.decisions.length) parts.push(`Decisões:\n${p.decisions.map((d) => `• ${d}`).join('\n')}`);
  if (p.actions.length)
    parts.push(`Encaminhamentos:\n${p.actions.map((a) => `• ${a.what}${a.who ? ` — ${a.who}` : ''}${a.due ? ` — até ${ddmm(a.due)}` : ''}`).join('\n')}`);
  return parts.filter(Boolean).join('\n\n');
}

/**
 * Etapas intermediárias (pontos de cada trecho, juntar pontos) vão para o modelo menor, que tem cota gratuita
 * própria: o modelo principal fica só para a ata. Se a cota do menor acabar, segue no principal sem esperar.
 */
let pointsModelPausedUntil = 0;
async function chatPoints(system: string, user: string, maxTokens: number, onWait?: OnWait, attempts?: number): Promise<unknown> {
  const alt = env.ai.pointsModel && Date.now() > pointsModelPausedUntil && env.ai.pointsModel !== env.ai.model ? env.ai.pointsModel : '';
  if (alt && (await availableModels()).includes(alt)) {
    try {
      return await patiently(() => chatJson(system, user, { maxTokens, model: alt }), onWait, attempts, 60);
    } catch (err) {
      if (err instanceof RateLimitError) {
        // Limite por minuto (curto): quem chamou decide (esperar ou deixar para depois). Cota do dia (longo): troca de modelo.
        if ((err.retryAfter || 20) <= 60) throw err;
        pointsModelPausedUntil = Date.now() + err.retryAfter * 1000;
      } else if (!(err instanceof HttpError) || ![400, 404, 413].includes(err.status)) throw err;
      console.warn(`[gravação] modelo ${alt} indisponível agora; usando o principal`);
    }
  }
  return patiently(() => chatJson(system, user, { maxTokens }), onWait, attempts);
}

/** Testes: volta a usar o modelo menor. */
export const resetPointsModel = () => {
  pointsModelPausedUntil = 0;
};

const asPoints = (r: unknown) => {
  const list = (r as { pontos?: unknown } | null)?.pontos;
  return (Array.isArray(list) ? list : []).flatMap((p) => (typeof p === 'string' && p.trim() ? [p.trim().slice(0, 400)] : []));
};

/** Pontos relevantes de um texto (cortado em partes que cabem no limite por minuto). */
export async function pointsOf(text: string, label: string, onWait?: OnWait, attempts?: number): Promise<string[]> {
  const chunks = chunkText(text);
  const out: string[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const head = chunks.length > 1 ? `${label} (${i + 1}/${chunks.length})` : label;
    out.push(...asPoints(await chatPoints(POINTS_SYSTEM, `${head}:\n\n${chunks[i]}`, 1000, onWait, attempts)));
  }
  return out;
}

/** Reunião muito longa: junta os pontos até caberem no pedido final (repetidos e superados saem). */
async function condense(points: string[], onStep: (s: string) => Promise<void>, onWait?: OnWait): Promise<string[]> {
  const size = (l: string[]) => l.reduce((a, p) => a + p.length + 3, 0);
  let cur = points;
  for (let round = 0; size(cur) > POINTS_BUDGET && round < 3; round++) {
    const groups: string[][] = [[]];
    for (const p of cur) {
      if (size(groups.at(-1)!) + p.length > CHUNK) groups.push([]);
      groups.at(-1)!.push(p);
    }
    const next: string[] = [];
    for (let i = 0; i < groups.length; i++) {
      await onStep(`Juntando os pontos da reunião (${i + 1} de ${groups.length})`);
      next.push(...asPoints(await chatPoints(CONDENSE_SYSTEM, groups[i].map((p) => `- ${p}`).join('\n'), 1500, onWait)));
    }
    if (!next.length || size(next) >= size(cur)) break; // não encolheu: não adianta insistir
    cur = next;
  }
  // Último recurso: corta o excesso (nunca deixa o pedido final estourar o limite)
  while (size(cur) > POINTS_BUDGET && cur.length > 1) cur = cur.slice(0, -1);
  return cur;
}

/**
 * Transcrição → proposta (ata + mudanças). Reunião longa (mais de ~15 min) passa antes pelos pontos relevantes;
 * `partPoints` são os pontos já extraídos trecho a trecho durante a reunião.
 */
export async function summarizeMeeting(m: Meeting, transcript: string, onStep: (s: string) => Promise<void> = async () => {}, partPoints?: string[] | null, onWait?: OnWait): Promise<Proposal> {
  const ctx = await meetingContext(m);
  let material = transcript;
  let label = 'TRANSCRIÇÃO';
  if (transcript.length > DIRECT_LIMIT) {
    let points = partPoints ?? null;
    if (!points) {
      await onStep('Separando o que importa');
      points = await pointsOf(transcript, 'Parte da reunião', onWait);
    }
    points = await condense(points, onStep, onWait);
    material = points.map((p) => `- ${p}`).join('\n') || '(nenhum ponto relevante)';
    label = 'PONTOS JÁ EXTRAÍDOS DA TRANSCRIÇÃO';
  }
  await onStep('Escrevendo a ata');

  const pautaText = ctx.pauta.length
    ? ctx.pauta
        .map((it) => {
          const pend = [...ctx.refs].filter(([, r]) => r.taskId === it.task.id).map(([k, r]) => `   ${k}: ${r.title}`);
          return [`ITA-${it.task.code} ${it.task.title}`, ...pend].join('\n');
        })
        .join('\n')
    : '(sem pauta)';
  const head = `Reunião com ${m.withWhom} em ${ddmm(m.date)}/${m.date.slice(0, 4)} (${weekday(m.date)})${m.time ? ` às ${m.time}` : ''}.${m.notes ? ` Assunto: ${m.notes}.` : ''}`;
  const fixed = [head, `PAUTA (etapas pendentes com apelido):\n${pautaText}`, `${label}:\n${material}`];
  // A lista de ações abertas ocupa o espaço que sobrar no pedido (o resto já está garantido)
  const OUT = 2000;
  let room = (TPM - OUT - estTokens(ATA_SYSTEM.length + fixed.join('\n\n').length + 60)) * 3.2;
  const openLines: string[] = [];
  for (const t of ctx.open) {
    const line = `ITA-${t.code} ${t.title.slice(0, 80)}`;
    if ((room -= line.length + 1) < 0) break;
    openLines.push(line);
  }
  const user = [fixed[0], fixed[1], `AÇÕES ABERTAS DO PAINEL (número e título):\n${openLines.join('\n') || '(lista omitida)'}`, fixed[2]].join('\n\n');

  const raw = AtaSchema.parse((await patiently(() => chatJson(ATA_SYSTEM, user, { maxTokens: OUT }), onWait)) ?? {});
  const byCode = new Map(ctx.open.map((t) => [t.code, t]));
  const existingSubs = new Map<string, Set<string>>();
  for (const s of ctx.subs) existingSubs.set(s.taskId, (existingSubs.get(s.taskId) ?? new Set()).add(s.title.toLowerCase()));

  const complete = [...new Set(raw.concluir.map((r) => r.toUpperCase()))].flatMap((r) => (ctx.refs.has(r) ? [ctx.refs.get(r)!] : []));
  const newSteps = raw.novas_etapas
    .filter((s) => byCode.has(s.codigo) && !existingSubs.get(byCode.get(s.codigo)!.id)?.has(s.titulo.toLowerCase()))
    .slice(0, 15)
    .map((s) => {
      const t = byCode.get(s.codigo)!;
      return { taskId: t.id, taskCode: t.code, taskTitle: t.title, title: s.titulo.slice(0, 200), responsibleName: s.quem ?? '', dueDate: s.prazo };
    });
  const meetings = raw.agenda
    .filter((a) => a.data > m.date || (a.data === m.date && a.hora > (m.time || '')))
    .filter((a) => a.data <= addDays(m.date, 400))
    .slice(0, 10)
    .map((a) => ({ date: a.data, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(a.hora) ? a.hora : '', withWhom: a.com_quem.slice(0, 120), notes: a.assunto.slice(0, 300) }));
  // Ações que recebem a ata como comentário: as citadas + as das etapas concluídas/novas
  const taskIds = new Set([...raw.acoes_citadas.flatMap((c) => (byCode.has(c) ? [byCode.get(c)!.id] : [])), ...complete.map((c) => c.taskId), ...newSteps.map((s) => s.taskId)]);
  const allTasks = new Map(ctx.open.map((t) => [t.id, t]));
  for (const it of ctx.pauta) allTasks.set(it.task.id, { id: it.task.id, code: it.task.code, title: it.task.title });

  const base = {
    summary: raw.resumo || 'Reunião registrada sem pontos de decisão identificados.',
    decisions: raw.decisoes.slice(0, 15),
    actions: raw.encaminhamentos.slice(0, 20).map((e) => ({ what: e.o_que, who: e.quem || null, due: e.prazo })),
  };
  return {
    withWhom: raw.com_quem && raw.com_quem.toLowerCase() !== 'null' ? raw.com_quem.slice(0, 120) : null,
    ...base,
    complete,
    newSteps,
    meetings,
    personal: raw.pessoal.slice(0, 10).map((p) => p.slice(0, 300)),
    tasks: [...taskIds].flatMap((id) => (allTasks.has(id) ? [allTasks.get(id)!] : [])),
    ata: buildAta(base),
  };
}

// ─────────────────────────── trabalhador em segundo plano ───────────────────────────

const running = new Map<string, boolean>(); // id → "chamaram de novo enquanto rodava"

async function setRec(id: string, data: Partial<typeof recordings.$inferInsert>) {
  await db
    .update(recordings)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(recordings.id, id));
}

/** Acorda o processamento de uma gravação (transcrever trechos novos; resumir se já foi encerrada). */
export function kickRecording(id: string) {
  if (running.has(id)) {
    running.set(id, true);
    return;
  }
  running.set(id, false);
  void (async () => {
    try {
      do {
        running.set(id, false);
        await work(id);
      } while (running.get(id));
    } catch (err) {
      console.error('[gravação]', err);
      await setRec(id, { status: 'erro', error: err instanceof HttpError ? err.message : 'Falha inesperada ao processar a gravação.', step: '' }).catch(() => {});
    } finally {
      running.delete(id);
    }
  })();
}

/** Espera o trabalhador terminar (testes). */
export async function settled(id: string, ms = 10000) {
  const t0 = Date.now();
  while (running.has(id) && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 20));
}

async function work(id: string) {
  const [rec] = await db.select().from(recordings).where(eq(recordings.id, id));
  if (!rec || rec.status === 'aplicado' || rec.status === 'pronto') return;
  const [m] = await db.select().from(agenda).where(eq(agenda.id, rec.meetingId));
  if (!m) return;

  // 1. Transcrever os trechos pendentes, em ordem (o fim de um trecho ajuda a grafia do próximo)
  for (;;) {
    const parts = await db.select().from(recordingParts).where(eq(recordingParts.recordingId, id)).orderBy(asc(recordingParts.seq));
    const next = parts.find((p) => p.status === 'pendente' && p.audio);
    if (!next) break;
    const total = parts.length;
    const done = parts.filter((p) => p.status === 'ok').length;
    if (rec.status === 'processando') await setRec(id, { step: `Transcrevendo (${done + 1} de ${total})` });
    const prevText = parts.filter((p) => p.seq < next.seq && p.text).at(-1)?.text ?? '';
    try {
      // Arquivo longo (ex.: 2 h do Gravador do celular) é transcrito em pedaços de 10 min, cada um levando o fim do anterior
      const pieces = next.mime === 'audio/ogg' && next.audio!.length > timing.pieceS * 3300 ? await splitAudio(next.audio!, timing.pieceS) : [next.audio!];
      const texts: string[] = [];
      let tail = prevText;
      for (let k = 0; k < pieces.length; k++) {
        if (rec.status === 'processando' && pieces.length > 1) await setRec(id, { step: `Transcrevendo (${done + 1} de ${total}, parte ${k + 1} de ${pieces.length})` });
        const piece = pieces[k];
        const t = await patiently(async () => transcribe(piece, `trecho-${next.seq}-${k}.${extOf(next.mime)}`, next.mime, { prompt: await whisperPrompt(m, tail), clean: true }));
        if (t) texts.push(t);
        tail = t || tail;
      }
      const text = texts.join(' ');
      // Áudio apagado assim que vira texto: só o texto fica guardado.
      await db.update(recordingParts).set({ text, status: 'ok', audio: null, error: '' }).where(eq(recordingParts.id, next.id));
    } catch (err) {
      const attempts = next.attempts + 1;
      const msg = err instanceof HttpError ? err.message : 'Falha ao transcrever o trecho.';
      console.warn(`[gravação] trecho ${next.seq}: ${msg}`);
      await db
        .update(recordingParts)
        .set({ attempts, error: msg, status: attempts >= 3 ? 'erro' : 'pendente' })
        .where(eq(recordingParts.id, next.id));
      if (attempts < 3) await sleep(10);
    }
  }

  const [cur] = await db.select().from(recordings).where(eq(recordings.id, id));
  const live = cur.status !== 'processando';
  const onWait: OnWait = (step) => setRec(id, { step });

  // 2. Reunião longa: os pontos relevantes de cada trecho já vão sendo separados durante a reunião,
  //    então no fim só falta o último trecho e a ata (minutos em vez de dezenas de minutos).
  let parts = await db.select().from(recordingParts).where(eq(recordingParts.recordingId, id)).orderBy(asc(recordingParts.seq));
  const okParts = parts.filter((p) => p.status === 'ok');
  if (okParts.reduce((a, p) => a + (p.text?.length ?? 0), 0) > DIRECT_LIMIT) {
    const missing = okParts.filter((p) => p.points == null);
    for (let i = 0; i < missing.length; i++) {
      const p = missing[i];
      if (!live) await setRec(id, { step: `Separando o que importa (trecho ${i + 1} de ${missing.length})` });
      try {
        // Durante a reunião não espera limite nenhum: o que não der agora fica para o fim
        const pts = p.text ? await pointsOf(p.text, `Trecho ${p.seq + 1} da reunião`, onWait, live ? 1 : undefined) : [];
        await db.update(recordingParts).set({ points: pts }).where(eq(recordingParts.id, p.id));
      } catch (err) {
        if (!live) throw err;
        console.warn('[gravação] pontos adiados:', err instanceof Error ? err.message : err);
        break;
      }
    }
    parts = await db.select().from(recordingParts).where(eq(recordingParts.recordingId, id)).orderBy(asc(recordingParts.seq));
  }

  if (live) return; // ainda gravando: espera os próximos trechos
  const failed = parts.filter((p) => p.status === 'erro');
  if (failed.length) {
    await setRec(id, { status: 'erro', step: '', error: `${failed.length} trecho(s) não foram transcritos: ${failed[0].error} Toque em “Tentar de novo”.` });
    return;
  }
  const transcript = parts
    .map((p) => p.text ?? '')
    .filter(Boolean)
    .join('\n\n');
  if (transcript.replace(/\W/g, '').length < 20) {
    await setRec(id, { status: 'erro', step: '', transcript, error: 'Não deu para ouvir nada na gravação. Confira se o microfone estava liberado e perto de quem fala.' });
    return;
  }
  await setRec(id, { transcript, step: 'Separando o que importa' });
  const partPoints = transcript.length > DIRECT_LIMIT && parts.every((p) => p.points != null) ? parts.flatMap((p) => (p.points as string[] | null) ?? []) : null;
  const proposal = await summarizeMeeting(m, transcript, (step) => setRec(id, { step }), partPoints, onWait);
  await setRec(id, { status: 'pronto', step: '', error: '', proposal });
}

/** Depois de um reinício do servidor (deploy), retoma o que ficou no meio. */
export async function resumeRecordings() {
  const rows = await db
    .select({ id: recordings.id })
    .from(recordings)
    .where(inArray(recordings.status, ['gravando', 'processando']));
  for (const r of rows) {
    const pend = await db
      .select({ id: recordingParts.id })
      .from(recordingParts)
      .where(and(eq(recordingParts.recordingId, r.id), eq(recordingParts.status, 'pendente')));
    const [rec] = await db.select({ status: recordings.status }).from(recordings).where(eq(recordings.id, r.id));
    if (pend.length || rec.status === 'processando') kickRecording(r.id);
  }
}
