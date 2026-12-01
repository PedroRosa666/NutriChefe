import { expect, test } from '@playwright/test';
import { openAs, openPatient, toast } from './helpers';

test.describe('check-in', () => {
  test('nutricionista liga; paciente responde parte; nutricionista revisa com orientação', async ({ browser }) => {
    const stamp = Date.now();
    const answer = `E2E deu certo ${stamp}`;
    const guidance = `E2E orientação do check-in ${stamp}`;
    const send = /^Enviar( correção)?$/;

    // Liga (ou mantém ligado) o check-in semanal.
    const nutri = await openAs(browser, 'nutri');
    await openPatient(nutri.page, 'checkins');
    await expect(nutri.page.getByRole('heading', { name: 'Check-ins periódicos' })).toBeVisible();
    const turnOn = nutri.page.getByRole('button', { name: 'Ligar check-ins' });
    if (await turnOn.isVisible()) {
      await turnOn.click();
      await expect(toast(nutri.page).filter({ hasText: 'Check-ins atualizados' })).toBeVisible();
    }
    expect(nutri.errors).toEqual([]);

    // Paciente: a tarefa aparece nas próximas ações do Meu dia. Se a demonstração foi reaproveitada e o check-in do
    // período já foi enviado, abre o enviado e manda uma correção (mesmo caminho de revisão).
    const patient = await openAs(browser, 'patient', { width: 390, height: 844 });
    await patient.page.goto('/perfil');
    const task = patient.page.getByRole('link', { name: /Responder o check-in/ }).first();
    if (await task.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
      await task.click();
    } else {
      await patient.page.goto('/checkin');
      await patient.page.locator('li button[aria-expanded]').first().click();
    }
    await expect(patient.page.getByRole('heading', { name: 'Check-ins', level: 1 })).toBeVisible();
    const form = patient.page.locator('form').filter({ has: patient.page.getByRole('button', { name: send }) }).first();
    await form.getByText('Bom', { exact: true }).first().click();
    await form.getByLabel(/O que deu certo\?/).fill(answer);
    await form.getByRole('button', { name: send }).click();
    await expect(toast(patient.page).filter({ hasText: 'Check-in enviado' })).toBeVisible();

    // Nutricionista: abre, lê e revisa com orientação.
    await nutri.page.reload();
    await nutri.page.getByRole('button', { name: /Enviado|Atualizado após revisão/ }).first().click();
    await expect(nutri.page.getByText(answer)).toBeVisible();
    await nutri.page.getByLabel('Orientação para o paciente (opcional)').fill(guidance);
    await nutri.page.getByRole('button', { name: 'Marcar como revisado' }).click();
    await expect(toast(nutri.page).filter({ hasText: 'Check-in revisado' })).toBeVisible();
    expect(nutri.errors).toEqual([]);
    await nutri.context.close();

    // Paciente vê a orientação junto do check-in.
    await patient.page.goto('/checkin');
    await expect(patient.page.getByText(guidance)).toBeVisible();
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });
});
