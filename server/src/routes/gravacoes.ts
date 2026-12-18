/**
 * Gravação de reunião (fase 2 do Meu dia): o celular envia trechos durante a reunião, o servidor transcreve
 * em segundo plano e, ao encerrar, a IA monta a ata e propõe as mudanças, que o diretor confirma com um toque.
 */
import express, { Router } from 'express';
import { and, desc, eq, inArray, max } from 'drizzle-orm';
import { z } from 'zod';
import { logActivity, touchTask } from '../activity';
import { isAiEnabled } from '../ai/groq';
import { consumeUse } from '../ai/usage';
import { db } from '../db';
import { agenda, personalItems, recordingParts, recordings, subtasks, tasks } from '../db/schema';
import { kickRecording, type Proposal } from '../meetingAi';
import { HttpError, notFound, todayLocal } from '../util';
import { detectSectorOf, registerMeeting, serializeMeeting } from './meuDia';

// Montado em /api/admin, atrás do adminApiGate.
export const gravacoesRouter = Router();

export const MAX_PART_MB = 24; // limite da Groq gratuita: 25 MB por arquivo
const ADHOC = 'Reunião gravada';
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]);

function nowLocalHM() {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Maceio', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}

async function getRec(id: string) {
  const [rec] = await db.select().from(recordings).where(eq(recordings.id, id));
  if (!rec) throw notFound('Gravação');
  return rec;
}

async function view(rec: typeof recordings.$inferSelect) {
  const parts = await db
    .select({ seq: recordingParts.seq, status: recordingParts.status, durationS: recordingParts.durationS })
    .from(recordingParts)
    .where(eq(recordingParts.recordingId, rec.id));
  return {
    id: rec.id,
    meetingId: rec.meetingId,
    status: rec.status,
    step: rec.step,
    error: rec.error,
    adhoc: rec.adhoc,
    durationS: rec.durationS || parts.reduce((a, p) => a + p.durationS, 0),
    parts: { total: parts.length, done: parts.filter((p) => p.status === 'ok').length, seqs: parts.map((p) => p.seq).sort((a, b) => a - b) },
    hasTranscript: rec.transcript.length > 0,
    proposal: rec.status === 'pronto' || rec.status === 'aplicado' ? (rec.proposal as Proposal | null) : null,
    createdAt: rec.createdAt,
  };
}

/** Última gravação de cada reunião (para os cartões do Meu dia). */
export async function latestRecordings(meetingIds: string[]) {
  if (!meetingIds.length) return new Map<string, { id: string; status: string }>();
  const rows = await db
    .select({ id: recordings.id, meetingId: recordings.meetingId, status: recordings.status })
    .from(recordings)
    .where(inArray(recordings.meetingId, meetingIds))
    .orderBy(desc(recordings.createdAt));
  const out = new Map<string, { id: string; status: string }>();
  for (const r of rows) if (!out.has(r.meetingId)) out.set(r.meetingId, { id: r.id, status: r.status });
  return out;
}

// Começar: numa reunião da agenda, ou "agora" (cria a reunião na hora; a IA descobre com quem foi).
gravacoesRouter.post('/gravacoes', async (req, res) => {
  if (!isAiEnabled()) throw new HttpError(503, 'A IA não está ligada. No Railway, cadastre a variável GROQ_API_KEY com a chave gratuita da Groq.');
  const { meetingId } = z.object({ meetingId: z.uuid().optional() }).parse(req.body ?? {});
  const user = req.user!;
  let mid = meetingId;
  if (mid) {
    const [m] = await db.select({ id: agenda.id }).from(agenda).where(eq(agenda.id, mid));
    if (!m) throw notFound('Reunião');
  } else {
    const [m] = await db
      .insert(agenda)
      .values({ date: todayLocal(), time: nowLocalHM(), withWhom: ADHOC, sector: '', createdById: user.id, createdByName: user.name })
      .returning();
    mid = m.id;
  }
  const [rec] = await db
    .insert(recordings)
    .values({ meetingId: mid, adhoc: !meetingId, createdById: user.id, createdByName: user.name })
    .returning();
  console.log(`[gravação] iniciada por ${user.name}`);
  res.status(201).json(await view(rec));
});

gravacoesRouter.get('/gravacoes/:id', async (req, res) => {
  res.json(await view(await getRec(req.params.id)));
});

// Trecho de áudio (corpo cru). Reenviar o mesmo número não duplica: a conexão do celular pode cair no meio.
gravacoesRouter.put(
  '/gravacoes/:id/partes/:seq',
  express.raw({ type: () => true, limit: `${MAX_PART_MB}mb` }),
  async (req, res) => {
    const seq = z.coerce.number().int().min(0).max(10000).parse(req.params.seq);
    const durationS = z.coerce.number().int().min(0).max(36000).catch(0).parse(req.get('X-Duracao'));
    const rec = await getRec(req.params.id);
    if (rec.status !== 'gravando' && rec.status !== 'erro') throw new HttpError(409, 'Esta gravação já foi encerrada.');
    const audio = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (audio.length < 500) throw new HttpError(400, 'Trecho de áudio vazio.');
    const mime = (req.get('Content-Type') || 'audio/webm').split(';')[0].trim();
    const [existing] = await db
      .select({ id: recordingParts.id })
      .from(recordingParts)
      .where(and(eq(recordingParts.recordingId, rec.id), eq(recordingParts.seq, seq)));
    if (!existing) await db.insert(recordingParts).values({ recordingId: rec.id, seq, durationS, mime, audio });
    kickRecording(rec.id);
    res.status(existing ? 200 : 201).json({ ok: true, seq });
  },
);

// Encerrar (ou tentar de novo depois de um erro): resume tudo em segundo plano.
gravacoesRouter.post('/gravacoes/:id/encerrar', async (req, res) => {
  const { durationS } = z.object({ durationS: z.number().int().min(0).max(36000).optional() }).parse(req.body ?? {});
  const rec = await getRec(req.params.id);
  if (rec.status === 'pronto' || rec.status === 'aplicado' || rec.status === 'processando') {
    res.json(await view(rec));
    return;
  }
  const parts = await db.select({ id: recordingParts.id }).from(recordingParts).where(eq(recordingParts.recordingId, rec.id));
  if (!parts.length) throw new HttpError(400, 'Nada foi gravado ainda.');
  if (rec.status === 'gravando') await consumeUse(); // uma reunião = um uso da IA, por mais longa que seja
  // Trechos que falharam e ainda têm o áudio voltam para a fila
  await db
    .update(recordingParts)
    .set({ status: 'pendente', attempts: 0, error: '' })
    .where(and(eq(recordingParts.recordingId, rec.id), eq(recordingParts.status, 'erro')));
  const [row] = await db
    .update(recordings)
    .set({ status: 'processando', step: 'Transcrevendo', error: '', ...(durationS ? { durationS } : {}), updatedAt: new Date() })
    .where(eq(recordings.id, rec.id))
    .returning();
  kickRecording(rec.id);
  res.json(await view(row));
});

gravacoesRouter.get('/gravacoes/:id/transcricao', async (req, res) => {
  const rec = await getRec(req.params.id);
  const [m] = await db.select().from(agenda).where(eq(agenda.id, rec.meetingId));
  const head = `Transcrição automática — reunião com ${m?.withWhom ?? ''} em ${m ? `${m.date.slice(8, 10)}/${m.date.slice(5, 7)}/${m.date.slice(0, 4)}${m.time ? ` às ${m.time}` : ''}` : ''}\n(gerada por IA; pode ter erros de grafia)\n\n`;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="transcricao-${m?.date ?? 'reuniao'}.txt"`);
  res.send(head + rec.transcript);
});

// Descartar a gravação (o áudio e o texto somem). Reunião criada só para a gravação também sai.
gravacoesRouter.delete('/gravacoes/:id', async (req, res) => {
  const rec = await getRec(req.params.id);
  await db.delete(recordings).where(eq(recordings.id, rec.id));
  if (rec.adhoc && rec.status !== 'aplicado') await db.delete(agenda).where(and(eq(agenda.id, rec.meetingId), eq(agenda.status, 'agendada')));
  res.status(204).end();
});

// Confirmar: aplica o que o diretor deixou marcado.
gravacoesRouter.post('/gravacoes/:id/aplicar', async (req, res) => {
  const data = z
    .object({
      ata: z.string().trim().max(20000),
      withWhom: z.string().trim().max(120).optional(),
      complete: z.array(z.uuid()).max(100).default([]),
      newSteps: z
        .array(z.object({ taskId: z.uuid(), title: z.string().trim().min(1).max(200), responsibleName: z.string().trim().max(120).default(''), dueDate: isoDate.nullable().default(null) }))
        .max(30)
        .default([]),
      meetings: z.array(z.object({ date: isoDate, time: hhmm.default(''), withWhom: z.string().trim().min(1).max(120), notes: z.string().trim().max(300).default('') })).max(20).default([]),
      personal: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
      taskIds: z.array(z.uuid()).max(100).default([]),
      comment: z.boolean().default(true),
    })
    .parse(req.body);
  const rec = await getRec(req.params.id);
  if (rec.status === 'aplicado') throw new HttpError(409, 'Esta gravação já foi aplicada.');
  if (rec.status !== 'pronto') throw new HttpError(409, 'O resumo ainda não está pronto.');
  const user = req.user!;
  let [m] = await db.select().from(agenda).where(eq(agenda.id, rec.meetingId));
  if (!m) throw notFound('Reunião');

  // Reunião gravada "agora": ganha o nome que a IA (ou o diretor) deu
  if (data.withWhom && data.withWhom !== m.withWhom) {
    [m] = await db
      .update(agenda)
      .set({ withWhom: data.withWhom, sector: detectSectorOf(data.withWhom), updatedAt: new Date() })
      .where(eq(agenda.id, m.id))
      .returning();
  }

  // Novas etapas nas ações (no fim da lista de cada uma)
  let added = 0;
  const stepTasks = new Set<string>();
  const existingTasks = new Set(
    data.newSteps.length
      ? (
          await db
            .select({ id: tasks.id })
            .from(tasks)
            .where(
              inArray(
                tasks.id,
                data.newSteps.map((s) => s.taskId),
              ),
            )
        ).map((t) => t.id)
      : [],
  );
  for (const s of data.newSteps) {
    if (!existingTasks.has(s.taskId)) continue;
    const [{ pos }] = await db
      .select({ pos: max(subtasks.position) })
      .from(subtasks)
      .where(eq(subtasks.taskId, s.taskId));
    const [created] = await db
      .insert(subtasks)
      .values({ taskId: s.taskId, title: s.title, responsibleName: s.responsibleName, dueDate: s.dueDate, position: (pos ?? 0) + 1 })
      .returning();
    await logActivity({ taskId: s.taskId, subtaskId: created.id, type: 'subtask', message: `adicionou a subtarefa “${created.title}” (reunião de ${m.date.slice(8, 10)}/${m.date.slice(5, 7)})`, user });
    await touchTask(s.taskId);
    stepTasks.add(s.taskId);
    added++;
  }

  const reg = await registerMeeting(m, { result: data.ata, subtaskIds: data.complete, taskIds: [...new Set([...data.taskIds, ...stepTasks])], comment: data.comment }, user);

  const scheduled = data.meetings.length
    ? await db
        .insert(agenda)
        .values(
          data.meetings.map((x) => ({
            date: x.date,
            time: x.time,
            withWhom: x.withWhom,
            sector: detectSectorOf(x.withWhom),
            notes: x.notes,
            createdById: user.id,
            createdByName: user.name,
          })),
        )
        .returning()
    : [];
  if (data.personal.length) await db.insert(personalItems).values(data.personal.map((text) => ({ ownerId: user.id, text })));

  await db.update(recordings).set({ status: 'aplicado', updatedAt: new Date() }).where(eq(recordings.id, rec.id));
  res.json({
    meeting: serializeMeeting(reg.meeting),
    completed: reg.completed,
    commented: reg.commented,
    added,
    scheduled: scheduled.length,
    personal: data.personal.length,
  });
});
