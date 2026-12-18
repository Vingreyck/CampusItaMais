import { Router } from 'express';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { appMeta, impediments, subtasks, tasks } from '../db/schema';
import { areaHits, DEFAULT_AREAS, isMeeting, KNOWN_SECTORS, canonical, mentions, sectorsIn } from '../sectors';
import { serializeSubtask, serializeTask } from '../taskData';
import { HttpError, PRIORITIES, STATUSES, todayLocal } from '../util';

// Montado em /api/admin, atrás do adminApiGate.
export const pautasRouter = Router();

type TaskRow = typeof tasks.$inferSelect;
type SubRow = typeof subtasks.$inferSelect;

/** Assunto do setor: palavras salvas pelo usuário ou, se não houver, o padrão sugerido. */
async function areaOf(sector: string) {
  const [row] = await db.select().from(appMeta).where(eq(appMeta.key, `area:${sector}`));
  if (row) {
    try {
      const words = z.array(z.string()).parse(JSON.parse(row.value));
      return { words, custom: true };
    } catch {
      /* valor inválido: usa o padrão */
    }
  }
  return { words: DEFAULT_AREAS[sector] ?? [], custom: false };
}

const areaKey = z.object({ setor: z.string().trim().min(2).max(60) });

pautasRouter.get('/pautas/area', async (req, res) => {
  const { setor } = areaKey.parse(req.query);
  res.json(await areaOf(canonical(setor)));
});

/** Salva o assunto do setor. Lista vazia volta ao padrão sugerido. */
pautasRouter.put('/pautas/area', async (req, res) => {
  const { setor } = areaKey.parse(req.query);
  const sector = canonical(setor);
  const words = z.object({ words: z.array(z.string().trim().min(2).max(60)).max(60) }).parse(req.body).words;
  if (!words.length) await db.delete(appMeta).where(eq(appMeta.key, `area:${sector}`));
  else await db.insert(appMeta).values({ key: `area:${sector}`, value: JSON.stringify(words) }).onConflictDoUpdate({ target: appMeta.key, set: { value: JSON.stringify(words) } });
  res.json(await areaOf(sector));
});

const subText = (s: SubRow) => `${s.title} ${s.description}`;

async function loadAll() {
  const [allTasks, allSubs, imps] = await Promise.all([
    db.select().from(tasks).orderBy(asc(tasks.position)),
    db.select().from(subtasks).orderBy(asc(subtasks.position), asc(subtasks.createdAt)),
    db.select({ taskId: impediments.taskId, status: impediments.status, title: impediments.title }).from(impediments).where(eq(impediments.status, 'em_analise')),
  ]);
  const subsByTask = new Map<string, SubRow[]>();
  for (const s of allSubs) (subsByTask.get(s.taskId) ?? subsByTask.set(s.taskId, []).get(s.taskId)!).push(s);
  const impByTask = new Map<string, string[]>();
  for (const i of imps) if (i.taskId) (impByTask.get(i.taskId) ?? impByTask.set(i.taskId, []).get(i.taskId)!).push(i.title);
  return { allTasks, subsByTask, impByTask };
}

const prioRank = (p: string) => PRIORITIES.indexOf(p as (typeof PRIORITIES)[number]);

function brief(t: TaskRow, subs: SubRow[]) {
  return serializeTask(t, { subtaskTotal: subs.length, subtaskDone: subs.filter((s) => s.done).length, documentCount: 0 });
}

/** Setores citados nas subtarefas ainda abertas (e nas já feitas), com a contagem de ações. */
function sectorStats(rows: { task: TaskRow; subs: SubRow[] }[]) {
  const map = new Map<string, { tasks: Set<string>; pending: number; meetings: number }>();
  for (const { task, subs } of rows) {
    for (const s of subs) {
      for (const sec of sectorsIn(subText(s))) {
        const e = map.get(sec) ?? map.set(sec, { tasks: new Set(), pending: 0, meetings: 0 }).get(sec)!;
        e.tasks.add(task.id);
        if (!s.done) e.pending++;
        if (!s.done && isMeeting(subText(s))) e.meetings++;
      }
    }
  }
  return [...map.entries()]
    .map(([sector, e]) => ({ sector, tasks: e.tasks.size, pendingSubtasks: e.pending, pendingMeetings: e.meetings }))
    .sort((a, b) => b.tasks - a.tasks || a.sector.localeCompare(b.sector));
}

/** Lista de setores para escolher a pauta (inclui os conhecidos mesmo sem nenhuma subtarefa). */
pautasRouter.get('/pautas/setores', async (_req, res) => {
  const { allTasks, subsByTask } = await loadAll();
  const open = allTasks.filter((t) => t.status !== 'concluido').map((task) => ({ task, subs: subsByTask.get(task.id) ?? [] }));
  const stats = sectorStats(open);
  const have = new Set(stats.map((s) => s.sector));
  for (const k of KNOWN_SECTORS) {
    const c = canonical(k);
    if (!have.has(c) && !have.has(k)) stats.push({ sector: k, tasks: 0, pendingSubtasks: 0, pendingMeetings: 0 });
  }
  res.json({ sectors: stats });
});

