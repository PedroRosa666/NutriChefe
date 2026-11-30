// EVO: linha do tempo e notas de evolução (20261202120000_care_timeline.sql). Critérios EVO 01 a 06
// do plano de implementação que cabem no banco.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const NUTRI = '00000000-0000-4000-8000-0000000009a1';
const PATIENT = '00000000-0000-4000-8000-0000000009a2';
const OTHER_NUTRI = '00000000-0000-4000-8000-0000000009a3';

let db: PGlite;

const one = async <T,>(tx: { query: PGlite['query'] }, sql: string, params: unknown[] = []) =>
  (await tx.query<T>(sql, params)).rows[0];

type Item = { id: string; kind: string; occurred_at: string; summary: Record<string, unknown> };
const timeline = (uid: string, opts: { before?: Item; limit?: number; kinds?: string[] } = {}) =>
  asUser(db, uid, async (tx) =>
    (await tx.query<Item>('SELECT * FROM care_timeline($1, $2, $3, $4, $5)', [
      PATIENT, opts.before?.occurred_at ?? null, opts.before?.id ?? null, opts.limit ?? 30, opts.kinds ?? null,
    ])).rows);

const saveNote = (uid: string, body: string, visibility = 'internal', id: string | null = null, revision = 1) =>
  asUser(db, uid, async (tx) =>
    (await one<{ r: { id: string; revision: number } }>(tx, 'SELECT save_care_note($1, $2, $3, $4, NULL, $5) AS r', [id, PATIENT, body, visibility, revision])).r);
