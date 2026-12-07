import { expect, test } from '@playwright/test';
import { openAs, openPatient, toast } from './helpers';

test.describe('anamnese', () => {
  test('paciente envia; nutricionista vê o enviado e revisa', async ({ browser }) => {
    // Paciente: troca a resposta do sono (cada execução muda, para sempre haver o que enviar).
    const patient = await openAs(browser, 'patient', { width: 390, height: 844 }, 'block');
    // A página lê a anamnese mais de uma vez ao abrir (a sessão atualiza o usuário). Uma leitura que chega
    // depois do toque, com os mesmos dados, não pode apagar a resposta marcada (o teste oscilava assim).
    let reads = 0;
    let late = 0;
    await patient.page.route(/\/rest\/v1\/anamnesis_drafts\?/, async (route) => {
      reads += 1;
      if (reads >= 2) {
        late += 1;
        await new Promise((r) => setTimeout(r, 2_000));
        await route.continue();
        late -= 1;
        return;
      }
      await route.continue();
    });
    await patient.page.goto('/anamnese');
    await expect(patient.page.getByRole('heading', { name: 'Anamnese' })).toBeVisible();
    const sevenEight = patient.page.getByRole('radio', { name: '7 a 8 h' });
    await sevenEight.waitFor();
    const choice = (await sevenEight.getAttribute('aria-checked')) === 'true' ? '5 a 6 h' : '7 a 8 h';
    await patient.page.getByRole('radio', { name: choice }).click();
    // As leituras atrasadas chegam depois do toque.
    await expect.poll(() => late, { timeout: 10_000 }).toBe(0);
    await patient.page.waitForTimeout(300);
    await expect(patient.page.getByRole('radio', { name: choice })).toHaveAttribute('aria-checked', 'true');
    await expect(patient.page.getByText('Alterações não salvas')).toBeVisible();
    await patient.page.getByRole('button', { name: /Enviar (ao nutricionista|atualização)/ }).click();
    await expect(toast(patient.page).filter({ hasText: 'Anamnese enviada' })).toBeVisible();
    // Primeiro envio: "Enviada"; reenvio de uma anamnese já revisada (mesma demonstração em outra rodada):
    // "Atualizada depois da revisão".
    await expect(patient.page.getByText(/^(Enviada|Atualizada depois da revisão)$/).first()).toBeVisible();
    expect(patient.errors).toEqual([]);
    await patient.context.close();

    // Nutricionista: aba Anamnese da ficha mostra a resposta enviada e marca como revisada.
    const nutri = await openAs(browser, 'nutri');
    await openPatient(nutri.page, 'anamnesis');
    await expect(nutri.page.getByRole('heading', { name: 'Respostas do paciente' })).toBeVisible();
    await expect(nutri.page.getByText(choice, { exact: true })).toBeVisible();
    await nutri.page.getByRole('button', { name: 'Marcar como revisada' }).click();
    await expect(toast(nutri.page).filter({ hasText: 'marcada como revisada' })).toBeVisible();
    await expect(nutri.page.getByText('Revisada', { exact: true }).first()).toBeVisible();
    expect(nutri.errors).toEqual([]);
    await nutri.context.close();
  });
});
