// AGEN B: horários de atendimento e pedido de consulta (20261206120000_availability.sql). Critérios
// AGEN 02, 03, 04, 05, 07 e 10 do plano, mais Premium, fuso, datas bloqueadas e pedido em versão velha.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const NUTRI = '00000000-0000-4000-8000-0000000012b1';
const PATIENT = '00000000-0000-4000-8000-0000000012b2';
const PATIENT2 = '00000000-0000-4000-8000-0000000012b3';
const STRANGER = '00000000-0000-4000-8000-0000000012b4';
const FREE_NUTRI = '00000000-0000-4000-8000-0000000012b5';

let db: PGlite;

const one = async <T,>(tx: { query: PGlite['query'] }, sql: string, params: unknown[] = []) =>
  (await tx.query<T>(sql, params)).rows[0];
const iso = (v: unknown) => new Date(v as string).toISOString();

type Req = { id: string; status: string; resolution: string | null; revision: number; appointment_id: string | null };

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start_time: '09:00', end_time: '12:00' }));

const saveAvailability = (
  settings: Record<string, unknown>,
  rules: unknown[] = EVERY_DAY,
  exceptions: unknown[] = [],
  uid = NUTRI,
) =>
  asUser(db, uid, (tx) =>
    tx.query('SELECT save_availability($1, $2, $3)', [
      JSON.stringify({ accepting_requests: true, duration_min: 60, buffer_min: 0, min_notice_hours: 0, horizon_days: 14, timezone: 'America/Sao_Paulo', mode: 'online', location: 'https://meet.example.com/x', ...settings }),
      JSON.stringify(rules),
      JSON.stringify(exceptions),
    ]),
  );

const slots = (uid = PATIENT, nutri = NUTRI) =>
  asUser(db, uid, async (tx) => (await tx.query<{ s: string }>('SELECT available_slots AS s FROM available_slots($1)', [nutri])).rows.map((r) => iso(r.s)));

const requestAppt = (startsAt: string, uid = PATIENT, note = 'Primeira consulta') =>
  asUser(db, uid, async (tx) => (await one<{ id: string }>(tx, 'SELECT request_appointment($1, $2, $3) AS id', [NUTRI, startsAt, note])).id);
const answer = (id: string, action: string, revision: number) =>
  asUser(db, NUTRI, (tx) => tx.query('SELECT answer_appointment_request($1, $2, $3)', [id, action, revision]));
const req = (id: string) => one<Req>(db, 'SELECT * FROM appointment_requests WHERE id = $1', [id]);
const saveAppt = (startsAt: string, duration = 60, uid = NUTRI, client = PATIENT, id: string | null = null) =>
  asUser(db, uid, async (tx) =>
    (await one<{ id: string }>(tx, 'SELECT save_appointment($1, $2, $3, $4, $5, $6, $7) AS id', [id, client, startsAt, duration, 'online', '', ''])).id,
  );
const clearAppointments = () => db.exec(`DELETE FROM appointment_requests; DELETE FROM reschedule_requests; DELETE FROM appointments;`);

/** Dia (UTC) daqui a `d` dias, às `hh:mm` UTC. São Paulo = UTC-3: 09:00 local = 12:00Z. */
const at = (d: number, hhmm: string) => {
  const x = new Date(Date.now() + d * 86400000);
  const [h, m] = hhmm.split(':').map(Number);
  x.setUTCHours(h, m, 0, 0);
  return x.toISOString();
};

