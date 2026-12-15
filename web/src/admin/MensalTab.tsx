import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Printer, RotateCcw, Save, Sparkles } from 'lucide-react';
import { formatDateTime, todayISO } from '@shared/format';
import { api } from './api';
import { ConfigEditor } from './AcompanhamentoTab';
import { ARTICLE, DocHeader } from './docparts';
import type { MeetingRow, Monthly, MonthTexts } from './types';
import { Button, inputCls, Spinner } from './ui';

const dm = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—');
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const paragraphs = (t: string) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

const FIELDS: { key: keyof MonthTexts; label: string; rows: number }[] = [
  { key: 'apresentacao', label: 'Apresentação', rows: 4 },
  { key: 'desenvolvimento', label: 'Desenvolvimento das atividades', rows: 9 },
  { key: 'consideracoes', label: 'Considerações finais', rows: 6 },
];

export function MensalTab() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const { data, isFetching, error } = useQuery({ queryKey: ['monthly', month], queryFn: () => api.monthly(month), refetchOnMount: 'always', enabled: /^\d{4}-\d{2}$/.test(month) });
  const [texts, setTexts] = useState<MonthTexts | null>(null);
  useEffect(() => data && setTexts(data.texts), [data]);

  const save = useMutation({
    mutationFn: (t: MonthTexts) => api.saveMonthTexts(month, t),
    onSuccess: () => {
      toast.success('Textos salvos');
      qc.invalidateQueries({ queryKey: ['monthly', month] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const draft = useMutation({
    mutationFn: () => api.draftMonth(month),
    onSuccess: (t) => {
      setTexts(t);
      toast.success('Texto redigido pela IA. Revise e clique em “Salvar textos”.');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <div className="mx-auto max-w-5xl px-6 pb-4 print:hidden">
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <p className="text-sm text-slate-600">O relatório já vem pronto com os números e o texto do mês. Só revise e imprima.</p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-500">Mês</span>
              <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls + ' w-44'} />
            </label>
            {isFetching && <Spinner className="mb-2 size-5" />}
            <Button className="ml-auto" onClick={() => window.print()} disabled={!data}>
              <Printer className="size-4" /> Imprimir / salvar em PDF
            </Button>
          </div>
        </div>

        {data && texts && (
          <div className="mt-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-extrabold text-slate-800">Textos do relatório {data.edited && <span className="ml-1 text-xs font-semibold text-sky-600">(editado)</span>}</h2>
              <div className="ml-auto flex flex-wrap gap-2">
                {data.ai && (
                  <Button size="sm" variant="secondary" onClick={() => draft.mutate()} disabled={draft.isPending}>
                    {draft.isPending ? <Spinner className="size-3.5" /> : <Sparkles className="size-3.5" />} Redigir com IA
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    save.mutate({ apresentacao: '', desenvolvimento: '', consideracoes: '' });
                  }}
                >
                  <RotateCcw className="size-3.5" /> Voltar ao texto automático
                </Button>
                <Button size="sm" onClick={() => save.mutate(texts)} disabled={save.isPending}>
                  <Save className="size-3.5" /> Salvar textos
                </Button>
              </div>
            </div>
            {FIELDS.map((f) => (
              <label key={f.key} className="mt-3 block">
                <span className="mb-1 block text-xs font-semibold text-slate-500">{f.label}</span>
                <textarea rows={f.rows} value={texts[f.key]} onChange={(e) => setTexts({ ...texts, [f.key]: e.target.value })} className={inputCls} />
              </label>
            ))}
          </div>
        )}
        <ConfigEditor />
      </div>
      {error && <p className="mx-auto max-w-5xl px-6 text-sm text-red-600">{(error as Error).message}</p>}
      {data && texts && <MonthlyDoc d={data} t={texts} />}
    </>
  );
}

function MonthlyDoc({ d, t }: { d: Monthly; t: MonthTexts }) {
  const c = d.counts;
  return (
    <>
      {/* Capa */}
      <article className={ARTICLE + ' flex min-h-[70vh] flex-col justify-between print:min-h-[250mm] print:break-after-page'}>
        <div className="text-center">
          <p className="text-sm font-bold tracking-[0.2em] text-slate-500 uppercase">Universidade Federal de Sergipe</p>
          <p className="mt-1 text-lg font-bold text-slate-700">Campus Professor Alberto Carvalho</p>
        </div>
        <div className="text-center">
          <h1 className="text-5xl font-extrabold tracking-tight text-slate-900">Relatório de Atividades</h1>
          <p className="mt-2 text-3xl font-bold text-sky-600">Plano de Gestão</p>
          <p className="mx-auto mt-6 max-w-xl text-slate-600">Acompanhamento e Monitoramento do Plano de Gestão do Campus Professor Alberto Carvalho 2024–2028</p>
        </div>
        <div className="space-y-4 text-center">
          {d.config.responsavel && (
            <div>
              <p className="text-xs font-bold tracking-[0.2em] text-slate-400 uppercase">Responsável</p>
              <p className="font-semibold text-slate-800">{d.config.responsavel}</p>
            </div>
          )}
          {d.config.coordenacao && (
            <div>
              <p className="text-xs font-bold tracking-[0.2em] text-slate-400 uppercase">Coordenação</p>
              <p className="font-semibold text-slate-800">{d.config.coordenacao}</p>
            </div>
          )}
          <p className="pt-4 text-slate-500">Itabaiana/SE · {d.monthLabel.charAt(0).toUpperCase() + d.monthLabel.slice(1)}</p>
        </div>
      </article>

      <article className={ARTICLE}>
        <DocHeader title="Relatório de Atividades · Plano de Gestão" subtitle={`Fontes: relatório do Painel CampusIta+, checklist do Plano de Gestão e cronograma de reuniões.`} />
        <Section title="Apresentação" text={t.apresentacao} />
        <Section title="Desenvolvimento das atividades" text={t.desenvolvimento} />

        <h2 className="mt-8 text-lg font-extrabold text-slate-900">Organização e acompanhamento por meio do Painel CampusIta+</h2>
        <p className="mt-2 text-sm text-slate-700">
          O Painel reúne hoje <strong>{c.total} projetos</strong>: {c.a_fazer} em “A fazer”, {c.em_andamento} em “Em andamento”, {c.em_analise} em “Em análise” e {c.concluido} concluídos. São{' '}
          {d.totals.activities} ações registradas em {d.monthLabel}. O quadro abaixo resume a situação das ações mês a mês.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          Etapas concluídas: {c.stepsDone} de {c.stepsTotal}. O total de etapas considera os projetos concluídos, em andamento e em análise; não inclui os projetos em “A fazer”.
        </p>
        <Table head={['Data', 'Total de ações', 'Concluídas', 'Em andamento', 'Em análise', 'A fazer']} rows={d.evolution.map((e) => [dmy(e.date), e.total, e.concluido, e.em_andamento, e.em_analise, e.a_fazer])} />

        <h2 className="mt-8 text-lg font-extrabold text-slate-900">Principais avanços e encaminhamentos</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {d.advances.completedTasks.map((x) => (
            <li key={x.code}>
              Projeto concluído: {x.title} ({dm(x.date)})
            </li>
          ))}
          {d.advances.meetingsDone.map((m, i) => (
            <li key={i}>
              Reunião concluída: {m.sector} ({dm(m.date)}) — {m.topics.join('; ')}
            </li>
          ))}
          {!d.advances.completedTasks.length && !d.advances.meetingsDone.length && <li>Nenhum projeto ou reunião concluído no mês.</li>}
        </ul>

        {d.meetingsMonth.length > 0 && (
          <>
            <p className="mt-6 text-sm font-semibold text-slate-700">Reuniões do mês e a situação de cada uma em {dmy(d.today)}:</p>
            <MeetingTable rows={d.meetingsMonth} />
          </>
        )}

        <Section title="Considerações finais" text={t.consideracoes} />
        {d.meetingsUpcoming.length > 0 && (
          <>
            <p className="mt-6 text-sm font-semibold text-slate-700">Próximas reuniões previstas:</p>
            <MeetingTable rows={d.meetingsUpcoming} />
          </>
        )}
        <footer className="mt-8 border-t border-slate-200 pt-3 text-xs text-slate-400">
          Gerado em {formatDateTime(d.generatedAt)} por {d.generatedBy} · Campus Ita+
        </footer>
      </article>
    </>
  );
}

function Section({ title, text }: { title: string; text: string }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>
      {paragraphs(text).map((p, i) => (
        <p key={i} className="mt-2 text-justify text-sm leading-relaxed text-slate-700">
          {p}
        </p>
      ))}
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="print-avoid-break mt-3 w-full border-collapse text-sm">
      <thead>
        <tr className="bg-slate-900 text-left text-white">
          {head.map((h) => (
            <th key={h} className="border border-slate-900 px-3 py-2">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="print-avoid-break align-top">
            {r.map((cell, j) => (
              <td key={j} className="border border-slate-300 px-3 py-2">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MeetingTable({ rows }: { rows: MeetingRow[] }) {
  return <Table head={['Data', 'Reunião', 'Pauta', 'Situação']} rows={rows.map((m) => [m.date ? dm(m.date) : 'Sem data', m.sector, m.topics.slice(0, 4).join('; '), m.status])} />;
}
