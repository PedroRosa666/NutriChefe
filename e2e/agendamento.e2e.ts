import { expect, test } from '@playwright/test';
import { openAs, toast } from './helpers';

// AGEN B: nutricionista configura horários; paciente pede um horário livre; nutricionista aceita e a
// consulta aparece para o paciente. Roda de novo na mesma demonstração (só completa o que falta).
test.describe('agendamento', () => {
  test('horários de atendimento; paciente pede; nutricionista aceita (AGEN B)', async ({ browser }) => {
    const nutri = await openAs(browser, 'nutri');
    // Horários de atendimento ficam na Agenda (Painel → Agenda → aba Horários de atendimento).
    await nutri.page.goto('/perfil?tab=agenda');
    await nutri.page.getByRole('tab', { name: /Horários de atendimento/ }).click();
    await expect(nutri.page).toHaveURL(/secao=horarios/);
    const settings = nutri.page.locator('#horarios-atendimento');
    await expect(settings.getByRole('heading', { name: 'Horários de atendimento' })).toBeVisible();

    const accepting = settings.getByRole('switch', { name: /Receber pedidos de consulta/ });
    if (!(await accepting.isChecked())) await accepting.check();
    // Dias sem atendimento ganham 09:00–12:00.
    for (let i = 0; i < 7 && (await settings.getByText('Sem atendimento').count()) > 0; i++) {
      const row = settings.getByText('Sem atendimento').first().locator('xpath=ancestor::li[1]');
      await row.getByRole('button', { name: /Adicionar horário/ }).click();
    }
    // Cada faixa mostra o que vira (prévia igual à regra do banco) e a mudança fica marcada até salvar.
    await expect(settings.getByText(/\d+ consultas?: \d{2}:\d{2}/).first()).toBeVisible();
    await settings.getByRole('button', { name: 'Salvar horários' }).click();
    await expect(toast(nutri.page).filter({ hasText: 'Horários salvos' })).toBeVisible();
    // Salvo: sem "Alterações não salvas" e o paciente já vê os horários.
    await expect(settings.getByText(/horários livres para pedir agora/)).toBeVisible();
    expect(nutri.errors).toEqual([]);

    // Paciente: pede o primeiro horário livre. Pedido aberto de uma rodada anterior: desiste antes.
    const patient = await openAs(browser, 'patient', { width: 390, height: 844 });
    await patient.page.goto('/perfil');
    const card = patient.page.locator('#pedir-consulta');
    await expect(card).toBeVisible();
    const withdraw = card.getByRole('button', { name: 'Desistir do pedido' });
    if (await withdraw.isVisible()) {
      await withdraw.click();
      await patient.page.locator('[role=alertdialog]').getByRole('button', { name: 'Confirmar' }).click();
      await expect(toast(patient.page).filter({ hasText: 'Pedido cancelado' })).toBeVisible();
    }
    await card.getByRole('button', { name: 'Escolher horário' }).click();
    const firstTime = card.getByRole('group', { name: 'Horário' }).getByRole('button').first();
    await firstTime.click();
    await expect(firstTime).toHaveAttribute('aria-pressed', 'true');
    await card.getByLabel('Observação (opcional)').fill('Teste automático');
    await card.getByRole('button', { name: 'Enviar pedido' }).click();
    await expect(toast(patient.page).filter({ hasText: 'Pedido enviado' })).toBeVisible();
    await expect(card.getByText(/Aguardando .* aceitar/)).toBeVisible();
    await expect(card.getByText('O horário ainda não está reservado.')).toBeVisible();

    // Nutricionista: o pedido aparece no Painel; aceitar cria a consulta.
    await nutri.page.goto('/perfil');
    const requests = nutri.page.getByRole('region', { name: /Pedidos de consulta/ });
    await expect(requests).toBeVisible();
    await requests.getByText('Teste automático').first().locator('xpath=ancestor::li[1]').getByRole('button', { name: 'Aceitar' }).click();
    await expect(toast(nutri.page).filter({ hasText: 'Consulta marcada' })).toBeVisible();
    // Do Painel para a Agenda: a semana aparece com o contador de consultas.
    await nutri.page.getByRole('link', { name: 'Ver agenda' }).first().click();
    await expect(nutri.page.getByRole('heading', { name: 'Agenda', exact: true, level: 2 })).toBeVisible();
    await expect(nutri.page.getByText(/^\d+ consultas?$/).first()).toBeVisible();
    expect(nutri.errors).toEqual([]);
    await nutri.context.close();

    // Paciente: o pedido some e a consulta aparece nas próximas consultas.
    await patient.page.reload();
    await expect(patient.page.locator('#proximas-consultas')).toBeVisible();
    await expect(card.getByText(/Aguardando .* aceitar/)).toHaveCount(0);
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });
});
