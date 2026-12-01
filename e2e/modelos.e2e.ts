import { expect, test, type Page } from '@playwright/test';
import { openAs, openPatient, toast } from './helpers';

/** kcal de cada dia nos botões do editor (Seg..Dom); 0 quando o dia está vazio ("—"). */
const dayKcal = (page: Page) =>
  page.locator('button').evaluateAll((els) =>
    els
      .map((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim())
      .flatMap((t) => (/^(Seg|Ter|Qua|Qui|Sex|Sáb|Dom)\b/.test(t) && /kcal|—/.test(t) ? [Number(t.match(/(\d+) kcal/)?.[1] ?? 0)] : [])),
  );

// MOD: salvar um dia como modelo de dia, montar a semana com ele (substituindo) e descartar sem salvar.
test.describe('modelos de plano', () => {
  test('modelo de dia vira semana montada só nos dias escolhidos (MOD 04); rascunho cheio pede substituir ou acrescentar', async ({ browser }) => {
    const { page, errors, context } = await openAs(browser, 'nutri', { width: 1400, height: 1000 });
    await openPatient(page, 'plan');
    await page.getByRole('button', { name: 'Editar' }).first().click();
    await expect(page.getByRole('button', { name: /Preencher plano/ })).toBeVisible();
    await expect(page.getByText(/\d+ kcal/).first()).toBeVisible();
    const before = await dayKcal(page);
    expect(before.filter(Boolean).length).toBeGreaterThan(0);

    await page.getByRole('button', { name: /Preencher plano/ }).click();
    await page.getByRole('menuitem', { name: /Modelos/ }).or(page.locator('[role=menu] button', { hasText: 'Modelos' })).first().click();

    // Salva o dia aberto como modelo de dia, sem as observações (padrão).
    const name = `E2E dia ${Date.now()}`;
    await page.getByRole('button', { name: 'Salvar como modelo' }).click();
    await page.getByRole('radio', { name: /modelo de dia/ }).check();
    const notes = page.getByRole('checkbox', { name: /Levar as observações/ });
    if (await notes.count()) await expect(notes).not.toBeChecked();
    await page.getByLabel('Nome do modelo').fill(name);
    await page.getByRole('button', { name: 'Salvar modelo' }).click();
    await expect(toast(page).filter({ hasText: 'Modelo salvo' })).toBeVisible();

    // Semana: o modelo só na segunda e na quarta.
    const week = page.getByRole('group', { name: /Montar a semana com modelos de dia/ });
    await week.locator('label', { hasText: 'Segunda' }).locator('select').selectOption({ label: name });
    await week.locator('label', { hasText: 'Quarta' }).locator('select').selectOption({ label: name });
    await week.getByRole('button', { name: 'Montar semana' }).click();

    // O rascunho já tem cardápio: nada some sem escolher.
    const choice = page.getByRole('group', { name: 'O rascunho já tem um cardápio' });
    await expect(choice).toBeVisible();
    await choice.getByRole('button', { name: 'Substituir' }).click();
    await expect(toast(page).filter({ hasText: 'Modelo aplicado' })).toBeVisible();

    const after = await dayKcal(page);
    expect(after[0]).toBeGreaterThan(0);
    expect(after[2]).toBe(after[0]);
    expect([after[1], after[3], after[4], after[5], after[6]]).toEqual([0, 0, 0, 0, 0]);

    // Não salva o plano: descarta. Apaga o modelo de teste.
    const confirm = page.locator('[role=alertdialog]');
    await page.getByRole('button', { name: 'Cancelar' }).last().click();
    if (await confirm.isVisible()) await confirm.getByRole('button', { name: 'Confirmar' }).click();
    await page.getByRole('button', { name: 'Editar' }).first().click();
    await page.getByRole('button', { name: /Preencher plano/ }).click();
    await page.locator('[role=menu] button', { hasText: 'Modelos' }).first().click();
    await page.getByRole('button', { name: `Excluir modelo: ${name}` }).first().click();
    await confirm.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText(name)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancelar' }).last().click();
    if (await confirm.isVisible()) await confirm.getByRole('button', { name: 'Confirmar' }).click();
    expect(errors).toEqual([]);
    await context.close();
  });
});
