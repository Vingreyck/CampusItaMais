import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import clsx from "clsx";
import { toast } from "sonner";
import {
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Flame,
  Lock,
  Mic,
  MoreHorizontal,
  Plus,
  Printer,
  Sparkles,
  Square,
  Sunrise,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api } from "./api";
import { PriorityIcon, priorityMeta } from "./priority";
import type {
  AgendaMeeting,
  MeetingPauta,
  MeuDia,
  ParsedMeeting,
} from "./types";
import { Button, inputCls, Menu, Spinner } from "./ui";
import { useDictation } from "./useDictation";
import { RecordDialog } from "./RecordDialog";

// ───────────────────────────── utilidades ─────────────────────────────

const dateAt = (iso: string) => new Date(`${iso}T12:00:00`);
const longDate = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(dateAt(iso));
const shortDate = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  })
    .format(dateAt(iso))
    .replace(".", "");
const shiftDay = (iso: string, n: number) => {
  const d = dateAt(iso);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const greeting = (hm: string) => {
  const h = Number(hm.slice(0, 2));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
};
const firstName = (n: string) =>
  n
    .replace(/^(prof(\.|essor|essora)?|dr(\.|a\.?)?)\s+/i, "")
    .split(/[\s—-]+/)[0];
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
const fmtSecs = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// ───────────────────────────── página ─────────────────────────────

export function MeuDiaPage() {
  const [params, setParams] = useSearchParams();
  const dayParam = params.get("dia") ?? undefined;
  const { data, isLoading, error } = useQuery({
    queryKey: ["meu-dia", dayParam ?? "hoje"],
    queryFn: () => api.meuDia(dayParam),
    refetchInterval: 60_000,
  });
  const [registering, setRegistering] = useState<AgendaMeeting | null>(null);
  const [recordingFor, setRecordingFor] = useState<{
    meeting: AgendaMeeting | null;
    id?: string | null;
  } | null>(null);
  const openRecording = (m: AgendaMeeting | null) =>
    setRecordingFor({ meeting: m, id: m?.recording?.id ?? null });

  if (isLoading || !data) {
    return (
      <div className="grid h-full place-items-center">
        {error ? (
          <p className="text-sm text-red-600">{(error as Error).message}</p>
        ) : (
          <Spinner className="size-7" />
        )}
      </div>
    );
  }

  const isToday = data.day === data.today;
  const goTo = (iso: string) =>
    setParams(iso === data.today ? {} : { dia: iso });
  const active = data.meetings.filter((m) => m.status !== "cancelada");

  return (
    <div
      className="scroll-thin h-full overflow-y-auto"
      data-testid="meu-dia-scroll"
    >
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-6">
        <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-sky-600">
              <Sunrise className="size-4" />{" "}
              {isToday
                ? `${greeting(data.now)}, ${firstName(data.me.name)}`
                : "Planejamento"}
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-slate-900 first-letter:uppercase">
              {longDate(data.day)}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {summaryLine(data, active.length)}
            </p>
          </div>
          {isToday && (
            <button
              type="button"
              onClick={() => openRecording(null)}
              className="flex h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white shadow-sm shadow-rose-600/20 transition hover:bg-rose-500"
            >
              <span className="size-2.5 rounded-full bg-white" /> Gravar reunião
            </button>
          )}
          <div className="flex items-center gap-1 rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200">
            <button
              type="button"
              aria-label="Dia anterior"
              onClick={() => goTo(shiftDay(data.day, -1))}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => goTo(data.today)}
              className={clsx(
                "rounded-lg px-3 py-1 text-sm font-semibold",
                isToday
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100",
              )}
            >
              Hoje
            </button>
            <button
              type="button"
              aria-label="Próximo dia"
              onClick={() => goTo(shiftDay(data.day, 1))}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </header>

        <QuickAdd base={data.day} />

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <section aria-label="Agenda do dia">
              <SectionHead
                icon={<CalendarClock className="size-4" />}
                title={isToday ? "Agenda de hoje" : "Agenda do dia"}
                count={active.length}
              />
              {data.meetings.length === 0 ? (
                <Empty>
                  Nenhuma reunião {isToday ? "hoje" : "neste dia"}. Escreva ou
                  fale no campo acima, por exemplo <strong>“14h DIACI”</strong>.
                </Empty>
              ) : (
                <ol className="space-y-3">
                  {data.meetings.map((m) => (
                    <MeetingCard
                      key={m.id}
                      m={m}
                      now={
                        isToday
                          ? data.now
                          : data.day < data.today
                            ? "99:99"
                            : "00:00"
                      }
                      onRegister={() => setRegistering(m)}
                      onRecord={() =>
                        setRecordingFor({
                          meeting: m,
                          id: m.recording?.id ?? null,
                        })
                      }
                    />
                  ))}
                </ol>
              )}
            </section>

            {isToday && (
              <CloseDay
                data={data}
                onRegister={(m) =>
                  m.recording && m.recording.status !== "aplicado"
                    ? openRecording(m)
                    : setRegistering(m)
                }
              />
            )}
          </div>

          <div className="space-y-6">
            <Decisions data={data} />
            <Personal items={data.personal} />
            <Team data={data} />
          </div>
        </div>

        {recordingFor && (
          <RecordDialog
            meeting={recordingFor.meeting}
            recordingId={recordingFor.id}
            onClose={() => setRecordingFor(null)}
          />
        )}
        {registering && (
          <RegisterDialog
            meeting={registering}
            onClose={() => setRegistering(null)}
          />
        )}
      </div>
    </div>
  );
}

