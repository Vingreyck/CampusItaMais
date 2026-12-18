import { expect, test, type Browser } from '@playwright/test';
import { MASTER_KEY } from './playwright.config';

/** Diretoria: o app abre no “Meu dia”; agenda por frase, pauta pronta, registro da reunião e lista pessoal privada. */
test.describe.configure({ mode: 'serial' });

const H = { 'X-CIM-Admin': '1' };
const SHOTS = process.env.CIM_SHOTS;
let directorLink = '';

async function master(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/acesso#' + MASTER_KEY);
  await expect(page).toHaveURL(/\/admin\/?$/);
  return { ctx, page };
}

test('prepara: perfil Diretoria e uma ação com reunião pendente com a DIACI', async ({ browser }) => {
  const { ctx, page } = await master(browser);
  const k = await page.request.post('/api/admin/acessos', { data: { name: 'Prof. Victor Sarmento', role: 'diretoria' }, headers: H });
  expect(k.ok()).toBeTruthy();
  directorLink = (await k.json()).link;
  const t = await (await page.request.post('/api/admin/tasks', { data: { title: 'Refeitório universitário E2E', status: 'em_analise', priority: 'alta' }, headers: H })).json();
  await page.request.post('/api/admin/tasks/' + t.id + '/subtasks', { data: { title: 'Reunião com a DIACI' }, headers: H });
  await page.request.post('/api/admin/tasks', { data: { title: 'Decisão urgente E2E', status: 'em_analise', priority: 'mais_alta' }, headers: H });
  await page.goto('/admin/acessos');
  await expect(page.getByLabel('Perfil de Prof. Victor Sarmento')).toHaveValue('diretoria');
  await ctx.close();
});

test('o diretor abre o app e cai no Meu dia, cadastra reuniões falando como fala', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/acesso#' + directorLink.split('#')[1]);
  await expect(page).toHaveURL(/\/admin\/hoje$/);
  await expect(page.getByText(/(Bom dia|Boa tarde|Boa noite), Victor$/)).toBeVisible();

  const input = page.getByLabel('Nova reunião');
  await input.fill('hoje 23:58 DIACI; amanhã 9h Prof. Fulano sobre o orçamento');
  const preview = page.getByRole('list', { name: 'O que entendi' });
  await expect(preview.getByRole('listitem')).toHaveCount(2);
  await expect(preview).toContainText('pauta DIACI');
  await input.press('Enter');
  await expect(page.getByText('2 reuniões adicionadas')).toBeVisible();

  const agenda = page.getByRole('region', { name: 'Agenda do dia' });
  const card = agenda.getByRole('listitem').filter({ hasText: 'Reunião com DIACI' });
  await expect(card).toContainText('Refeitório universitário E2E');
  await expect(page.getByRole('region', { name: 'Fechar o dia' })).toContainText('Prof. Fulano');
  await expect(page.getByRole('region', { name: 'Para decidir hoje' })).toContainText('Prioridade do dia');
  await expect(page.getByRole('region', { name: 'Para decidir hoje' })).toContainText('Decisão urgente E2E');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/meu-dia.png', fullPage: true });

  // A página rola (o painel não rola a janela: cada tela tem a própria área de rolagem)
  await page.setViewportSize({ width: 1280, height: 500 });
  const scroller = page.getByTestId('meu-dia-scroll');
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 2000);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole('region', { name: 'O que a equipe mexeu' })).toBeInViewport();
});

test('registrar a reunião conclui a etapa e guarda a ata na ação', async ({ page }) => {
  await page.goto('/acesso#' + directorLink.split('#')[1]);
  await expect(page).toHaveURL(/\/admin\/hoje$/);
  const card = page.getByRole('region', { name: 'Agenda do dia' }).getByRole('listitem').filter({ hasText: 'Reunião com DIACI' });
  await card.getByRole('button', { name: 'Registrar resultado' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registrar reunião com DIACI' });
  await dialog.getByLabel('O que foi decidido (ata)').fill('DIACI vai levantar o orçamento do refeitório até dia 10.');
  await expect(dialog.getByRole('checkbox', { name: /Refeitório universitário E2E/ })).toBeChecked();
  await expect(dialog).toContainText('conclui “Reunião com a DIACI”');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/registrar.png' });
  await dialog.getByRole('button', { name: 'Registrar' }).click();
  await expect(page.getByText('Reunião registrada · 1 etapa concluída · ata em 1 ação')).toBeVisible();
  await expect(card).toContainText('DIACI vai levantar o orçamento');
  await expect(card.getByRole('button', { name: 'Registrar resultado' })).toHaveCount(0);

  const list = await (await page.request.get('/api/admin/tasks')).json();
  const code = list.find((t: { title: string }) => t.title === 'Refeitório universitário E2E').code;
  await page.goto('/admin/tarefa/ITA-' + code);
  const modal = page.getByRole('dialog');
  await expect(modal.getByText('DIACI vai levantar o orçamento do refeitório até dia 10.')).toBeVisible();
});

test('lista pessoal: só o dono vê', async ({ page, browser }) => {
  await page.goto('/acesso#' + directorLink.split('#')[1]);
  await expect(page).toHaveURL(/\/admin\/hoje$/);
  const personal = page.getByRole('region', { name: 'Pessoal' });
  await personal.getByLabel('Novo lembrete pessoal').fill('Ligar para o dentista');
  await personal.getByLabel('Novo lembrete pessoal').press('Enter');
  await expect(personal.getByText('Ligar para o dentista')).toBeVisible();
  await personal.getByLabel('Concluir: Ligar para o dentista').check();
  await expect(personal.getByText('Ligar para o dentista')).toHaveClass(/line-through/);

  const { ctx, page: other } = await master(browser);
  await other.goto('/admin/hoje');
  await expect(other.getByRole('region', { name: 'Pessoal' })).toBeVisible();
  await expect(other.getByText('Ligar para o dentista')).toHaveCount(0);
  // a equipe não é redirecionada: abre no quadro
  await other.goto('/admin/');
  await expect(other.getByRole('heading', { name: 'Quadro de projetos' })).toBeVisible();
  await ctx.close();
});
