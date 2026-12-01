// CHECK: check-ins periódicos (20261203120000_checkins.sql). Critérios CHECK 01 a 10 do plano de
// implementação que cabem no banco (o 06, push que falha, é do app: a tarefa nunca depende do aviso).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const NUTRI = '00000000-0000-4000-8000-0000000010a1';
const PATIENT = '00000000-0000-4000-8000-0000000010a2';
const OTHER_NUTRI = '00000000-0000-4000-8000-0000000010a3';
const FREE_NUTRI = '00000000-0000-4000-8000-0000000010a4';
const FREE_PATIENT = '00000000-0000-4000-8000-0000000010a5';
const QUESTIONS = ['adherence', 'hunger', 'difficulties', 'wins', 'weight'];

let db: PGlite;

const one = async <T,>(tx: { query: PGlite['query'] }, sql: string, params: unknown[] = []) =>
  (await tx.query<T>(sql, params)).rows[0];

type Occurrence = {
  id: string; status: string; revision: number; reviewed_revision: number | null; read_revision: number | null;
  period_start: string; period_end: string; guidance: string | null;
};

const occurrences = (uid: string, client = PATIENT) =>
  asUser(db, uid, async (tx) =>
    (await tx.query<Occurrence>('SELECT * FROM checkin_occurrences WHERE client_id = $1 ORDER BY period_start DESC', [client])).rows);

const schedule = (uid: string, client: string, active = true, questions = QUESTIONS) =>
  asUser(db, uid, (tx) => tx.query('SELECT save_checkin_schedule($1, $2, $3, $4)', [client, 'weekly', questions, active]));

const save = (id: string, answers: object, revision: number, submit = true) =>
  asUser(db, PATIENT, async (tx) =>
    (await one<{ r: { revision: number; status: string } }>(tx, 'SELECT save_checkin($1, $2, $3, $4) AS r', [id, JSON.stringify(answers), revision, submit])).r);

const notifications = async (user: string, kind: string) =>
  (await db.query<{ data: Record<string, unknown> }>('SELECT data FROM notifications WHERE user_id = $1 AND kind = $2', [user, kind])).rows;

