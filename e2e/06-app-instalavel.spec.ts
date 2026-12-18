import { expect, test } from '@playwright/test';
import { MASTER_KEY } from './playwright.config';

/** O painel pode ser instalado como app (janela própria); o site público não anuncia nada disso. */
test('o navegador reconhece o painel como app instalável', async ({ page }) => {
  await page.goto(`/acesso#${MASTER_KEY}`);
  await expect(page).toHaveURL(/\/admin\/?$/);
  await expect(page.getByRole('heading', { name: 'Quadro de projetos' })).toBeVisible();

  const manifest = page.locator('link[rel="manifest"]');
  await expect(manifest).toHaveAttribute('href', '/admin/manifest.webmanifest');

  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = (await cdp.send('Page.getInstallabilityErrors' as never)) as { installabilityErrors: { errorId: string }[] };
  // Sem service worker, o Chrome atual não exige um; qualquer outro erro (ícone, escopo, nome) aparece aqui.
  expect(installabilityErrors.filter((e) => e.errorId !== 'no-matching-service-worker')).toEqual([]);

  const app = (await cdp.send('Page.getAppManifest' as never)) as { url: string; errors: { message: string }[]; data?: string };
  expect(app.errors).toEqual([]);
  expect(JSON.parse(app.data ?? '{}').display).toBe('standalone');
});

test('o site público não anuncia app nenhum', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
  const res = await page.request.get('/admin/manifest.webmanifest');
  expect(await res.text()).toContain('<div id="root">'); // mesma resposta de qualquer URL desconhecida
});
