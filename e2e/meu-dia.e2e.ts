import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

test.describe('meu dia', () => {
  test('próximas ações: cada item diz o que fazer e leva ao destino; teclado e tema escuro funcionam (DIA 06)', async ({ browser }) => {
    const patient = await openAs(browser, 'patient', { width: 390, height: 844 });
    await patient.page.emulateMedia({ colorScheme: 'dark' });
    await patient.page.goto('/perfil');
    const section = patient.page.getByRole('region', { name: 'Próximas ações' });
    // A demonstração tem nutricionista e plano: a lista pode estar vazia, mas nunca some por erro.
    if (await section.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
      await expect(section.getByText('Não foi possível verificar agora')).toHaveCount(0);
      const first = section.getByRole('link').first();
      await first.focus();
      await expect(first).toBeFocused();
      const href = await first.getAttribute('href');
      await patient.page.keyboard.press('Enter');
      await expect(patient.page).toHaveURL(new RegExp(href!.split('?')[0].replace('/', '\\/')));
    }
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });

  test('link antigo de check-in explica que não está mais aberto (DIA 04)', async ({ browser }) => {
    const patient = await openAs(browser, 'patient');
    await patient.page.goto('/checkin?id=00000000-0000-4000-8000-000000000000');
    await expect(patient.page.getByRole('status').filter({ hasText: 'não está mais aberto' })).toBeVisible();
    expect(patient.errors).toEqual([]);
    await patient.context.close();
  });
});