const invite = async (nutri: string, patient: string) => {
  const code = await asUser(db, nutri, async (tx) => (await one<{ code: string }>(tx, 'SELECT * FROM create_nutritionist_invite()')).code);
  await asUser(db, patient, (tx) => tx.query('SELECT redeem_nutritionist_invite($1)', [code]));
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${NUTRI}'), ('${PATIENT}'), ('${PATIENT2}'), ('${STRANGER}'), ('${FREE_NUTRI}');
    INSERT INTO profiles (id, full_name, user_type) VALUES
      ('${NUTRI}', 'Dra. Ana', 'Nutritionist'), ('${PATIENT}', 'Carla', 'Client'), ('${PATIENT2}', 'Bia', 'Client'),
      ('${STRANGER}', 'Edu', 'Client'), ('${FREE_NUTRI}', 'Dr. Caio', 'Nutritionist');
    UPDATE profiles SET crn_status = 'approved' WHERE id IN ('${NUTRI}', '${FREE_NUTRI}');
    INSERT INTO user_subscriptions (user_id, plan_id, status)
      SELECT '${NUTRI}', id, 'active' FROM subscription_plans WHERE name = 'Premium Nutricionista';
  `);
  await invite(NUTRI, PATIENT);
  await invite(NUTRI, PATIENT2);
  await invite(FREE_NUTRI, PATIENT);
}, 60000);

describe('horários de atendimento', () => {
  it('só o nutricionista Premium configura; paciente e sem Premium não', async () => {
    await expect(saveAvailability({}, EVERY_DAY, [], FREE_NUTRI)).rejects.toThrow('premium_required');
    await expect(saveAvailability({}, EVERY_DAY, [], PATIENT)).rejects.toThrow('not_allowed');
    await expect(saveAvailability({ timezone: 'Lua/Base' })).rejects.toThrow('validation_failed');
    await expect(saveAvailability({}, [{ weekday: 1, start_time: '12:00', end_time: '09:00' }])).rejects.toThrow('validation_failed');
    await expect(saveAvailability({ duration_min: 5 })).rejects.toThrow('validation_failed');
    await saveAvailability({});
  });

  it('horários saem no fuso da configuração, com passo de duração + intervalo', async () => {
    await clearAppointments();
    await saveAvailability({ buffer_min: 15 });
    const list = await slots();
    const day3 = list.filter((s) => s.slice(0, 10) === at(3, '00:00').slice(0, 10));
    // 09:00 e 10:15 em São Paulo (12:00Z e 13:15Z); 11:30 + 60 min passaria das 12:00.
    expect(day3).toEqual([at(3, '12:00'), at(3, '13:15')]);
    expect(list.every((s) => new Date(s).getTime() <= Date.now() + 14 * 86400000)).toBe(true);
  });

  it('antecedência mínima, data bloqueada e paciente sem vínculo', async () => {
    const blocked = at(4, '00:00').slice(0, 10);
    await saveAvailability({ min_notice_hours: 48 }, EVERY_DAY, [{ starts_on: blocked, ends_on: blocked, note: 'Congresso' }]);
    const list = await slots();
    expect(list.some((s) => new Date(s).getTime() < Date.now() + 48 * 3600000)).toBe(false);
    expect(list.some((s) => s.startsWith(blocked))).toBe(false);
    // Sem vínculo só com quem recebe primeira consulta (frente 6, first-visit.test.ts); sem Premium, não.
    await expect(slots(STRANGER, FREE_NUTRI)).rejects.toThrow('not_allowed');
    // O paciente não lê a configuração nem as datas bloqueadas (com o motivo).
    const seen = await asUser(db, PATIENT, async (tx) => ({
      settings: (await tx.query('SELECT * FROM availability_settings')).rows.length,
      exceptions: (await tx.query('SELECT * FROM availability_exceptions')).rows.length,
    }));
    expect(seen).toEqual({ settings: 0, exceptions: 0 });
    await saveAvailability({});
  });

  it('horário ocupado some da lista do outro paciente, sem dizer por quem (AGEN 05)', async () => {
    await clearAppointments();
    const taken = at(5, '12:00');
    await saveAppt(taken, 60, NUTRI, PATIENT2);
    const rows = await asUser(db, PATIENT, async (tx) => (await tx.query<Record<string, unknown>>('SELECT * FROM available_slots($1)', [NUTRI])).rows);
    expect(Object.keys(rows[0])).toEqual(['available_slots']);
    expect(rows.map((r) => iso(r.available_slots))).not.toContain(taken);
    // E o paciente não lê a consulta do outro.
    const other = await asUser(db, PATIENT, async (tx) => (await tx.query('SELECT id FROM appointments WHERE client_id = $1', [PATIENT2])).rows);
    expect(other).toEqual([]);
  });

  it('sem Premium, a lista fica vazia e o paciente não vê a opção de pedir', async () => {
    await db.query(`UPDATE user_subscriptions SET status = 'canceled' WHERE user_id = $1`, [NUTRI]);
    expect(await slots()).toEqual([]);
    const options = await asUser(db, PATIENT, async (tx) => (await tx.query('SELECT * FROM booking_options()')).rows);
    expect(options).toEqual([]);
    await db.query(`UPDATE user_subscriptions SET status = 'active' WHERE user_id = $1`, [NUTRI]);
    const back = await asUser(db, PATIENT, async (tx) => (await tx.query<{ nutritionist_id: string }>('SELECT * FROM booking_options()')).rows);
    expect(back.map((o) => o.nutritionist_id)).toEqual([NUTRI]);
  });
});

describe('pedido de consulta', () => {
  it('pedir não reserva; 1 pedido aberto por vez; horário fora da lista é recusado', async () => {
    await clearAppointments();
    const [first, second] = await slots();
    const id = await requestAppt(first);
    expect((await req(id)).status).toBe('pending');
    expect(await slots(PATIENT2)).toContain(first);
    await expect(requestAppt(second)).rejects.toThrow('operation_conflict');
    await expect(requestAppt(at(3, '03:00'), PATIENT2)).rejects.toThrow('slot_taken');
    const n = await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND kind = 'appointment_requested'`, [NUTRI]);
    expect(n.n).toBeGreaterThan(0);
  });

  it('aceitar cria a consulta com intervalo e fuso da configuração e avisa o paciente', async () => {
    await clearAppointments();
    await saveAvailability({ buffer_min: 10 });
    const [first] = await slots();
    const id = await requestAppt(first);
    await answer(id, 'accept', 1);
    const r = await req(id);
    expect(r.status).toBe('accepted');
    const appt = await one<{ starts_at: string; buffer_min: number; timezone: string; mode: string; status: string }>(
      db, 'SELECT * FROM appointments WHERE id = $1', [r.appointment_id]);
    expect({ ...appt, starts_at: iso(appt.starts_at) }).toMatchObject({ starts_at: first, buffer_min: 10, timezone: 'America/Sao_Paulo', mode: 'online', status: 'scheduled' });
    const note = await one<{ data: { from_request: boolean } }>(db,
      `SELECT data FROM notifications WHERE user_id = $1 AND kind = 'appointment_scheduled' ORDER BY created_at DESC LIMIT 1`, [PATIENT]);
    expect(note.data.from_request).toBe(true);
    expect(await slots(PATIENT2)).not.toContain(first);
    await expect(answer(id, 'accept', 1)).rejects.toThrow('version_conflict');
    await saveAvailability({});
  });

  it('duas confirmações do mesmo horário: uma consegue, a outra recebe conflito recuperável (AGEN 02)', async () => {
    await clearAppointments();
    const [slot] = await slots();
    const a = await requestAppt(slot, PATIENT);
    const b = await requestAppt(slot, PATIENT2);
    await answer(a, 'accept', 1);
    await expect(answer(b, 'accept', 1)).rejects.toThrow('slot_taken');
    // O pedido continua aberto: o nutricionista pode recusar (ou o paciente desistir).
    expect((await req(b)).status).toBe('pending');
    await answer(b, 'decline', 1);
    expect((await req(b))).toMatchObject({ status: 'declined', resolution: 'declined' });
    const n = await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND kind = 'appointment_request_answered'`, [PATIENT2]);
    expect(n.n).toBe(1);
  });

  it('paciente desiste; pedido em versão velha é recusado', async () => {
    await clearAppointments();
    const [slot] = await slots();
    const id = await requestAppt(slot);
    await expect(asUser(db, PATIENT2, (tx) => tx.query('SELECT withdraw_appointment_request($1, 1)', [id]))).rejects.toThrow('not_allowed');
    await asUser(db, PATIENT, (tx) => tx.query('SELECT withdraw_appointment_request($1, 1)', [id]));
    expect(await req(id)).toMatchObject({ status: 'canceled', resolution: 'withdrawn' });
    await expect(asUser(db, PATIENT, (tx) => tx.query('SELECT withdraw_appointment_request($1, 2)', [id]))).rejects.toThrow('resource_archived');
    await expect(answer(id, 'accept', 2)).rejects.toThrow('resource_archived');
  });

  it('horário passado expira; fim do vínculo encerra e o job não reabre (AGEN 10)', async () => {
    await clearAppointments();
    const [slot] = await slots();
    const id = await requestAppt(slot);
    await db.query(`UPDATE appointment_requests SET starts_at = now() - interval '1 minute' WHERE id = $1`, [id]);
    expect((await one<{ n: number }>(db, 'SELECT expire_appointment_requests() AS n')).n).toBe(1);
    expect(await req(id)).toMatchObject({ status: 'expired', resolution: 'expired' });

    const [slot2] = await slots(PATIENT2);
    const id2 = await requestAppt(slot2, PATIENT2);
    await db.query(`UPDATE nutritionist_clients SET status = 'ended' WHERE nutritionist_id = $1 AND client_id = $2`, [NUTRI, PATIENT2]);
    expect(await req(id2)).toMatchObject({ status: 'canceled', resolution: 'link_ended' });
    await db.query('SELECT expire_appointment_requests()');
    expect((await req(id2)).status).toBe('canceled');
    // Sem vínculo ele ainda vê horários, agora como primeira consulta (frente 6): o nutricionista é elegível.
    expect((await slots(PATIENT2)).length).toBeGreaterThan(0);
    await db.query(`UPDATE nutritionist_clients SET status = 'active' WHERE nutritionist_id = $1 AND client_id = $2`, [NUTRI, PATIENT2]);
  });
});

describe('sem consultas sobrepostas', () => {
  it('durações diferentes e intervalo entre consultas (AGEN 03)', async () => {
    await clearAppointments();
    await saveAvailability({ buffer_min: 15 });
    await saveAppt(at(6, '13:00'), 60);
    // 10h com 60 min e 10h30 não passam só por começarem em horários diferentes.
    await expect(saveAppt(at(6, '13:30'), 30, NUTRI, PATIENT2)).rejects.toThrow('slot_taken');
    // Intervalo de 15 min depois de cada consulta: 14:00 cruza, 14:15 passa.
    await expect(saveAppt(at(6, '14:00'), 30, NUTRI, PATIENT2)).rejects.toThrow('slot_taken');
    await saveAppt(at(6, '14:15'), 30, NUTRI, PATIENT2);
    // Antes: 12:15 + 30 min + 15 de intervalo termina 13:00 em ponto.
    await saveAppt(at(6, '12:15'), 30, NUTRI, PATIENT2);
    await expect(saveAppt(at(6, '12:00'), 30, NUTRI, PATIENT2)).rejects.toThrow('slot_taken');
    await saveAvailability({});
  });

  it('consulta cancelada libera o horário; o paciente não fica com duas consultas ao mesmo tempo', async () => {
    await clearAppointments();
    const appt = await saveAppt(at(7, '13:00'), 60);
    await asUser(db, NUTRI, (tx) => tx.query('SELECT cancel_appointment($1)', [appt]));
    await saveAppt(at(7, '13:00'), 60, NUTRI, PATIENT2);
    // Outro nutricionista do mesmo paciente não marca em cima da consulta dele.
    await saveAppt(at(7, '15:00'), 60);
    await expect(saveAppt(at(7, '15:30'), 60, FREE_NUTRI, PATIENT)).rejects.toThrow('slot_taken');
    await saveAppt(at(7, '16:00'), 60, FREE_NUTRI, PATIENT);
  });

  it('remarcação aceita em horário ocupado dá conflito e não muda nada', async () => {
    await clearAppointments();
    const busy = at(8, '13:00');
    await saveAppt(busy, 60, NUTRI, PATIENT2);
    const appt = await saveAppt(at(8, '16:00'), 60);
    const rid = await asUser(db, PATIENT, async (tx) =>
      (await one<{ id: string }>(tx, 'SELECT request_reschedule($1, NULL, $2, $3) AS id', [appt, '', [busy]])).id);
    await expect(asUser(db, NUTRI, (tx) => tx.query('SELECT answer_reschedule($1, $2, $3, 1)', [rid, 'accept', busy]))).rejects.toThrow('slot_taken');
    expect((await one<{ status: string }>(db, 'SELECT status FROM reschedule_requests WHERE id = $1', [rid])).status).toBe('pending');
    expect(iso((await one<{ starts_at: string }>(db, 'SELECT starts_at FROM appointments WHERE id = $1', [appt])).starts_at)).toBe(at(8, '16:00'));
  });

  it('revisão sobe quando a consulta muda (SEQUENCE do .ics)', async () => {
    await clearAppointments();
    const appt = await saveAppt(at(9, '13:00'), 60);
    const rev = async () => (await one<{ revision: number }>(db, 'SELECT revision FROM appointments WHERE id = $1', [appt])).revision;
    expect(await rev()).toBe(1);
    await saveAppt(at(9, '14:00'), 60, NUTRI, PATIENT, appt);
    expect(await rev()).toBe(2);
    await db.query('UPDATE appointments SET reminded_day_at = now() WHERE id = $1', [appt]);
    expect(await rev()).toBe(2);
    await asUser(db, PATIENT, (tx) => tx.query('SELECT cancel_appointment($1)', [appt]));
    expect(await rev()).toBe(3);
  });

  it('job de lembretes rodando duas vezes não repete o aviso (AGEN 07)', async () => {
    await clearAppointments();
    await saveAppt(at(10, '13:00'), 60);
    await db.query(`UPDATE appointments SET starts_at = now() + interval '30 minutes', reminded_day_at = NULL, reminded_hour_at = NULL`);
    const count = async () => (await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM notifications WHERE kind = 'appointment_reminder'`)).n;
    const before = await count();
    await db.query('SELECT send_appointment_reminders()');
    const after = await count();
    expect(after).toBe(before + 2);
    await db.query('SELECT send_appointment_reminders()');
    expect(await count()).toBe(after);
  });
});
