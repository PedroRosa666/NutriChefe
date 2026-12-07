// Frente 6: primeira consulta sem vínculo (20261209120000_first_visit_requests.sql).
// Paciente sem vínculo pede pelo Encontrar nutricionistas; o aceite cria vínculo + consulta.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const NUTRI = '00000000-0000-4000-8000-0000000016a1'; // elegível
const NUTRI2 = '00000000-0000-4000-8000-0000000016a2'; // elegível
const LINKED = '00000000-0000-4000-8000-0000000016a3'; // paciente com vínculo ativo com NUTRI
const NEWBIE = '00000000-0000-4000-8000-0000000016a4'; // paciente sem vínculo
const OTHER = '00000000-0000-4000-8000-0000000016a5'; // outro paciente sem vínculo
const NUTRI3 = '00000000-0000-4000-8000-0000000016a6'; // nutricionista que tenta pedir

let db: PGlite;
const one = async <T,>(tx: { query: PGlite['query'] }, sql: string, params: unknown[] = []) =>
  (await tx.query<T>(sql, params)).rows[0];
type Req = { id: string; status: string; resolution: string | null; revision: number; first_visit: boolean; client_name: string };

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start_time: '09:00', end_time: '18:00' }));
const openAgenda = (uid: string) =>
  asUser(db, uid, (tx) =>
    tx.query('SELECT save_availability($1, $2, $3)', [
      JSON.stringify({ accepting_requests: true, duration_min: 60, buffer_min: 0, min_notice_hours: 0, horizon_days: 14, timezone: 'America/Sao_Paulo', mode: 'online', location: '' }),
      JSON.stringify(EVERY_DAY),
      '[]',
    ]),
  );
const at = (d: number, hhmm: string) => {
  const x = new Date(Date.now() + d * 86400000);
  const [h, m] = hhmm.split(':').map(Number);
  x.setUTCHours(h, m, 0, 0);
  return x.toISOString();
};
const slots = (uid: string, nutri = NUTRI) =>
  asUser(db, uid, async (tx) => (await tx.query<{ s: string }>('SELECT available_slots AS s FROM available_slots($1)', [nutri])).rows);
const ask = (uid: string, startsAt: string, nutri = NUTRI) =>
  asUser(db, uid, async (tx) => (await one<{ id: string }>(tx, 'SELECT request_appointment($1, $2, $3) AS id', [nutri, startsAt, 'Quero começar'])).id);
const answer = (id: string, action: string, uid = NUTRI) =>
  asUser(db, uid, async (tx) => {
    const r = await one<{ revision: number }>(tx, 'SELECT revision FROM appointment_requests WHERE id = $1', [id]);
    return tx.query('SELECT answer_appointment_request($1, $2, $3)', [id, action, r.revision]);
  });
const withdraw = (id: string, uid: string) =>
  asUser(db, uid, async (tx) => {
    const r = await one<{ revision: number }>(tx, 'SELECT revision FROM appointment_requests WHERE id = $1', [id]);
    return tx.query('SELECT withdraw_appointment_request($1, $2)', [id, r.revision]);
  });
const req = (id: string) => one<Req>(db, 'SELECT * FROM appointment_requests WHERE id = $1', [id]);
const link = (nutri: string, client: string) =>
  one<{ status: string; ended_at: string | null; consent_at: string | null }>(
    db, 'SELECT status, ended_at, consent_at FROM nutritionist_clients WHERE nutritionist_id = $1 AND client_id = $2', [nutri, client]);
