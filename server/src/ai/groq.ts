/**
 * Cliente mínimo da Groq (API compatível com OpenAI): conversa em JSON e transcrição de voz.
 * Nada aqui é específico de um modelo: o modelo é escolhido pela variável GROQ_MODEL ou descoberto
 * na lista de modelos da própria Groq (que muda com o tempo).
 */
import { env } from '../env';
import { HttpError } from '../util';

export const isAiEnabled = () => !!env.ai.groqKey;

// Ordem de preferência quando GROQ_MODEL não é definido (o primeiro que existir na conta é usado).
const PREFERRED_MODELS = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3.6-27b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'];
const NOT_CHAT = /whisper|tts|guard|embed|orpheus|playai|distil-whisper|safeguard|compound/i;

function headers(json = true): Record<string, string> {
  return { Authorization: `Bearer ${env.ai.groqKey}`, ...(json ? { 'Content-Type': 'application/json' } : {}) };
}

async function groqFetch(path: string, init: RequestInit, attempt = 0): Promise<Response> {
  const res = await fetch(env.ai.baseUrl + path, init);
  if (res.status === 429 && attempt < 2) {
    const wait = Number(res.headers.get('retry-after')) || 0;
    if (wait > 0 && wait <= 20) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      return groqFetch(path, init, attempt + 1);
    }
  }
  return res;
}

/** Limite por minuto/hora da Groq: quem processa em segundo plano espera `retryAfter` segundos e tenta de novo. */
export class RateLimitError extends HttpError {
  constructor(
    message: string,
    public retryAfter: number,
  ) {
    super(429, message);
  }
}

async function failure(res: Response): Promise<never> {
  const body = (await res.text()).slice(0, 300);
  console.error(`[ia] Groq respondeu ${res.status}: ${body}`);
  if (res.status === 401 || res.status === 403) throw new HttpError(502, 'A chave da Groq foi recusada. Confira o GROQ_API_KEY no Railway.');
  if (res.status === 429) {
    const wait = Number(res.headers.get('retry-after'));
    throw new RateLimitError(`O limite gratuito da Groq foi atingido${wait ? `. Tente de novo em ${wait} segundos` : '. Tente de novo em alguns minutos'}.`, wait || 0);
  }
  if (res.status === 413) throw new HttpError(413, 'O conteúdo é grande demais para a Groq. Envie um trecho menor.');
  throw new HttpError(502, 'A Groq não conseguiu responder agora. Tente de novo em instantes.');
}

let modelCache: { at: number; id: string | null; available: string[] } | null = null;

/** Modelo de conversa em uso (GROQ_MODEL, ou o melhor disponível na lista da Groq). */
export async function resolveModel(force = false): Promise<{ id: string | null; available: string[] }> {
  if (env.ai.model) return { id: env.ai.model, available: [] };
  if (!force && modelCache && Date.now() - modelCache.at < 10 * 60 * 1000) return modelCache;
  const res = await groqFetch('/models', { headers: headers(false) });
  if (!res.ok) await failure(res);
  const data = (await res.json()) as { data?: { id: string; active?: boolean }[] };
  const available = (data.data ?? []).filter((m) => m.active !== false && !NOT_CHAT.test(m.id)).map((m) => m.id);
  const id = PREFERRED_MODELS.find((m) => available.includes(m)) ?? available[0] ?? null;
  modelCache = { at: Date.now(), id, available };
  return modelCache;
}

let listCache: { at: number; ids: string[] } | null = null;

/** Modelos de conversa ativos na conta (vale também quando GROQ_MODEL está fixo). Vazio se a lista falhar. */
export async function availableModels(): Promise<string[]> {
  if (!env.ai.model) return (await resolveModel().catch(() => ({ available: [] as string[] }))).available;
  if (listCache && Date.now() - listCache.at < 10 * 60 * 1000) return listCache.ids;
  try {
    const res = await groqFetch('/models', { headers: headers(false) });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: { id: string; active?: boolean }[] };
    listCache = { at: Date.now(), ids: (data.data ?? []).filter((m) => m.active !== false && !NOT_CHAT.test(m.id)).map((m) => m.id) };
    return listCache.ids;
  } catch {
    return [];
  }
}

