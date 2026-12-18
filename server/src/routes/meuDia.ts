/**
 * “Meu dia” da Direção: agenda do dia com a pauta pronta, até 5 decisões sugeridas, o que a equipe mexeu,
 * a lista pessoal (privada) e o fechamento do dia (reuniões sem registro + amanhã).
 */
import { Router } from 'express';
import { and, asc, desc, eq, gte, inArray, lte, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { logActivity, touchTask } from '../activity';
import { addDays, parseAgenda } from '../agendaParse';
import { db } from '../db';
import { activities, agenda, comments, personalItems, subtasks, tasks } from '../db/schema';
import { loadBoard, urgency } from '../followup';
import { mentions } from '../sectors';
import { serializeTask } from '../taskData';
import type { SessionUser } from '../auth';
import { HttpError, notFound, todayLocal } from '../util';
import { latestRecordings } from './gravacoes';
import { sectorAgenda } from './pautas';

// Montado em /api/admin, atrás do adminApiGate.
export const meuDiaRouter = Router();

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida');
const hhmm = z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido')]);

/** Hora local (Itabaiana) no formato HH:MM. */
function nowLocalHM() {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Maceio', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}

type AgendaRow = typeof agenda.$inferSelect;
export const serializeMeeting = (m: AgendaRow) => ({
  id: m.id,
  date: m.date,
  time: m.time,
  withWhom: m.withWhom,
  sector: m.sector,
  notes: m.notes,
  status: m.status,
  result: m.result,
  closedAt: m.closedAt,
  createdByName: m.createdByName,
});
const byTime = (a: AgendaRow, b: AgendaRow) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.createdAt.getTime() - b.createdAt.getTime();

/** Pauta de uma reunião: ações do setor (com as subtarefas pendentes que citam o setor) ou, para pessoas, ações citando o nome. */
async function meetingAgenda(m: AgendaRow) {
  if (m.sector) {
    const a = await sectorAgenda(m.sector);
    return {
      items: a.agenda.slice(0, 12).map((i) => ({
        task: { id: i.task.id, code: i.task.code, title: i.task.title, priority: i.task.priority, status: i.task.status },
        pending: i.matches.filter((s) => !s.done).map((s) => ({ id: s.id, title: s.title })),
        impediments: i.openImpediments.length,
      })),
      more: Math.max(0, a.agenda.length - 12),
      suggested: a.suggested.length,
    };
  }
  // Reunião com pessoa: subtarefas pendentes que citam o nome (ex.: "Falar com Luzia sobre…").
  const name = m.withWhom.replace(/^(prof(\.|essor|essora)?|dr(\.|a\.?)?|sr(\.|a\.?)?)\s+/i, '').trim();
  if (name.length < 3) return { items: [], more: 0, suggested: 0 };
  const b = await loadBoard();
  const items = b.allTasks
    .filter((t) => t.status !== 'concluido')
    .map((t) => ({ t, pending: (b.subsByTask.get(t.id) ?? []).filter((s) => !s.done && (mentions(s.title, name) || mentions(s.responsibleName, name))) }))
    .filter((x) => x.pending.length || mentions(x.t.responsibleName, name))
    .slice(0, 12)
    .map((x) => ({
      task: { id: x.t.id, code: x.t.code, title: x.t.title, priority: x.t.priority, status: x.t.status },
      pending: x.pending.map((s) => ({ id: s.id, title: s.title })),
      impediments: b.impsByTask.get(x.t.id)?.length ?? 0,
    }));
  return { items, more: 0, suggested: 0 };
}

// ─────────────────────────── Meu dia ───────────────────────────

meuDiaRouter.get('/meu-dia', async (req, res) => {
  const today = todayLocal();
  const { data } = z.object({ data: isoDate.optional() }).parse(req.query);
  const day = data ?? today;
  const tomorrow = addDays(day, 1);
  const me = req.user!;

  const [dayRows, tomorrowRows, openPast, personal] = await Promise.all([
    db.select().from(agenda).where(eq(agenda.date, day)),
    db.select().from(agenda).where(and(eq(agenda.date, tomorrow), ne(agenda.status, 'cancelada'))),
    db
      .select()
      .from(agenda)
      .where(and(eq(agenda.status, 'agendada'), gte(agenda.date, addDays(today, -30)), lte(agenda.date, today))),
    db
      .select()
      .from(personalItems)
      .where(and(eq(personalItems.ownerId, me.id), or(eq(personalItems.done, false), gte(personalItems.doneAt, new Date(`${today}T00:00:00-03:00`)))))
      .orderBy(asc(personalItems.done), asc(personalItems.createdAt)),
  ]);

  const recs = await latestRecordings([...dayRows.map((m) => m.id), ...openPast.map((m) => m.id)]);
  const meetings = await Promise.all(
    dayRows.sort(byTime).map(async (m) => ({ ...serializeMeeting(m), recording: recs.get(m.id) ?? null, pauta: m.status === 'cancelada' ? null : await meetingAgenda(m) })),
  );

  // Reuniões que já passaram e não têm registro (fechar o dia)
  const now = nowLocalHM();
  const unrecorded = openPast
    .filter((m) => m.date < today || (m.date === today && m.time && m.time <= now))
    .sort((a, b) => b.date.localeCompare(a.date) || byTime(a, b))
    .map((m) => ({ ...serializeMeeting(m), recording: recs.get(m.id) ?? null }));

  // Decisões do dia: as ações mais urgentes que NÃO estão na pauta de alguma reunião de hoje (essas já serão tratadas).
  const inMeetings = new Set(meetings.flatMap((m) => m.pauta?.items.map((i) => i.task.id) ?? []));
  const b = await loadBoard();
  const decisions = b.allTasks
    .filter((t) => t.status !== 'concluido' && !inMeetings.has(t.id))
    .map((t) => {
      const subs = b.subsByTask.get(t.id) ?? [];
      const u = urgency(t, subs, b.impsByTask.get(t.id) ?? [], today);
      return { t, subs, u };
    })
    .filter((x) => x.u.urgent)
    .sort((a, z2) => z2.u.score - a.u.score || a.t.code - z2.t.code)
    .slice(0, 5)
    .map(({ t, subs, u }) => ({
      task: serializeTask(t, { subtaskTotal: subs.length, subtaskDone: subs.filter((s) => s.done).length, documentCount: 0 }),
      reasons: u.reasons,
      nextStep: u.nextStep,
    }));

  // O que a equipe mexeu nas últimas 24 h (exceto eu), agrupado por ação
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const acts = await db
    .select({ taskId: activities.taskId, message: activities.message, userName: activities.userName, userId: activities.userId, at: activities.createdAt })
    .from(activities)
    .where(gte(activities.createdAt, since))
    .orderBy(desc(activities.createdAt))
    .limit(300);
  const taskById = new Map(b.allTasks.map((t) => [t.id, t]));
  const teamMap = new Map<string, { taskId: string; code: number; title: string; people: Set<string>; messages: string[]; at: Date }>();
  for (const a of acts) {
    if (a.userId === me.id) continue;
    const t = taskById.get(a.taskId);
    if (!t) continue;
    const e = teamMap.get(t.id) ?? teamMap.set(t.id, { taskId: t.id, code: t.code, title: t.title, people: new Set(), messages: [], at: a.at }).get(t.id)!;
    e.people.add(a.userName || 'Sistema');
    if (e.messages.length < 3) e.messages.push(a.message);
  }
  const team = [...teamMap.values()].slice(0, 10).map((e) => ({ ...e, people: [...e.people] }));

  res.json({
    today,
    day,
    now,
    me: { name: me.name, role: me.role },
    meetings,
    decisions,
    team,
    teamTotal: teamMap.size,
    unrecorded,
    tomorrow: tomorrowRows.sort(byTime).map(serializeMeeting),
    personal: personal.map((p) => ({ id: p.id, text: p.text, done: p.done })),
  });
});

// ─────────────────────────── Agenda ───────────────────────────

/** Prévia do cadastro rápido (o que foi entendido da frase), sem gravar. */
meuDiaRouter.post('/agenda/interpretar', async (req, res) => {
  const { text, base } = z.object({ text: z.string().max(2000), base: isoDate.optional() }).parse(req.body);
  res.json({ items: parseAgenda(text, base ?? todayLocal()) });
});

const meetingFields = {
  date: isoDate,
  time: hhmm.default(''),
  withWhom: z.string().trim().min(2, 'Diga com quem é a reunião').max(160),
  notes: z.string().trim().max(2000).default(''),
};

/** Cria uma ou várias reuniões: por frase ({ text }) ou por campos ({ date, time, withWhom }). */
meuDiaRouter.post('/agenda', async (req, res) => {
  const body = z.union([z.object({ text: z.string().trim().min(2).max(2000), base: isoDate.optional() }), z.object(meetingFields)]).parse(req.body);
  const parsed =
    'text' in body
      ? parseAgenda(body.text, body.base ?? todayLocal())
      : [{ date: body.date, time: body.time, withWhom: body.withWhom, notes: body.notes, sector: '' }];
  if (!parsed.length) throw new HttpError(400, 'Não entendi com quem é a reunião. Ex.: “amanhã 14h DIACI”.');
  const rows = await db
    .insert(agenda)
    .values(
      parsed.map((p) => ({
        date: p.date,
        time: p.time,
        withWhom: p.withWhom,
        sector: p.sector || detectSectorOf(p.withWhom),
        notes: p.notes,
        createdById: req.user!.id,
        createdByName: req.user!.name,
      })),
    )
    .returning();
  res.status(201).json(rows.map(serializeMeeting));
});

export function detectSectorOf(withWhom: string) {
  return parseAgenda(withWhom, todayLocal())[0]?.sector ?? '';
}

meuDiaRouter.patch('/agenda/:id', async (req, res) => {
  const data = z
    .object({ ...meetingFields, status: z.enum(['agendada', 'realizada', 'cancelada']) })
    .partial()
    .parse(req.body);
  const [cur] = await db.select().from(agenda).where(eq(agenda.id, req.params.id));
  if (!cur) throw notFound('Reunião');
  const update: Partial<typeof agenda.$inferInsert> = { ...data, updatedAt: new Date() };
  if (data.withWhom !== undefined && data.withWhom !== cur.withWhom) update.sector = detectSectorOf(data.withWhom);
  if (data.status === 'agendada') update.closedAt = null;
  const [row] = await db.update(agenda).set(update).where(eq(agenda.id, cur.id)).returning();
  res.json(serializeMeeting(row));
});

meuDiaRouter.delete('/agenda/:id', async (req, res) => {
  const [row] = await db.delete(agenda).where(eq(agenda.id, req.params.id)).returning({ id: agenda.id });
  if (!row) throw notFound('Reunião');
  res.json({ ok: true });
});

/** Pauta de uma reunião (para o registro do resultado). */
meuDiaRouter.get('/agenda/:id/pauta', async (req, res) => {
  const [m] = await db.select().from(agenda).where(eq(agenda.id, req.params.id));
  if (!m) throw notFound('Reunião');
  res.json({ meeting: serializeMeeting(m), pauta: await meetingAgenda(m) });
});

/**
 * Registra o resultado: marca a reunião como realizada, conclui as subtarefas tratadas (ex.: “Reunião com a DIACI”)
 * e, se pedido, deixa a ata como comentário em cada ação tratada — assim pauta, relatório e histórico se atualizam sozinhos.
 */
meuDiaRouter.post('/agenda/:id/registrar', async (req, res) => {
  const data = z
    .object({
      result: z.string().trim().max(20000).default(''),
      subtaskIds: z.array(z.uuid()).max(100).default([]),
      taskIds: z.array(z.uuid()).max(100).default([]),
      comment: z.boolean().default(true),
    })
    .parse(req.body);
  const [m] = await db.select().from(agenda).where(eq(agenda.id, req.params.id));
  if (!m) throw notFound('Reunião');
  const r = await registerMeeting(m, data, req.user!);
  res.json({ ...r, meeting: serializeMeeting(r.meeting) });
});

/** Registra o resultado: conclui as etapas tratadas, guarda a ata como comentário nas ações e fecha a reunião. */
export async function registerMeeting(m: AgendaRow, data: { result: string; subtaskIds: string[]; taskIds: string[]; comment: boolean }, user: SessionUser) {
  const today = todayLocal();
  const subs = data.subtaskIds.length ? await db.select().from(subtasks).where(inArray(subtasks.id, data.subtaskIds)) : [];
  let completed = 0;
  for (const s of subs) {
    if (s.done) continue;
    await db.update(subtasks).set({ done: true, completedAt: m.date <= today ? m.date : today, updatedAt: new Date() }).where(eq(subtasks.id, s.id));
    await logActivity({ taskId: s.taskId, subtaskId: s.id, type: 'subtask_done', message: `concluiu a subtarefa “${s.title}” (reunião de ${m.date.slice(8, 10)}/${m.date.slice(5, 7)})`, user });
    completed++;
  }

  const touched = [...new Set([...subs.map((s) => s.taskId), ...data.taskIds])];
  let commented = 0;
  if (data.comment && data.result && touched.length) {
    const existing = new Set((await db.select({ id: tasks.id }).from(tasks).where(inArray(tasks.id, touched))).map((t) => t.id));
    const body = `Reunião com ${m.withWhom} em ${m.date.slice(8, 10)}/${m.date.slice(5, 7)}${m.time ? ` às ${m.time}` : ''}:\n\n${data.result}`;
    for (const taskId of touched) {
      if (!existing.has(taskId)) continue;
      await db.insert(comments).values({ taskId, body, authorId: user.id, authorName: user.name });
      await touchTask(taskId);
      commented++;
    }
  }

  const [row] = await db
    .update(agenda)
    .set({ status: 'realizada', result: data.result, closedAt: new Date(), updatedAt: new Date() })
    .where(eq(agenda.id, m.id))
    .returning();
  return { meeting: row, completed, commented };
}

/** Itens da pauta de uma reunião (usado pela IA da gravação). */
export async function meetingAgendaItems(m: AgendaRow) {
  return (await meetingAgenda(m)).items;
}

// ─────────────────────────── Lista pessoal (privada) ───────────────────────────
// Cada um só enxerga e mexe na própria lista; o item de outra pessoa responde como inexistente.

async function ownItem(id: string, ownerId: string) {
  const [row] = await db
    .select()
    .from(personalItems)
    .where(and(eq(personalItems.id, id), eq(personalItems.ownerId, ownerId)));
  if (!row) throw notFound('Item');
  return row;
}

meuDiaRouter.post('/pessoal', async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(1).max(500) }).parse(req.body);
  // Várias linhas = vários itens (útil para colar ou ditar uma lista)
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^[\s•*-]+/, '').trim())
    .filter(Boolean)
    .slice(0, 30);
  const rows = await db
    .insert(personalItems)
    .values(lines.map((l) => ({ ownerId: req.user!.id, text: l })))
    .returning();
  res.status(201).json(rows.map((p) => ({ id: p.id, text: p.text, done: p.done })));
});

meuDiaRouter.patch('/pessoal/:id', async (req, res) => {
  const data = z.object({ text: z.string().trim().min(1).max(500), done: z.boolean() }).partial().parse(req.body);
  const cur = await ownItem(req.params.id, req.user!.id);
  const update: Partial<typeof personalItems.$inferInsert> = { ...data };
  if (data.done !== undefined) update.doneAt = data.done ? new Date() : null;
  const [row] = await db.update(personalItems).set(update).where(eq(personalItems.id, cur.id)).returning();
  res.json({ id: row.id, text: row.text, done: row.done });
});

meuDiaRouter.delete('/pessoal/:id', async (req, res) => {
  const cur = await ownItem(req.params.id, req.user!.id);
  await db.delete(personalItems).where(eq(personalItems.id, cur.id));
  res.json({ ok: true });
});

