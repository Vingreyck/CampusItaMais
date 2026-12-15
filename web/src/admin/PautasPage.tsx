import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import clsx from 'clsx';
import { AlertTriangle, CalendarDays, Check, ClipboardList, FileText, ListChecks, Plus, Printer, Save, Users } from 'lucide-react';
import { STATUSES, STATUS_LABEL } from '@shared/status';
import { formatDateTime, formatDay } from '@shared/format';
import { dependencyMeta } from '@shared/dependency';
import { api } from './api';
import { PRIORITIES, PriorityIcon, priorityMeta } from './priority';
import type { Status } from '@shared/types';
import type { Agenda, AgendaItem, Analysis, MeetingSubtask, Priority, SectorStat, SuggestedItem } from './types';
import { Button, inputCls, Spinner } from './ui';
import { ARTICLE, DocHeader, Kpi } from './docparts';
import { AcompanhamentoTab } from './AcompanhamentoTab';
import { MensalTab } from './MensalTab';

type Tab = 'acomp' | 'mensal' | 'setor' | 'analise';
const TABS: Tab[] = ['acomp', 'mensal', 'setor', 'analise'];

export function PautasPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t === params.get('aba')) ?? 'acomp';
  const sector = params.get('setor') ?? '';
  const setTab = (aba: Tab) => setParams((p) => (p.set('aba', aba), p), { replace: true });
  const openSector = (s: string) => setParams({ aba: 'setor', setor: s });

  return (
    <div className="scroll-thin h-full overflow-y-auto print:h-auto print:overflow-visible">
      <div className="mx-auto max-w-5xl p-6 print:hidden">
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Pautas e relatórios</h1>
        <p className="text-sm text-slate-500">Prepare reuniões com os setores e tenha em mãos, em PDF, o que precisa de atenção.</p>
        <div className="mt-4 inline-flex gap-1 rounded-2xl bg-slate-100 p-1">
          <TabButton active={tab === 'acomp'} onClick={() => setTab('acomp')} icon={<ListChecks className="size-4" />} label="Pauta de acompanhamento" />
          <TabButton active={tab === 'mensal'} onClick={() => setTab('mensal')} icon={<FileText className="size-4" />} label="Relatório mensal" />
          <TabButton active={tab === 'setor'} onClick={() => setTab('setor')} icon={<Users className="size-4" />} label="Pauta por setor" />
          <TabButton active={tab === 'analise'} onClick={() => setTab('analise')} icon={<ClipboardList className="size-4" />} label="Análise por prioridade" />
        </div>
      </div>
      {tab === 'acomp' && <AcompanhamentoTab />}
      {tab === 'mensal' && <MensalTab />}
      {tab === 'setor' && <SectorTab sector={sector} onPick={openSector} />}
      {tab === 'analise' && <AnalysisTab onPickSector={openSector} />}
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx('flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition', active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
    >
      {icon} {label}
    </button>
  );
}

// ───────────────────────────── Pauta por setor ─────────────────────────────

function SectorTab({ sector, onPick }: { sector: string; onPick: (s: string) => void }) {
  const [typed, setTyped] = useState('');
  const [date, setDate] = useState('');
  const sectors = useQuery({ queryKey: ['sectors'], queryFn: api.sectors, refetchOnMount: 'always' });
  const agenda = useQuery({ queryKey: ['agenda', sector], queryFn: () => api.agenda(sector), enabled: sector.length >= 2, refetchOnMount: 'always' });

  return (
    <>
      <div className="mx-auto max-w-5xl px-6 pb-4 print:hidden">
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <p className="text-xs font-semibold text-slate-500">Com qual setor será a reunião?</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {sectors.isLoading && <Spinner className="size-5" />}
            {sectors.data?.sectors.map((s) => (
              <SectorChip key={s.sector} s={s} active={s.sector === sector.toUpperCase()} onClick={() => onPick(s.sector)} />
            ))}
          </div>
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim().length >= 2) onPick(typed.trim());
            }}
          >
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-500">Outro setor ou termo</span>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Ex.: DIACI" className={clsx(inputCls, 'w-48')} />
            </label>
            <Button type="submit" variant="secondary" disabled={typed.trim().length < 2}>
              Montar pauta
            </Button>
            <label className="ml-auto">
              <span className="mb-1 block text-xs font-semibold text-slate-500">Data da reunião (opcional)</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={clsx(inputCls, 'w-44')} />
            </label>
            <Button type="button" onClick={() => window.print()} disabled={!agenda.data}>
              <Printer className="size-4" /> Imprimir / salvar em PDF
            </Button>
          </form>
        </div>
      </div>
      {!sector && <p className="mx-auto max-w-5xl px-6 text-sm text-slate-400 print:hidden">Escolha um setor acima para montar a pauta com todas as ações que citam esse setor.</p>}
      {sector && agenda.isLoading && <Spinner className="mx-auto my-10 size-7" />}
      {agenda.error && <p className="mx-auto max-w-5xl px-6 text-sm text-red-600">{(agenda.error as Error).message}</p>}
      {agenda.data && <AgendaDoc a={agenda.data} date={date} />}
    </>
  );
}

