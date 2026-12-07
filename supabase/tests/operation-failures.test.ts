// Onde travam (20261214120000_operation_failures.sql): registro de falhas validado e limitado, leitura só do
// administrador, agregada, sem demonstração, sem admin e sem user_id.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const ADMIN = '00000000-0000-4000-8000-00000000c001';
const ANA = '00000000-0000-4000-8000-00000000c002';
const BIA = '00000000-0000-4000-8000-00000000c003';
const DEMO = '00000000-0000-4000-8000-00000000c004';

let db: PGlite;

const ev = (over: Record<string, unknown> = {}) => ({
  screen: '/perfil?tab=plan', operation: 'rpc:save_plan', kind: 'network', status: null, role: 'client', count: 1, ...over,
});
const log = (uid: string | null, events: unknown) => {
  const run = async (tx: Transaction) =>
    (await tx.query<{ n: number }>('SELECT log_operation_failures($1::jsonb) AS n', [JSON.stringify(events)])).rows[0].n;
  if (uid) return asUser(db, uid, run);
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE anon');
    return run(tx);
  });
};
const read = (days = 7) =>
  asUser(db, ADMIN, async (tx) => (await tx.query<Record<string, unknown>>('SELECT * FROM admin_operation_failures($1::int)', [days])).rows);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${ADMIN}'), ('${ANA}'), ('${BIA}'), ('${DEMO}');
    INSERT INTO profiles (id, full_name, user_type, is_demo) VALUES
      ('${ADMIN}', 'Admin', 'Client', false), ('${ANA}', 'Ana', 'Client', false),
      ('${BIA}', 'Bia', 'Nutritionist', false), ('${DEMO}', 'Demo', 'Client', true);
    INSERT INTO app_admins (user_id) VALUES ('${ADMIN}');
  `);
});

beforeEach(async () => {
  await db.exec('DELETE FROM operation_failures');
});

describe('registro', () => {
  it('grava evento válido e devolve quantos gravou', async () => {
    expect(await log(ANA, [ev()])).toBe(1);
    const row = (await db.query<Record<string, unknown>>('SELECT * FROM operation_failures')).rows[0];
    expect(row).toMatchObject({ user_id: ANA, screen: '/perfil?tab=plan', operation: 'rpc:save_plan', kind: 'network', count: 1 });
  });

  it('demonstração e administrador não gravam (a demo apagada em 24 h viraria visitante)', async () => {
    expect(await log(DEMO, [ev()])).toBe(0);
    expect(await log(ADMIN, [ev()])).toBe(0);
    expect((await db.query('SELECT 1 FROM operation_failures')).rows).toHaveLength(0);
  });

  it('um evento com count estranho ("1.5") cai sozinho; os outros do lote ficam', async () => {
    expect(await log(ANA, [ev({ count: '1.5' }), ev({ operation: 'rpc:other' })])).toBe(1);
  });

  it('operação com formato de uuid é recusada (seria um id)', async () => {
    expect(await log(ANA, [ev({ operation: 'rpc:5540f096-9660-4c79-8b26-516bdfcbaf01' })])).toBe(0);
  });

  it('conta sem perfil ainda (logo após o cadastro): grava como visitante em vez de perder o lote', async () => {
    const NEW = '00000000-0000-4000-8000-00000000c0ff';
    await db.exec(`INSERT INTO auth.users (id) VALUES ('${NEW}') ON CONFLICT DO NOTHING`);
    expect(await log(NEW, [ev()])).toBe(1);
    const row = (await db.query<{ user_id: string | null }>('SELECT user_id FROM operation_failures')).rows[0];
    expect(row.user_id).toBeNull();
  });

  it('cada campo inválido é descartado sem erro', async () => {
    const bad = [
      ev({ screen: 'perfil' }),
      ev({ screen: '/perfil com espaço' }),
      ev({ operation: 'rpc:save plan' }),
      ev({ operation: 'select * from profiles' }),
      ev({ kind: 'Ana Souza já tem conta' }),
      ev({ status: 99 }),
      ev({ role: 'admin' }),
      ev({ count: 0 }),
      ev({ count: 1000 }),
      'não é objeto',
    ];
    expect(await log(ANA, bad)).toBe(0);
    expect(await log(ANA, [ev({ operation: 'get nutrition_log_entries', status: 500, kind: 'http_500' })])).toBe(1);
  });

  it('no máximo 50 eventos por chamada; entrada que não é lista vale 0', async () => {
    expect(await log(ANA, Array.from({ length: 60 }, (_, i) => ev({ operation: `rpc:op${i}` })))).toBe(50);
    expect(await log(ANA, 'x')).toBe(0);
    expect(await log(ANA, { a: 1 })).toBe(0);
  });

  it('teto de 200 linhas por hora por pessoa', async () => {
    for (let i = 0; i < 4; i++) await log(BIA, Array.from({ length: 50 }, (_, j) => ev({ operation: `rpc:o${i}_${j}`, role: 'nutritionist' })));
    expect(await log(BIA, [ev({ role: 'nutritionist' })])).toBe(0);
  });

  it('visitante (sem sessão) também grava', async () => {
    expect(await log(null, [ev({ role: 'visitor', screen: '/login', operation: 'auth:token', kind: 'invalid_credentials', status: 400 })])).toBe(1);
  });

  it('ninguém lê nem grava a tabela direto', async () => {
    await expect(asUser(db, ANA, (tx) => tx.query(`INSERT INTO operation_failures (role, screen, operation, kind, count) VALUES ('client','/','rpc:x','network',1)`))).rejects.toThrow();
    await log(ANA, [ev()]);
    await expect(asUser(db, ANA, (tx) => tx.query('SELECT * FROM operation_failures'))).rejects.toThrow(/permission denied/);
  });
});

describe('leitura do administrador', () => {
  it('quem não é administrador recebe not_allowed; período fora de 7/30 é recusado', async () => {
    await expect(asUser(db, ANA, (tx) => tx.query('SELECT * FROM admin_operation_failures(7)'))).rejects.toThrow(/not_allowed/);
    await expect(read(45)).rejects.toThrow(/invalid_period/);
  });

  it('soma falhas, conta pessoas, deixa demonstração e admin de fora e não devolve user_id', async () => {
    await log(ANA, [ev({ count: 3 })]);
    await log(BIA, [ev({ count: 2, role: 'nutritionist' })]);
    await log(DEMO, [ev({ count: 50 })]);
    await log(ADMIN, [ev({ count: 50 })]);
    await log(null, [ev({ role: 'visitor', count: 4 })]);
    const rows = await read(7);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ screen: '/perfil?tab=plan', operation: 'rpc:save_plan', kind: 'network' });
    expect(Number(rows[0].failures)).toBe(9);
    expect(Number(rows[0].people)).toBe(2);
    expect(Object.keys(rows[0])).not.toContain('user_id');
  });

  it('fora do período não entra', async () => {
    await log(ANA, [ev()]);
    await db.exec(`UPDATE operation_failures SET created_at = now() - interval '10 days'`);
    expect(await read(7)).toHaveLength(0);
    expect(await read(30)).toHaveLength(1);
  });

  it('mais pessoas primeiro', async () => {
    await log(ANA, [ev({ operation: 'rpc:a', count: 100 })]);
    await log(ANA, [ev({ operation: 'rpc:b' })]);
    await log(BIA, [ev({ operation: 'rpc:b', role: 'nutritionist' })]);
    expect((await read(7)).map((r) => r.operation)).toEqual(['rpc:b', 'rpc:a']);
  });
});

describe('search_path das funções SECURITY DEFINER', () => {
  it('nenhuma função de public fixa só "public" (pg_temp vai no fim)', async () => {
    const { rows } = await db.query<{ n: number; total: number }>(`
      SELECT count(*) FILTER (WHERE 'search_path=public' = ANY (p.proconfig))::int AS n,
             count(*) FILTER (WHERE 'search_path=public, pg_temp' = ANY (p.proconfig))::int AS total
      FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
      WHERE ns.nspname = 'public' AND p.prosecdef`);
    expect(rows[0].n).toBe(0);
    expect(rows[0].total).toBeGreaterThan(10);
  });
});