/** Pauta de um setor: ações com subtarefa citando o setor, as já tratadas e as sugeridas pelo assunto. Usada também pelo “Meu dia”. */
export async function sectorAgenda(setor: string) {
  const { allTasks, subsByTask, impByTask } = await loadAll();
  const sector = canonical(setor);

  const items = allTasks
    .filter((t) => t.status !== 'concluido')
    .map((t) => {
      const subs = subsByTask.get(t.id) ?? [];
      const matches = subs.filter((s) => mentions(subText(s), sector) || mentions(s.responsibleName, sector));
      const noteHit = mentions(t.dependencyNote, sector);
      return { t, subs, matches, noteHit };
    })
    .filter((x) => x.matches.length > 0 || x.noteHit);

  const toItem = (x: (typeof items)[number]) => ({
    task: brief(x.t, x.subs),
    matches: x.matches.map((s) => ({ ...serializeSubtask(s), isMeeting: isMeeting(subText(s)) })),
    otherPending: x.subs.filter((s) => !s.done && !x.matches.includes(s)).map((s) => s.title),
    dependencyHit: x.noteHit,
    openImpediments: impByTask.get(x.t.id) ?? [],
  });
  const order = (a: (typeof items)[number], b: (typeof items)[number]) => prioRank(a.t.priority) - prioRank(b.t.priority) || a.t.code - b.t.code;

  // Entram na pauta as ações com pendência com o setor; as que já foram tratadas ficam à parte.
  const agenda = items.filter((x) => x.noteHit || x.matches.some((s) => !s.done)).sort(order).map(toItem);
  const handled = items.filter((x) => !x.noteHit && x.matches.every((s) => s.done)).sort(order).map(toItem);

  // Sugeridas pelo assunto do setor: ações abertas, fora da pauta, cujo texto trata do que o setor cuida.
  const area = await areaOf(sector);
  const taken = new Set(items.map((x) => x.t.id));
  const suggested = area.words.length
    ? allTasks
        .filter((t) => t.status !== 'concluido' && !taken.has(t.id))
        .map((t) => {
          const subs = subsByTask.get(t.id) ?? [];
          const hits = areaHits(`${t.title} ${t.description} ${t.category} ${subs.map((s) => s.title).join(' ')}`, area.words);
          return { t, subs, hits };
        })
        .filter((x) => x.hits.length > 0)
        .sort((a, b) => prioRank(a.t.priority) - prioRank(b.t.priority) || b.hits.length - a.hits.length || a.t.code - b.t.code)
        .slice(0, 40)
        .map((x) => ({ task: brief(x.t, x.subs), hits: x.hits, openImpediments: impByTask.get(x.t.id) ?? [] }))
    : [];

  return {
    sector,
    area,
    suggested,
    agenda,
    handled,
    summary: {
      actions: agenda.length,
      pendingSubtasks: agenda.reduce((n, i) => n + i.matches.filter((s) => !s.done).length, 0),
      highestPriority: agenda.filter((i) => i.task.priority === 'mais_alta').length,
    },
  };
}

/** Pauta de reunião: todas as ações que têm subtarefa citando o setor. */
pautasRouter.get('/pautas', async (req, res) => {
  const { setor } = z.object({ setor: z.string().trim().min(2).max(60) }).parse(req.query);
  const a = await sectorAgenda(setor);
  res.json({ ...a, generatedAt: new Date(), generatedBy: req.user!.name, today: todayLocal() });
});

/** Análise das ações filtradas por situação e prioridade (padrão: Em análise + Altíssima). */
pautasRouter.get('/pautas/analise', async (req, res) => {
  const q = z
    .object({ status: z.enum(STATUSES).default('em_analise'), prioridade: z.enum(PRIORITIES).default('mais_alta') })
    .parse(req.query);
  const { allTasks, subsByTask, impByTask } = await loadAll();
  const today = todayLocal();

  const rows = allTasks
    .filter((t) => t.status === q.status && t.priority === q.prioridade)
    .map((t) => ({ task: t, subs: subsByTask.get(t.id) ?? [] }))
    .sort((a, b) => a.task.code - b.task.code);
  if (rows.length > 500) throw new HttpError(400, 'Resultado grande demais');

  const items = rows.map(({ task, subs }) => {
    const pending = subs.filter((s) => !s.done);
    const sectors = [...new Set(subs.flatMap((s) => sectorsIn(subText(s))))];
    const alerts: string[] = [];
    if (!subs.length) alerts.push('Sem subtarefas cadastradas');
    else if (!pending.length) alerts.push('Todas as subtarefas concluídas — avaliar mover para Concluído');
    if (!task.responsibleName.trim()) alerts.push('Sem responsável');
    if (!task.dueDate) alerts.push('Sem prazo');
    else if (task.dueDate < today) alerts.push(`Prazo vencido em ${task.dueDate}`);
    if (task.dependency !== 'nenhuma') alerts.push(`Depende de terceiros${task.dependencyNote ? `: ${task.dependencyNote}` : ''}`);
    const imp = impByTask.get(task.id) ?? [];
    if (imp.length) alerts.push(`${imp.length} impedimento(s) em análise`);
    return {
      task: brief(task, subs),
      subtasks: subs.map((s) => ({ ...serializeSubtask(s), isMeeting: isMeeting(subText(s)) })),
      sectors,
      alerts,
      openImpediments: imp,
    };
  });

  const sectors = sectorStats(rows);
  res.json({
    status: q.status,
    priority: q.prioridade,
    generatedAt: new Date(),
    generatedBy: req.user!.name,
    today,
    summary: {
      actions: items.length,
      withoutSubtasks: items.filter((i) => !i.subtasks.length).length,
      withoutResponsible: items.filter((i) => !i.task.responsibleName.trim()).length,
      overdue: items.filter((i) => i.task.dueDate && i.task.dueDate < today).length,
      dependent: items.filter((i) => i.task.dependency !== 'nenhuma').length,
      pendingMeetings: items.reduce((n, i) => n + i.subtasks.filter((s) => !s.done && s.isMeeting).length, 0),
    },
    sectors,
    items,
  });
});
