import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

// Descoberta de recursos (05/12): cartão "Comece por aqui" nos dois perfis e dica no momento certo.
// Cada teste abre um contexto novo: o que foi escondido aqui não vaza para os outros testes.
test.describe('descoberta de recursos', () => {
  test('paciente vê "Comece por aqui", esconde e continua escondido', async ({ browser }) => {
    const patient = await openAs(browser, 'patient', { width: 390, height: 844 });
    await patient.page.goto('/perfil');
    const card = patient.page.getByRole('region', { name: 'Comece por aqui' });
    await expect(card).toBeVisible();
    await expect(card.getByText(/\d de 6/)).toBeVisible();
    await card.getByRole('button', { name: 'Esconder' }).click();
    await expect(card).toHaveCount(0);
    await patient.page.reload();
    // Espera o Meu dia montar pelo topo (as "Próximas ações" somem quando a demonstração reaproveitada
    // já não tem pendência) e confere o cartão depois dos blocos carregarem.
    await expect(patient.page.getByRole('heading', { name: /Paciente!/ })).toBeVisible();
    await expect(patient.page.getByRole('heading', { name: 'Meu nutricionista' })).toBeVisible();
    await expect(patient.page.getByRole('region', { name: 'Comece por aqui' })).toHaveCount(0);
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });

  test('nutricionista vê "Comece por aqui" no Painel, no lugar de "Primeiros passos"', async ({ browser }) => {
    const nutri = await openAs(browser, 'nutri');
    await nutri.page.goto('/perfil');
    await expect(nutri.page.getByRole('region', { name: 'Comece por aqui' })).toBeVisible();
    await expect(nutri.page.getByText('Primeiros passos')).toHaveCount(0);
    expect(nutri.errors).toEqual([]);
    await nutri.context.close();
  });

  test('dica no diário some com "Entendi" e não volta', async ({ browser }) => {
    const patient = await openAs(browser, 'patient');
    await patient.page.goto('/perfil?tab=nutrition');
    const tip = patient.page.getByRole('note').filter({ hasText: /foto do prato/ });
    await expect(tip).toBeVisible();
    await tip.getByRole('button', { name: 'Entendi' }).click();
    await expect(tip).toHaveCount(0);
    await patient.page.reload();
    await expect(patient.page.getByRole('tab', { name: /Alimento|Receita/ }).first()).toBeVisible();
    await expect(patient.page.getByRole('note').filter({ hasText: /foto do prato/ })).toHaveCount(0);
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });
});
