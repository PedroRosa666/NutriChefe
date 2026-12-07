import { expect, test } from '@playwright/test';
import { openAs, toast } from './helpers';

// Conferências do lote de 30/11 que só existiam à mão (ESTADO, "Conferir depois do lote de 30/11").

// O banco barra envio de arquivo pela demonstração (política "Demo visitors do not upload"): o formulário
// mostrava "Enviar foto" e, ao usar, o texto técnico do banco em inglês. O envio de quem não é demonstração
// é conferido no banco (políticas de recipe-images), não aqui.
test('nutricionista da demonstração: formulário de receita sem "Enviar foto" (só o link)', async ({ browser }) => {
  const nutri = await openAs(browser, 'nutri');
  const page = nutri.page;
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar receita' }).first().click();
  const dialog = page.getByRole('dialog').last();
  await expect(dialog.getByRole('heading', { name: 'Criar nova receita' })).toBeVisible();
  await expect(dialog.locator('input[type="url"]').first()).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Enviar foto' })).toHaveCount(0);
  expect(nutri.errors).toEqual([]);
  await nutri.context.close();
});

test('paciente com código de convite errado vê "Código inválido" (contrato 7)', async ({ browser }) => {
  const patient = await openAs(browser, 'patient', { width: 390, height: 844 });
  const page = patient.page;
  // A demonstração esconde o campo de código (o par já está ligado). Só essa marca é simulada:
  // o resgate vai ao banco de verdade, que conta a tentativa e devolve vazio.
  await page.route(/\/rest\/v1\/rpc\/my_premium/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, visitor: false } });
  });
  const redeem = page.waitForResponse(/\/rest\/v1\/rpc\/redeem_nutritionist_invite/);
  await page.goto('/perfil?convite=ERRADO1');
  await page.getByRole('checkbox').filter({ hasNot: page.locator('[disabled]') }).first().check();
  await page.getByRole('button', { name: 'Conectar' }).click();
  const res = await redeem;
  expect(res.status()).toBe(200);
  expect(await res.json()).toBeNull();
  await expect(toast(page).filter({ hasText: 'Código inválido, expirado ou já usado.' })).toBeVisible();
  await expect(page.getByText('Algo deu errado')).toHaveCount(0);
  expect(patient.errors).toEqual([]);
  await patient.context.close();
});