function summaryLine(d: MeuDia, meetings: number) {
  const parts = [plural(meetings, "reunião", "reuniões")];
  if (d.decisions.length)
    parts.push(
      plural(d.decisions.length, "decisão sugerida", "decisões sugeridas"),
    );
  const open = d.personal.filter((p) => !p.done).length;
  if (open) parts.push(plural(open, "lembrete pessoal", "lembretes pessoais"));
  if (d.day === d.today && d.unrecorded.length)
    parts.push(
      plural(
        d.unrecorded.length,
        "reunião sem registro",
        "reuniões sem registro",
      ),
    );
  return parts.join(" · ");
}

function SectionHead({
  icon,
  title,
  count,
  aside,
}: {
  icon: React.ReactNode;
  title: string;
  count?: number;
  aside?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <span className="text-slate-400">{icon}</span>
      <h2 className="text-sm font-extrabold tracking-wide text-slate-700 uppercase">
        {title}
      </h2>
      {count !== undefined && (
        <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-bold text-slate-600">
          {count}
        </span>
      )}
      <div className="ml-auto">{aside}</div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-4 py-6 text-center text-sm text-slate-500">
      {children}
    </p>
  );
}

// ───────────────────────────── cadastro rápido ─────────────────────────────

function QuickAdd({ base }: { base: string }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<ParsedMeeting[]>([]);
  const dictation = useDictation((t) =>
    setText((cur) => (cur.trim() ? `${cur.trim()}; ${t}` : t)),
  );

  useEffect(() => {
    if (text.trim().length < 2) {
      setPreview([]);
      return;
    }
    const id = window.setTimeout(() => {
      api
        .parseAgenda(text, base)
        .then((r) => setPreview(r.items))
        .catch(() => setPreview([]));
    }, 250);
    return () => window.clearTimeout(id);
  }, [text, base]);

  const add = useMutation({
    mutationFn: () => api.addAgenda(text, base),
    onSuccess: (rows) => {
      toast.success(
        rows.length === 1
          ? "Reunião adicionada"
          : `${rows.length} reuniões adicionadas`,
      );
      setText("");
      setPreview([]);
      qc.invalidateQueries({ queryKey: ["meu-dia"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <form
      className="mt-5 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200"
      onSubmit={(e) => {
        e.preventDefault();
        if (preview.length) add.mutate();
      }}
    >
      <div className="flex items-center gap-2">
        <Plus className="ml-1 size-4 shrink-0 text-slate-400" />
        <input
          aria-label="Nova reunião"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Nova reunião: “14h DIACI” · “amanhã 9h Prof. João sobre o refeitório”"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[15px] outline-none placeholder:text-slate-400"
        />
        <button
          type="button"
          onClick={dictation.toggle}
          disabled={dictation.transcribing}
          aria-label={
            dictation.recording ? "Parar gravação" : "Falar a reunião"
          }
          className={clsx(
            "flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition",
            dictation.recording
              ? "animate-pulse bg-rose-500 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200",
          )}
        >
          {dictation.transcribing ? (
            <Spinner className="size-4" />
          ) : dictation.recording ? (
            <Square className="size-3.5 fill-current" />
          ) : (
            <Mic className="size-4" />
          )}
          <span className="hidden sm:inline">
            {dictation.transcribing
              ? "Ouvindo…"
              : dictation.recording
                ? fmtSecs(dictation.seconds)
                : "Falar"}
          </span>
        </button>
        <Button
          type="submit"
          size="sm"
          disabled={!preview.length}
          loading={add.isPending}
        >
          Adicionar
        </Button>
      </div>
      {preview.length > 0 && (
        <ul
          className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2"
          aria-label="O que entendi"
        >
          {preview.map((p, i) => (
            <li
              key={i}
              className="flex items-center gap-1.5 rounded-lg bg-sky-50 px-2.5 py-1 text-xs text-sky-900 ring-1 ring-sky-100"
            >
              <span className="font-semibold capitalize">
                {p.date === base ? "neste dia" : shortDate(p.date)}
              </span>
              <span className="font-mono">{p.time || "sem hora"}</span>
              <span className="font-semibold">{p.withWhom}</span>
              {p.sector && (
                <span className="rounded bg-sky-600 px-1 text-[10px] font-bold text-white">
                  pauta {p.sector}
                </span>
              )}
              {p.notes && <span className="text-sky-700">· {p.notes}</span>}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

// ───────────────────────────── reunião ─────────────────────────────

function MeetingCard({
  m,
  now,
  onRegister,
  onRecord,
}: {
  m: MeuDia["meetings"][number];
  now: string;
  onRegister: () => void;
  onRecord: () => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["meu-dia"] });
  const update = useMutation({
    mutationFn: (status: AgendaMeeting["status"]) =>
      api.updateAgenda(m.id, { status }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteAgenda(m.id),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const past = m.status === "agendada" && !!m.time && m.time <= now;
  const recStatus = m.recording?.status;
  const recLabel: Record<string, string> = {
    gravando: "Gravação interrompida · retomar",
    processando: "Resumindo a gravação…",
    pronto: "Revisar resumo da IA",
    erro: "Resumo falhou · ver",
  };
  const items = m.pauta?.items ?? [];
  const shown = open ? items : items.slice(0, 3);

  return (
    <li
      className={clsx(
        "flex gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 transition",
        m.status === "realizada"
          ? "ring-emerald-200"
          : past
            ? "ring-amber-300"
            : "ring-slate-200",
        m.status === "cancelada" && "opacity-50",
      )}
    >
      <div className="w-14 shrink-0 text-center">
        <p
          className={clsx(
            "font-mono text-lg font-bold",
            m.status === "realizada" ? "text-emerald-600" : "text-slate-900",
          )}
        >
          {m.time || "—"}
        </p>
        {m.status === "realizada" && (
          <Check className="mx-auto mt-1 size-4 text-emerald-500" />
        )}
        {past && (
          <p className="mt-1 text-[10px] leading-tight font-bold text-amber-600 uppercase">
            sem registro
          </p>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p
              className={clsx(
                "font-bold text-slate-900",
                m.status === "cancelada" && "line-through",
              )}
            >
              Reunião com {m.withWhom}
              {m.sector && m.sector !== m.withWhom && (
                <span className="ml-1.5 rounded-md bg-slate-100 px-1.5 py-0.5 align-middle text-[10px] font-bold text-slate-600">
                  {m.sector}
                </span>
              )}
            </p>
            {m.notes && (
              <p className="text-sm text-slate-500">Sobre: {m.notes}</p>
            )}
          </div>
          <Menu
            label="Opções da reunião"
            trigger={<MoreHorizontal className="size-4" />}
            items={[
              {
                label: "Cancelar reunião",
                icon: <X className="size-4" />,
                onSelect: () => update.mutate("cancelada"),
                hidden: m.status !== "agendada",
              },
              {
                label: "Reabrir",
                icon: <CalendarClock className="size-4" />,
                onSelect: () => update.mutate("agendada"),
                hidden: m.status === "agendada",
              },
              {
                label: "Excluir",
                icon: <Trash2 className="size-4" />,
                danger: true,
                onSelect: () =>
                  confirm(`Excluir a reunião com ${m.withWhom}?`) &&
                  remove.mutate(),
              },
            ]}
          />
        </div>

        {m.status === "realizada" && m.result && (
          <p className="mt-2 line-clamp-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm whitespace-pre-line text-emerald-900">
            {m.result}
          </p>
        )}

        {m.status === "agendada" && m.pauta && (
          <PautaList
            items={shown}
            total={items.length}
            more={m.pauta.more}
            open={open}
            onToggle={() => setOpen(!open)}
            pauta={m.pauta}
            m={m}
          />
        )}

        {m.status === "agendada" && (
          <div className="mt-3 flex flex-wrap gap-2">
            {recStatus && recStatus !== "aplicado" ? (
              <Button
                size="sm"
                variant={recStatus === "pronto" ? "primary" : "secondary"}
                onClick={onRecord}
                className={clsx(
                  recStatus === "pronto" && "bg-violet-600 hover:bg-violet-500",
                )}
              >
                {recStatus === "processando" ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}{" "}
                {recLabel[recStatus]}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                onClick={onRecord}
                className="text-rose-700"
              >
                <span className="size-2 rounded-full bg-rose-600" /> Gravar
              </Button>
            )}
            <Button
              size="sm"
              variant={past && !recStatus ? "primary" : "secondary"}
              onClick={onRegister}
            >
              <ClipboardCheck className="size-3.5" /> Registrar resultado
            </Button>
            {m.sector && (
              <Link
                to={`/pautas?aba=setor&setor=${encodeURIComponent(m.sector)}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <Printer className="size-3.5" /> Pauta completa / PDF
              </Link>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function PautaList({
  items,
  total,
  more,
  open,
  onToggle,
  pauta,
  m,
}: {
  items: MeetingPauta["items"];
  total: number;
  more: number;
  open: boolean;
  onToggle: () => void;
  pauta: MeetingPauta;
  m: AgendaMeeting;
}) {
  if (!total) {
    return (
      <p className="mt-2 text-xs text-slate-400">
        {m.sector
          ? `Nenhuma ação com pendência com ${m.sector}.${pauta.suggested ? ` Há ${pauta.suggested} ação(ões) do assunto do setor na pauta completa.` : ""}`
          : `Nenhuma ação do Painel cita ${m.withWhom}.`}
      </p>
    );
  }
  return (
    <div className="mt-2">
      <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">
        Pauta · {plural(total + more, "ação", "ações")}
      </p>
      <ul className="mt-1 space-y-1">
        {items.map((i) => {
          const p = priorityMeta(i.task.priority);
          return (
            <li key={i.task.id} className="text-sm leading-snug">
              <Link to={`/tarefa/ITA-${i.task.code}`} className="group">
                <PriorityIcon
                  priority={i.task.priority}
                  className="mr-1 inline size-3.5 align-[-2px]"
                />
                <span className="mr-1 font-mono text-[11px] text-slate-400">
                  ITA-{i.task.code}
                </span>
                <span className="text-slate-800 group-hover:text-sky-700 group-hover:underline">
                  {i.task.title}
                </span>
              </Link>
              {i.impediments > 0 && (
                <span className="ml-1 text-[11px] font-semibold text-rose-600">
                  · {plural(i.impediments, "impedimento", "impedimentos")}
                </span>
              )}
              <span className="sr-only">prioridade {p.label}</span>
            </li>
          );
        })}
      </ul>
      {total > 3 && (
        <button
          type="button"
          onClick={onToggle}
          className="mt-1 text-xs font-semibold text-sky-600 hover:underline"
        >
          {open ? "Mostrar menos" : `Ver todas (${total})`}
        </button>
      )}
    </div>
  );
}

// ───────────────────────────── registrar resultado ─────────────────────────────

function RegisterDialog({
  meeting,
  onClose,
}: {
  meeting: AgendaMeeting;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["meeting-pauta", meeting.id],
    queryFn: () => api.meetingPauta(meeting.id),
  });
  const [result, setResult] = useState("");
  const [checked, setChecked] = useState<Set<string> | null>(null);
  const [comment, setComment] = useState(true);
  const dictation = useDictation((t) =>
    setResult((cur) => (cur.trim() ? `${cur.trim()}\n${t}` : t)),
  );

  const items = useMemo(() => data?.pauta.items ?? [], [data]);
  // Pré-marca as ações que têm subtarefa pendente com o setor/pessoa (o caso comum: “a reunião tratou da pauta”)
  const selected =
    checked ??
    new Set(items.filter((i) => i.pending.length).map((i) => i.task.id));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && !dictation.recording && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, dictation.recording]);

  const save = useMutation({
    mutationFn: () => {
      const chosen = items.filter((i) => selected.has(i.task.id));
      return api.registerMeeting(meeting.id, {
        result: result.trim(),
        subtaskIds: chosen.flatMap((i) => i.pending.map((s) => s.id)),
        taskIds: chosen.map((i) => i.task.id),
        comment,
      });
    },
    onSuccess: (r) => {
      const parts = ["Reunião registrada"];
      if (r.completed)
        parts.push(plural(r.completed, "etapa concluída", "etapas concluídas"));
      if (r.commented)
        parts.push(`ata em ${plural(r.commented, "ação", "ações")}`);
      toast.success(parts.join(" · "));
      qc.invalidateQueries({ queryKey: ["meu-dia"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["agenda"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-950/45 p-4 backdrop-blur-sm md:pt-[6vh]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`Registrar reunião com ${meeting.withWhom}`}
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
          <ClipboardCheck className="mt-0.5 size-5 text-sky-600" />
          <div className="min-w-0 flex-1">
            <h2 className="font-extrabold text-slate-900">
              Registrar reunião com {meeting.withWhom}
            </h2>
            <p className="text-xs text-slate-500">
              {shortDate(meeting.date)} {meeting.time && `às ${meeting.time}`} ·
              Fale ou escreva o que foi decidido. O Painel se atualiza sozinho.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="ata"
                className="text-xs font-semibold text-slate-500"
              >
                O que foi decidido (ata)
              </label>
              <button
                type="button"
                onClick={dictation.toggle}
                disabled={dictation.transcribing}
                className={clsx(
                  "flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition",
                  dictation.recording
                    ? "animate-pulse bg-rose-500 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200",
                )}
              >
                {dictation.transcribing ? (
                  <Spinner className="size-3.5" />
                ) : dictation.recording ? (
                  <Square className="size-3 fill-current" />
                ) : (
                  <Mic className="size-3.5" />
                )}
                {dictation.transcribing
                  ? "Transcrevendo…"
                  : dictation.recording
                    ? `Parar (${fmtSecs(dictation.seconds)})`
                    : "Ditar"}
              </button>
            </div>
            <textarea
              id="ata"
              rows={5}
              value={result}
              onChange={(e) => setResult(e.target.value)}
              placeholder="Ex.: A DIACI vai levantar o orçamento do refeitório até dia 10. Fulano fica responsável pela licitação."
              className={inputCls}
            />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-500">
              Ações tratadas nesta reunião
            </p>
            {!data ? (
              <Spinner className="size-5" />
            ) : items.length === 0 ? (
              <p className="text-sm text-slate-400">
                Nenhuma ação do Painel ligada a esta reunião. A ata fica
                registrada na agenda.
              </p>
            ) : (
              <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {items.map((i) => (
                  <li key={i.task.id}>
                    <label className="flex cursor-pointer gap-2.5 rounded-xl p-2 ring-1 ring-slate-200 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={selected.has(i.task.id)}
                        onChange={() => toggle(i.task.id)}
                        className="mt-0.5 size-4 accent-slate-900"
                      />
                      <span className="min-w-0 text-sm">
                        <span className="mr-1 font-mono text-[11px] text-slate-400">
                          ITA-{i.task.code}
                        </span>
                        <span className="font-semibold text-slate-800">
                          {i.task.title}
                        </span>
                        {i.pending.map((s) => (
                          <span
                            key={s.id}
                            className="mt-0.5 block text-xs text-emerald-700"
                          >
                            ✓ conclui “{s.title}”
                          </span>
                        ))}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={comment}
              onChange={(e) => setComment(e.target.checked)}
              className="size-4 accent-slate-900"
            />
            Guardar a ata como comentário nas ações marcadas
          </label>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={() => save.mutate()}
            loading={save.isPending}
            disabled={dictation.recording || dictation.transcribing}
          >
            <Check className="size-4" /> Registrar
          </Button>
        </div>
      </motion.div>
    </div>
  );
}

// ───────────────────────────── fechar o dia ─────────────────────────────

function CloseDay({
  data,
  onRegister,
}: {
  data: MeuDia;
  onRegister: (m: AgendaMeeting) => void;
}) {
  return (
    <section
      aria-label="Fechar o dia"
      className="rounded-2xl bg-slate-900 p-5 text-slate-200"
    >
      <h2 className="flex items-center gap-2 text-sm font-extrabold tracking-wide text-white uppercase">
        <ClipboardCheck className="size-4 text-sky-400" /> Fechar o dia
      </h2>
      {data.unrecorded.length ? (
        <>
          <p className="mt-1 text-sm text-slate-400">
            Reuniões que já passaram e ainda não foram registradas:
          </p>
          <ul className="mt-2 space-y-1.5">
            {data.unrecorded.map((m) => (
              <li
                key={m.id}
                className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm"
              >
                <span className="font-mono text-xs text-slate-400">
                  {m.date === data.today ? "" : `${shortDate(m.date)} `}
                  {m.time}
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold text-white">
                  {m.withWhom}
                </span>
                <button
                  type="button"
                  onClick={() => onRegister(m)}
                  className={clsx(
                    "rounded-lg px-2.5 py-1 text-xs font-bold text-white",
                    m.recording?.status === "pronto"
                      ? "bg-violet-500 hover:bg-violet-400"
                      : "bg-sky-500 hover:bg-sky-400",
                  )}
                >
                  {m.recording?.status === "pronto"
                    ? "Revisar resumo"
                    : "Registrar"}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-emerald-300">
          <Check className="size-4" /> Todas as reuniões até agora estão
          registradas.
        </p>
      )}
      <div className="mt-4 border-t border-white/10 pt-3">
        <p className="text-xs font-bold tracking-wide text-slate-400 uppercase">
          Amanhã
        </p>
        {data.tomorrow.length ? (
          <ul className="mt-1 space-y-0.5 text-sm">
            {data.tomorrow.map((m) => (
              <li key={m.id}>
                <span className="mr-2 font-mono text-slate-400">
                  {m.time || "—"}
                </span>
                {m.withWhom}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-slate-400">
            Nada marcado. Use o campo lá em cima: “amanhã 9h …”.
          </p>
        )}
      </div>
    </section>
  );
}

// ───────────────────────────── decisões do dia ─────────────────────────────

function Decisions({ data }: { data: MeuDia }) {
  if (!data.decisions.length) {
    return (
      <section aria-label="Para decidir hoje">
        <SectionHead
          icon={<Sparkles className="size-4" />}
          title="Para decidir hoje"
        />
        <Empty>Nada urgente fora das reuniões. 🎉</Empty>
      </section>
    );
  }
  const [first, ...rest] = data.decisions;
  return (
    <section aria-label="Para decidir hoje">
      <SectionHead
        icon={<Sparkles className="size-4" />}
        title="Para decidir hoje"
        count={data.decisions.length}
      />
      <Link
        to={`/tarefa/ITA-${first.task.code}`}
        className="block rounded-2xl bg-gradient-to-br from-rose-500 to-orange-500 p-4 text-white shadow-sm transition hover:brightness-105"
      >
        <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-white/80 uppercase">
          <Flame className="size-3.5" /> Prioridade do dia
        </p>
        <p className="mt-1 font-bold leading-snug">
          <span className="mr-1 font-mono text-xs text-white/70">
            ITA-{first.task.code}
          </span>
          {first.task.title}
        </p>
        <p className="mt-1 text-xs text-white/85">
          {first.reasons.join(" · ")}
        </p>
        <p className="mt-2 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs">
          <strong>Próximo passo:</strong> {first.nextStep}
        </p>
      </Link>
      {rest.length > 0 && (
        <ul className="mt-2 space-y-2">
          {rest.map((d) => (
            <li key={d.task.id}>
              <Link
                to={`/tarefa/ITA-${d.task.code}`}
                className="block rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200 transition hover:ring-slate-300"
              >
                <p className="text-sm font-semibold leading-snug text-slate-900">
                  <PriorityIcon
                    priority={d.task.priority}
                    className="mr-1 inline size-3.5 align-[-2px]"
                  />
                  <span className="mr-1 font-mono text-[11px] text-slate-400">
                    ITA-{d.task.code}
                  </span>
                  {d.task.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {d.reasons.join(" · ")}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  <strong>Próximo passo:</strong> {d.nextStep}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ───────────────────────────── pessoal ─────────────────────────────

function Personal({ items }: { items: MeuDia["personal"] }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["meu-dia"] });
  const add = useMutation({
    mutationFn: (t: string) => api.addPersonal(t),
    onSuccess: () => {
      setText("");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggle = useMutation({
    mutationFn: (p: { id: string; done: boolean }) =>
      api.updatePersonal(p.id, { done: p.done }),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deletePersonal(id),
    onSuccess: refresh,
  });
  const dictation = useDictation((t) => add.mutate(t));

  return (
    <section aria-label="Pessoal">
      <SectionHead
        icon={<Lock className="size-4" />}
        title="Pessoal"
        count={items.filter((p) => !p.done).length}
        aside={<span className="text-[11px] text-slate-400">só você vê</span>}
      />
      <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) add.mutate(text);
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Lembrete pessoal… (Enter)"
            aria-label="Novo lembrete pessoal"
            className={clsx(inputCls, "!py-1.5")}
          />
          <button
            type="button"
            onClick={dictation.toggle}
            disabled={dictation.transcribing}
            aria-label="Ditar lembrete"
            className={clsx(
              "grid size-9 shrink-0 place-items-center rounded-xl",
              dictation.recording
                ? "animate-pulse bg-rose-500 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200",
            )}
          >
            {dictation.transcribing ? (
              <Spinner className="size-4" />
            ) : dictation.recording ? (
              <Square className="size-3.5 fill-current" />
            ) : (
              <Mic className="size-4" />
            )}
          </button>
        </form>
        {items.length > 0 && (
          <ul className="mt-2 divide-y divide-slate-100">
            {items.map((p) => (
              <PersonalRow
                key={p.id}
                item={p}
                onToggle={(done) => toggle.mutate({ id: p.id, done })}
                onDelete={() => remove.mutate(p.id)}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function PersonalRow({
  item,
  onToggle,
  onDelete,
}: {
  item: MeuDia["personal"][number];
  onToggle: (done: boolean) => void;
  onDelete: () => void;
}) {
  // Estado local: a caixinha responde no clique, sem esperar o servidor.
  const [done, setDone] = useState(item.done);
  useEffect(() => setDone(item.done), [item.done]);
  return (
    <li className="group flex items-center gap-2 py-1.5">
      <input
        type="checkbox"
        checked={done}
        onChange={() => {
          setDone(!done);
          onToggle(!done);
        }}
        aria-label={`Concluir: ${item.text}`}
        className="size-4 accent-emerald-600"
      />
      <span
        className={clsx(
          "min-w-0 flex-1 text-sm",
          done ? "text-slate-400 line-through" : "text-slate-800",
        )}
      >
        {item.text}
      </span>
      <button
        type="button"
        aria-label={`Apagar: ${item.text}`}
        onClick={onDelete}
        className="rounded p-1 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-rose-600 focus:opacity-100"
      >
        <Trash2 className="size-3.5" />
      </button>
    </li>
  );
}

// ───────────────────────────── equipe ─────────────────────────────

function Team({ data }: { data: MeuDia }) {
  return (
    <section aria-label="O que a equipe mexeu">
      <SectionHead
        icon={<Users className="size-4" />}
        title="A equipe mexeu"
        count={data.teamTotal}
        aside={<span className="text-[11px] text-slate-400">últimas 24 h</span>}
      />
      {data.team.length === 0 ? (
        <Empty>Nenhuma alteração da equipe nas últimas 24 horas.</Empty>
      ) : (
        <ul className="space-y-1.5">
          {data.team.map((t) => (
            <li key={t.taskId}>
              <Link
                to={`/tarefa/ITA-${t.code}`}
                className="block rounded-xl bg-white px-3 py-2 shadow-sm ring-1 ring-slate-200 hover:ring-slate-300"
              >
                <p className="truncate text-sm font-semibold text-slate-800">
                  <span className="mr-1 font-mono text-[11px] text-slate-400">
                    ITA-{t.code}
                  </span>
                  {t.title}
                </p>
                <p className="truncate text-xs text-slate-500">
                  <strong className="font-semibold text-slate-600">
                    {t.people.join(", ")}
                  </strong>{" "}
                  {t.messages[0]}
                  {t.messages.length > 1 && ` (+${t.messages.length - 1})`}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data.teamTotal > data.team.length && (
        <p className="mt-1 text-xs text-slate-400">
          e mais {data.teamTotal - data.team.length} no quadro.
        </p>
      )}
    </section>
  );
}
