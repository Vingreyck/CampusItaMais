import type { ReactNode } from 'react';

export function DocHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-6 border-b-2 border-slate-900 pb-5">
      <div>
        <p className="text-xs font-bold tracking-[0.18em] text-slate-500 uppercase">Universidade Federal de Sergipe · Campus Prof. Alberto Carvalho</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
        {children}
      </div>
      <div className="text-right">
        <p className="text-lg font-extrabold text-slate-900">
          Campus Ita<span className="text-sky-500">+</span>
        </p>
        <p className="text-xs text-slate-500">Itabaiana/SE</p>
      </div>
    </header>
  );
}

export const ARTICLE =
  'mx-auto mb-10 max-w-5xl rounded-3xl bg-white p-10 shadow-sm ring-1 ring-slate-200 print:m-0 print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0';

export function Kpi({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="print-avoid-break rounded-2xl p-4 ring-1 ring-slate-200">
      <p className="text-3xl font-extrabold tracking-tight" style={{ color: tone ?? '#0f172a' }}>
        {value}
      </p>
      <p className="text-xs font-semibold text-slate-500">{label}</p>
    </div>
  );
}