function SectorChip({ s, active, onClick }: { s: SectorStat; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={s.tasks ? `${s.tasks} ação(ões), ${s.pendingMeetings} reunião(ões) pendente(s)` : 'Nenhuma ação cita este setor ainda'}
      className={clsx(
        'rounded-xl px-3 py-1.5 text-xs font-bold ring-1 transition',
        active ? 'bg-slate-900 text-white ring-slate-900' : s.tasks ? 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50' : 'bg-slate-50 text-slate-400 ring-slate-100 hover:bg-slate-100',
      )}
    >
      {s.sector} <span className={clsx('font-semibold', active ? 'text-sky-200' : 'text-slate-400')}>{s.tasks}</span>
    </button>
  );
}

function AgendaDoc({ a, date }: { a: Agenda; date: string }) {
  return (
    <article className={ARTICLE}>
      <DocHeader
        title={`Pauta de reunião · ${a.sector}`}
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-4" /> {date ? <strong>{formatDay(date)}</strong> : <span>Data: ____ / ____ / ________</span>}
          </span>
        }
      />
      <section className="mt-5 grid grid-cols-3 gap-3">
        <Kpi label="Ações em pauta" value={a.summary.actions} />
        <Kpi label="Subtarefas a tratar" value={a.summary.pendingSubtasks} />
        <Kpi label="Prioridade altíssima" value={a.summary.highestPriority} tone="#dc2626" />
      </section>

      {a.agenda.length === 0 && (
        <p className="mt-8 rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500 print:ring-1 print:ring-slate-200">
          Nenhuma ação tem subtarefa pendente citando <strong>{a.sector}</strong>.
          {a.suggested.length > 0 ? ' Veja abaixo as ações que tratam do assunto deste setor.' : ' Defina o assunto do setor abaixo para a pauta ser montada sozinha.'}
        </p>
      )}

      <ol className="mt-6 space-y-4">
        {a.agenda.map((it, i) => (
          <AgendaCard key={it.task.id} it={it} n={i + 1} sector={a.sector} />
        ))}
      </ol>

      <SuggestedSection a={a} />
      <AreaEditor key={`${a.sector}-${a.area.words.join('|')}`} a={a} />

      {a.handled.length > 0 && (
        <section className="print-avoid-break mt-8">
          <h2 className="text-sm font-extrabold tracking-wide text-slate-500 uppercase">Já tratadas com {a.sector} (não entram na pauta)</h2>
          <ul className="mt-2 space-y-0.5 text-sm text-slate-600">
            {a.handled.map((it) => (
              <li key={it.task.id}>
                <span className="font-mono text-xs text-slate-400">ITA-{it.task.code}</span> {it.task.title}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="print-avoid-break mt-8">
        <h2 className="text-sm font-extrabold tracking-wide text-slate-500 uppercase">Encaminhamentos e observações</h2>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-8 border-b border-slate-300" />
        ))}
      </section>

      <footer className="mt-8 border-t border-slate-200 pt-3 text-xs text-slate-400">
        Gerado em {formatDateTime(a.generatedAt)} por {a.generatedBy} · Campus Ita+
      </footer>
    </article>
  );
}

/** Ações que tratam do assunto do setor mesmo sem a subtarefa de reunião: entram na pauta com 1 clique. */
function SuggestedSection({ a }: { a: Agenda }) {
  const qc = useQueryClient();
  const add = useMutation({
    mutationFn: async (items: SuggestedItem[]) => {
      for (const it of items) await api.createSubtask(it.task.id, { title: `Reunião com a ${a.sector}` });
      return items.length;
    },
    onSuccess: (n) => {
      toast.success(n === 1 ? 'Ação incluída na pauta' : `${n} ações incluídas na pauta`);
      qc.invalidateQueries({ queryKey: ['agenda'] });
      qc.invalidateQueries({ queryKey: ['sectors'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!a.suggested.length) return null;
  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-extrabold tracking-wide text-slate-500 uppercase">Outros assuntos que cabem a {a.sector} ({a.suggested.length})</h2>
        <Button className="ml-auto print:hidden" size="sm" variant="secondary" disabled={add.isPending} onClick={() => add.mutate(a.suggested)}>
          <Plus className="size-3.5" /> Incluir todas na pauta
        </Button>
      </div>
      <p className="mt-1 text-xs text-slate-500">Sugeridas pelo assunto do setor (palavras encontradas em cada ação). Ao incluir, é criada a subtarefa “Reunião com a {a.sector}”.</p>
      <ul className="mt-3 space-y-2">
        {a.suggested.map((it) => {
          const p = priorityMeta(it.task.priority);
          return (
            <li key={it.task.id} className="print-avoid-break flex items-start gap-3 rounded-xl p-3 ring-1 ring-slate-200">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">
                  <Link to={`/tarefa/ITA-${it.task.code}`} className="mr-1.5 font-mono text-xs font-semibold text-slate-400 hover:text-sky-600 print:text-slate-500">
                    ITA-{it.task.code}
                  </Link>
                  {it.task.title}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1 font-semibold" style={{ color: p.color }}>
                    <PriorityIcon priority={it.task.priority} className="size-3.5" /> {p.label}
                  </span>
                  <span>{STATUS_LABEL[it.task.status]}</span>
                  <span>tema: {it.hits.slice(0, 4).join(', ')}</span>
                </p>
              </div>
              <Button className="print:hidden" size="sm" variant="ghost" disabled={add.isPending} onClick={() => add.mutate([it])}>
                <Plus className="size-3.5" /> Incluir
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Palavras que definem o assunto do setor (editáveis; vazio volta ao padrão sugerido). */
function AreaEditor({ a }: { a: Agenda }) {
  const qc = useQueryClient();
  const [text, setText] = useState(a.area.words.join(', '));
  const save = useMutation({
    mutationFn: () => api.saveArea(a.sector, text.split(/[,\n]/).map((w) => w.trim()).filter(Boolean)),
    onSuccess: () => {
      toast.success('Assunto do setor salvo');
      qc.invalidateQueries({ queryKey: ['agenda'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <details className="mt-6 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 print:hidden">
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">Assunto de {a.sector} (palavras que trazem ações para esta pauta){a.area.custom ? ' · editado' : ''}</summary>
      <p className="mt-2 text-xs text-slate-500">Separe por vírgula. Uma ação entra nas sugestões se o título, a descrição, o tema ou as subtarefas tiverem alguma dessas palavras. Deixe em branco para voltar ao padrão.</p>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} className={clsx(inputCls, 'mt-2')} />
      <Button className="mt-2" size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
        <Save className="size-3.5" /> Salvar assunto
      </Button>
    </details>
  );
}

function AgendaCard({ it, n, sector }: { it: AgendaItem; n: number; sector: string }) {
  const t = it.task;
  const p = priorityMeta(t.priority);
  const dep = dependencyMeta(t.dependency);
  return (
    <li className="print-avoid-break rounded-2xl p-4 ring-1 ring-slate-200">
      <div className="flex items-start gap-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-900 text-xs font-bold text-white">{n}</span>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-slate-900">
            <Link to={`/tarefa/ITA-${t.code}`} className="mr-1.5 font-mono text-xs font-semibold text-slate-400 hover:text-sky-600 print:text-slate-500">
              ITA-{t.code}
            </Link>
            {t.title}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 font-semibold" style={{ color: p.color }}>
              <PriorityIcon priority={t.priority} className="size-3.5" /> {p.label}
            </span>
            <span>{STATUS_LABEL[t.status]}</span>
            {t.category && <span>{t.category}</span>}
            {t.dueDate && <span>Prazo: {formatDay(t.dueDate)}</span>}
            {t.responsibleName && <span>Resp.: {t.responsibleName}</span>}
            {t.dependency !== 'nenhuma' && (
              <span>
                {dep?.label}
                {t.dependencyNote ? `: ${t.dependencyNote}` : ''}
              </span>
            )}
          </p>
          {t.description && <p className="mt-2 text-sm text-slate-600">{t.description.length > 280 ? `${t.description.slice(0, 280)}…` : t.description}</p>}

          <p className="mt-3 text-[11px] font-bold tracking-wide text-slate-400 uppercase">A tratar com {sector}</p>
          <ul className="mt-1 space-y-1">
            {it.matches.map((s) => (
              <Sub key={s.id} s={s} />
            ))}
            {it.dependencyHit && <li className="text-sm text-slate-700">Ação depende de {sector} ({t.dependencyNote})</li>}
          </ul>

          {it.otherPending.length > 0 && (
            <>
              <p className="mt-3 text-[11px] font-bold tracking-wide text-slate-400 uppercase">Outras pendências da ação</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-slate-500">
                {it.otherPending.slice(0, 5).map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
                {it.otherPending.length > 5 && <li>e mais {it.otherPending.length - 5}…</li>}
              </ul>
            </>
          )}
          {it.openImpediments.length > 0 && (
            <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold text-amber-700">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Impedimento em análise: {it.openImpediments.join('; ')}
            </p>
          )}
          <p className="mt-3 border-b border-dashed border-slate-300 pb-3 text-xs text-slate-400">Decisão / encaminhamento:</p>
        </div>
      </div>
    </li>
  );
}

function Sub({ s }: { s: MeetingSubtask }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      <span className={clsx('mt-0.5 grid size-4 shrink-0 place-items-center rounded border', s.done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-400')}>
        {s.done && <Check className="size-3" strokeWidth={3} />}
      </span>
      <span className={clsx(s.done ? 'text-slate-400 line-through' : 'text-slate-800')}>
        {s.title}
        {s.description && <span className="block text-xs text-slate-500 no-underline">{s.description}</span>}
      </span>
    </li>
  );
}

// ───────────────────────────── Análise por prioridade ─────────────────────────────

function AnalysisTab({ onPickSector }: { onPickSector: (s: string) => void }) {
  const [status, setStatus] = useState<Status>('em_analise');
  const [priority, setPriority] = useState<Priority>('mais_alta');
  const { data, isFetching, error } = useQuery({ queryKey: ['analysis', status, priority], queryFn: () => api.analysis(status, priority), refetchOnMount: 'always' });

  return (
    <>
      <div className="mx-auto max-w-5xl px-6 pb-4 print:hidden">
        <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-500">Situação</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as Status)} className={clsx(inputCls, '!w-auto')}>
              {STATUSES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-500">Prioridade</span>
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className={clsx(inputCls, '!w-auto')}>
              {PRIORITIES.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {isFetching && <Spinner className="mb-2 size-5" />}
          <Button className="ml-auto" onClick={() => window.print()} disabled={!data}>
            <Printer className="size-4" /> Imprimir / salvar em PDF
          </Button>
        </div>
      </div>
      {error && <p className="mx-auto max-w-5xl px-6 text-sm text-red-600">{(error as Error).message}</p>}
      {data && <AnalysisDoc a={data} onPickSector={onPickSector} />}
    </>
  );
}

function AnalysisDoc({ a, onPickSector }: { a: Analysis; onPickSector: (s: string) => void }) {
  const p = priorityMeta(a.priority);
  return (
    <article className={ARTICLE}>
      <DocHeader
        title="Análise de ações"
        subtitle={
          <>
            Situação <strong>{STATUS_LABEL[a.status]}</strong> · Prioridade{' '}
            <strong style={{ color: p.color }}>{p.label}</strong>
          </>
        }
      />
      <section className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-6 print:grid-cols-6">
        <Kpi label="Ações" value={a.summary.actions} />
        <Kpi label="Reuniões pendentes" value={a.summary.pendingMeetings} tone="#0284c7" />
        <Kpi label="Prazo vencido" value={a.summary.overdue} tone={a.summary.overdue ? '#dc2626' : undefined} />
        <Kpi label="Sem responsável" value={a.summary.withoutResponsible} />
        <Kpi label="Sem subtarefas" value={a.summary.withoutSubtasks} />
        <Kpi label="Dependem de terceiros" value={a.summary.dependent} />
      </section>

      {a.sectors.length > 0 && (
        <section className="print-avoid-break mt-6 rounded-2xl bg-slate-50 p-4 print:bg-white print:ring-1 print:ring-slate-200">
          <h2 className="text-sm font-extrabold tracking-wide text-slate-500 uppercase">Setores para pautar reuniões</h2>
          <p className="text-xs text-slate-500 print:hidden">Clique em um setor para montar a pauta com todas as ações que o citam.</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {a.sectors.map((s) => (
              <li key={s.sector}>
                <button
                  type="button"
                  onClick={() => onPickSector(s.sector)}
                  className="rounded-xl bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200 transition hover:bg-sky-50 hover:ring-sky-300 print:pointer-events-none"
                >
                  <strong className="text-slate-800">{s.sector}</strong> <span className="text-slate-500">· {s.tasks} ação(ões)</span>
                  {s.pendingMeetings > 0 && <span className="text-sky-700"> · {s.pendingMeetings} reunião(ões)</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {a.items.length === 0 && <p className="mt-8 rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500">Nenhuma ação com essa combinação de situação e prioridade.</p>}

      <ol className="mt-6 space-y-4">
        {a.items.map((it) => {
          const t = it.task;
          const done = it.subtasks.filter((s) => s.done).length;
          const ordered = [...it.subtasks].sort((x, y) => Number(x.done) - Number(y.done));
          return (
            <li key={t.id} className="print-avoid-break rounded-2xl p-4 ring-1 ring-slate-200">
              <p className="font-bold text-slate-900">
                <Link to={`/tarefa/ITA-${t.code}`} className="mr-1.5 font-mono text-xs font-semibold text-slate-400 hover:text-sky-600 print:text-slate-500">
                  ITA-{t.code}
                </Link>
                {t.title}
              </p>
              <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
                {t.category && <span>{t.category}</span>}
                {t.responsibleName && <span>Resp.: {t.responsibleName}</span>}
                {t.dueDate && <span>Prazo: {formatDay(t.dueDate)}</span>}
                <span>
                  Subtarefas: {done}/{it.subtasks.length}
                </span>
              </p>
              {t.description && <p className="mt-2 text-sm text-slate-600">{t.description.length > 240 ? `${t.description.slice(0, 240)}…` : t.description}</p>}
              {it.alerts.length > 0 && (
                <ul className="mt-2 space-y-0.5">
                  {it.alerts.map((al, i) => (
                    <li key={i} className="flex items-start gap-1.5 text-xs font-semibold text-amber-700">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {al}
                    </li>
                  ))}
                </ul>
              )}
              {it.sectors.length > 0 && <p className="mt-2 text-xs text-slate-500">Setores citados: {it.sectors.join(', ')}</p>}
              {ordered.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {ordered.slice(0, 8).map((s) => (
                    <Sub key={s.id} s={s} />
                  ))}
                  {ordered.length > 8 && <li className="text-xs text-slate-400">e mais {ordered.length - 8} subtarefa(s)…</li>}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      <footer className="mt-8 border-t border-slate-200 pt-3 text-xs text-slate-400">
        Gerado em {formatDateTime(a.generatedAt)} por {a.generatedBy} · Campus Ita+
      </footer>
    </article>
  );
}
