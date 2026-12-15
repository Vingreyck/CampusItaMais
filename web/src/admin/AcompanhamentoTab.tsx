import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { toast } from 'sonner';
import { CalendarDays, Printer, Save } from 'lucide-react';
import { formatDateTime, formatDay } from '@shared/format';
import { api } from './api';
import { ARTICLE, DocHeader } from './docparts';
import type { FollowTopic, FollowupConfig } from './types';
import { Button, inputCls, Spinner } from './ui';

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Quem assina os documentos e o apoio administrativo (preenche uma vez; vale para pautas e relatórios). */
export function ConfigEditor() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['followup-config'], queryFn: api.followupConfig });
  const [c, setC] = useState<FollowupConfig | null>(null);
  useEffect(() => data && setC(data), [data]);
  const save = useMutation({
    mutationFn: (v: FollowupConfig) => api.saveFollowupConfig(v),
    onSuccess: () => {
      toast.success('Equipe salva');
      qc.invalidateQueries({ queryKey: ['followup'] });
      qc.invalidateQueries({ queryKey: ['monthly'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!c) return null;
  return (
    <details className="mt-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 print:hidden">
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">Equipe e apoio administrativo (aparece nos documentos)</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <label>
          <span className="mb-1 block text-xs font-semibold text-slate-500">Responsável (ex.: Nome (bolsista))</span>
          <input value={c.responsavel} onChange={(e) => setC({ ...c, responsavel: e.target.value })} className={inputCls} />
        </label>
        <label>
          <span className="mb-1 block text-xs font-semibold text-slate-500">Coordenação</span>
          <input value={c.coordenacao} onChange={(e) => setC({ ...c, coordenacao: e.target.value })} className={inputCls} />
        </label>
        <label className="md:col-span-2">
          <span className="mb-1 block text-xs font-semibold text-slate-500">Apoio administrativo (uma tarefa por linha)</span>
          <textarea rows={4} value={c.apoio.join('\n')} onChange={(e) => setC({ ...c, apoio: e.target.value.split('\n') })} className={inputCls} />
        </label>
      </div>
      <Button className="mt-3" size="sm" onClick={() => save.mutate(c)} disabled={save.isPending}>
        <Save className="size-3.5" /> Salvar
      </Button>
    </details>
  );
}

export function AcompanhamentoTab() {
  const [limit, setLimit] = useState(5);
  const [date, setDate] = useState('');
  const { data, isFetching, error } = useQuery({ queryKey: ['followup', limit], queryFn: () => api.followup(limit), refetchOnMount: 'always' });

  return (
    <>
      <div className="mx-auto max-w-5xl px-6 pb-4 print:hidden">
        <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <p className="basis-full text-sm text-slate-600">
            A pauta é montada sozinha com as ações mais urgentes (prioridade, prazo vencido, impedimentos, dependências), agrupadas pelos temas do Painel.
          </p>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-500">Ações por tema</span>
            <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className={clsx(inputCls, '!w-auto')}>
              {[3, 5, 8, 12].map((n) => (
                <option key={n} value={n}>
                  até {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-500">Data da reunião (opcional)</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={clsx(inputCls, 'w-44')} />
          </label>
          {isFetching && <Spinner className="mb-2 size-5" />}
          <Button className="ml-auto" onClick={() => window.print()} disabled={!data}>
            <Printer className="size-4" /> Imprimir / salvar em PDF
          </Button>
        </div>
        <ConfigEditor />
      </div>
      {error && <p className="mx-auto max-w-5xl px-6 text-sm text-red-600">{(error as Error).message}</p>}
      {data && (
        <article className={ARTICLE}>
          <DocHeader
            title="Pauta · Reunião de Acompanhamento do Plano de Gestão"
            subtitle={
              <span className="inline-flex items-center gap-1.5">
                Campus Professor Alberto Carvalho · UFS · <CalendarDays className="size-4" />
                {date ? <strong>{formatDay(date)}</strong> : <span>Data: ____ / ____ / ________</span>}
              </span>
            }
          />
          <p className="mt-4 text-sm text-slate-700">
            Situação do Painel CampusIta+ em {dmy(data.today)}: <strong>{data.counts.total} ações</strong>, sendo {data.counts.concluido} concluídas, {data.counts.em_andamento} em andamento,{' '}
            {data.counts.em_analise} em análise e {data.counts.a_fazer} a fazer.
          </p>

          <table className="mt-4 w-full border-collapse text-sm">
            <thead>
              <tr className="bg-slate-900 text-left text-white print:bg-slate-900">
                <th className="w-[20%] border border-slate-900 px-3 py-2">Tópico</th>
                <th className="w-[45%] border border-slate-900 px-3 py-2">O que tratar</th>
                <th className="border border-slate-900 px-3 py-2">Encaminhamento / anotações</th>
              </tr>
            </thead>
            <tbody>
              {data.topics.map((t) => (
                <TopicRow key={t.number} t={t} />
              ))}
            </tbody>
          </table>

          <section className="print-avoid-break mt-8">
            <h2 className="text-sm font-extrabold tracking-wide text-slate-500 uppercase">
              Apoio administrativo{data.config.responsavel ? ` · ${data.config.responsavel}` : ''}
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {data.config.apoio.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </section>
          <section className="print-avoid-break mt-8">
            <h2 className="text-sm font-extrabold tracking-wide text-slate-500 uppercase">Anotações gerais</h2>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-8 border-b border-slate-300" />
            ))}
          </section>
          <footer className="mt-8 border-t border-slate-200 pt-3 text-xs text-slate-400">
            Gerada automaticamente em {formatDateTime(data.generatedAt)} por {data.generatedBy} · Campus Ita+
          </footer>
        </article>
      )}
    </>
  );
}

function TopicRow({ t }: { t: FollowTopic }) {
  return (
    <tr className="print-avoid-break align-top">
      <td className="border border-slate-300 px-3 py-3">
        <p className="font-bold text-slate-900">
          {t.number}. {t.title}
        </p>
        <p className="mt-1 text-xs text-slate-500">{t.scope}</p>
      </td>
      <td className="border border-slate-300 px-3 py-3">
        <ul className="space-y-1.5">
          {t.lines.map((l, i) => (
            <li key={i} className="text-[13px] leading-snug text-slate-800">
              {l.code != null && (
                <Link to={`/tarefa/ITA-${l.code}`} className="mr-1 font-mono text-[11px] font-semibold text-slate-400 hover:text-sky-600 print:text-slate-500">
                  ITA-{l.code}
                </Link>
              )}
              <strong>{l.title}</strong>
              <span className="text-slate-600"> — {l.detail}</span>
            </li>
          ))}
          {t.more > 0 && <li className="text-xs text-slate-400">e mais {t.more} no Painel…</li>}
        </ul>
      </td>
      <td className="min-h-24 border border-slate-300 px-3 py-3" />
    </tr>
  );
}
