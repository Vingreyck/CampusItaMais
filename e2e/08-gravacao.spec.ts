import { expect, test, type Page } from '@playwright/test';
import { FAKE_GROQ_PORT, MASTER_KEY } from './playwright.config';

/**
 * Gravar a reunião inteira (microfone de mentira do Chromium, trechos de 2 s) → transcrição → a IA separa o que
 * importa → revisão → um toque aplica tudo. A Groq é simulada por e2e/fake-groq.mjs.
 */
test.describe.configure({ mode: 'serial' });
test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

const H = { 'X-CIM-Admin': '1' };
const SHOTS = process.env.CIM_SHOTS;
const GROQ_CALLS = `http://localhost:${FAKE_GROQ_PORT}/__calls`;

async function enter(page: Page) {
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => localStorage.setItem('cim-seg', '2'));
  await page.goto('/acesso#' + MASTER_KEY);
  await expect(page).toHaveURL(/\/admin\/?$/);
  await page.goto('/admin/hoje');
  await expect(page.getByRole('region', { name: 'Agenda do dia' })).toBeVisible();
}
const card = (page: Page, who: string) => page.getByRole('region', { name: 'Agenda do dia' }).getByRole('listitem').filter({ hasText: `Reunião com ${who}` });

test('grava a reunião inteira, a IA resume e um toque aplica tudo no Painel', async ({ page }) => {
  await enter(page);
  const t = await (await page.request.post('/api/admin/tasks', { data: { title: 'Salas de aula E2E', status: 'a_fazer', priority: 'alta' }, headers: H })).json();
  await page.request.post(`/api/admin/tasks/${t.id}/subtasks`, { data: { title: 'Reunião com a SECI' }, headers: H });
  await page.request.post('/api/admin/agenda', { data: { text: 'hoje 23:59 SECI' }, headers: H });
  await page.reload();

  await card(page, 'SECI').getByRole('button', { name: 'Gravar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gravar Reunião com SECI' });
  await dialog.getByRole('button', { name: 'Começar a gravar' }).click();
  await expect(dialog.getByText('Gravando')).toBeVisible();
  await expect(dialog.getByLabel('Tempo de gravação')).toHaveText(/0:0[1-9]/);
  // Trechos vão sendo enviados durante a reunião
  await expect(dialog.getByText(/[2-9] trechos enviados/)).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Pausar' }).click();
  await expect(dialog.getByText('Pausado')).toBeVisible();
  await dialog.getByRole('button', { name: 'Continuar' }).click();
  await dialog.getByRole('button', { name: 'Encerrar e resumir' }).click();

  // Revisão: ata pronta e mudanças pré-marcadas
  await expect(dialog.getByLabel('Ata (resumo, decisões e encaminhamentos)')).toHaveValue(/A SECI entrega o levantamento/, { timeout: 30_000 });
  await expect(dialog.getByLabel('Concluir: Reunião com a SECI')).toBeChecked();
  await expect(dialog.getByLabel('Nova etapa: Levantar as salas disponíveis')).toBeChecked();
  await expect(dialog.getByLabel(/^Agendar: SECI em \d\d\/\d\d$/)).toBeChecked();
  await expect(dialog.getByLabel('Lembrete: Ligar para a PROAD sobre as salas')).toBeChecked();
  await expect(dialog.getByLabel(`Ata em ITA-${t.code}`)).toBeChecked();
  if (SHOTS) await page.screenshot({ path: SHOTS + '/gravacao-revisao.png' });

  // A transcrição usou o vocabulário da reunião e jogou fora a "legenda" inventada pelo Whisper
  const stt = ((await (await page.request.get(GROQ_CALLS)).json()) as { path: string; verbose?: boolean; prompt?: string }[]).filter((c) => c.verbose);
  expect(stt.length).toBeGreaterThanOrEqual(2);
  expect(stt[0].prompt).toContain('SECI');
  const rec = await (await page.request.get('/api/admin/meu-dia')).json();
  const recId = rec.meetings.find((m: { withWhom: string }) => m.withWhom === 'SECI').recording.id;
  const txt = await (await page.request.get(`/api/admin/gravacoes/${recId}/transcricao`)).text();
  expect(txt).toContain('A SECI vai entregar o levantamento das salas');
  expect(txt).not.toContain('Amara');

  // Desmarca o lembrete pessoal e confirma
  await dialog.getByLabel('Lembrete: Ligar para a PROAD sobre as salas').uncheck();
  await dialog.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Reunião registrada · 1 etapa concluída · 1 etapa nova · 1 reunião na agenda · ata em 1 ação')).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(card(page, 'SECI')).toContainText('A SECI entrega o levantamento das salas até sexta.');
  await expect(page.getByRole('region', { name: 'Pessoal' })).not.toContainText('PROAD');

  const task = await (await page.request.get(`/api/admin/tasks/${t.id}`)).json();
  expect(task.subtasks.map((s: { title: string; done: boolean }) => [s.title, s.done])).toEqual([
    ['Reunião com a SECI', true],
    ['Levantar as salas disponíveis', false],
  ]);
  expect(task.comments.some((c: { body: string }) => c.body.includes('A SECI entrega o levantamento'))).toBe(true);
  await page.getByRole('button', { name: 'Próximo dia' }).click();
  for (let i = 1; i < 7; i++) await page.getByRole('button', { name: 'Próximo dia' }).click();
  await expect(card(page, 'SECI')).toContainText('retorno do levantamento');
});

