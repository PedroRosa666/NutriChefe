import { expect, test, type Page } from '@playwright/test';
import { openAs, openPatient, toast } from './helpers';

const pad = (n: number) => String(n).padStart(2, '0');
const dateIn = (days: number) => {
  const d = new Date(Date.now() + days * 86400000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Deixa a primeira consulta do paciente sem pedido aberto (a demonstração pode ter sido reaproveitada). */
async function clearOpenRequest(page: Page) {
  const box = page.locator('#proximas-consultas');
  for (const name of ['Desistir do pedido', 'Manter o horário atual']) {
    const button = box.getByRole('button', { name }).first();
    if (await button.isVisible()) {
      await button.click();
      await expect(toast(page).last()).toBeVisible();
    }
  }
}

test.describe('remarcação', () => {
  test('paciente pede; nutricionista propõe outro horário; paciente mantém o original (AGEN 01, 08, 09)', async ({ browser }) => {
    const patient = await openAs(browser, 'patient', { width: 390, height: 844 });
    await patient.page.goto('/perfil');
    const box = patient.page.locator('#proximas-consultas');
    await expect(box).toBeVisible();
    await clearOpenRequest(patient.page);
    const original = await box.locator('li').first().locator('p').first().innerText();

    // Pedido com motivo e um horário de preferência: a consulta continua no horário original.
    await box.getByRole('button', { name: 'Pedir remarcação' }).first().click();
    await box.getByLabel('Motivo (opcional)').selectOption('travel');
    await box.getByLabel('Data', { exact: true }).first().fill(dateIn(9));
    await box.getByLabel('Horário', { exact: true }).first().fill('15:00');
    await box.getByRole('button', { name: 'Enviar pedido' }).click();
    await expect(toast(patient.page).filter({ hasText: 'Pedido enviado' })).toBeVisible();
    await expect(box.getByText(/Remarcação pedida/)).toBeVisible();
    expect(await box.locator('li').first().locator('p').first().innerText()).toBe(original);

    // Nutricionista vê o pedido na ficha e propõe outro horário.
    const nutri = await openAs(browser, 'nutri');
    await openPatient(nutri.page, 'appointments');
    await expect(nutri.page.getByText(/pediu remarcação/)).toBeVisible();
    await nutri.page.getByRole('button', { name: 'Propor outro horário' }).click();
    await nutri.page.getByLabel('Data', { exact: true }).last().fill(dateIn(10));
    await nutri.page.getByLabel('Horário', { exact: true }).last().fill('16:00');
    await nutri.page.getByRole('button', { name: 'Enviar proposta' }).click();
    await expect(toast(nutri.page).filter({ hasText: 'Proposta enviada' })).toBeVisible();
    await expect(nutri.page.getByText(/Aguardando .* confirmar/)).toBeVisible();
    expect(nutri.errors).toEqual([]);
    await nutri.context.close();

    // Paciente: a proposta aparece nas próximas ações e no cartão; manter o horário original.
    await patient.page.reload();
    await expect(patient.page.getByRole('link', { name: /Confirmar novo horário da consulta/ })).toBeVisible();
    await box.getByRole('button', { name: 'Manter o horário atual' }).click();
    await expect(toast(patient.page).filter({ hasText: 'Horário atual mantido' })).toBeVisible();
    expect(await box.locator('li').first().locator('p').first().innerText()).toBe(original);
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });
});
