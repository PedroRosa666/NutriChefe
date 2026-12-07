import { expect, test } from '@playwright/test';

// Logo depois de uma publicação, por alguns segundos, a página nova pede arquivos que ainda não chegaram
// a todos os servidores (visto em 07/12: falhas ~2 min depois de cada push). O app tenta de novo, com
// espera, em vez de mostrar "Algo deu errado".
test('arquivo da tela indisponível por alguns segundos: a receita abre sem a tela de erro', async ({ browser }) => {
  test.setTimeout(90_000);
  const home = await browser.newContext();
  const first = await home.newPage();
  await first.goto('/');
  const recipe = await first.locator('a[href^="/receita/"]').first().getAttribute('href');
  await home.close();
  expect(recipe).toBeTruthy();

  // Sem service worker: senão a segunda tentativa vem do cache dele e não passa pela rota.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  // Janela de publicação simulada: o arquivo falha nos primeiros 6 s depois do primeiro pedido.
  let since = 0;
  let failures = 0;
  await page.route(/\/assets\/RecipePage-[^/]+\.js$/, (route) => {
    since ||= Date.now();
    if (Date.now() - since < 6_000) {
      failures += 1;
      return route.abort('failed');
    }
    return route.continue();
  });
  await page.goto(recipe!);
  await expect(page.getByRole('dialog').getByRole('heading', { level: 1 })).toBeVisible({ timeout: 45_000 });
  expect(failures).toBeGreaterThanOrEqual(2);
  await expect(page.getByText('Algo deu errado')).toHaveCount(0);
  await context.close();
});
