import { describe, expect, it, vi } from 'vitest';
import { createFailureLog, makeTrackedFetch, type FailureEvent } from '../failure-log';

const BASE = 'https://x.supabase.co';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    raw: m,
  };
}

function setup(sendResult = true) {
  const sent: FailureEvent[][] = [];
  const storage = memoryStorage();
  const log = createFailureLog({
    send: async (events) => {
      sent.push(events);
      return sendResult;
    },
    storage,
    screen: () => '/perfil?tab=plan',
    role: () => 'client',
  });
  return { log, sent, storage };
}

describe('createFailureLog', () => {
  it('falhas iguais na mesma tela somam num evento só', async () => {
    const { log, sent } = setup();
    log.record({ operation: 'rpc:x', kind: 'network', status: null });
    log.record({ operation: 'rpc:x', kind: 'network', status: null });
    log.record({ operation: 'rpc:y', kind: 'http_500', status: 500 });
    await log.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual([
      { screen: '/perfil?tab=plan', operation: 'rpc:x', kind: 'network', status: null, role: 'client', count: 2 },
      { screen: '/perfil?tab=plan', operation: 'rpc:y', kind: 'http_500', status: 500, role: 'client', count: 1 },
    ]);
    expect(log.size()).toBe(0);
  });

  it('no máximo 50 eventos distintos por visita; o contador para em 100', () => {
    const { log } = setup();
    for (let i = 0; i < 60; i++) log.record({ operation: `rpc:op${i}`, kind: 'network', status: null });
    expect(log.size()).toBe(50);
    for (let i = 0; i < 150; i++) log.record({ operation: 'rpc:op0', kind: 'network', status: null });
    expect(log.size()).toBe(50);
  });

  it('sem conexão, guarda (até 50) e reenvia na próxima vez; depois limpa', async () => {
    const sentOk: FailureEvent[][] = [];
    let ok = false;
    const storage = memoryStorage();
    const log = createFailureLog({
      send: async (e) => {
        if (ok) sentOk.push(e);
        return ok;
      },
      storage,
      screen: () => '/',
      role: () => 'visitor',
    });
    log.record({ operation: 'rpc:a', kind: 'network', status: null });
    await log.flush();
    expect(JSON.parse(storage.getItem('nc_failure_queue') ?? '[]')).toHaveLength(1);
    ok = true;
    await log.flush();
    expect(sentOk.flat()).toHaveLength(1);
    expect(storage.getItem('nc_failure_queue')).toBeNull();
  });

  it('fila guardada corrompida não quebra nada', async () => {
    const { log, storage } = setup();
    storage.setItem('nc_failure_queue', '{não é json');
    await expect(log.flush()).resolves.toBeUndefined();
  });

  it('o lote fica guardado antes do envio terminar (a página pode fechar no meio)', () => {
    const storage = memoryStorage();
    const log = createFailureLog({ send: () => new Promise<boolean>(() => {}), storage, screen: () => '/', role: () => 'client' });
    log.record({ operation: 'rpc:a', kind: 'network', status: null });
    void log.flush();
    expect(JSON.parse(storage.getItem('nc_failure_queue') ?? '[]')).toHaveLength(1);
  });

  it('dois envios ao mesmo tempo não mandam o mesmo lote duas vezes', async () => {
    const storage = memoryStorage();
    const sent: FailureEvent[][] = [];
    let release: (v: boolean) => void = () => {};
    const log = createFailureLog({
      send: (e) => {
        sent.push(e);
        return new Promise<boolean>((r) => (release = r));
      },
      storage,
      screen: () => '/',
      role: () => 'client',
    });
    storage.setItem('nc_failure_queue', JSON.stringify([{ screen: '/', operation: 'rpc:q', kind: 'network', status: null, role: 'client', count: 1 }]));
    log.record({ operation: 'rpc:a', kind: 'network', status: null });
    const first = log.flush();
    log.record({ operation: 'rpc:b', kind: 'network', status: null });
    await log.flush();
    expect(sent).toHaveLength(1);
    release(true);
    await first;
    // o que chegou durante o envio continua guardado, e só ele
    const left = JSON.parse(storage.getItem('nc_failure_queue') ?? '[]');
    expect(left.map((e: FailureEvent) => e.operation)).toEqual(['rpc:b']);
  });

  it('envio que lança vira "guardar para depois", sem relançar', async () => {
    const storage = memoryStorage();
    const log = createFailureLog({ send: async () => { throw new Error('x'); }, storage, screen: () => '/', role: () => 'client' });
    log.record({ operation: 'rpc:a', kind: 'network', status: null });
    await expect(log.flush()).resolves.toBeUndefined();
    expect(storage.getItem('nc_failure_queue')).not.toBeNull();
  });
});