const link = async (nutri: string, patient: string) => {
  const code = await asUser(db, nutri, async (tx) => (await one<{ code: string }>(tx, 'SELECT * FROM create_nutritionist_invite()')).code);
  await asUser(db, patient, (tx) => tx.query('SELECT redeem_nutritionist_invite($1)', [code]));
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${NUTRI}'), ('${PATIENT}'), ('${OTHER_NUTRI}'), ('${FREE_NUTRI}'), ('${FREE_PATIENT}');
    INSERT INTO profiles (id, full_name, user_type) VALUES
      ('${NUTRI}', 'Dra. Ana', 'Nutritionist'), ('${PATIENT}', 'Carla', 'Client'), ('${OTHER_NUTRI}', 'Dr. Bruno', 'Nutritionist'),
      ('${FREE_NUTRI}', 'Dra. Gil', 'Nutritionist'), ('${FREE_PATIENT}', 'Duda', 'Client');
    UPDATE profiles SET crn_status = 'approved' WHERE user_type = 'Nutritionist';
    INSERT INTO user_subscriptions (user_id, plan_id, status)
      SELECT '${NUTRI}', id, 'active' FROM subscription_plans WHERE name = 'Premium Nutricionista';
    INSERT INTO client_health_profiles (user_id, weight_kg) VALUES ('${PATIENT}', 70);
  `);
  await link(NUTRI, PATIENT);
  await link(FREE_NUTRI, FREE_PATIENT);
}, 60000);

describe('programação', () => {
  it('ligar check-in exige Premium Nutricionista', async () => {
    await expect(schedule(FREE_NUTRI, FREE_PATIENT)).rejects.toThrow('premium_required');
  });

  it('só o nutricionista do paciente programa; perguntas desconhecidas são recusadas', async () => {
    await expect(schedule(OTHER_NUTRI, PATIENT)).rejects.toThrow('not_allowed');
    await expect(schedule(NUTRI, PATIENT, true, ['adherence', 'favorite_color'])).rejects.toThrow('validation_failed');
  });

  it('ligar abre a tarefa do período e avisa o paciente', async () => {
    await schedule(NUTRI, PATIENT);
    const list = await occurrences(PATIENT);
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('available');
    expect(await notifications(PATIENT, 'checkin_available')).toHaveLength(1);
  });

  it('job repetido não cria duas tarefas do mesmo período (CHECK 01)', async () => {
    const before = await occurrences(PATIENT);
    // Simula um job que leu a programação antes do outro avançar: volta o próximo período.
    await db.query('UPDATE checkin_schedules SET next_period_start = $1 WHERE client_id = $2', [before[0].period_start, PATIENT]);
    await db.query('SELECT run_checkins()');
    await db.query('SELECT run_checkins()');
    expect(await occurrences(PATIENT)).toHaveLength(1);
    expect(await notifications(PATIENT, 'checkin_available')).toHaveLength(1);
  });
});

describe('resposta do paciente', () => {
  it('rascunho fica só com o paciente', async () => {
    const [o] = await occurrences(PATIENT);
    await save(o.id, { adherence: 3 }, 0, false);
    const seen = await asUser(db, NUTRI, async (tx) => (await tx.query('SELECT * FROM checkin_drafts')).rows);
    expect(seen).toHaveLength(0);
    expect((await occurrences(NUTRI))[0].status).toBe('available');
  });

  it('respostas fora das perguntas habilitadas ou fora da escala são recusadas; envio vazio também', async () => {
    const [o] = await occurrences(PATIENT);
    await expect(save(o.id, { energy: 3 }, 0)).rejects.toThrow('validation_failed');
    await expect(save(o.id, { adherence: 7 }, 0)).rejects.toThrow('validation_failed');
    await expect(save(o.id, {}, 0)).rejects.toThrow('validation_failed');
  });

  it('envio parcial vale; peso entra na mesma série do perfil (CHECK 08); aviso sem texto livre (CHECK 09)', async () => {
    const [o] = await occurrences(PATIENT);
    const r = await save(o.id, { adherence: 4, difficulties: 'texto íntimo do paciente', weight: 68.4 }, 0);
    expect(r).toEqual({ revision: 1, status: 'submitted' });
    const weight = await one<{ weight_kg: string }>(db, 'SELECT weight_kg FROM weight_logs WHERE user_id = $1', [PATIENT]);
    expect(Number(weight.weight_kg)).toBe(68.4);
    const profile = await one<{ weight_kg: string }>(db, 'SELECT weight_kg FROM client_health_profiles WHERE user_id = $1', [PATIENT]);
    expect(Number(profile.weight_kg)).toBe(68.4);
    const sent = await notifications(NUTRI, 'checkin_submitted');
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain('texto íntimo');
    expect(await one(db, 'SELECT count(*)::int AS n FROM checkin_drafts')).toEqual({ n: 0 });
  });

  it('envio repetido depois de timeout não duplica (CHECK 03)', async () => {
    const [o] = await occurrences(PATIENT);
    const r = await save(o.id, { adherence: 4, difficulties: 'texto íntimo do paciente', weight: 68.4 }, 0);
    expect(r.revision).toBe(1);
    expect(await one(db, 'SELECT count(*)::int AS n FROM checkin_versions WHERE occurrence_id = $1', [o.id])).toEqual({ n: 1 });
    expect(await notifications(NUTRI, 'checkin_submitted')).toHaveLength(1);
    // Respostas diferentes com a revisão velha: conflito.
    await expect(save(o.id, { adherence: 2 }, 0)).rejects.toThrow('version_conflict');
  });
});

describe('revisão do nutricionista', () => {
  it('lido e revisado são diferentes; orientação chega ao paciente sem o texto no aviso', async () => {
    const [o] = await occurrences(NUTRI);
    await asUser(db, NUTRI, (tx) => tx.query('SELECT mark_checkin_read($1)', [o.id]));
    let [now] = await occurrences(NUTRI);
    expect(now.status).toBe('submitted');
    expect(now.read_revision).toBe(1);
    await asUser(db, NUTRI, (tx) => tx.query('SELECT review_checkin($1, $2, $3)', [o.id, 1, 'Orientação particular']));
    [now] = await occurrences(PATIENT);
    expect(now.status).toBe('reviewed');
    expect(now.guidance).toBe('Orientação particular');
    const reviewed = await notifications(PATIENT, 'checkin_reviewed');
    expect(reviewed).toHaveLength(1);
    expect(JSON.stringify(reviewed)).not.toContain('Orientação particular');
  });

  it('correção depois da revisão exige nova revisão (CHECK 07)', async () => {
    const [o] = await occurrences(PATIENT);
    await save(o.id, { adherence: 5 }, 1);
    const [now] = await occurrences(NUTRI);
    expect(now.status).toBe('submitted');
    expect(now.revision).toBe(2);
    expect(now.reviewed_revision).toBe(1);
    const sent = await notifications(NUTRI, 'checkin_submitted');
    expect(sent.at(-1)?.data.updated).toBe(true);
    await expect(asUser(db, NUTRI, (tx) => tx.query('SELECT review_checkin($1, $2)', [o.id, 1]))).rejects.toThrow('version_conflict');
  });

  it('revisar uma tarefa não muda as outras (CHECK 04)', async () => {
    const [o] = await occurrences(PATIENT);
    const older = await one<{ id: string }>(db, `
      INSERT INTO checkin_occurrences (schedule_id, client_id, nutritionist_id, period_start, period_end, questions, status, answers, revision, submitted_at)
      SELECT schedule_id, client_id, nutritionist_id, period_start - 7, period_start - 1, questions, 'submitted', '{"adherence": 2}', 1, now()
      FROM checkin_occurrences WHERE id = $1 RETURNING id`, [o.id]);
    await asUser(db, NUTRI, (tx) => tx.query('SELECT review_checkin($1, $2)', [o.id, 2]));
    const list = await occurrences(NUTRI);
    expect(list.find((x) => x.id === o.id)?.status).toBe('reviewed');
    expect(list.find((x) => x.id === older.id)?.status).toBe('submitted');
  });

  it('a fila do nutricionista conta só os check-ins enviados que pedem revisão', async () => {
    const pending = await one<{ n: number }>(db, 'SELECT count(*)::int AS n FROM checkin_occurrences WHERE client_id = $1 AND status = $2', [PATIENT, 'submitted']);
    const [attention, overview] = await asUser(db, NUTRI, async (tx) => [
      await one<{ checkins_to_review: number }>(tx, 'SELECT checkins_to_review FROM patients_attention() WHERE client_id = $1', [PATIENT]),
      await one<{ checkins_to_review: number }>(tx, 'SELECT checkins_to_review FROM patients_overview() WHERE client_id = $1', [PATIENT]),
    ]);
    expect(pending.n).toBeGreaterThan(0);
    expect(attention.checkins_to_review).toBe(pending.n);
    expect(overview.checkins_to_review).toBe(pending.n);
  });

  it('envio e revisão viram eventos da linha do tempo, sem as respostas', async () => {
    const events = await asUser(db, PATIENT, async (tx) =>
      (await tx.query<{ kind: string; summary: unknown }>(`SELECT kind, summary FROM care_events WHERE client_id = $1 AND kind LIKE 'checkin%'`, [PATIENT])).rows);
    expect(events.map((e) => e.kind).sort()).toEqual(['checkin_reviewed', 'checkin_reviewed', 'checkin_submitted', 'checkin_submitted']);
    expect(JSON.stringify(events)).not.toContain('texto íntimo');
  });

  it('outro nutricionista não lê os check-ins', async () => {
    expect(await occurrences(OTHER_NUTRI)).toHaveLength(0);
  });
});

describe('prazo e fim do vínculo', () => {
  it('perto da meia-noite: o dia seguinte ao fim do período ainda vale; depois expira (CHECK 02)', async () => {
    const today = (await one<{ d: string }>(db, `SELECT checkin_local_today('America/Sao_Paulo')::text AS d`)).d;
    const id = (await one<{ id: string }>(db, `
      INSERT INTO checkin_occurrences (schedule_id, client_id, nutritionist_id, period_start, period_end, questions)
      SELECT id, client_id, nutritionist_id, $1::date - 30, $1::date - 1, questions FROM checkin_schedules WHERE client_id = $2 RETURNING id`,
      [today, PATIENT])).id;
    expect((await save(id, { adherence: 3 }, 0)).status).toBe('submitted');

    const late = (await one<{ id: string }>(db, `
      INSERT INTO checkin_occurrences (schedule_id, client_id, nutritionist_id, period_start, period_end, questions)
      SELECT id, client_id, nutritionist_id, $1::date - 40, $1::date - 2, questions FROM checkin_schedules WHERE client_id = $2 RETURNING id`,
      [today, PATIENT])).id;
    await expect(save(late, { adherence: 3 }, 0)).rejects.toThrow('resource_archived');
    await db.query('SELECT run_checkins()');
    expect((await occurrences(PATIENT)).find((x) => x.id === late)?.status).toBe('expired');
  });

  it('sem Premium a programação para de abrir períodos, sem perder o que existe', async () => {
    await db.query(`UPDATE user_subscriptions SET status = 'canceled' WHERE user_id = $1`, [NUTRI]);
    const before = (await occurrences(PATIENT)).length;
    await db.query(`UPDATE checkin_schedules SET next_period_start = checkin_local_today(timezone) - 100 WHERE client_id = $1`, [PATIENT]);
    await db.query('SELECT run_checkins()');
    expect((await occurrences(PATIENT)).length).toBe(before);
    await db.query(`UPDATE user_subscriptions SET status = 'active' WHERE user_id = $1`, [NUTRI]);
    await db.query(`UPDATE checkin_schedules SET next_period_start = checkin_local_today(timezone) + 1 WHERE client_id = $1`, [PATIENT]);
  });

  it('lembrete no máximo uma vez por tarefa', async () => {
    await db.query(`
      INSERT INTO checkin_occurrences (schedule_id, client_id, nutritionist_id, period_start, period_end, questions)
      SELECT id, client_id, nutritionist_id, checkin_local_today(timezone) - 60, checkin_local_today(timezone), questions
      FROM checkin_schedules WHERE client_id = $1`, [PATIENT]);
    await db.query('SELECT run_checkins()');
    await db.query('SELECT run_checkins()');
    expect((await notifications(PATIENT, 'checkin_reminder')).length).toBeLessThanOrEqual(1);
  });

  it('fim do vínculo cancela as tarefas abertas, desliga a programação e recusa resposta (CHECK 05)', async () => {
    const open = (await occurrences(PATIENT)).find((x) => x.status === 'available')!;
    await db.query(`DELETE FROM notifications WHERE kind = 'checkin_reminder'`);
    await asUser(db, PATIENT, (tx) =>
      tx.query(`UPDATE nutritionist_clients SET status = 'ended' WHERE client_id = $1 AND nutritionist_id = $2`, [PATIENT, NUTRI]));
    expect((await occurrences(PATIENT)).find((x) => x.id === open.id)?.status).toBe('canceled');
    expect(await one(db, 'SELECT active FROM checkin_schedules WHERE client_id = $1', [PATIENT])).toEqual({ active: false });
    await expect(save(open.id, { adherence: 3 }, 0)).rejects.toThrow('resource_archived');
    await db.query('SELECT run_checkins()');
    expect(await notifications(PATIENT, 'checkin_reminder')).toHaveLength(0);
    // O nutricionista perde o acesso; o paciente continua com o que respondeu.
    expect(await occurrences(NUTRI)).toHaveLength(0);
    expect((await occurrences(PATIENT)).some((x) => x.status === 'reviewed')).toBe(true);
  });

  it('paciente sem nutricionista não tem tarefa nenhuma (CHECK 10)', async () => {
    expect(await occurrences(FREE_PATIENT, FREE_PATIENT)).toHaveLength(0);
  });
});