const finalize = (uid: string, id: string, revision: number) =>
  asUser(db, uid, (tx) => tx.query('SELECT finalize_care_note($1, $2)', [id, revision]));

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${NUTRI}'), ('${PATIENT}'), ('${OTHER_NUTRI}');
    INSERT INTO profiles (id, full_name, user_type) VALUES
      ('${NUTRI}', 'Dra. Ana', 'Nutritionist'), ('${PATIENT}', 'Carla', 'Client'), ('${OTHER_NUTRI}', 'Dr. Bruno', 'Nutritionist');
    UPDATE profiles SET crn_status = 'approved' WHERE id IN ('${NUTRI}', '${OTHER_NUTRI}');
  `);
  const code = await asUser(db, NUTRI, async (tx) => (await one<{ code: string }>(tx, 'SELECT * FROM create_nutritionist_invite()')).code);
  await asUser(db, PATIENT, (tx) => tx.query('SELECT redeem_nutritionist_invite($1)', [code]));
}, 60000);

describe('eventos de consulta e anamnese', () => {
  it('consulta marcada, remarcada e cancelada viram eventos, sem as observações da consulta', async () => {
    const id = (await one<{ id: string }>(db,
      `INSERT INTO appointments (nutritionist_id, client_id, starts_at, notes) VALUES ($1, $2, now() + interval '2 days', 'observação privada') RETURNING id`,
      [NUTRI, PATIENT])).id;
    await db.query(`UPDATE appointments SET starts_at = starts_at + interval '1 hour' WHERE id = $1`, [id]);
    await db.query(`UPDATE appointments SET status = 'canceled' WHERE id = $1`, [id]);
    const items = await timeline(NUTRI, { kinds: ['appointment_scheduled', 'appointment_rescheduled', 'appointment_canceled'] });
    expect(items.map((i) => i.kind).sort()).toEqual(['appointment_canceled', 'appointment_rescheduled', 'appointment_scheduled']);
    const moved = items.find((i) => i.kind === 'appointment_rescheduled')!;
    expect(moved.summary.previous_starts_at).toBeTruthy();
    expect(JSON.stringify(items)).not.toContain('observação privada');
  });

  it('envio e revisão da anamnese viram eventos uma vez só', async () => {
    const r = await one<{ id: string; revision: number }>(db, 'SELECT id, revision FROM anamnesis_responses WHERE client_id = $1', [PATIENT]);
    await asUser(db, PATIENT, (tx) => tx.query('SELECT save_anamnesis($1, $2, $3, true)', [r.id, '{}', r.revision]));
    await asUser(db, NUTRI, (tx) => tx.query('SELECT review_anamnesis($1, $2)', [r.id, r.revision + 1]));
    const items = await timeline(PATIENT, { kinds: ['anamnesis_submitted', 'anamnesis_reviewed'] });
    expect(items.map((i) => i.kind).sort()).toEqual(['anamnesis_reviewed', 'anamnesis_submitted']);
  });

  it('operação desfeita não deixa evento (EVO 06)', async () => {
    const before = (await timeline(NUTRI)).length;
    await expect(db.transaction(async (tx) => {
      await tx.query(`INSERT INTO appointments (nutritionist_id, client_id, starts_at) VALUES ($1, $2, now() + interval '3 days')`, [NUTRI, PATIENT]);
      throw new Error('rollback');
    })).rejects.toThrow('rollback');
    expect((await timeline(NUTRI)).length).toBe(before);
  });
});

describe('notas de evolução', () => {
  it('rascunho edita com revisão; revisão velha dá conflito', async () => {
    const draft = await saveNote(NUTRI, 'Primeira versão');
    const edited = await saveNote(NUTRI, 'Segunda versão', 'internal', draft.id, draft.revision);
    expect(edited.revision).toBe(draft.revision + 1);
    await expect(saveNote(NUTRI, 'Atrasada', 'internal', draft.id, draft.revision)).rejects.toThrow('version_conflict');
    await asUser(db, NUTRI, (tx) => tx.query('SELECT delete_care_note($1)', [draft.id]));
  });

  it('nota interna: o paciente não recebe a nota nem resumo dela (EVO 03)', async () => {
    const note = await saveNote(NUTRI, 'Suspeita de compulsão: investigar');
    await finalize(NUTRI, note.id, note.revision);
    const mine = await timeline(PATIENT);
    expect(JSON.stringify(mine)).not.toContain('compulsão');
    expect(mine.some((i) => i.id === note.id)).toBe(false);
    const direct = await asUser(db, PATIENT, (tx) => tx.query('SELECT id FROM care_notes WHERE id = $1', [note.id]));
    expect(direct.rows).toHaveLength(0);
    const notified = await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM notifications WHERE kind = 'care_note_shared'`);
    expect(notified.n).toBe(0);
  });

  it('nota compartilhada: o paciente só vê depois de finalizada, e é avisado', async () => {
    const note = await saveNote(NUTRI, 'Beba mais água ao longo do dia', 'shared');
    expect((await timeline(PATIENT)).some((i) => i.id === note.id)).toBe(false);
    await finalize(NUTRI, note.id, note.revision);
    expect((await timeline(PATIENT)).some((i) => i.id === note.id)).toBe(true);
    const notified = await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM notifications WHERE kind = 'care_note_shared' AND user_id = $1`, [PATIENT]);
    expect(notified.n).toBe(1);
  });

  it('finalizada não muda; correção vira adendo e o original continua (EVO 04)', async () => {
    const note = await saveNote(NUTRI, 'Peso 70 kg');
    await finalize(NUTRI, note.id, note.revision);
    await expect(saveNote(NUTRI, 'Peso 72 kg', 'internal', note.id, note.revision)).rejects.toThrow('resource_archived');
    await asUser(db, NUTRI, (tx) => tx.query('SELECT add_care_note_addendum($1, $2)', [note.id, 'Correção: 72 kg']));
    const rows = await asUser(db, NUTRI, (tx) => tx.query<{ body: string; amends_note_id: string | null }>(
      'SELECT body, amends_note_id FROM care_notes WHERE id = $1 OR amends_note_id = $1 ORDER BY created_at', [note.id]));
    expect(rows.rows.map((r) => r.body)).toEqual(['Peso 70 kg', 'Correção: 72 kg']);
    await expect(asUser(db, NUTRI, (tx) => tx.query('SELECT delete_care_note($1)', [note.id]))).rejects.toThrow('not_allowed');
  });

  it('outro nutricionista sem vínculo não lê nem escreve', async () => {
    expect(await timeline(OTHER_NUTRI)).toHaveLength(0);
    await expect(saveNote(OTHER_NUTRI, 'Intruso')).rejects.toThrow('not_allowed');
  });
});

describe('paginação', () => {
  it('páginas seguidas não repetem nem pulam itens, mesmo com horário igual (EVO 05)', async () => {
    // Vários eventos no mesmo instante.
    await db.query(`
      INSERT INTO care_events (client_id, nutritionist_id, kind, occurred_at, dedupe_key)
      SELECT $1, $2, 'goals_changed', '2026-01-01T12:00:00Z', 'test:' || g FROM generate_series(1, 7) g`, [PATIENT, null]);
    const all = await timeline(NUTRI, { limit: 100 });
    const pages: Item[] = [];
    let before: Item | undefined;
    for (;;) {
      const page = await timeline(NUTRI, { before, limit: 3 });
      if (!page.length) break;
      pages.push(...page);
      before = page[page.length - 1];
    }
    expect(pages.map((i) => i.id)).toEqual(all.map((i) => i.id));
    expect(new Set(pages.map((i) => i.id)).size).toBe(pages.length);
  });
});

describe('fim do vínculo', () => {
  it('o nutricionista perde a linha do tempo; continua lendo as próprias notas; o paciente fica com as compartilhadas', async () => {
    await db.query(`UPDATE nutritionist_clients SET status = 'ended', ended_at = now() WHERE client_id = $1`, [PATIENT]);
    const events = (await timeline(NUTRI)).filter((i) => i.kind !== 'note');
    expect(events).toHaveLength(0);
    const ownNotes = await asUser(db, NUTRI, (tx) => tx.query('SELECT id FROM care_notes'));
    expect(ownNotes.rows.length).toBeGreaterThan(0);
    await expect(saveNote(NUTRI, 'Depois do fim')).rejects.toThrow('not_allowed');
    expect((await timeline(PATIENT)).some((i) => i.kind === 'note')).toBe(true);
  });
});
