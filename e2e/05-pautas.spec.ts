import { expect, test, type Page } from '@playwright/test';
import { MASTER_KEY } from './playwright.config';

/** Pautas e relatórios: pauta de acompanhamento automática, relatório mensal editável, pauta por setor e análise. */
test.describe.configure({ mode: 'serial' });

const H = { 'X-CIM-Admin': '1' };
const TEMA = 'Tema Pauta E2E';

async function enter(page: Page) {
  await page.goto(`/acesso#${MASTER_KEY}`);
  await expect(page).toHaveURL(/\/admin\/?$/);
}

test('prepara ações com reunião marcada', async ({ page }) => {
  await enter(page);
  for (const title of ['Pauta E2E · reforma do telhado', 'Pauta E2E · compra de cadeiras']) {
    const r = await page.request.post('/api/admin/tasks', { data: { title, category: TEMA, status: 'em_analise', priority: 'mais_alta' }, headers: H });
    expect(r.ok()).toBeTruthy();
    const { id } = await r.json();
    const s = await page.request.post(`/api/admin/tasks/${id}/subtasks`, { data: { title: 'Reunião com a DIACI' }, headers: H });
    expect(s.ok()).toBeTruthy();
  }
});

test('pauta de acompanhamento sai pronta, agrupada pelos temas do painel', async ({ page }) => {
  await enter(page);
  await page.getByRole('link', { name: 'Pautas e relatórios' }).click();
  await expect(page.getByRole('heading', { name: 'Pautas e relatórios' })).toBeVisible();
  const doc = page.getByRole('article');
  await expect(doc.getByRole('heading', { name: /Reunião de Acompanhamento do Plano de Gestão/ })).toBeVisible();
  await expect(doc.getByText('Pauta E2E · reforma do telhado')).toBeVisible();
  await expect(doc.getByText(TEMA)).toBeVisible();
  await expect(doc.getByText('Agenda de reuniões com setores')).toBeVisible();
  await expect(doc.getByText(/DIACI/).first()).toBeVisible();
  await expect(doc.getByText('Rotina mensal')).toBeVisible();
  await expect(page.getByRole('button', { name: /Imprimir/ })).toBeEnabled();
});

test('equipe e apoio administrativo aparecem no documento', async ({ page }) => {
  await enter(page);
  await page.goto('/admin/pautas?aba=acomp');
  await page.getByText('Equipe e apoio administrativo').click();
  await page.getByLabel(/Responsável/).fill('Fulana de Tal (bolsista)');
  await page.getByLabel(/Apoio administrativo/).fill('Agendar reuniões com os setores');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Equipe salva')).toBeVisible();
  await expect(page.getByRole('article').getByText('Agendar reuniões com os setores')).toBeVisible();
  await expect(page.getByRole('article').getByText(/Fulana de Tal/)).toBeVisible();
});

test('relatório mensal já vem redigido, pode ser editado e volta ao automático', async ({ page }) => {
  await enter(page);
  await page.goto('/admin/pautas?aba=mensal');
  const doc = page.getByRole('article').nth(1);
  await expect(page.getByRole('article').first().getByText('Relatório de Atividades')).toBeVisible(); // capa
  await expect(page.getByRole('article').first().getByText('Fulana de Tal (bolsista)')).toBeVisible();
  await expect(doc.getByRole('heading', { name: 'Apresentação' })).toBeVisible();
  await expect(doc.getByRole('heading', { name: 'Principais avanços e encaminhamentos' })).toBeVisible();
  await expect(doc.getByRole('columnheader', { name: 'Total de ações' })).toBeVisible();

  const ap = page.getByLabel('Apresentação');
  await ap.fill('Texto escrito por mim no relatório.');
  await page.getByRole('button', { name: 'Salvar textos' }).click();
  await expect(page.getByText('Textos salvos')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('article').nth(1).getByText('Texto escrito por mim no relatório.')).toBeVisible();
  await page.getByRole('button', { name: 'Voltar ao texto automático' }).click();
  await expect(page.getByText('Textos salvos')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('article').nth(1).getByText('Texto escrito por mim no relatório.')).toHaveCount(0);
});

test('pauta por setor junta as ações com “Reunião com a DIACI”', async ({ page }) => {
  await enter(page);
  await page.goto('/admin/pautas?aba=setor&setor=DIACI');
  const doc = page.getByRole('article');
  await expect(doc.getByText('Pauta E2E · reforma do telhado')).toBeVisible();
  await expect(doc.getByText('Pauta E2E · compra de cadeiras')).toBeVisible();
});

test('pauta da DIACI traz as ações do assunto dela sem citar a sigla e inclui com um clique', async ({ page }) => {
  await enter(page);
  const r = await page.request.post('/api/admin/tasks', { data: { title: 'Pauta E2E · reserva de espaços do auditório', category: TEMA, priority: 'alta' }, headers: H });
  expect(r.ok()).toBeTruthy();
  await page.goto('/admin/pautas?aba=setor&setor=DIACI');
  const doc = page.getByRole('article');
  await expect(doc.getByText(/Outros assuntos que cabem a DIACI/)).toBeVisible();
  const item = doc.getByRole('listitem').filter({ hasText: 'Pauta E2E · reserva de espaços do auditório' });
  await expect(item).toBeVisible();
  await expect(item.getByText(/tema:/)).toBeVisible();
  await item.getByRole('button', { name: 'Incluir' }).click();
  await expect(page.getByText('Ação incluída na pauta')).toBeVisible();
  // agora é item da pauta (com a subtarefa) e some das sugestões
  await expect(doc.getByText('Reunião com a DIACI').first()).toBeVisible();
  await expect(doc.getByRole('listitem').filter({ hasText: 'Pauta E2E · reserva de espaços do auditório' }).getByRole('button', { name: 'Incluir' })).toHaveCount(0);
});

test('análise por prioridade lista as ações em análise com prioridade altíssima', async ({ page }) => {
  await enter(page);
  await page.goto('/admin/pautas?aba=analise');
  await expect(page.getByRole('article').getByText('Pauta E2E · reforma do telhado')).toBeVisible();
});

test('limpeza', async ({ page }) => {
  await enter(page);
  const list = await (await page.request.get('/api/admin/tasks')).json();
  for (const t of list.filter((x: { title: string }) => x.title.startsWith('Pauta E2E'))) {
    expect((await page.request.delete(`/api/admin/tasks/${t.id}`, { headers: H })).ok()).toBeTruthy();
  }
});
