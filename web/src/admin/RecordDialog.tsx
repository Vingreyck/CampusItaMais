import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import clsx from "clsx";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  CheckCircle2,
  Download,
  FileAudio,
  ListPlus,
  Lock,
  Mic,
  Pause,
  Play,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { api } from "./api";
import type { AgendaMeeting, Recording, RecordingProposal } from "./types";
import { Button, inputCls, Spinner } from "./ui";
import { useMeetingRecorder } from "./useMeetingRecorder";

const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * Gravar a reunião inteira → a IA separa o que importa → o diretor revisa e confirma com um toque.
 * `meeting` null = reunião que não estava na agenda (“gravar agora”).
 */
export function RecordDialog({
  meeting,
  recordingId,
  onClose,
}: {
  meeting: AgendaMeeting | null;
  recordingId?: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const recorder = useMeetingRecorder();
  const [recId, setRecId] = useState<string | null>(recordingId ?? null);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{
    name: string;
    pct: number;
    i: number;
    n: number;
  } | null>(null);
  // Com o conversor do servidor cabem arquivos de horas (300 MB); sem ele, 24 MB
  const { data: limits } = useQuery({
    queryKey: ["gravacao-limites"],
    queryFn: api.recordingLimits,
    staleTime: 5 * 60_000,
  });
  const maxMb = limits?.maxFileMb ?? 24;
  const live =
    recorder.state === "recording" ||
    recorder.state === "paused" ||
    recorder.state === "stopping";
  const refresh = () => qc.invalidateQueries({ queryKey: ["meu-dia"] });

  const { data: rec } = useQuery({
    queryKey: ["gravacao", recId],
    queryFn: () => api.recording(recId!),
    enabled: !!recId && !live,
    refetchInterval: (q) =>
      q.state.data?.status === "processando" ? 2000 : false,
  });
  const prevStatus = useRef(rec?.status);
  useEffect(() => {
    if (rec && prevStatus.current && prevStatus.current !== rec.status)
      void refresh();
    prevStatus.current = rec?.status;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && !live && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const title =
    meeting && meeting.withWhom !== "Reunião gravada"
      ? `Reunião com ${meeting.withWhom}`
      : "Reunião gravada";

  async function begin(firstSeq = 0, existing?: string) {
    setBusy(true);
    let id = existing;
    try {
      if (!id) id = (await api.startRecording(meeting?.id)).id;
      setRecId(id);
      await recorder.start(id, firstSeq);
      void refresh();
    } catch (e) {
      if (id && !existing) await api.deleteRecording(id).catch(() => {});
      if (!existing) setRecId(null);
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function finish(durationS?: number) {
    if (!recId) return;
    setBusy(true);
    try {
      const r = await api.finishRecording(recId, durationS);
      qc.setQueryData(["gravacao", recId], r);
      void refresh();
    } catch (e) {
      toast.error((e as Error).message);
      void qc.invalidateQueries({ queryKey: ["gravacao", recId] });
    } finally {
      setBusy(false);
    }
  }

  async function stopAndFinish() {
    const d = await recorder.stop();
    await finish(d);
  }

  async function discard() {
    if (
      !confirm(
        "Descartar esta gravação? O áudio e o texto já enviados serão apagados.",
      )
    )
      return;
    recorder.discard();
    if (recId) await api.deleteRecording(recId).catch(() => {});
    void refresh();
    onClose();
  }

  async function sendFiles(files: FileList | null) {
    if (!files?.length) return;
    const list = [...files].sort((a, b) =>
      a.name.localeCompare(b.name, "pt-BR", { numeric: true }),
    );
    const big = list.find((f) => f.size > maxMb * 1024 * 1024);
    if (big) {
      toast.error(
        `“${big.name}” tem ${Math.round(big.size / 1024 / 1024)} MB; o limite é ${maxMb} MB por arquivo.${maxMb < 100 ? " Grave pelo app (ele divide sozinho) ou envie em partes." : ""}`,
      );
      return;
    }
    setBusy(true);
    let id: string | null = null;
    try {
      id = (await api.startRecording(meeting?.id)).id;
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        setUpload({ name: f.name, pct: 0, i, n: list.length });
        await api.uploadPart(id, i, f, 0, (fr) =>
          setUpload({
            name: f.name,
            pct: Math.round(fr * 100),
            i,
            n: list.length,
          }),
        );
      }
      const r = await api.finishRecording(id);
      setRecId(id);
      qc.setQueryData(["gravacao", id], r);
      void refresh();
    } catch (e) {
      if (id) await api.deleteRecording(id).catch(() => {});
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setUpload(null);
    }
  }

  let body: React.ReactNode;
  if (live)
    body = (
      <Live recorder={recorder} onStop={stopAndFinish} onDiscard={discard} />
    );
  else if (upload) body = <Uploading {...upload} />;
  else if (!recId)
    body = (
      <Intro
        busy={busy}
        maxMb={maxMb}
        onStart={() => begin()}
        onFiles={sendFiles}
      />
    );
  else if (!rec)
    body = (
      <Center>
        <Spinner className="size-7" />
      </Center>
    );
  else if (rec.status === "gravando")
    body = (
      <Interrupted
        rec={rec}
        busy={busy}
        onFinish={() => finish()}
        onContinue={() => begin(Math.max(-1, ...rec.parts.seqs) + 1, rec.id)}
        onDiscard={discard}
      />
    );
  else if (rec.status === "processando")
    body = <Processing rec={rec} onClose={onClose} />;
  else if (rec.status === "erro")
    body = (
      <Failed
        rec={rec}
        busy={busy}
        onRetry={() => finish()}
        onDiscard={discard}
      />
    );
  else if (rec.status === "pronto" && rec.proposal)
    body = (
      <Review
        rec={rec}
        proposal={rec.proposal}
        adhoc={rec.adhoc}
        onDone={onClose}
        onDiscard={discard}
      />
    );
  else
    body = (
      <div className="space-y-3 px-6 py-5">
        <p className="flex items-center gap-2 font-semibold text-emerald-700">
          <CheckCircle2 className="size-5" /> Esta reunião já foi registrada.
        </p>
        {rec.proposal && (
          <p className="rounded-xl bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-700">
            {rec.proposal.ata}
          </p>
        )}
        <div className="flex justify-end">
          <Button onClick={onClose}>Fechar</Button>
        </div>
      </div>
    );

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm md:pt-[5vh]"
      onMouseDown={(e) =>
        e.target === e.currentTarget && !live && !busy && onClose()
      }
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`Gravar ${title}`}
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
          <Sparkles className="mt-0.5 size-5 text-violet-600" />
          <div className="min-w-0 flex-1">
            <h2 className="font-extrabold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">
              Grave a reunião inteira. A IA joga fora a conversa e guarda só as
              decisões e os próximos passos.
            </p>
          </div>
          {!live && (
            <button
              type="button"
              aria-label="Fechar"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="size-5" />
            </button>
          )}
        </div>
        {body}
      </motion.div>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-40 place-items-center p-6">{children}</div>;
}

function Uploading({
  name,
  pct,
  i,
  n,
}: {
  name: string;
  pct: number;
  i: number;
  n: number;
}) {
  return (
    <div className="space-y-4 px-6 py-8 text-center" aria-live="polite">
      <p className="font-semibold text-slate-800">
        {pct < 100
          ? `Enviando “${name}”${n > 1 ? ` (${i + 1} de ${n})` : ""}… ${pct}%`
          : "Preparando o áudio (tirando silêncios e igualando o volume)…"}
      </p>
      <div className="mx-auto h-2 max-w-sm overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-violet-500 transition-[width]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="text-xs text-slate-500">
        Arquivos longos levam alguns minutos. Deixe esta tela aberta até
        terminar o envio.
      </p>
    </div>
  );
}

function Intro({
  busy,
  maxMb,
  onStart,
  onFiles,
}: {
  busy: boolean;
  maxMb: number;
  onStart: () => void;
  onFiles: (f: FileList | null) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-5 px-6 py-6">
      <ul className="space-y-2 text-sm text-slate-600">
        <li className="flex gap-2">
          <span className="font-bold text-violet-600">1.</span> Avise os
          participantes que a reunião está sendo gravada.
        </li>
        <li className="flex gap-2">
          <span className="font-bold text-violet-600">2.</span> Deixe o celular
          no meio da mesa, com o app aberto (a tela fica acesa sozinha).
        </li>
        <li className="flex gap-2">
          <span className="font-bold text-violet-600">3.</span> No fim, toque em
          “Encerrar e resumir”. Você revisa antes de qualquer mudança no Painel.
        </li>
      </ul>
      <button
        type="button"
        onClick={onStart}
        disabled={busy}
        className="flex w-full items-center justify-center gap-3 rounded-2xl bg-rose-600 px-6 py-5 text-lg font-extrabold text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-500 disabled:opacity-60"
      >
        {busy ? (
          <Spinner className="size-6 text-white" />
        ) : (
          <span className="size-4 rounded-full bg-white" />
        )}
        Começar a gravar
      </button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <Lock className="size-3.5" /> O áudio é apagado assim que vira texto.
        </span>
        <button
          type="button"
          onClick={() => file.current?.click()}
          disabled={busy}
          className="flex items-center gap-1.5 font-semibold text-slate-700 hover:underline"
        >
          <FileAudio className="size-3.5" /> Já gravou em outro app? Enviar
          arquivo (até {maxMb} MB)
        </button>
        <input
          ref={file}
          type="file"
          multiple
          accept="audio/*,video/*,.m4a,.mp3,.ogg,.opus,.wav,.webm,.aac,.mp4,.mov"
          aria-label="Arquivo de áudio da reunião"
          className="hidden"
          onChange={(e) => {
            onFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}

function Live({
  recorder,
  onStop,
  onDiscard,
}: {
  recorder: ReturnType<typeof useMeetingRecorder>;
  onStop: () => void;
  onDiscard: () => void;
}) {
  const paused = recorder.state === "paused";
  const stopping = recorder.state === "stopping";
  return (
    <div className="space-y-5 px-6 py-6 text-center">
      <p
        className={clsx(
          "flex items-center justify-center gap-2 text-sm font-bold tracking-wide uppercase",
          paused ? "text-amber-600" : "text-rose-600",
        )}
      >
        <span
          className={clsx(
            "size-2.5 rounded-full",
            paused ? "bg-amber-500" : "animate-pulse bg-rose-600",
          )}
        />
        {stopping ? "Enviando o final…" : paused ? "Pausado" : "Gravando"}
      </p>
      <p
        className="font-mono text-6xl font-bold tracking-tight text-slate-900 tabular-nums"
        aria-label="Tempo de gravação"
      >
        {clock(recorder.elapsed)}
      </p>
      <div
        className="mx-auto h-2 max-w-xs overflow-hidden rounded-full bg-slate-100"
        aria-hidden
      >
        <div
          className="h-full rounded-full bg-rose-500 transition-[width] duration-100"
          style={{ width: `${paused ? 0 : Math.round(recorder.level * 100)}%` }}
        />
      </div>
      {recorder.silent && !paused && (
        <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-amber-700">
          <AlertTriangle className="size-4" /> Não estou ouvindo nada. O
          microfone está liberado e perto de quem fala?
        </p>
      )}
      <p className="text-xs text-slate-500" aria-live="polite">
        {recorder.sent === 0
          ? "A cada poucos minutos um trecho é enviado e já transcrito"
          : `${plural(recorder.sent, "trecho enviado", "trechos enviados")}${recorder.queued > 0 ? ` · ${recorder.queued} na fila` : ""} · a transcrição já vai sendo feita`}
      </p>
      {recorder.retrying && (
        <p className="text-xs font-semibold text-amber-700">
          {recorder.retrying}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="secondary"
          onClick={paused ? recorder.resume : recorder.pause}
          disabled={stopping}
        >
          {paused ? <Play className="size-4" /> : <Pause className="size-4" />}{" "}
          {paused ? "Continuar" : "Pausar"}
        </Button>
        <Button onClick={onStop} loading={stopping}>
          <Square className="size-3.5 fill-current" /> Encerrar e resumir
        </Button>
      </div>
      <button
        type="button"
        onClick={onDiscard}
        className="text-xs text-slate-400 hover:text-rose-600 hover:underline"
      >
        Descartar gravação
      </button>
    </div>
  );
}

function Interrupted({
  rec,
  busy,
  onFinish,
  onContinue,
  onDiscard,
}: {
  rec: Recording;
  busy: boolean;
  onFinish: () => void;
  onContinue: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="space-y-4 px-6 py-6">
      <p className="text-sm text-slate-700">
        {rec.parts.total ? (
          <>
            A gravação foi interrompida (o app fechou ou a tela apagou).{" "}
            <strong>{plural(rec.parts.total, "trecho", "trechos")}</strong>
            {rec.durationS ? ` (${clock(rec.durationS)})` : ""} chegaram e estão
            guardados.
          </>
        ) : (
          "A gravação começou, mas nenhum trecho chegou ainda."
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {rec.parts.total > 0 && (
          <Button onClick={onFinish} loading={busy}>
            <Sparkles className="size-4" /> Resumir o que foi gravado
          </Button>
        )}
        <Button variant="secondary" onClick={onContinue} disabled={busy}>
          <Mic className="size-4" /> Continuar gravando
        </Button>
        <Button variant="danger" onClick={onDiscard}>
          Descartar
        </Button>
      </div>
    </div>
  );
}

function Processing({ rec, onClose }: { rec: Recording; onClose: () => void }) {
  return (
    <div className="space-y-4 px-6 py-8 text-center">
      <Spinner className="mx-auto size-8 text-violet-600" />
      <p className="font-semibold text-slate-800" aria-live="polite">
        {rec.step || "Processando"}…
      </p>
      <p className="text-sm text-slate-500">
        {rec.durationS > 0 && `${clock(rec.durationS)} de reunião. `}Reuniões
        longas levam alguns minutos (a IA gratuita tem limite por minuto).
        <br />
        Pode fechar: o resumo aparece no cartão da reunião quando ficar pronto.
      </p>
      <Button variant="secondary" onClick={onClose}>
        Fechar e avisar depois
      </Button>
    </div>
  );
}

function Failed({
  rec,
  busy,
  onRetry,
  onDiscard,
}: {
  rec: Recording;
  busy: boolean;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="space-y-4 px-6 py-6">
      <p className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />{" "}
        {rec.error || "Não foi possível resumir a gravação."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onRetry} loading={busy}>
          Tentar de novo
        </Button>
        {rec.hasTranscript && (
          <a
            href={api.transcriptUrl(rec.id)}
            download
            className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100"
          >
            <Download className="size-4" /> Baixar transcrição
          </a>
        )}
        <Button variant="danger" onClick={onDiscard}>
          Descartar
        </Button>
      </div>
    </div>
  );
}

// ───────────────────────────── revisão ─────────────────────────────

function Review({
  rec,
  proposal: p,
  adhoc,
  onDone,
  onDiscard,
}: {
  rec: Recording;
  proposal: RecordingProposal;
  adhoc: boolean;
  onDone: () => void;
  onDiscard: () => void;
}) {
  const qc = useQueryClient();
  const [ata, setAta] = useState(p.ata);
  const [withWhom, setWithWhom] = useState(p.withWhom ?? "");
  const [complete, setComplete] = useState(
    () => new Set(p.complete.map((c) => c.subtaskId)),
  );
  const [steps, setSteps] = useState(
    () => new Set(p.newSteps.map((_, i) => i)),
  );
  const [meetings, setMeetings] = useState(
    () => new Set(p.meetings.map((_, i) => i)),
  );
  const [personal, setPersonal] = useState(
    () => new Set(p.personal.map((_, i) => i)),
  );
  const [tasks, setTasks] = useState(() => new Set(p.tasks.map((t) => t.id)));

  const flip = <T,>(set: Set<T>, setter: (s: Set<T>) => void, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    setter(n);
  };

  const apply = useMutation({
    mutationFn: () =>
      api.applyRecording(rec.id, {
        ata: ata.trim(),
        ...(adhoc && withWhom.trim() ? { withWhom: withWhom.trim() } : {}),
        complete: [...complete],
        newSteps: p.newSteps.filter((_, i) => steps.has(i)),
        meetings: p.meetings.filter((_, i) => meetings.has(i)),
        personal: p.personal.filter((_, i) => personal.has(i)),
        taskIds: [...tasks],
      }),
    onSuccess: (r) => {
      const parts = ["Reunião registrada"];
      if (r.completed)
        parts.push(plural(r.completed, "etapa concluída", "etapas concluídas"));
      if (r.added) parts.push(plural(r.added, "etapa nova", "etapas novas"));
      if (r.scheduled)
        parts.push(
          plural(r.scheduled, "reunião na agenda", "reuniões na agenda"),
        );
      if (r.personal)
        parts.push(
          plural(r.personal, "lembrete pessoal", "lembretes pessoais"),
        );
      if (r.commented)
        parts.push(`ata em ${plural(r.commented, "ação", "ações")}`);
      toast.success(parts.join(" · "));
      void qc.invalidateQueries({ queryKey: ["meu-dia"] });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      void qc.invalidateQueries({ queryKey: ["gravacao", rec.id] });
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const nothing =
    !p.complete.length &&
    !p.newSteps.length &&
    !p.meetings.length &&
    !p.personal.length &&
    !p.tasks.length;

  return (
    <>
      <div className="max-h-[68vh] space-y-5 overflow-y-auto px-6 py-5">
        <p className="rounded-xl bg-violet-50 px-3 py-2 text-xs text-violet-900">
          A IA ouviu {rec.durationS ? clock(rec.durationS) : "a reunião"} e
          separou o que importa.{" "}
          <strong>Nada muda no Painel antes de você confirmar.</strong>{" "}
          Desmarque o que não quiser.
        </p>
        {adhoc && (
          <div>
            <label
              htmlFor="rec-who"
              className="mb-1.5 block text-xs font-semibold text-slate-500"
            >
              Com quem foi a reunião
            </label>
            <input
              id="rec-who"
              value={withWhom}
              onChange={(e) => setWithWhom(e.target.value)}
              placeholder="Ex.: DIACI, Prof. João"
              className={inputCls}
            />
          </div>
        )}
        <div>
          <label
            htmlFor="rec-ata"
            className="mb-1.5 block text-xs font-semibold text-slate-500"
          >
            Ata (resumo, decisões e encaminhamentos)
          </label>
          <textarea
            id="rec-ata"
            rows={8}
            value={ata}
            onChange={(e) => setAta(e.target.value)}
            className={inputCls}
          />
        </div>

        {p.complete.length > 0 && (
          <Group title="Concluir etapas" icon={<Check className="size-3.5" />}>
            {p.complete.map((c) => (
              <Item
                key={c.subtaskId}
                checked={complete.has(c.subtaskId)}
                onChange={() => flip(complete, setComplete, c.subtaskId)}
                label={`Concluir: ${c.title}`}
              >
                <span className="font-semibold text-slate-800">
                  ✓ {c.title}
                </span>
                <Sub>
                  ITA-{c.taskCode} {c.taskTitle}
                </Sub>
              </Item>
            ))}
          </Group>
        )}
        {p.newSteps.length > 0 && (
          <Group
            title="Novas etapas no Painel"
            icon={<ListPlus className="size-3.5" />}
          >
            {p.newSteps.map((s, i) => (
              <Item
                key={i}
                checked={steps.has(i)}
                onChange={() => flip(steps, setSteps, i)}
                label={`Nova etapa: ${s.title}`}
              >
                <span className="font-semibold text-slate-800">
                  + {s.title}
                </span>
                <Sub>
                  ITA-{s.taskCode} {s.taskTitle}
                  {s.responsibleName && ` · ${s.responsibleName}`}
                  {s.dueDate && ` · até ${ddmm(s.dueDate)}`}
                </Sub>
              </Item>
            ))}
          </Group>
        )}
        {p.meetings.length > 0 && (
          <Group
            title="Colocar na agenda"
            icon={<CalendarPlus className="size-3.5" />}
          >
            {p.meetings.map((m, i) => (
              <Item
                key={i}
                checked={meetings.has(i)}
                onChange={() => flip(meetings, setMeetings, i)}
                label={`Agendar: ${m.withWhom} em ${ddmm(m.date)}`}
              >
                <span className="font-semibold text-slate-800">
                  {ddmm(m.date)}
                  {m.time && ` às ${m.time}`} · {m.withWhom}
                </span>
                {m.notes && <Sub>{m.notes}</Sub>}
              </Item>
            ))}
          </Group>
        )}
        {p.personal.length > 0 && (
          <Group
            title="Pessoal (só você vê)"
            icon={<Lock className="size-3.5" />}
          >
            {p.personal.map((t, i) => (
              <Item
                key={i}
                checked={personal.has(i)}
                onChange={() => flip(personal, setPersonal, i)}
                label={`Lembrete: ${t}`}
              >
                <span className="text-slate-800">{t}</span>
              </Item>
            ))}
          </Group>
        )}
        {p.tasks.length > 0 && (
          <Group
            title="Guardar a ata nas ações"
            icon={<Sparkles className="size-3.5" />}
          >
            {p.tasks.map((t) => (
              <Item
                key={t.id}
                checked={tasks.has(t.id)}
                onChange={() => flip(tasks, setTasks, t.id)}
                label={`Ata em ITA-${t.code}`}
              >
                <span className="text-slate-800">
                  <span className="mr-1 font-mono text-[11px] text-slate-400">
                    ITA-{t.code}
                  </span>
                  {t.title}
                </span>
              </Item>
            ))}
          </Group>
        )}
        {nothing && (
          <p className="text-sm text-slate-500">
            A IA não encontrou mudanças para o Painel. A ata fica registrada na
            reunião.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3">
        <a
          href={api.transcriptUrl(rec.id)}
          download
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:underline"
        >
          <Download className="size-3.5" /> Transcrição completa
        </a>
        <span className="flex-1" />
        <Button variant="danger" onClick={onDiscard}>
          Descartar
        </Button>
        <Button
          onClick={() => apply.mutate()}
          loading={apply.isPending}
          disabled={!ata.trim()}
        >
          <Check className="size-4" /> Confirmar
        </Button>
      </div>
    </>
  );
}

function Group({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">
        {icon} {title}
      </h3>
      <ul className="space-y-1.5">{children}</ul>
    </section>
  );
}

function Item({
  checked,
  onChange,
  label,
  children,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <li>
      <label
        className={clsx(
          "flex cursor-pointer gap-2.5 rounded-xl p-2 text-sm ring-1 transition hover:bg-slate-50",
          checked ? "ring-slate-300" : "opacity-60 ring-slate-200",
        )}
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={onChange}
          aria-label={label}
          className="mt-0.5 size-4 accent-slate-900"
        />
        <span className="min-w-0">{children}</span>
      </label>
    </li>
  );
}

const Sub = ({ children }: { children: React.ReactNode }) => (
  <span className="mt-0.5 block text-xs text-slate-500">{children}</span>
);
