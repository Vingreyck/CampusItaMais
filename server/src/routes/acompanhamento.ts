import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { chatJson, isAiEnabled } from '../ai/groq';
import { consumeUse } from '../ai/usage';
import { db } from '../db';
import { appMeta } from '../db/schema';
import { buildFollowup, buildMonthly, takeSnapshot } from '../followup';
import { HttpError } from '../util';

// Montado em /api/admin, atrás do adminApiGate.
export const acompanhamentoRouter = Router();

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM)');

async function getMeta<T>(key: string): Promise<T | null> {
  const [row] = await db.select().from(appMeta).where(eq(appMeta.key, key));
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}
async function setMeta(key: string, value: unknown) {
  const v = JSON.stringify(value);
  await db.insert(appMeta).values({ key, value: v }).onConflictDoUpdate({ target: appMeta.key, set: { value: v } });
}

const DEFAULT_SUPPORT = [
  'Atualizar o Painel após cada reunião e preparar a pauta e o resumo de cada encontro.',
  'Agendar reuniões, enviar as etapas aos responsáveis e lembrar prazos.',
  'Fechar o quadro mensal e revisar o cadastro, corrigindo duplicidades.',
];
const configSchema = z.object({
  responsavel: z.string().trim().max(120),
  coordenacao: z.string().trim().max(120),
  apoio: z.array(z.string().trim().max(300)).max(8),
});
const getConfig = async () => ({ responsavel: '', coordenacao: '', apoio: DEFAULT_SUPPORT, ...((await getMeta<z.infer<typeof configSchema>>('config:relatorio')) ?? {}) });

acompanhamentoRouter.get('/acompanhamento/config', async (_req, res) => {
  res.json(await getConfig());
});
acompanhamentoRouter.put('/acompanhamento/config', async (req, res) => {
  const data = configSchema.parse(req.body);
  await setMeta('config:relatorio', { ...data, apoio: data.apoio.filter(Boolean) });
  res.json(await getConfig());
});

/** Pauta de acompanhamento montada sozinha a partir das ações mais urgentes. */
acompanhamentoRouter.get('/pautas/acompanhamento', async (req, res) => {
  const { limite } = z.object({ limite: z.coerce.number().int().min(1).max(15).default(5) }).parse(req.query);
  res.json({ ...(await buildFollowup(limite)), config: await getConfig(), generatedBy: req.user!.name });
});

const textsSchema = z.object({
  apresentacao: z.string().max(8000),
  desenvolvimento: z.string().max(12000),
  consideracoes: z.string().max(8000),
});
type Texts = z.infer<typeof textsSchema>;

acompanhamentoRouter.get('/relatorio-mensal', async (req, res) => {
  const { mes } = z.object({ mes: month }).parse(req.query);
  await takeSnapshot().catch(() => undefined); // a fotografia de hoje entra na evolução
  const [report, saved, config] = await Promise.all([buildMonthly(mes), getMeta<Partial<Texts>>(`report:${mes}`), getConfig()]);
  const texts: Texts = {
    apresentacao: saved?.apresentacao?.trim() || report.defaults.apresentacao,
    desenvolvimento: saved?.desenvolvimento?.trim() || report.defaults.desenvolvimento,
    consideracoes: saved?.consideracoes?.trim() || report.defaults.consideracoes,
  };
  const { facts: _facts, ...rest } = report;
  res.json({ ...rest, texts, edited: !!saved, config, generatedBy: req.user!.name, ai: isAiEnabled() });
});

/** Salva os textos editados. Texto em branco volta ao texto automático. */
acompanhamentoRouter.put('/relatorio-mensal/textos', async (req, res) => {
  const { mes } = z.object({ mes: month }).parse(req.query);
  const data = textsSchema.parse(req.body);
  if (!data.apresentacao.trim() && !data.desenvolvimento.trim() && !data.consideracoes.trim()) await db.delete(appMeta).where(eq(appMeta.key, `report:${mes}`));
  else await setMeta(`report:${mes}`, data);
  res.json({ ok: true });
});

const aiSchema = z.object({ apresentacao: z.string().min(20), desenvolvimento: z.string().min(20), consideracoes: z.string().min(20) });

/** Pede à IA (Groq, gratuita) para redigir os textos do mês a partir dos números. Não grava: o usuário revisa. */
acompanhamentoRouter.post('/relatorio-mensal/redigir', async (req, res) => {
  const { mes } = z.object({ mes: month }).parse(req.query);
  if (!isAiEnabled()) throw new HttpError(503, 'A IA não está configurada neste servidor (GROQ_API_KEY).');
  await consumeUse();
  const r = await buildMonthly(mes);
  const system =
    'Você redige relatórios mensais institucionais em português do Brasil, em tom formal e claro, para a direção de um campus universitário. ' +
    'Use SOMENTE os fatos fornecidos; não invente datas, nomes, números ou reuniões. Responda em JSON com as chaves "apresentacao" (1 parágrafo), ' +
    '"desenvolvimento" (2 a 4 parágrafos separados por linha em branco) e "consideracoes" (1 a 2 parágrafos com os próximos passos).';
  const user = JSON.stringify({ mes: r.monthLabel, fatos: r.facts, textoBase: r.defaults });
  const out = aiSchema.parse(await chatJson(system, user));
  res.json(out);
});
