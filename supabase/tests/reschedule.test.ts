// AGEN A: pedido de remarcação (20261205120000_reschedule_requests.sql). Critérios AGEN 01, 04, 08, 09
// e 10 do plano de implementação, mais um pedido aberto por consulta e resposta em versão velha.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const NUTRI = '00000000-0000-4000-8000-0000000011a1';
const PATIENT = '00000000-0000-4000-8000-0000000011a2';
const OTHER = '00000000-0000-4000-8000-0000000011a3';

let db: PGlite;

const one = async <T,>(tx: { query: PGlite['query'] }, sql: string, params: unknown[] = []) =>
  (await tx.query<T>(sql, params)).rows[0];

type Req = { id: string; status: string; resolution: string | null; revision: number; proposed_starts_at: string | null };
type Appt = { id: string; starts_at: string; status: string };

const inDays = (d: number, h = 10) => {
  const x = new Date(Date.now() + d * 86400000);
  x.setUTCHours(h, 0, 0, 0);
  return x.toISOString();
};

const newAppointment = async (days = 5) =>
  (await one<{ id: string }>(db, `INSERT INTO appointments (nutritionist_id, client_id, starts_at) VALUES ($1, $2, $3) RETURNING id`, [NUTRI, PATIENT, inDays(days)])).id;
const appointment = async (id: string) => one<Appt>(db, 'SELECT id, starts_at, status FROM appointments WHERE id = $1', [id]);
const request = async (id: string) => one<Req>(db, 'SELECT * FROM reschedule_requests WHERE id = $1', [id]);
const ask = (appt: string, preferred: string[] = [inDays(7), inDays(8)], uid = PATIENT) =>
  asUser(db, uid, async (tx) => (await one<{ id: string }>(tx, 'SELECT request_reschedule($1, $2, $3, $4) AS id', [appt, 'travel', 'Vou viajar', preferred])).id);
const answer = (req: string, action: string, startsAt: string | null, revision: number) =>
  asUser(db, NUTRI, (tx) => tx.query('SELECT answer_reschedule($1, $2, $3, $4)', [req, action, startsAt, revision]));
