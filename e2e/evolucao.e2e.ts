import { expect, test } from '@playwright/test';
import { openAs, openPatient, toast } from './helpers';

test.describe('evolução', () => {
  test('nota interna fica só com o nutricionista; orientação compartilhada chega ao paciente', async ({ browser }) => {
    const stamp = Date.now();
    const internal = `E2E interna ${stamp}`;
    const shared = `E2E orientação ${stamp}`;

    const nutri = await openAs(browser, 'nutri');
    await openPatient(nutri.page, 'history');
    const box = nutri.page.getByRole('textbox', { name: 'Nova nota de evolução' });

    await box.fill(internal);
    await nutri.page.getByRole('button', { name: 'Finalizar', exact: true }).first().click();
    await expect(toast(nutri.page).filter({ hasText: 'Nota finalizada' })).toBeVisible();
    await expect(nutri.page.getByText(internal)).toBeVisible();

    await box.fill(shared);
    await nutri.page.getByLabel('Eu e o paciente (orientação)').check();
    await nutri.page.getByRole('button', { name: 'Finalizar', exact: true }).first().click();
    await nutri.page.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await expect(toast(nutri.page).filter({ hasText: 'Orientação enviada' })).toBeVisible();
    expect(nutri.errors).toEqual([]);
    await nutri.context.close();

    const patient = await openAs(browser, 'patient', { width: 390, height: 844 });
    await patient.page.goto('/evolucao');
    await expect(patient.page.getByRole('heading', { name: 'Seu acompanhamento' })).toBeVisible();
    await expect(patient.page.getByText(shared)).toBeVisible();
    await expect(patient.page.getByText(internal)).toHaveCount(0);
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });
});