test('reunião fora da agenda: envia o arquivo de áudio, a IA descobre com quem foi', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Gravar reunião' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gravar Reunião gravada' });
  await dialog.getByLabel('Arquivo de áudio da reunião').setInputFiles({ name: 'reuniao.m4a', mimeType: 'audio/mp4', buffer: Buffer.alloc(4000, 7) });
  await expect(dialog.getByLabel('Com quem foi a reunião')).toHaveValue('Reitoria', { timeout: 30_000 });
  await expect(dialog.getByLabel('Ata (resumo, decisões e encaminhamentos)')).toHaveValue(/Reitoria confirmou a verba/);
  await dialog.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText(/^Reunião registrada/)).toBeVisible();
  await expect(card(page, 'Reitoria')).toContainText('A Reitoria confirmou a verba da obra para março.');
});

test('gravação interrompida (app fechou) não se perde: dá para resumir o que chegou', async ({ page }) => {
  await enter(page);
  await page.request.post('/api/admin/agenda', { data: { text: 'hoje 23:58 COADI' }, headers: H });
  await page.reload();
  await card(page, 'COADI').getByRole('button', { name: 'Gravar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gravar Reunião com COADI' });
  await dialog.getByRole('button', { name: 'Começar a gravar' }).click();
  await expect(dialog.getByText(/[1-9] trechos? enviados?/)).toBeVisible({ timeout: 20_000 });
  await page.reload(); // o celular fechou o app no meio da reunião

  await card(page, 'COADI').getByRole('button', { name: 'Gravação interrompida · retomar' }).click();
  await expect(dialog.getByText(/chegaram e estão guardados/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Resumir o que foi gravado' }).click();
  await expect(dialog.getByLabel('Ata (resumo, decisões e encaminhamentos)')).not.toBeEmpty({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Descartar' }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, 'COADI').getByRole('button', { name: 'Gravar' })).toBeVisible();
});

/** WAV estéreo 44,1 kHz: tom, silêncio, tom (passa de 24 MB, como um arquivo do Gravador do celular). */
function wav(parts: { s: number; hz: number }[]) {
  const rate = 44100;
  const total = parts.reduce((a, p) => a + p.s, 0) * rate;
  const buf = Buffer.alloc(44 + total * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + total * 4, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(total * 4, 40);
  let i = 0;
  for (const p of parts)
    for (let k = 0; k < p.s * rate; k++, i++) {
      const v = p.hz ? Math.round(Math.sin((2 * Math.PI * p.hz * k) / rate) * 9000) : 0;
      buf.writeInt16LE(v, 44 + i * 4);
      buf.writeInt16LE(v, 46 + i * 4);
    }
  return buf;
}

test('arquivo longo de outro app (28 MB): envio com andamento, o servidor converte e a IA resume', async ({ page }) => {
  test.skip(!process.env.FFMPEG_PATH, 'ffmpeg não informado (FFMPEG_PATH)');
  await enter(page);
  await page.getByRole('button', { name: 'Gravar reunião' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gravar Reunião gravada' });
  await expect(dialog.getByRole('button', { name: /Enviar arquivo \(até 300 MB\)/ })).toBeVisible();
  const big = wav([
    { s: 40, hz: 300 },
    { s: 30, hz: 0 },
    { s: 90, hz: 500 },
  ]);
  expect(big.length).toBeGreaterThan(24 * 1024 * 1024);
  await dialog.getByLabel('Arquivo de áudio da reunião').setInputFiles({ name: 'Gravação 12.wav', mimeType: 'audio/wav', buffer: big });
  await expect(dialog.getByText(/Enviando “Gravação 12.wav”… \d+%|Preparando o áudio/)).toBeVisible();
  await expect(dialog.getByLabel('Com quem foi a reunião')).toHaveValue('Reitoria', { timeout: 60_000 });
  await expect(dialog.getByText(/A IA ouviu 2:40/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Descartar' }).click();
  await expect(dialog).toBeHidden();
});