const respond = (req: string, action: string, revision: number) =>
  asUser(db, PATIENT, (tx) => tx.query('SELECT respond_reschedule($1, $2, $3)', [req, action, revision]));

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${NUTRI}'), ('${PATIENT}'), ('${OTHER}');
    INSERT INTO profiles (id, full_name, user_type) VALUES
      ('${NUTRI}', 'Dra. Ana', 'Nutritionist'), ('${PATIENT}', 'Carla', 'Client'), ('${OTHER}', 'Bia', 'Client');
    UPDATE profiles SET crn_status = 'approved' WHERE id = '${NUTRI}';
  `);
  const code = await asUser(db, NUTRI, async (tx) => (await one<{ code: string }>(tx, 'SELECT * FROM create_nutritionist_invite()')).code);
  await asUser(db, PATIENT, (tx) => tx.query('SELECT redeem_nutritionist_invite($1)', [code]));
}, 60000);

describe('pedido de remarcação', () => {
  it('pedir mantém a consulta original até o aceite e avisa o nutricionista (AGEN 01)', async () => {
    const appt = await newAppointment();
    const before = await appointment(appt);
    const req = await ask(appt);
    expect((await request(req)).status).toBe('pending');
    expect(await appointment(appt)).toEqual(before);
    const n = await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND kind = 'reschedule_requested'`, [NUTRI]);
    expect(n.n).toBe(1);
  });

  it('só um pedido aberto por consulta; outra pessoa não pede', async () => {
    const appt = await newAppointment(6);
    await ask(appt);
    await expect(ask(appt)).rejects.toThrow('operation_conflict');
    await expect(ask(appt, [inDays(9)], OTHER)).rejects.toThrow('not_allowed');
  });

  it('horário de preferência no passado é recusado', async () => {
    const appt = await newAppointment(7);
    await expect(ask(appt, [inDays(-1)])).rejects.toThrow('validation_failed');
  });

  it('aceitar um horário pedido muda consulta e pedido juntos; resposta em versão velha dá conflito', async () => {
    const appt = await newAppointment(10);
    const wanted = inDays(12);
    const req = await ask(appt, [wanted]);
    await expect(answer(req, 'accept', inDays(13), 1)).rejects.toThrow('validation_failed');
    await answer(req, 'accept', wanted, 1);
    expect(new Date((await appointment(appt)).starts_at).toISOString()).toBe(wanted);
    expect(await request(req)).toMatchObject({ status: 'accepted', resolution: 'accepted_request' });
    await expect(answer(req, 'decline', null, 1)).rejects.toThrow('version_conflict');
  });

  it('recusa preserva a consulta original (AGEN 08)', async () => {
    const appt = await newAppointment(11);
    const before = await appointment(appt);
    const req = await ask(appt);
    await answer(req, 'decline', null, 1);
    expect(await request(req)).toMatchObject({ status: 'declined', resolution: 'declined_by_nutritionist' });
    expect(await appointment(appt)).toEqual(before);
  });

  it('contraproposta exige confirmação do paciente (AGEN 09)', async () => {
    const appt = await newAppointment(14);
    const before = await appointment(appt);
    const req = await ask(appt);
    const proposed = inDays(15, 14);
    await answer(req, 'propose', proposed, 1);
    let r = await request(req);
    expect(r.status).toBe('pending');
    expect(await appointment(appt)).toEqual(before);
    // Com proposta aberta, o nutricionista não aceita por cima.
    await expect(answer(req, 'accept', inDays(7), r.revision)).rejects.toThrow('operation_conflict');
    await respond(req, 'accept', r.revision);
    r = await request(req);
    expect(r).toMatchObject({ status: 'accepted', resolution: 'accepted_proposal' });
    expect(new Date((await appointment(appt)).starts_at).toISOString()).toBe(proposed);
  });

  it('paciente recusa a proposta: consulta original continua', async () => {
    const appt = await newAppointment(16);
    const before = await appointment(appt);
    const req = await ask(appt);
    await answer(req, 'propose', inDays(17), 1);
    await respond(req, 'decline', 2);
    expect(await request(req)).toMatchObject({ status: 'declined', resolution: 'declined_by_client' });
    expect(await appointment(appt)).toEqual(before);
  });

  it('cancelar a consulta invalida o pedido (AGEN 04); remarcar por outro caminho também, com o motivo', async () => {
    const a1 = await newAppointment(18);
    const r1 = await ask(a1);
    await asUser(db, NUTRI, (tx) => tx.query('SELECT cancel_appointment($1)', [a1]));
    expect(await request(r1)).toMatchObject({ status: 'canceled', resolution: 'appointment_canceled' });

    const a2 = await newAppointment(19);
    const r2 = await ask(a2);
    await asUser(db, NUTRI, (tx) =>
      tx.query(`SELECT save_appointment($1, $2, $3, 60::smallint, 'in_person', '', '')`, [a2, PATIENT, inDays(20)]));
    expect(await request(r2)).toMatchObject({ status: 'canceled', resolution: 'appointment_rescheduled' });
    await expect(answer(r2, 'decline', null, 2)).rejects.toThrow('resource_archived');
  });

  it('paciente desiste do pedido', async () => {
    const appt = await newAppointment(21);
    const req = await ask(appt);
    await respond(req, 'withdraw', 1);
    expect(await request(req)).toMatchObject({ status: 'canceled', resolution: 'withdrawn' });
  });

  it('horário original que passou expira o pedido', async () => {
    const appt = await newAppointment(22);
    const req = await ask(appt);
    await db.query(`UPDATE reschedule_requests SET appointment_starts_at = now() - interval '1 minute' WHERE id = $1`, [req]);
    await db.query('SELECT expire_reschedule_requests()');
    expect(await request(req)).toMatchObject({ status: 'expired', resolution: 'expired' });
  });

  it('fim do vínculo encerra os pedidos e não deixa pedir de novo (AGEN 10)', async () => {
    const appt = await newAppointment(23);
    const req = await ask(appt);
    await asUser(db, PATIENT, (tx) =>
      tx.query(`UPDATE nutritionist_clients SET status = 'ended' WHERE client_id = $1 AND nutritionist_id = $2`, [PATIENT, NUTRI]));
    const r = await request(req);
    expect(r.status).toBe('canceled');
    expect(['link_ended', 'appointment_canceled']).toContain(r.resolution);
    expect((await appointment(appt)).status).toBe('canceled');
    await expect(ask(appt)).rejects.toThrow('not_allowed');
    // O job não reabre nada.
    await db.query('SELECT expire_reschedule_requests()');
    expect((await request(req)).status).toBe('canceled');
  });
});
