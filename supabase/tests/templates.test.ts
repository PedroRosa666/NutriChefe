// MOD: modelos de plano no banco (20261207120000_plan_templates_v2.sql): versão do formato saída do
// conteúdo (o app antigo continua gravando) e modelo de dia só com o dia 0.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const OWNER = '00000000-0000-4000-8000-0000000013c1';
const OTHER = '00000000-0000-4000-8000-0000000013c2';
let db: PGlite;

const MEAL = { id: 'm1', name: 'Café', category: 'breakfast', days: [0], time: null, guidance: '', day_overrides: {}, kcal_share: null };
const ITEM = (day: number) => ({ day, meal_id: 'm1', recipe_id: null, servings: 1, food_id: null, grams: null, measure_label: null, option_group: null, note: '' });

const insert = (values: { kind?: string; format_version?: number; meals: unknown[]; items: unknown[] }, uid = OWNER) =>
  asUser(db, uid, async (tx) => {
    const cols = ['owner_id', 'title', 'meals', 'items', ...(values.kind ? ['kind'] : []), ...(values.format_version ? ['format_version'] : [])];
    const params: unknown[] = [OWNER, 'Modelo', JSON.stringify(values.meals), JSON.stringify(values.items)];
    if (values.kind) params.push(values.kind);
    if (values.format_version) params.push(values.format_version);
    const sql = `INSERT INTO meal_plan_templates (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING format_version, kind`;
    return (await tx.query<{ format_version: number; kind: string }>(sql, params)).rows[0];
  });

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${OWNER}'), ('${OTHER}');
    INSERT INTO profiles (id, full_name, user_type) VALUES ('${OWNER}', 'Dra. Ana', 'Nutritionist'), ('${OTHER}', 'Dr. Caio', 'Nutritionist');
  `);
}, 60000);

describe('modelos de plano', () => {
  it('a versão sai do conteúdo: com blocos = 2, sem blocos (antigo) = 1, mesmo se o app mandar outra', async () => {
    expect(await insert({ meals: [MEAL], items: [ITEM(3)] })).toEqual({ format_version: 2, kind: 'week' });
    expect(await insert({ meals: [], items: [{ ...ITEM(1), meal: 'breakfast', meal_id: undefined }] })).toEqual({ format_version: 1, kind: 'week' });
    expect((await insert({ meals: [MEAL], items: [ITEM(0)], format_version: 1 })).format_version).toBe(2);
  });

  it('modelo de dia: só dia 0, com blocos; dia diferente ou sem blocos é recusado', async () => {
    expect(await insert({ kind: 'day', meals: [MEAL], items: [ITEM(0)] })).toEqual({ format_version: 2, kind: 'day' });
    await expect(insert({ kind: 'day', meals: [MEAL], items: [ITEM(2)] })).rejects.toThrow(/meal_plan_templates_kind_check/);
    await expect(insert({ kind: 'day', meals: [{ ...MEAL, days: [0, 3] }], items: [ITEM(0)] })).rejects.toThrow(/meal_plan_templates_kind_check/);
    await expect(insert({ kind: 'day', meals: [], items: [ITEM(0)] })).rejects.toThrow(/meal_plan_templates_kind_check/);
    await expect(insert({ kind: 'month', meals: [MEAL], items: [ITEM(0)] })).rejects.toThrow(/meal_plan_templates_kind_check/);
  });

  it('modelo continua só do dono', async () => {
    await expect(insert({ meals: [MEAL], items: [ITEM(0)] }, OTHER)).rejects.toThrow();
    const seen = await asUser(db, OTHER, async (tx) => (await tx.query('SELECT id FROM meal_plan_templates')).rows.length);
    expect(seen).toBe(0);
  });
});
