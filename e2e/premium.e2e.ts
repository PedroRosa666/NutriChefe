import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

// Premium Nutricionista no momento certo (07/12): /premium própria, convite só para quem não tem.
test.describe('premium do nutricionista', () => {
  test('demonstração não vê convite; /premium diz que já tem', async ({ browser }) => {
    const nutri = await openAs(browser, 'nutri');
    await nutri.page.goto('/perfil');
    await expect(nutri.page.getByRole('heading', { name: /Nutricionista!/ })).toBeVisible();
    await expect(nutri.page.getByRole('link', { name: 'Premium Nutricionista' })).toHaveCount(0);
    await nutri.page.goto('/premium');
    await expect(nutri.page.getByRole('heading', { level: 1, name: 'Você já tem o Premium Nutricionista' })).toBeVisible();
    expect(nutri.errors).toEqual([]);
    await nutri.context.close();
  });

  test('nutricionista sem o Premium: coroa e Painel levam à página, com o recurso de origem no topo', async ({ browser }) => {
    const nutri = await openAs(browser, 'nutri');
    // Conta grátis simulada (a demonstração tem tudo liberado).
    await nutri.page.route('**/rest/v1/rpc/my_premium', (r) =>
      r.fulfill({ json: { ai: false, nutritionist_pro: false, active_patients: 2, free_patient_limit: 5, admin: false, demo: false, visitor: false } }));
    await nutri.page.goto('/perfil');
    await expect(nutri.page.getByRole('link', { name: 'Premium Nutricionista' }).first()).toBeVisible();
    await nutri.page.goto('/premium?de=checkins');
    await expect(nutri.page.getByRole('heading', { level: 1 })).toHaveText(/Menos tempo em planilha/);
    await expect(nutri.page.getByText('Foi isto que trouxe você aqui')).toBeVisible();
    await expect(nutri.page.getByRole('heading', { level: 2, name: 'Check-ins periódicos' })).toBeVisible();
    await expect(nutri.page.getByRole('button', { name: /Assinar o Premium|Em breve/ })).toBeVisible();
    expect(nutri.errors).toEqual([]);
    await nutri.context.close();
  });

  test('paciente em /premium vai para a venda dele', async ({ browser }) => {
    const patient = await openAs(browser, 'patient');
    await patient.page.goto('/premium');
    await expect(patient.page).toHaveURL(/\/mentoria-ia/);
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });
});
