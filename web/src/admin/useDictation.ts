import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from './api';

const MAX_SECONDS = 600; // 10 min: um ditado (ou um trecho de reunião) cabe folgado no limite de 25 MB da transcrição gratuita

/** Ditado por voz: grava, transcreve (Groq) e entrega o texto. O áudio não é guardado em lugar nenhum. */
export function useDictation(onText: (text: string) => void) {
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const cb = useRef(onText);
  cb.current = onText;

  const stop = () => {
    window.clearInterval(timer.current);
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
  };

  useEffect(() => () => stop(), []);

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Este navegador não grava áudio. Use o microfone do teclado do celular no campo de texto.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' });
        if (!blob.size) return;
        if (blob.size > 24 * 1024 * 1024) {
          toast.error('A gravação ficou grande demais. Grave em partes menores.');
          return;
        }
        setTranscribing(true);
        try {
          const { text } = await api.aiTranscribe(blob);
          cb.current(text);
        } catch (e) {
          toast.error('Não foi possível transcrever', { description: (e as Error).message });
        } finally {
          setTranscribing(false);
        }
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
      setSeconds(0);
      timer.current = window.setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= MAX_SECONDS) stop();
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error('Sem acesso ao microfone', { description: 'Permita o microfone no navegador e tente de novo.' });
    }
  };

  return { start, stop, recording, transcribing, seconds, toggle: () => (recording ? stop() : void start()) };
}
