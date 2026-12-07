import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { NUTRI_STATE, PATIENT_STATE } from './helpers';

// Varredura de acessibilidade (frente 5, 13/12): WCAG 2 A/AA nas telas principais, claro e escuro.
// Falha com violações "serious" ou "critical"; a mensagem lista regra, quantas vezes e um seletor.
type Who = 'visitor' | 'patient' | 'nutri';
const SCREENS: { name: string; who: Who; path: string; ready: (p: Page) => Promise<unknown> }[] = [
  { name: 'Home', who: 'visitor', path: '/', ready: (p) => p.getByRole('heading', { level: 1 }).first().waitFor() },
  { name: 'Receita', who: 'visitor', path: 'RECEITA', ready: (p) => p.getByRole('dialog').getByRole('heading', { level: 1 }).waitFor() },
  { name: 'Login', who: 'visitor', path: '/login', ready: (p) => p.getByRole('dialog').waitFor() },
  { name: '404', who: 'visitor', path: '/pagina-que-nao-existe', ready: (p) => p.getByRole('heading', { level: 1 }).waitFor() },
  { name: 'Meu dia', who: 'patient', path: '/perfil', ready: (p) => p.getByRole('heading', { name: /Paciente!/ }).waitFor() },
  { name: 'Diário', who: 'patient', path: '/perfil?tab=nutrition', ready: (p) => p.waitForLoadState('networkidle') },
  { name: 'Plano', who: 'patient', path: '/perfil?tab=plan', ready: (p) => p.waitForLoadState('networkidle') },
  { name: 'Painel', who: 'nutri', path: '/perfil', ready: (p) => p.waitForLoadState('networkidle') },
  { name: 'Pacientes', who: 'nutri', path: '/perfil?tab=patients', ready: (p) => p.getByText('Paciente Demo').first().waitFor() },
  { name: 'Agenda', who: 'nutri', path: '/perfil?tab=agenda', ready: (p) => p.waitForLoadState('networkidle') },
  { name: 'Premium', who: 'nutri', path: '/premium', ready: (p) => p.getByRole('heading', { level: 1 }).waitFor() },
];

async function open(browser: Browser, who: Who, scheme: 'light' | 'dark') {
  const storageState = who === 'nutri' ? NUTRI_STATE : who === 'patient' ? PATIENT_STATE : undefined;
  const context = await browser.newContext({ storageState, viewport: { width: 1280, height: 900 }, locale: 'pt-BR', colorScheme: scheme });
  return { context, page: await context.newPage() };
}

async function firstRecipePath(browser: Browser) {
  const { context, page } = await open(browser, 'visitor', 'light');
  await page.goto('/');
  const href = await page.locator('a[href^="/receita/"]').first().getAttribute('href').catch(() => null);
  if (href) { await context.close(); return href; }
  await page.locator('.surface.lift').first().click();
  await page.waitForURL(/\/receita\//);
  const path = new URL(page.url()).pathname;
  await context.close();
  return path;
}

test.describe('acessibilidade', () => {
  test.describe.configure({ timeout: 240_000 });
  for (const scheme of ['light', 'dark'] as const) {
    test(`telas principais sem violação grave (${scheme === 'light' ? 'claro' : 'escuro'})`, async ({ browser }) => {
      const recipe = await firstRecipePath(browser);
      const problems: string[] = [];
      for (const s of SCREENS) {
        const { context, page } = await open(browser, s.who, scheme);
        await page.goto(s.path === 'RECEITA' ? recipe : s.path);
        await s.ready(page);
        await page.waitForTimeout(600);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        for (const v of violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) {
          problems.push(`${s.name}: ${v.id} ×${v.nodes.length} (${v.nodes[0]?.target.join(' ')})`);
        }
        await context.close();
      }
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }

  test('um título principal visível na receita e na Mentoria IA', async ({ browser }) => {
    const recipe = await firstRecipePath(browser);
    const { context, page } = await open(browser, 'visitor', 'light');
    await page.goto(recipe);
    await expect(page.getByRole('dialog').getByRole('heading', { level: 1 })).toHaveCount(1);
    await context.close();
    const patient = await open(browser, 'patient', 'light');
    await patient.page.goto('/mentoria-ia');
    await expect(patient.page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await patient.context.close();
  });
});
