/**
 * Pauta de acompanhamento e relatório mensal gerados a partir dos dados do painel.
 * Tudo é calculado (sem IA): urgência das ações, reuniões previstas por setor, evolução mês a mês.
 */
import { asc, like } from 'drizzle-orm';
import { db } from './db';
import { activities, appMeta, impediments, subtasks, tasks } from './db/schema';
import { isMeeting, norm, sectorsIn } from './sectors';
import { DEPENDENCY_LABEL, PRIORITY_LABEL, STATUS_LABEL, STATUSES, todayLocal } from './util';

type TaskRow = typeof tasks.$inferSelect;
type SubRow = typeof subtasks.$inferSelect;
type ImpRow = typeof impediments.$inferSelect;

// ───────────────────────────── utilidades ─────────────────────────────

export const dm = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
export const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} de ${ym.slice(0, 4)}`;
export function monthRange(ym: string) {
  const last = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

const PRIORITY_WEIGHT: Record<string, number> = { mais_alta: 50, alta: 30, media: 8, baixa: 2, mais_baixa: 0 };

/** O que cada tema do painel cobre (aparece na pauta, para a reunião começar já situada). */
const SCOPE: Record<string, string> = {
  'Infraestrutura': 'Obras, reformas, espaço físico, equipamentos, segurança patrimonial e plano de prevenção do campus.',
  'Gestão Administrativa e de Pessoal': 'Processos e fluxos internos, comunicação com a Reitoria, pessoal, orçamento e diálogo com as entidades representativas.',
  'Ensino': 'Cursos, currículos, laboratórios de ensino e apoio às coordenações de curso.',
  'Pesquisa e Pós-graduação': 'Grupos e projetos de pesquisa, programas de pós-graduação, fomento e laboratórios de pesquisa.',
  'Extensão': 'Projetos e programas de extensão, parcerias com a comunidade e curricularização.',
  'Cultura': 'Eventos, espaços e ações culturais do campus.',
  'Comunicação': 'Comunicação institucional, site, redes e comunicação interna.',
  'Sustentabilidade': 'Energia, água, resíduos e demais ações ambientais do campus.',
  'Ações Afirmativas e de Permanência': 'Assistência e permanência estudantil, bolsas e ações afirmativas.',
  'Acessibilidade, Inclusão e Diversidade': 'Acessibilidade física e pedagógica, inclusão e diversidade.',
};
const scopeOf = (c: string) => SCOPE[c] ?? 'Ações deste tema do Plano de Gestão.';

// ───────────────────────────── dados ─────────────────────────────

export async function loadBoard() {
  const [allTasks, allSubs, imps] = await Promise.all([
    db.select().from(tasks).orderBy(asc(tasks.position)),
    db.select().from(subtasks).orderBy(asc(subtasks.position), asc(subtasks.createdAt)),
    db.select().from(impediments),
  ]);
  const subsByTask = new Map<string, SubRow[]>();
  for (const s of allSubs) (subsByTask.get(s.taskId) ?? subsByTask.set(s.taskId, []).get(s.taskId)!).push(s);
  const impsByTask = new Map<string, ImpRow[]>();
  for (const i of imps) if (i.taskId && i.status !== 'resolvido') (impsByTask.get(i.taskId) ?? impsByTask.set(i.taskId, []).get(i.taskId)!).push(i);
  return { allTasks, allSubs, subsByTask, impsByTask, openImpediments: imps.filter((i) => i.status !== 'resolvido') };
}
type Board = Awaited<ReturnType<typeof loadBoard>>;

export interface Counts {
  total: number;
  ideia: number;
  a_fazer: number;
  em_andamento: number;
  em_analise: number;
  concluido: number;
  stepsTotal: number;
  stepsDone: number;
}

export function counts(allTasks: TaskRow[], allSubs: SubRow[]): Counts {
  const by = Object.fromEntries(STATUSES.map((s) => [s, allTasks.filter((t) => t.status === s).length])) as Record<(typeof STATUSES)[number], number>;
  const counted = new Set(allTasks.filter((t) => ['concluido', 'em_andamento', 'em_analise'].includes(t.status)).map((t) => t.id));
  const stepsTotal = allSubs.filter((s) => counted.has(s.taskId)).length;
  const stepsDone = allSubs.filter((s) => counted.has(s.taskId) && s.done).length;
  return { ...by, total: allTasks.length, stepsTotal, stepsDone };
}

// ───────────────────────────── reuniões ─────────────────────────────

export interface Meeting {
  sector: string;
  date: string | null;
  status: 'concluida' | 'programada' | 'sem_registro' | 'prevista';
  statusLabel: string;
  topics: { code: number; title: string }[];
}

const MEETING_STATUS: Record<Meeting['status'], string> = {
  concluida: 'Concluída no Painel',
  programada: 'Programada; conclusão não registrada no Painel',
  sem_registro: 'Data passada; conclusão não registrada no Painel',
  prevista: 'Prevista (sem data)',
};

/** Subtarefas de "Reunião com…" agrupadas por setor e data: uma linha por reunião, com as ações que entram na pauta. */
export function meetingsOf(b: Board, today: string): Meeting[] {
  const taskById = new Map(b.allTasks.map((t) => [t.id, t]));
  const map = new Map<string, Meeting>();
  for (const s of b.allSubs) {
    if (!isMeeting(`${s.title}`)) continue;
    const t = taskById.get(s.taskId);
    if (!t) continue;
    const sector = sectorsIn(s.title).join(' / ') || 'Setor a definir';
    const date = s.done ? (s.completedAt ?? s.dueDate) : s.dueDate;
    const status: Meeting['status'] = s.done ? 'concluida' : date ? (date >= today ? 'programada' : 'sem_registro') : 'prevista';
    const key = `${sector}|${date ?? ''}|${status}`;
    const m = map.get(key) ?? map.set(key, { sector, date, status, statusLabel: MEETING_STATUS[status], topics: [] }).get(key)!;
    if (!m.topics.some((x) => x.code === t.code)) m.topics.push({ code: t.code, title: t.title });
  }
  return [...map.values()].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.sector.localeCompare(b.sector));
}

// ───────────────────────────── urgência ─────────────────────────────

function urgency(t: TaskRow, subs: SubRow[], imps: ImpRow[], today: string) {
  let score = PRIORITY_WEIGHT[t.priority] ?? 0;
  const reasons: string[] = [];
  if (t.priority === 'mais_alta' || t.priority === 'alta') reasons.push(`prioridade ${PRIORITY_LABEL[t.priority as keyof typeof PRIORITY_LABEL].toLowerCase()}`);
  const overdue = !!t.dueDate && t.dueDate < today;
  if (overdue) (score += 25), reasons.push(`prazo vencido em ${dm(t.dueDate)}`);
  if (imps.length) (score += 15), reasons.push(`${plural(imps.length, 'impedimento em análise', 'impedimentos em análise')}`);
  if (t.dependency !== 'nenhuma') (score += 10), reasons.push((DEPENDENCY_LABEL[t.dependency as keyof typeof DEPENDENCY_LABEL] ?? 'depende de terceiros').toLowerCase());
  const pending = subs.filter((s) => !s.done);
  const allDone = subs.length > 0 && pending.length === 0 && t.status !== 'concluido';
  if (allDone) (score += 20), reasons.push('todas as etapas concluídas: avaliar concluir');
  const staleMeeting = pending.find((s) => isMeeting(s.title) && s.dueDate && s.dueDate < today);
  if (staleMeeting) (score += 15), reasons.push(`reunião de ${dm(staleMeeting.dueDate)} sem registro`);
  if (t.status === 'em_analise') score += 5;
  if (!t.responsibleName.trim()) (score += 3), reasons.push('sem responsável');
  const urgent = t.status !== 'concluido' && (t.priority === 'mais_alta' || t.priority === 'alta' || overdue || imps.length > 0 || allDone);
  const next = pending.find((s) => !isMeeting(s.title)) ?? pending[0];
  return { score, reasons, urgent, nextStep: allDone ? 'Confirmar e mover para Concluído' : next ? short(next.title, 110) : 'Definir as próximas etapas' };
}

// ───────────────────────────── pauta de acompanhamento ─────────────────────────────

export interface FollowLine {
  code?: number;
  title: string;
  detail: string;
}
export interface FollowTopic {
  number: number;
  title: string;
  scope: string;
  lines: FollowLine[];
  more: number;
}

export async function buildFollowup(limit: number) {
  const b = await loadBoard();
  const today = todayLocal();
  const c = counts(b.allTasks, b.allSubs);
  const meetings = meetingsOf(b, today);
  const topics: Omit<FollowTopic, 'number'>[] = [];

  // 1. Resultado das reuniões recentes / sem registro
  const recent = meetings.filter((m) => m.status === 'sem_registro' || (m.status === 'concluida' && m.date && m.date >= shiftDays(today, -30)));
  if (recent.length) {
    topics.push({
      title: 'Reuniões realizadas',
      scope: 'Resultado das reuniões recentes e registro das que ainda não foram concluídas no Painel.',
      lines: recent.slice(0, 12).map((m) => ({ title: `${m.sector}${m.date ? ` (${dm(m.date)})` : ''}`, detail: `${m.statusLabel}. Pauta: ${short(m.topics.map((t) => t.title).join('; '), 140)}` })),
      more: Math.max(0, recent.length - 12),
    });
  }

  // 2. Temas do Painel (categorias) com as ações mais urgentes
  const byCat = new Map<string, { t: TaskRow; u: ReturnType<typeof urgency> }[]>();
  for (const t of b.allTasks) {
    const u = urgency(t, b.subsByTask.get(t.id) ?? [], b.impsByTask.get(t.id) ?? [], today);
    if (!u.urgent) continue;
    const cat = t.category.trim() || 'Sem tema';
    (byCat.get(cat) ?? byCat.set(cat, []).get(cat)!).push({ t, u });
  }
  const cats = [...byCat.entries()]
    .map(([cat, items]) => ({ cat, items: items.sort((a, z) => z.u.score - a.u.score || a.t.code - z.t.code), total: items.reduce((n, x) => n + x.u.score, 0) }))
    .sort((a, z) => z.total - a.total);
  for (const { cat, items } of cats) {
    topics.push({
      title: cat,
      scope: scopeOf(cat),
      lines: items.slice(0, limit).map(({ t, u }) => ({ code: t.code, title: short(t.title, 150), detail: `${u.reasons.join(', ')}. Próximo passo: ${u.nextStep}` })),
      more: Math.max(0, items.length - limit),
    });
  }

  // 3. Dependem de terceiros
  const dep = b.allTasks.filter((t) => t.status !== 'concluido' && t.dependency !== 'nenhuma');
  if (dep.length) {
    topics.push({
      title: 'Dependem da Reitoria/UFS',
      scope: 'Ações que só avançam com decisão ou recurso de outro órgão: como cobrar e acompanhar.',
      lines: dep.slice(0, 12).map((t) => ({ code: t.code, title: short(t.title, 150), detail: `${DEPENDENCY_LABEL[t.dependency as keyof typeof DEPENDENCY_LABEL] ?? 'Depende de terceiros'}${t.dependencyNote ? `: ${t.dependencyNote}` : ''}` })),
      more: Math.max(0, dep.length - 12),
    });
  }

  // 4. Impedimentos em aberto
  const imps = [...b.openImpediments].sort((a, z) => ['alto', 'medio', 'baixo'].indexOf(a.impact) - ['alto', 'medio', 'baixo'].indexOf(z.impact));
  if (imps.length) {
    topics.push({
      title: 'Impedimentos em aberto',
      scope: 'Obstáculos registrados que travam ações do Plano e precisam de decisão.',
      lines: imps.slice(0, 8).map((i) => ({ title: short(i.title, 150), detail: `Impacto ${i.impact}${i.responsibleName ? ` · resp.: ${i.responsibleName}` : ''}${i.measure ? `. Providência: ${short(i.measure, 100)}` : ''}` })),
      more: Math.max(0, imps.length - 8),
    });
  }

  // 5. Agenda de reuniões com setores (agrupadas por setor)
  const pending = meetings.filter((m) => m.status !== 'concluida');
  const bySector = new Map<string, { n: number; titles: Set<string>; next: string | null }>();
  for (const m of pending) {
    const e = bySector.get(m.sector) ?? bySector.set(m.sector, { n: 0, titles: new Set(), next: null }).get(m.sector)!;
    for (const t of m.topics) e.titles.add(`ITA-${t.code}`);
    e.n++;
    if (m.date && (!e.next || m.date < e.next)) e.next = m.date;
  }
  if (bySector.size) {
    const rows = [...bySector.entries()].sort((a, z) => z[1].titles.size - a[1].titles.size);
    topics.push({
      title: 'Agenda de reuniões com setores',
      scope: 'Reuniões pendentes, agrupadas por setor para resolver vários temas de uma vez.',
      lines: rows.slice(0, 14).map(([sector, e]) => ({ title: sector, detail: `${plural(e.titles.size, 'ação', 'ações')} em comum${e.next ? ` · próxima: ${dm(e.next)}` : ' · sem data'}` })),
      more: Math.max(0, rows.length - 14),
    });
  }

  // 6. Rotina mensal (higiene do cadastro)
  const hygiene: FollowLine[] = [];
  const open = b.allTasks.filter((t) => t.status !== 'concluido');
  const noResp = open.filter((t) => !t.responsibleName.trim());
  if (noResp.length) hygiene.push({ title: `${plural(noResp.length, 'ação sem responsável', 'ações sem responsável')}`, detail: short(noResp.slice(0, 6).map((t) => `ITA-${t.code}`).join(', '), 90) + (noResp.length > 6 ? '…' : '') });
  const noDue = open.filter((t) => !t.dueDate && t.status === 'em_andamento');
  if (noDue.length) hygiene.push({ title: `${plural(noDue.length, 'ação em andamento sem prazo', 'ações em andamento sem prazo')}`, detail: short(noDue.slice(0, 6).map((t) => `ITA-${t.code}`).join(', '), 90) + (noDue.length > 6 ? '…' : '') });
  const seen = new Map<string, TaskRow>();
  const dups: string[] = [];
  for (const t of b.allTasks) {
    const k = norm(t.title).replace(/[^A-Z0-9]+/g, ' ').trim();
    const o = seen.get(k);
    if (o) dups.push(`ITA-${o.code} e ITA-${t.code}`);
    else seen.set(k, t);
  }
  if (dups.length) hygiene.push({ title: 'Possíveis duplicidades no cadastro', detail: dups.slice(0, 6).join('; ') });
  topics.push({
    title: 'Rotina mensal',
    scope: 'Fechamento do quadro de acompanhamento e responsáveis por demanda.',
    lines: hygiene.length ? hygiene : [{ title: 'Cadastro em ordem', detail: 'Nenhuma pendência de cadastro encontrada.' }],
    more: 0,
  });

  return { generatedAt: new Date(), today, counts: c, topics: topics.map((t, i) => ({ ...t, number: i + 1 })) as FollowTopic[], limit };
}

function shiftDays(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// ───────────────────────────── fotografia diária (evolução mês a mês) ─────────────────────────────

/** Guarda as contagens de hoje. Assim o relatório mostra a evolução mesmo de meses em que ninguém abriu o relatório. */
export async function takeSnapshot() {
  const b = await loadBoard();
  const today = todayLocal();
  const value = JSON.stringify(counts(b.allTasks, b.allSubs));
  await db.insert(appMeta).values({ key: `snapshot:${today}`, value }).onConflictDoUpdate({ target: appMeta.key, set: { value } });
}

export async function snapshotsByMonth(live: Counts, today: string) {
  const rows = await db.select().from(appMeta).where(like(appMeta.key, 'snapshot:%'));
  const last = new Map<string, { date: string; c: Counts }>();
  for (const r of rows) {
    const date = r.key.slice(9);
    const ym = date.slice(0, 7);
    const cur = last.get(ym);
    if (!cur || date > cur.date) last.set(ym, { date, c: JSON.parse(r.value) });
  }
  const month = today.slice(0, 7);
  last.set(month, { date: today, c: live });
  return [...last.entries()].sort((a, z) => a[0].localeCompare(z[0])).map(([ym, v]) => ({ month: ym, date: v.date, ...v.c }));
}

// ───────────────────────────── relatório mensal ─────────────────────────────

export async function buildMonthly(ym: string) {
  const b = await loadBoard();
  const today = todayLocal();
  const { from, to } = monthRange(ym);
  const fromTs = new Date(`${from}T00:00:00-03:00`);
  const toTs = new Date(`${to}T23:59:59.999-03:00`);
  const inMonth = (d: string | null) => !!d && d >= from && d <= to;
  const inTs = (d: Date) => d >= fromTs && d <= toTs;

  const acts = await db.select({ type: activities.type, at: activities.createdAt }).from(activities);
  const monthActs = acts.filter((a) => inTs(a.at));
  const statusMoves = monthActs.filter((a) => a.type === 'status').length;

  const created = b.allTasks.filter((t) => inTs(t.createdAt));
  const completed = b.allTasks.filter((t) => t.status === 'concluido' && inMonth(t.completedAt));
  const meetings = meetingsOf(b, today);
  const monthMeetings = meetings.filter((m) => m.date && m.date >= from && m.date <= to);
  const doneMeetings = monthMeetings.filter((m) => m.status === 'concluida');
  const nextFrom = shiftDays(to, 1);
  const upcoming = meetings.filter((m) => m.status !== 'concluida' && (!m.date || m.date >= nextFrom || m.date < from) && !(m.date && m.date >= from && m.date <= to));
  const live = counts(b.allTasks, b.allSubs);
  const evolution = await snapshotsByMonth(live, today);
  const endSnap = [...evolution].reverse().find((e) => e.month <= ym) ?? { month: ym, date: today, ...live };

  const catCount = new Map<string, number>();
  for (const t of created) catCount.set(t.category || 'Sem tema', (catCount.get(t.category || 'Sem tema') ?? 0) + 1);
  const topCats = [...catCount.entries()].sort((a, z) => z[1] - a[1]).slice(0, 4).map(([c]) => c);
  const completedSubs = b.allSubs.filter((s) => s.done && inMonth(s.completedAt)).length;
  const dependent = b.allTasks.filter((t) => t.status !== 'concluido' && t.dependency !== 'nenhuma').length;
  const topPending = b.allTasks.filter((t) => t.status === 'em_analise' && t.priority === 'mais_alta').length;
  const pendingSectors = [...new Set(upcoming.map((m) => m.sector).filter((s) => s !== 'Setor a definir'))].slice(0, 8);

  const mes = monthName(ym);
  const apresentacao =
    `Este relatório apresenta o que foi feito no Plano de Gestão do Campus Professor Alberto Carvalho em ${mes}, com base nos registros do Painel CampusIta+ e nos cronogramas de reuniões. ` +
    'Ele mostra como as demandas do Plano foram reunidas, priorizadas e encaminhadas aos setores, e a diferença entre o que foi planejado, o que está em andamento e o que já foi concluído.';

  const dev: string[] = [];
  dev.push(
    created.length
      ? `Em ${mes}, ${plural(created.length, 'nova demanda foi cadastrada', 'novas demandas foram cadastradas')} no Painel${topCats.length ? `, principalmente nas áreas de ${list(topCats)}` : ''}.`
      : `Em ${mes}, não houve novos cadastros de demandas no Painel.`,
  );
  if (statusMoves) dev.push(`${plural(statusMoves, 'mudança de situação foi registrada', 'mudanças de situação foram registradas')}, entre triagem, início de andamento e conclusões.`);
  if (doneMeetings.length) dev.push(`Tiveram a conclusão registrada no Painel as reuniões com ${list(doneMeetings.map((m) => `${m.sector} (${dm(m.date)})`))}.`);
  else dev.push('Nenhuma reunião teve a conclusão registrada no Painel neste mês.');
  if (completed.length) dev.push(`Foram concluídos ${plural(completed.length, 'projeto', 'projetos')}: ${list(completed.map((t) => `${short(t.title, 90)} (${dm(t.completedAt)})`))}.`);
  if (completedSubs) dev.push(`No total, ${plural(completedSubs, 'etapa foi concluída', 'etapas foram concluídas')} nas ações cadastradas.`);
  if (b.openImpediments.length) dev.push(`O mapeamento de impedimentos registra ${plural(b.openImpediments.length, 'obstáculo em aberto', 'obstáculos em aberto')} que dificultam a execução das ações.`);

  const cons: string[] = [
    `Em ${dmy(endSnap.date)}, o Painel reúne ${endSnap.total} ações: ${endSnap.concluido} concluídas, ${endSnap.em_andamento} em andamento, ${endSnap.em_analise} em análise e ${endSnap.a_fazer} a fazer.`,
  ];
  const steps: string[] = [];
  if (upcoming.length) steps.push(`realizar e registrar as reuniões previstas${pendingSectors.length ? ` (${list(pendingSectors)})` : ''}`);
  if (dependent) steps.push(`dar andamento às ${dependent} ações que dependem da Reitoria/UFS`);
  if (topPending) steps.push(`tratar as ${topPending} ações de prioridade altíssima ainda em análise`);
  steps.push('registrar no Painel o resultado de cada reunião');
  cons.push(`Os próximos passos são: ${list(steps)}.`);

  const row = (m: Meeting) => ({ date: m.date, sector: m.sector, topics: m.topics.map((t) => short(t.title, 120)), status: m.statusLabel });
  return {
    month: ym,
    monthLabel: mes,
    from,
    to,
    today,
    generatedAt: new Date(),
    counts: { ...endSnap, date: endSnap.date },
    evolution,
    totals: { activities: monthActs.length, created: created.length, completed: completed.length, completedSubtasks: completedSubs, meetingsDone: doneMeetings.length },
    advances: {
      completedTasks: completed.map((t) => ({ code: t.code, title: t.title, date: t.completedAt })),
      meetingsDone: doneMeetings.map(row),
    },
    meetingsMonth: monthMeetings.map(row),
    meetingsUpcoming: upcoming.slice(0, 30).map(row),
    defaults: { apresentacao, desenvolvimento: dev.join('\n\n'), consideracoes: cons.join('\n\n') },
    facts: { created: created.length, statusMoves, completed: completed.length, meetingsDone: doneMeetings.map((m) => `${m.sector} (${dm(m.date)})`), upcomingSectors: pendingSectors, dependent, topPending, counts: endSnap },
  };
}