export const resetModelCache = () => {
  modelCache = null;
  listCache = null;
};

/** Pede uma resposta em JSON. Devolve o objeto já convertido (a validação do conteúdo é de quem chamou). */
export async function chatJson(system: string, user: string, opts: { maxTokens?: number; model?: string } = {}): Promise<unknown> {
  const id = opts.model || (await resolveModel()).id;
  if (!id) throw new HttpError(502, 'Nenhum modelo de conversa está disponível na sua conta da Groq.');
  const body = {
    model: id,
    temperature: 0,
    max_tokens: opts.maxTokens ?? 4000,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
  const res = await groqFetch('/chat/completions', { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  if (!res.ok) {
    // Modelo aposentado/inexistente: refaz a busca na lista e tenta uma vez com outro.
    if ((res.status === 400 || res.status === 404) && !env.ai.model && !opts.model) {
      const text = await res.clone().text();
      if (/model/i.test(text) && /(not found|decommission|does not exist|no longer)/i.test(text)) {
        resetModelCache();
        const next = (await resolveModel(true)).id;
        if (next && next !== id) {
          const retry = await groqFetch('/chat/completions', { method: 'POST', headers: headers(), body: JSON.stringify({ ...body, model: next }) });
          if (retry.ok) return parseChat(retry);
          return failure(retry);
        }
      }
    }
    return failure(res);
  }
  return parseChat(res);
}

async function parseChat(res: Response): Promise<unknown> {
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? '';
  // Alguns modelos embrulham o JSON em ```json … ```
  const cleaned = content.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        /* cai no erro abaixo */
      }
    }
    throw new HttpError(502, 'A IA devolveu uma resposta fora do formato esperado. Tente de novo.');
  }
}

/**
 * Trechos que o Whisper costuma "inventar" em silêncio ou ruído (legendas de vídeo do YouTube etc.).
 * Um trecho inteiro com só isso é descartado.
 */
const HALLUCINATION = /(legendas?\s+(pela|por)\s+comunidade|amara\.org|obrigad[oa]s?\s+por\s+assistir|inscreva-se\s+no\s+canal|ative\s+o\s+sininho|legendado\s+por|tradução\s+e\s+legendas|^\W*(♪|música)\W*$|^\W*(tchau|obrigad[oa])\W*$)/i;

type WhisperSegment = { text?: string; no_speech_prob?: number; compression_ratio?: number };

/** Junta os segmentos do Whisper descartando silêncio, repetição em laço e alucinações conhecidas. */
export function cleanSegments(segments: WhisperSegment[]): string {
  return segments
    .filter((s) => (s.no_speech_prob ?? 0) < 0.8 && (s.compression_ratio ?? 0) < 2.6)
    .map((s) => (s.text ?? '').trim())
    .filter((t) => t && !HALLUCINATION.test(t))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Transcreve áudio em português (Whisper). `prompt` dá o vocabulário (siglas dos setores, nomes) e o fim do
 * trecho anterior, o que melhora muito a grafia; `clean` descarta silêncio e alucinações (reuniões longas).
 */
export async function transcribe(audio: Buffer, filename: string, mimetype: string, opts: { prompt?: string; clean?: boolean } = {}): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mimetype || 'audio/webm' }), filename || 'audio.webm');
  form.append('model', env.ai.sttModel);
  form.append('language', 'pt');
  form.append('response_format', opts.clean ? 'verbose_json' : 'json');
  form.append('temperature', '0');
  if (opts.prompt) form.append('prompt', opts.prompt.slice(0, 800));
  const res = await groqFetch('/audio/transcriptions', { method: 'POST', headers: headers(false), body: form });
  if (!res.ok) return failure(res);
  const data = (await res.json()) as { text?: string; segments?: WhisperSegment[] };
  if (opts.clean && Array.isArray(data.segments)) return cleanSegments(data.segments);
  const text = (data.text ?? '').trim();
  return opts.clean && HALLUCINATION.test(text) && text.length < 80 ? '' : text;
}