const reset = () =>
  db.exec(`
    DELETE FROM appointment_requests; DELETE FROM appointments; DELETE FROM notifications;
    DELETE FROM nutritionist_clients WHERE client_id <> '${LINKED}';
    -- CRN revogado em um teste encerra os vínculos (gatilho de 11/11): o paciente vinculado volta ativo.
    UPDATE nutritionist_clients SET status = 'active', ended_at = NULL WHERE client_id = '${LINKED}';
    UPDATE profiles SET crn_status = 'approved', profile_visibility = 'public', accepting_new_clients = true
      WHERE id IN ('${NUTRI}', '${NUTRI2}');
    UPDATE availability_settings SET accepting_requests = true;
  `);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${NUTRI}'), ('${NUTRI2}'), ('${LINKED}'), ('${NEWBIE}'), ('${OTHER}'), ('${NUTRI3}');
    INSERT INTO profiles (id, full_name, user_type) VALUES
      ('${NUTRI}', 'Dra. Ana', 'Nutritionist'), ('${NUTRI2}', 'Dr. Caio', 'Nutritionist'), ('${LINKED}', 'Carla', 'Client'),
      ('${NEWBIE}', 'Nina', 'Client'), ('${OTHER}', 'Otto', 'Client'), ('${NUTRI3}', 'Dra. Rita', 'Nutritionist');
    UPDATE profiles SET crn_status = 'approved' WHERE user_type = 'Nutritionist';
    INSERT INTO user_subscriptions (user_id, plan_id, status)
      SELECT u, id, 'active' FROM subscription_plans, unnest(ARRAY['${NUTRI}', '${NUTRI2}']::uuid[]) u
      WHERE name = 'Premium Nutricionista';
  `);
  const code = await asUser(db, NUTRI, async (tx) => (await one<{ code: string }>(tx, 'SELECT * FROM create_nutritionist_invite()')).code);
  await asUser(db, LINKED, (tx) => tx.query('SELECT redeem_nutritionist_invite($1)', [code]));
  await openAgenda(NUTRI);
  await openAgenda(NUTRI2);
}, 60000);

beforeEach(reset);

describe('primeira consulta: pedir', () => {
  it('paciente sem vínculo vê horários e pede; pedido nasce first_visit com client_name', async () => {
    expect((await slots(NEWBIE)).length).toBeGreaterThan(0);
    const id = await ask(NEWBIE, at(3, '13:00'));
    const r = await req(id);
    expect(r.first_visit).toBe(true);
    expect(r.client_name).toBe('Nina');
    expect(r.status).toBe('pending');
    // Aviso ao nutricionista marca a primeira consulta, sem a observação.
    const n = await one<{ data: Record<string, unknown> }>(db, `SELECT data FROM notifications WHERE kind = 'appointment_requested'`);
    expect(n.data.first_visit).toBe(true);
    expect(JSON.stringify(n.data)).not.toContain('Quero começar');
  });

  it('recusa quem não passa na regra 1', async () => {
    const cases = [
      `UPDATE profiles SET crn_status = 'pending' WHERE id = '${NUTRI}'`,
      `UPDATE profiles SET profile_visibility = 'private' WHERE id = '${NUTRI}'`,
      `UPDATE profiles SET accepting_new_clients = false WHERE id = '${NUTRI}'`,
      `UPDATE availability_settings SET accepting_requests = false WHERE nutritionist_id = '${NUTRI}'`,
    ];
    for (const sql of cases) {
      await reset();
      await db.exec(sql);
      await expect(slots(NEWBIE), sql).rejects.toThrow('not_allowed');
      await expect(ask(NEWBIE, at(3, '13:00')), sql).rejects.toThrow('not_allowed');
    }
  });

  it('sem Premium não recebe primeira consulta', async () => {
    await db.exec(`UPDATE user_subscriptions SET status = 'canceled' WHERE user_id = '${NUTRI}'`);
    try {
      await expect(ask(NEWBIE, at(3, '13:00'))).rejects.toThrow('not_allowed');
    } finally {
      await db.exec(`UPDATE user_subscriptions SET status = 'active' WHERE user_id = '${NUTRI}'`);
    }
  });

  it('conta de demonstração nunca alcança conta real (regra de 10/11)', async () => {
    // Paciente demo não pede a nutricionista real.
    await db.exec(`UPDATE profiles SET is_demo = true WHERE id = '${NEWBIE}'`);
    try {
      await expect(ask(NEWBIE, at(3, '13:00'))).rejects.toThrow('not_allowed');
      await expect(slots(NEWBIE)).rejects.toThrow('not_allowed');
    } finally {
      await db.exec(`UPDATE profiles SET is_demo = false WHERE id = '${NEWBIE}'`);
    }
    // Nutricionista demo não recebe primeira consulta de paciente real.
    await db.exec(`UPDATE profiles SET is_demo = true WHERE id = '${NUTRI}'`);
    try {
      await expect(ask(NEWBIE, at(3, '13:00'))).rejects.toThrow('not_allowed');
      const opts = await asUser(db, NEWBIE, async (tx) => (await tx.query('SELECT * FROM first_visit_options($1)', [[NUTRI]])).rows);
      expect(opts).toEqual([]);
    } finally {
      await db.exec(`UPDATE profiles SET is_demo = false WHERE id = '${NUTRI}'`);
    }
  });

  it('nutricionista não pede primeira consulta', async () => {
    await expect(ask(NUTRI3, at(3, '13:00'))).rejects.toThrow('not_allowed');
    await expect(slots(NUTRI3)).rejects.toThrow('not_allowed');
  });

  it('um first_visit aberto por paciente, somando nutricionistas', async () => {
    await ask(NEWBIE, at(3, '13:00'));
    await expect(ask(NEWBIE, at(3, '14:00'), NUTRI2)).rejects.toThrow('request_limit');
  });

  it('cinco first_visit em 7 dias', async () => {
    for (let i = 0; i < 5; i++) {
      const id = await ask(NEWBIE, at(3, `${13 + i}:00`), i % 2 ? NUTRI2 : NUTRI);
      await withdraw(id, NEWBIE);
    }
    await expect(ask(NEWBIE, at(4, '13:00'))).rejects.toThrow('request_limit');
  });

  it('espera de 7 dias só depois de recusa; expirado não conta', async () => {
    const declined = await ask(NEWBIE, at(3, '13:00'));
    await answer(declined, 'decline');
    await expect(ask(NEWBIE, at(3, '14:00'))).rejects.toThrow('request_limit');
    // Outro paciente: pedido que expirou sem resposta libera pedir de novo na hora.
    const expired = await ask(OTHER, at(3, '15:00'));
    await db.query(`UPDATE appointment_requests SET status = 'expired', resolution = 'expired', resolved_at = now() WHERE id = $1`, [expired]);
    await expect(ask(OTHER, at(3, '16:00'))).resolves.toBeTruthy();
  });

  it('com vínculo ativo o pedido segue normal', async () => {
    const id = await ask(LINKED, at(3, '13:00'));
    expect((await req(id)).first_visit).toBe(false);
  });

  it('nutricionista lê o pedido first_visit mas não o perfil do paciente', async () => {
    await ask(NEWBIE, at(3, '13:00'));
    const seen = await asUser(db, NUTRI, async (tx) => ({
      requests: (await tx.query('SELECT id FROM appointment_requests')).rows.length,
      profile: (await tx.query('SELECT id FROM profiles WHERE id = $1', [NEWBIE])).rows.length,
    }));
    expect(seen).toEqual({ requests: 1, profile: 0 });
    // Outro nutricionista não lê o pedido.
    const other = await asUser(db, NUTRI2, async (tx) => (await tx.query('SELECT id FROM appointment_requests')).rows.length);
    expect(other).toBe(0);
    // O paciente lê o próprio pedido.
    const mine = await asUser(db, NEWBIE, async (tx) => (await tx.query('SELECT id FROM appointment_requests')).rows.length);
    expect(mine).toBe(1);
  });

  it('first_visit_options devolve só os elegíveis sem vínculo', async () => {
    await db.exec(`UPDATE profiles SET accepting_new_clients = false WHERE id = '${NUTRI2}'`);
    const ids = [NUTRI, NUTRI2, NUTRI3];
    const forNewbie = await asUser(db, NEWBIE, async (tx) =>
      (await tx.query<{ nutritionist_id: string }>('SELECT nutritionist_id FROM first_visit_options($1)', [ids])).rows.map((r) => r.nutritionist_id));
    expect(forNewbie).toEqual([NUTRI]);
    // Com vínculo ativo: já usa o pedido normal.
    const forLinked = await asUser(db, LINKED, async (tx) => (await tx.query('SELECT * FROM first_visit_options($1)', [ids])).rows);
    expect(forLinked).toEqual([]);
    // Visitante (sem login) vê quem recebe primeira consulta, para o botão "Entre para agendar" só aparecer ali.
    const forVisitor = await db.transaction(async (tx) => {
      await tx.query('SET LOCAL ROLE anon');
      return (await tx.query<{ nutritionist_id: string }>('SELECT nutritionist_id FROM first_visit_options($1)', [ids])).rows.map((r) => r.nutritionist_id);
    });
    expect(forVisitor).toEqual([NUTRI]);
    // Nutricionista logado não marca consulta: lista vazia.
    const forNutri = await asUser(db, NUTRI3, async (tx) => (await tx.query('SELECT * FROM first_visit_options($1)', [ids])).rows);
    expect(forNutri).toEqual([]);
  });
});

describe('primeira consulta: responder', () => {
  it('aceite cria vínculo ativo, consulta e anamnese', async () => {
    const id = await ask(NEWBIE, at(3, '13:00'));
    await answer(id, 'accept');
    expect(await link(NUTRI, NEWBIE)).toMatchObject({ status: 'active' });
    expect((await link(NUTRI, NEWBIE)).consent_at).not.toBeNull();
    expect((await req(id)).status).toBe('accepted');
    expect((await one<{ n: number }>(db, 'SELECT count(*)::int AS n FROM appointments WHERE client_id = $1', [NEWBIE])).n).toBe(1);
    expect((await one<{ n: number }>(db, 'SELECT count(*)::int AS n FROM anamnesis_responses WHERE client_id = $1', [NEWBIE])).n).toBe(1);
    const kinds = (await db.query<{ user_id: string; kind: string }>('SELECT user_id, kind FROM notifications ORDER BY created_at')).rows;
    expect(kinds).toContainEqual({ user_id: NEWBIE, kind: 'appointment_scheduled' });
    // Quem aceitou foi o próprio nutricionista: sem "paciente aceitou seu convite".
    expect(kinds).not.toContainEqual({ user_id: NUTRI, kind: 'patient_joined' });
    // Agora a ficha abre: o nutricionista lê o perfil.
    const profile = await asUser(db, NUTRI, async (tx) => (await tx.query('SELECT id FROM profiles WHERE id = $1', [NEWBIE])).rows.length);
    expect(profile).toBe(1);
  });

  it('aceite com slot_taken não deixa vínculo', async () => {
    const id = await ask(NEWBIE, at(3, '13:00'));
    await asUser(db, NUTRI, (tx) =>
      tx.query('SELECT save_appointment($1, $2, $3, $4, $5, $6, $7)', [null, LINKED, at(3, '13:00'), 60, 'online', '', '']));
    await expect(answer(id, 'accept')).rejects.toThrow('slot_taken');
    expect(await link(NUTRI, NEWBIE)).toBeUndefined();
    expect((await req(id)).status).toBe('pending');
  });

  it('aceite reativa vínculo encerrado', async () => {
    await db.query(`INSERT INTO nutritionist_clients (nutritionist_id, client_id, status, ended_at) VALUES ($1, $2, 'ended', now())`, [NUTRI, NEWBIE]);
    const id = await ask(NEWBIE, at(3, '13:00'));
    expect((await req(id)).first_visit).toBe(true);
    await answer(id, 'accept');
    expect(await link(NUTRI, NEWBIE)).toMatchObject({ status: 'active', ended_at: null });
  });

  it('aceite recusa sem CRN aprovado e não encerra pelo caminho errado', async () => {
    const id = await ask(NEWBIE, at(3, '13:00'));
    // Sem passar pelo gatilho (que encerraria o pedido): simula CRN que não está aprovado no aceite.
    await db.exec(`ALTER TABLE profiles DISABLE TRIGGER USER; UPDATE profiles SET crn_status = 'pending' WHERE id = '${NUTRI}'; ALTER TABLE profiles ENABLE TRIGGER USER;`);
    await expect(answer(id, 'accept')).rejects.toThrow('not_allowed');
    expect(await link(NUTRI, NEWBIE)).toBeUndefined();
  });

  it('aceite no limite grátis dá patient_limit e o pedido fica aberto', async () => {
    const id = await ask(NEWBIE, at(3, '13:00'));
    await db.exec(`
      UPDATE user_subscriptions SET status = 'canceled' WHERE user_id = '${NUTRI}';
      INSERT INTO auth.users (id) SELECT gen_random_uuid() FROM generate_series(1, 4) ON CONFLICT DO NOTHING;
    `);
    const extra = (await db.query<{ id: string }>(`SELECT id FROM auth.users WHERE id NOT IN (SELECT id FROM profiles) LIMIT 4`)).rows;
    for (const u of extra) {
      await db.query(`INSERT INTO profiles (id, full_name, user_type) VALUES ($1, 'Extra', 'Client') ON CONFLICT DO NOTHING`, [u.id]);
      await db.query(`INSERT INTO nutritionist_clients (nutritionist_id, client_id, status) VALUES ($1, $2, 'active') ON CONFLICT DO NOTHING`, [NUTRI, u.id]);
    }
    try {
      await expect(answer(id, 'accept')).rejects.toThrow('patient_limit');
      expect((await req(id)).status).toBe('pending');
    } finally {
      await db.exec(`UPDATE user_subscriptions SET status = 'active' WHERE user_id = '${NUTRI}'`);
    }
  });

  it('recusa não cria vínculo', async () => {
    const id = await ask(NEWBIE, at(3, '13:00'));
    await answer(id, 'decline');
    expect((await req(id)).status).toBe('declined');
    expect(await link(NUTRI, NEWBIE)).toBeUndefined();
  });

  it('CRN revogado encerra first_visit pendentes com unavailable e avisa', async () => {
    const id = await ask(NEWBIE, at(3, '13:00'));
    await db.exec(`UPDATE profiles SET crn_status = 'rejected' WHERE id = '${NUTRI}'`);
    expect(await req(id)).toMatchObject({ status: 'canceled', resolution: 'unavailable' });
    const n = await one<{ data: Record<string, unknown> }>(db,
      `SELECT data FROM notifications WHERE user_id = $1 AND kind = 'appointment_request_answered'`, [NEWBIE]);
    expect(n.data.status).toBe('unavailable');
  });

  it('perfil privado não encerra pedido aberto e o nutricionista ainda responde', async () => {
    const id = await ask(NEWBIE, at(3, '13:00'));
    await db.exec(`UPDATE profiles SET profile_visibility = 'private' WHERE id = '${NUTRI}'`);
    expect((await req(id)).status).toBe('pending');
    await answer(id, 'decline');
    expect((await req(id)).status).toBe('declined');
  });
});

describe('primeira consulta: depois do aceite', () => {
  it('fim do vínculo tira do nutricionista a leitura do pedido aceito', async () => {
    const id = await ask(NEWBIE, at(3, '13:00'));
    await answer(id, 'accept');
    const read = () => asUser(db, NUTRI, async (tx) => (await tx.query('SELECT id FROM appointment_requests WHERE id = $1', [id])).rows.length);
    expect(await read()).toBe(1);
    await db.query(`UPDATE nutritionist_clients SET status = 'ended', ended_at = now() WHERE nutritionist_id = $1 AND client_id = $2`, [NUTRI, NEWBIE]);
    expect(await read()).toBe(0);
    // O paciente continua lendo o próprio pedido.
    const mine = await asUser(db, NEWBIE, async (tx) => (await tx.query('SELECT id FROM appointment_requests WHERE id = $1', [id])).rows.length);
    expect(mine).toBe(1);
  });
});