describe('makeTrackedFetch', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('devolve a mesma resposta e o corpo continua legível', async () => {
    const record = vi.fn();
    const base = vi.fn(async () => json(409, { code: '23P01', message: 'conflict' }));
    const tracked = makeTrackedFetch(base as unknown as typeof fetch, { record }, () => true);
    const res = await tracked(`${BASE}/rest/v1/rpc/answer_appointment_request`, { method: 'POST' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: '23P01', message: 'conflict' });
    await vi.waitFor(() => expect(record).toHaveBeenCalledWith({ operation: 'rpc:answer_appointment_request', kind: 'slot_taken', status: 409 }));
  });

  it('resposta boa não registra', async () => {
    const record = vi.fn();
    const tracked = makeTrackedFetch((async () => json(200, [])) as unknown as typeof fetch, { record }, () => true);
    await tracked(`${BASE}/rest/v1/recipes`, { method: 'GET' });
    await new Promise((r) => setTimeout(r, 0));
    expect(record).not.toHaveBeenCalled();
  });

  it('rede caída: registra network e relança o mesmo erro', async () => {
    const record = vi.fn();
    const err = new TypeError('Failed to fetch');
    const tracked = makeTrackedFetch((async () => { throw err; }) as unknown as typeof fetch, { record }, () => true);
    await expect(tracked(`${BASE}/rest/v1/rpc/x`, { method: 'POST' })).rejects.toBe(err);
    expect(record).toHaveBeenCalledWith({ operation: 'rpc:x', kind: 'network', status: null });
  });

  it('navegação cancelada (AbortError) não registra', async () => {
    const record = vi.fn();
    const abort = new DOMException('aborted', 'AbortError');
    const tracked = makeTrackedFetch((async () => { throw abort; }) as unknown as typeof fetch, { record }, () => true);
    await expect(tracked(`${BASE}/rest/v1/rpc/x`, { method: 'POST' })).rejects.toBe(abort);
    expect(record).not.toHaveBeenCalled();
  });

  it('coletor que lança não muda o resultado', async () => {
    const record = vi.fn(() => { throw new Error('boom'); });
    const tracked = makeTrackedFetch((async () => json(500, {})) as unknown as typeof fetch, { record }, () => true);
    const res = await tracked(`${BASE}/rest/v1/rpc/x`, { method: 'POST' });
    expect(res.status).toBe(500);
  });

  it('desligado (fora de produção) não registra', async () => {
    const record = vi.fn();
    const tracked = makeTrackedFetch((async () => json(500, {})) as unknown as typeof fetch, { record }, () => false);
    await tracked(`${BASE}/rest/v1/rpc/x`, { method: 'POST' });
    await new Promise((r) => setTimeout(r, 0));
    expect(record).not.toHaveBeenCalled();
  });

  it('renovação da sessão que falha não registra', async () => {
    const record = vi.fn();
    const tracked = makeTrackedFetch((async () => json(400, { error_code: 'refresh_token_not_found' })) as unknown as typeof fetch, { record }, () => true);
    await tracked(`${BASE}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', body: '{}' });
    await new Promise((r) => setTimeout(r, 0));
    expect(record).not.toHaveBeenCalled();
  });

  it('aceita Request como entrada (método e endereço dele)', async () => {
    const record = vi.fn();
    const tracked = makeTrackedFetch((async () => json(500, {})) as unknown as typeof fetch, { record }, () => true);
    await tracked(new Request(`${BASE}/rest/v1/meal_plans`, { method: 'PATCH' }));
    await vi.waitFor(() => expect(record).toHaveBeenCalledWith({ operation: 'patch meal_plans', kind: 'http_500', status: 500 }));
  });
});

describe('menores da revisão (14/12)', () => {
  it('depois de 50 chaves na visita, a repetição de uma chave já vista ainda conta', async () => {
    const { log, sent } = setup();
    for (let i = 0; i < 50; i++) log.record({ operation: `rpc:op${i}`, kind: 'network', status: null });
    await log.flush();
    log.record({ operation: 'rpc:op0', kind: 'network', status: null });
    log.record({ operation: 'rpc:novo', kind: 'network', status: null });
    expect(log.size()).toBe(1);
    await log.flush();
    expect(sent[1].map((e) => e.operation)).toEqual(['rpc:op0']);
  });

  it('cancelamento com motivo próprio não conta como rede', async () => {
    const record = vi.fn();
    const ctrl = new AbortController();
    ctrl.abort('saiu da tela');
    const base = vi.fn(async () => { throw 'saiu da tela'; });
    const tracked = makeTrackedFetch(base as unknown as typeof fetch, { record }, () => true);
    await expect(tracked(`${BASE}/rest/v1/recipes?select=id`, { signal: ctrl.signal })).rejects.toBe('saiu da tela');
    expect(record).not.toHaveBeenCalled();
  });

  it('resposta que não deixa copiar: a resposta volta igual e nada quebra', async () => {
    const record = vi.fn();
    const res = new Response('x', { status: 500 });
    Object.defineProperty(res, 'clone', { value: () => { throw new TypeError('body used'); } });
    const tracked = makeTrackedFetch((async () => res) as unknown as typeof fetch, { record }, () => true);
    await expect(tracked(`${BASE}/rest/v1/rpc/x`, { method: 'POST' })).resolves.toBe(res);
  });
});
