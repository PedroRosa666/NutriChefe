import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

// Onde travam (07/12): o coletor de falhas anota chamadas que falham e nunca atrapalha a tela,
// mesmo quando o próprio registro é recusado.
test('coletor recusado: a tela segue funcionando e as falhas são enviadas sem texto', async ({ browser }) => {
  const patient = await openAs(browser, 'patient');
  const page = patient.page;
  const sent: unknown[] = [];
  await page.route('**/rest/v1/rpc/log_operation_failures', async (route) => {
    sent.push(JSON.parse(route.request().postData() ?? '{}'));
    await route.fulfill({ status: 500, json: { message: 'down' } });
  });
  // Uma leitura do Meu dia falhando (avisos do sino).
  await page.route('**/rest/v1/notifications**', (route) => route.fulfill({ status: 500, json: { message: 'Ana Souza secreta' } }));

  await page.goto('/perfil');
  await expect(page.getByRole('heading', { name: /Paciente!/ })).toBeVisible();
  // Força o envio do lote (o app envia a cada 15 s, ao sair e ao voltar a conexão).
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => sent.length, { timeout: 10_000 }).toBeGreaterThan(0);

  const events = (sent[0] as { p_events: Record<string, unknown>[] }).p_events;
  const failure = events.find((e) => e.operation === 'get notifications');
  expect(failure).toMatchObject({ screen: '/perfil', kind: 'http_500', status: 500, role: 'client' });
  // Nada do texto do erro vai para o registro.
  expect(JSON.stringify(sent)).not.toContain('Ana Souza');
  // Só os avisos da própria falha simulada (500 e o log da tela); nenhum erro de página.
  expect(patient.errors.filter((e) => !/status of 500|Error loading notifications/.test(e))).toEqual([]);
  await patient.context.close();
});
