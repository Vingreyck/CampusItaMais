import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

/**
 * Grava a reunião inteira em trechos de alguns minutos, enviados enquanto a reunião acontece:
 *  - cada trecho é um arquivo completo (cabe no limite de 25 MB da transcrição gratuita) e já é transcrito no servidor;
 *  - se a internet cair, o trecho fica na fila e é reenviado; se o celular desligar, o que já foi enviado não se perde;
 *  - a tela fica acesa (Wake Lock) para o sistema não suspender a gravação.
 */
const SEGMENT_S = () => Number(localStorage.getItem("cim-seg")) || 300; // 5 min (os testes encurtam)
const BITRATE = 32_000; // voz com folga: ~14 MB por hora

type Item = { seq: number; blob: Blob; durationS: number };
type WakeLock = { release: () => Promise<void> };

export type RecorderState =
  "idle" | "recording" | "paused" | "stopping" | "done";

export function useMeetingRecorder() {
  const [state, setState] = useState<RecorderState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [sent, setSent] = useState(0);
  const [queued, setQueued] = useState(0);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [silent, setSilent] = useState(false);

  const idRef = useRef("");
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const seq = useRef(0);
  const elapsedRef = useRef(0);
  const segElapsed = useRef(0);
  const paused = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const raf = useRef<number | undefined>(undefined);
  const audioCtx = useRef<AudioContext | null>(null);
  const wake = useRef<WakeLock | null>(null);
  const queue = useRef<Item[]>([]);
  const pumping = useRef(false);
  const lastSound = useRef(Date.now());
  const discarded = useRef(false);
  const drained = useRef<(() => void) | null>(null);
  const segmentsOpen = useRef(0);

  const pump = useCallback(async () => {
    if (pumping.current) return;
    pumping.current = true;
    let wait = 3;
    while (queue.current.length && !discarded.current) {
      const item = queue.current[0];
      try {
        await api.uploadPart(
          idRef.current,
          item.seq,
          item.blob,
          item.durationS,
        );
        queue.current.shift();
        setQueued(queue.current.length);
        setSent((n) => n + 1);
        setRetrying(null);
        wait = 3;
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (
          status &&
          status >= 400 &&
          status < 500 &&
          status !== 408 &&
          status !== 429
        ) {
          // Erro definitivo (ex.: gravação apagada): não adianta insistir
          queue.current.shift();
          setQueued(queue.current.length);
          setRetrying((e as Error).message);
          continue;
        }
        setRetrying("Sem conexão: o trecho está guardado e será reenviado.");
        await new Promise((r) => setTimeout(r, wait * 1000));
        wait = Math.min(wait * 2, 30);
      }
    }
    pumping.current = false;
    if (!queue.current.length && segmentsOpen.current === 0)
      drained.current?.();
  }, []);

  const newSegment = useCallback(() => {
    const s = stream.current!;
    const mime = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ].find((m) => MediaRecorder.isTypeSupported(m));
    const r = new MediaRecorder(s, {
      ...(mime ? { mimeType: mime } : {}),
      audioBitsPerSecond: BITRATE,
    });
    const chunks: Blob[] = [];
    const mySeq = seq.current++;
    const startedAt = elapsedRef.current;
    segmentsOpen.current++;
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      segmentsOpen.current--;
      const blob = new Blob(chunks, {
        type: (r.mimeType || mime || "audio/webm").split(";")[0],
      });
      if (blob.size > 500 && !discarded.current) {
        queue.current.push({
          seq: mySeq,
          blob,
          durationS: Math.max(1, elapsedRef.current - startedAt),
        });
        setQueued(queue.current.length);
      }
      void pump();
    };
    r.start();
    rec.current = r;
    segElapsed.current = 0;
  }, [pump]);

  const keepAwake = useCallback(async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (t: "screen") => Promise<WakeLock> };
      };
      if (nav.wakeLock && document.visibilityState === "visible")
        wake.current = await nav.wakeLock.request("screen");
    } catch {
      /* sem suporte ou negado: segue gravando mesmo assim */
    }
  }, []);

  const cleanup = useCallback(() => {
    window.clearInterval(timer.current);
    if (raf.current) cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    void audioCtx.current?.close().catch(() => {});
    void wake.current?.release().catch(() => {});
    wake.current = null;
  }, []);

  const start = useCallback(
    async (recordingId: string, firstSeq = 0) => {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      )
        throw new Error(
          "Este navegador não grava áudio. Use o Chrome (Android) ou o Safari (iPhone).",
        );
      idRef.current = recordingId;
      discarded.current = false;
      stream.current = await navigator.mediaDevices
        .getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: false,
            noiseSuppression: true,
            autoGainControl: true,
          },
        })
        .catch(() => {
          throw new Error(
            "Não consegui usar o microfone. Libere o acesso ao microfone para o app e tente de novo.",
          );
        });
      seq.current = firstSeq;
      elapsedRef.current = 0;
      setElapsed(0);
      setSent(0);
      paused.current = false;
      newSegment();
      setState("recording");
      await keepAwake();

      // Medidor de volume: mostra que o microfone está ouvindo (e avisa se ficar mudo)
      try {
        const ctx = new AudioContext();
        audioCtx.current = ctx;
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        ctx.createMediaStreamSource(stream.current).connect(an);
        const buf = new Uint8Array(an.fftSize);
        lastSound.current = Date.now();
        const loop = () => {
          an.getByteTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += ((v - 128) / 128) ** 2;
          const rms = Math.sqrt(sum / buf.length);
          setLevel(Math.min(1, rms * 6));
          if (rms > 0.01 || paused.current) lastSound.current = Date.now();
          setSilent(Date.now() - lastSound.current > 20_000);
          raf.current = requestAnimationFrame(loop);
        };
        loop();
      } catch {
        /* sem medidor: a gravação continua */
      }

      timer.current = window.setInterval(() => {
        if (paused.current) return;
        elapsedRef.current++;
        segElapsed.current++;
        setElapsed(elapsedRef.current);
        if (segElapsed.current >= SEGMENT_S()) {
          // Novo trecho começa antes de o anterior fechar: nenhuma palavra cai no intervalo
          const old = rec.current!;
          newSegment();
          old.stop();
        }
      }, 1000);
    },
    [newSegment, keepAwake],
  );

  // Volta a manter a tela acesa quando o app volta para a frente
  useEffect(() => {
    const onVis = () => {
      if (
        document.visibilityState === "visible" &&
        (state === "recording" || state === "paused")
      )
        void keepAwake();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [state, keepAwake]);

  // Fechar a aba no meio da reunião pede confirmação
  useEffect(() => {
    if (state !== "recording" && state !== "paused" && state !== "stopping")
      return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [state]);

  useEffect(() => () => cleanup(), [cleanup]);

  const pause = () => {
    if (rec.current?.state === "recording") rec.current.pause();
    paused.current = true;
    setState("paused");
  };
  const resume = () => {
    if (rec.current?.state === "paused") rec.current.resume();
    paused.current = false;
    lastSound.current = Date.now();
    setState("recording");
  };

  /** Encerra e espera todos os trechos chegarem ao servidor. Devolve a duração gravada. */
  const stop = async () => {
    setState("stopping");
    const done = new Promise<void>((resolve) => (drained.current = resolve));
    window.clearInterval(timer.current);
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
    else if (!queue.current.length && segmentsOpen.current === 0)
      drained.current?.();
    await done;
    cleanup();
    setState("done");
    return elapsedRef.current;
  };

  /** Para tudo sem enviar o que falta. */
  const discard = () => {
    discarded.current = true;
    queue.current = [];
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
    cleanup();
    setState("idle");
  };

  return {
    state,
    elapsed,
    level,
    sent,
    queued,
    retrying,
    silent,
    start,
    pause,
    resume,
    stop,
    discard,
  };
}
