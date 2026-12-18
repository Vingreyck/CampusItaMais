/**
 * Tratamento de áudio com o ffmpeg (instalado na imagem do servidor; em desenvolvimento é opcional).
 *
 *  - compactAudio: qualquer áudio/vídeo (gravação do app, Gravador do iPhone, WhatsApp, vídeo do Meet…) vira voz
 *    compacta: mono, 16 kHz, Opus 24 kbps (~11 MB por hora), sem silêncios longos e com o volume igualado.
 *    Silêncio é onde o Whisper inventa texto; volume igualado ajuda quem fala longe do celular.
 *  - splitAudio: corta em pedaços que cabem no limite de 25 MB da transcrição gratuita.
 *
 * Sem ffmpeg tudo continua funcionando como antes (arquivos de até 24 MB, enviados como vieram).
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let resolved: string | null | undefined;

/** Caminho do ffmpeg (FFMPEG_PATH ou o do sistema), ou null se não houver. */
export async function findFfmpeg(): Promise<string | null> {
  if (resolved !== undefined) return resolved;
  for (const candidate of [process.env.FFMPEG_PATH, 'ffmpeg'].filter((c): c is string => !!c)) {
    const r = await run(candidate, ['-hide_banner', '-version'], 10_000).catch(() => null);
    if (r?.code === 0) return (resolved = candidate);
  }
  return (resolved = null);
}

/** Testes: força um caminho (ou a ausência) do ffmpeg. */
export function setFfmpegForTests(p: string | null | undefined) {
  resolved = p;
}

function run(bin: string, args: string[], timeoutMs: number): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-20_000);
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stderr });
    });
  });
}

const seconds = (hms: string) => {
  const [h, m, s] = hms.split(':').map(Number);
  return h * 3600 + m * 60 + s;
};

/** Filtros de voz: corta graves de ruído, remove pausas de mais de 2 s (deixa 0,6 s) e iguala o volume. */
export const VOICE_FILTER = 'highpass=f=80,silenceremove=stop_periods=-1:stop_duration=2:stop_threshold=-50dB:stop_silence=0.6,dynaudnorm=f=250:g=15:m=12';

async function tmpDir() {
  const dir = path.join(os.tmpdir(), `cim-audio-${randomUUID()}`);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Converte o arquivo em voz compacta. Devolve null se não houver ffmpeg ou se o arquivo não for áudio legível.
 * `inputS` é a duração original (para mostrar "a IA ouviu 1:58:03"); `outputS` é a que sobrou sem os silêncios.
 */
export async function compactAudio(inputPath: string): Promise<{ audio: Buffer; inputS: number; outputS: number } | null> {
  const ff = await findFfmpeg();
  if (!ff) return null;
  const dir = await tmpDir();
  const out = path.join(dir, 'voz.ogg');
  try {
    const r = await run(
      ff,
      ['-hide_banner', '-nostdin', '-y', '-i', inputPath, '-vn', '-af', VOICE_FILTER, '-ac', '1', '-ar', '16000', '-c:a', 'libopus', '-b:a', '24k', '-application', 'voip', '-f', 'ogg', out],
      30 * 60_000,
    );
    if (r.code !== 0) {
      console.warn(`[áudio] ffmpeg não conseguiu ler o arquivo: ${r.stderr.split('\n').filter(Boolean).slice(-2).join(' | ')}`);
      return null;
    }
    const audio = await fs.readFile(out);
    const inDur = /Duration: (\d+:\d+:\d+(?:\.\d+)?)/.exec(r.stderr);
    const times = [...r.stderr.matchAll(/time=(\d+:\d+:\d+(?:\.\d+)?)/g)];
    return { audio, inputS: inDur ? Math.round(seconds(inDur[1])) : 0, outputS: times.length ? Math.round(seconds(times.at(-1)![1])) : 0 };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Corta um áudio Ogg/Opus em pedaços de até `pieceS` segundos, sem recodificar. Sem ffmpeg: devolve inteiro. */
export async function splitAudio(audio: Buffer, pieceS: number): Promise<Buffer[]> {
  const ff = await findFfmpeg();
  if (!ff) return [audio];
  const dir = await tmpDir();
  try {
    const input = path.join(dir, 'in.ogg');
    await fs.writeFile(input, audio);
    const r = await run(ff, ['-hide_banner', '-nostdin', '-y', '-i', input, '-f', 'segment', '-segment_time', String(pieceS), '-c', 'copy', path.join(dir, 'p%04d.ogg')], 10 * 60_000);
    const files = (await fs.readdir(dir)).filter((f) => /^p\d+\.ogg$/.test(f)).sort();
    if (r.code !== 0 || !files.length) return [audio];
    const pieces = await Promise.all(files.map((f) => fs.readFile(path.join(dir, f))));
    return pieces.filter((p) => p.length > 200);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
