// ANA: anamnese estruturada (20261201120000_anamnesis.sql). Critérios ANA 01 a 08 do plano de
// implementação que cabem no banco: escopo por paciente e nutricionista, validação, versões,
// revisão, nota interna e acesso depois do fim do vínculo.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';
import { ANAMNESIS_FORMS } from '../../src/lib/anamnesis-form';

const NUTRI = '00000000-0000-4000-8000-0000000008a1';
const PATIENT = '00000000-0000-4000-8000-0000000008a2';
const OTHER_PATIENT = '00000000-0000-4000-8000-0000000008a3';
const OTHER_NUTRI = '00000000-0000-4000-8000-0000000008a4';

let db: PGlite;

const one = async <T,>(tx: { query: PGlite['query'] }, sql: string, params: unknown[] = []) =>
  (await tx.query<T>(sql, params)).rows[0];

const link = async (patient: string, nutri = NUTRI) => {
  const code = await asUser(db, nutri, async (tx) => (await one<{ code: string }>(tx, 'SELECT * FROM create_nutritionist_invite()')).code);
  await asUser(db, patient, (tx) => tx.query('SELECT redeem_nutritionist_invite($1)', [code]));
};
const responseOf = (patient: string, nutri = NUTRI) =>
  db.query<{ id: string; revision: number; status: string }>(
    'SELECT id, revision, status FROM anamnesis_responses WHERE client_id = $1 AND nutritionist_id = $2', [patient, nutri]
  ).then((r) => r.rows[0]);
const save = (uid: string, id: string, answers: unknown, revision: number, submit = false) =>
  asUser(db, uid, async (tx) =>
    (await one<{ r: { revision: number; status: string } }>(tx, 'SELECT save_anamnesis($1, $2, $3, $4) AS r', [id, JSON.stringify(answers), revision, submit])).r);

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${NUTRI}'), ('${PATIENT}'), ('${OTHER_PATIENT}'), ('${OTHER_NUTRI}');
    INSERT INTO profiles (id, full_name, user_type) VALUES
      ('${NUTRI}', 'Dra. Ana', 'Nutritionist'), ('${PATIENT}', 'Carla', 'Client'),
      ('${OTHER_PATIENT}', 'Diego', 'Client'), ('${OTHER_NUTRI}', 'Dr. Bruno', 'Nutritionist');
    UPDATE profiles SET crn_status = 'approved' WHERE id IN ('${NUTRI}', '${OTHER_NUTRI}');
  `);
  await link(PATIENT);
  await link(OTHER_PATIENT);
}, 60000);

describe('formulário', () => {
  it('a v1 do banco é a mesma do app', async () => {
    const row = await one<{ questions: unknown }>(db, 'SELECT questions FROM anamnesis_forms WHERE version = 1');
    expect(row.questions).toEqual(ANAMNESIS_FORMS[1]);
  });
});

describe('criação e escopo', () => {
  it('aceitar o convite cria a anamnese em rascunho, uma por paciente e nutricionista', async () => {
    const r = await responseOf(PATIENT);
    expect(r.status).toBe('draft');
    const count = await one<{ n: number }>(db, 'SELECT count(*)::int AS n FROM anamnesis_responses WHERE client_id = $1', [PATIENT]);
    expect(count.n).toBe(1);
  });

  it('paciente não lê a de outro; nutricionista sem vínculo não lê nada', async () => {
    const seen = await asUser(db, OTHER_PATIENT, (tx) => tx.query('SELECT id FROM anamnesis_responses'));
    expect(seen.rows).toHaveLength(1);
    const stranger = await asUser(db, OTHER_NUTRI, (tx) => tx.query('SELECT id FROM anamnesis_responses'));
    expect(stranger.rows).toHaveLength(0);
  });

  it('ninguém grava direto na tabela', async () => {
    const r = await responseOf(PATIENT);
    await expect(asUser(db, PATIENT, (tx) => tx.query(`UPDATE anamnesis_responses SET status = 'reviewed' WHERE id = $1`, [r.id]))).rejects.toThrow();
  });
});

describe('salvar e enviar', () => {
  it('rascunho guarda as respostas sem avisar o nutricionista', async () => {
    const r = await responseOf(PATIENT);
    const out = await save(PATIENT, r.id, { sleep_hours: { state: 'answered', value: '7_8' }, conditions: { state: 'not_applicable' } }, r.revision);
    expect(out).toEqual({ revision: r.revision + 1, status: 'draft' });
    const n = await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM notifications WHERE kind = 'anamnesis_submitted'`);
    expect(n.n).toBe(0);
  });

  it('recusa chave, opção, estado ou tamanho fora do formulário', async () => {
    const r = await responseOf(PATIENT);
    for (const bad of [
      { unknown_key: { state: 'answered', value: 'x' } },
      { sleep_hours: { state: 'answered', value: '12' } },
      { conditions: { state: 'maybe' } },
      { conditions: { state: 'not_applicable', value: 'x' } },
      { conditions: { state: 'answered', value: 'x'.repeat(1001) } },
      { conditions: { state: 'answered', value: '   ' } },
      { conditions: { state: 'answered', value: 'x', extra: 1 } },
    ]) {
      await expect(save(PATIENT, r.id, bad, r.revision)).rejects.toThrow('validation_failed');
    }
  });

  it('revisão antiga dá conflito (duas abas)', async () => {
    const r = await responseOf(PATIENT);
    await expect(save(PATIENT, r.id, {}, r.revision - 1)).rejects.toThrow('version_conflict');
  });

  it('outro paciente e o nutricionista não salvam respostas do paciente', async () => {
    const r = await responseOf(PATIENT);
    await expect(save(OTHER_PATIENT, r.id, {}, r.revision)).rejects.toThrow('not_allowed');
    await expect(save(NUTRI, r.id, {}, r.revision)).rejects.toThrow('not_allowed');
  });

  it('enviar grava uma versão fixa e avisa o nutricionista sem o texto das respostas', async () => {
    const r = await responseOf(PATIENT);
    const answers = { sleep_hours: { state: 'answered', value: '7_8' }, medications: { state: 'answered', value: 'Remédio X' } };
    const out = await save(PATIENT, r.id, answers, r.revision, true);
    expect(out.status).toBe('submitted');
    const v = await one<{ n: number }>(db, 'SELECT count(*)::int AS n FROM anamnesis_versions WHERE response_id = $1', [r.id]);
    expect(v.n).toBe(1);
    const note = await one<{ data: Record<string, unknown> }>(db, `SELECT data FROM notifications WHERE kind = 'anamnesis_submitted' AND user_id = $1`, [NUTRI]);
    expect(JSON.stringify(note.data)).not.toContain('Remédio');
  });

  it('enviar de novo sem mudar nada não cria outra versão', async () => {
    const r = await responseOf(PATIENT);
    const row = await one<{ answers: unknown }>(db, 'SELECT answers FROM anamnesis_responses WHERE id = $1', [r.id]);
    const out = await save(PATIENT, r.id, row.answers, r.revision, true);
    expect(out.revision).toBe(r.revision);
    const v = await one<{ n: number }>(db, 'SELECT count(*)::int AS n FROM anamnesis_versions WHERE response_id = $1', [r.id]);
    expect(v.n).toBe(1);
  });
});

describe('revisão e nota interna', () => {
  it('o nutricionista revisa a versão que está vendo e o paciente é avisado', async () => {
    const r = await responseOf(PATIENT);
    await expect(asUser(db, NUTRI, (tx) => tx.query('SELECT review_anamnesis($1, $2)', [r.id, r.revision - 1]))).rejects.toThrow('version_conflict');
    await asUser(db, NUTRI, (tx) => tx.query('SELECT review_anamnesis($1, $2)', [r.id, r.revision]));
    const after = await one<{ status: string; reviewed_revision: number }>(db, 'SELECT status, reviewed_revision FROM anamnesis_responses WHERE id = $1', [r.id]);
    expect(after).toEqual({ status: 'reviewed', reviewed_revision: r.revision });
    const n = await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM notifications WHERE kind = 'anamnesis_reviewed' AND user_id = $1`, [PATIENT]);
    expect(n.n).toBe(1);
  });

  it('o paciente muda depois da revisão: volta a pedir revisão e a marca antiga continua só como histórico', async () => {
    const r = await responseOf(PATIENT);
    await save(PATIENT, r.id, { sleep_hours: { state: 'answered', value: '5_6' } }, r.revision, true);
    const after = await one<{ status: string; revision: number; reviewed_revision: number }>(
      db, 'SELECT status, revision, reviewed_revision FROM anamnesis_responses WHERE id = $1', [r.id]);
    expect(after.status).toBe('submitted');
    expect(after.revision).toBeGreaterThan(after.reviewed_revision);
  });

  it('rascunho depois do envio: o nutricionista continua vendo só o que foi enviado', async () => {
    const r = await responseOf(PATIENT);
    const sent = await one<{ answers: unknown }>(db, 'SELECT answers FROM anamnesis_responses WHERE id = $1', [r.id]);
    await save(PATIENT, r.id, { medications: { state: 'answered', value: 'Segredo em rascunho' } }, r.revision);
    const nutriView = await asUser(db, NUTRI, (tx) => tx.query<{ answers: unknown }>('SELECT answers FROM anamnesis_responses WHERE id = $1', [r.id]));
    expect(nutriView.rows[0].answers).toEqual(sent.answers);
    const drafts = await asUser(db, NUTRI, (tx) => tx.query('SELECT * FROM anamnesis_drafts'));
    expect(drafts.rows).toHaveLength(0);
    const mine = await asUser(db, PATIENT, (tx) => tx.query<{ answers: { medications: { value: string } } }>('SELECT answers FROM anamnesis_drafts'));
    expect(mine.rows[0].answers.medications.value).toBe('Segredo em rascunho');
    // Enviar o rascunho apaga o rascunho e passa a valer para o nutricionista.
    const now = await responseOf(PATIENT);
    await save(PATIENT, r.id, mine.rows[0].answers, now.revision, true);
    const left = await one<{ n: number }>(db, 'SELECT count(*)::int AS n FROM anamnesis_drafts WHERE response_id = $1', [r.id]);
    expect(left.n).toBe(0);
  });

  it('a nota interna é só do nutricionista: o paciente não lê', async () => {
    const r = await responseOf(PATIENT);
    await asUser(db, NUTRI, (tx) => tx.query('SELECT save_anamnesis_note($1, $2)', [r.id, 'Investigar sono']));
    const mine = await asUser(db, NUTRI, (tx) => tx.query<{ body: string }>('SELECT body FROM anamnesis_notes WHERE response_id = $1', [r.id]));
    expect(mine.rows[0].body).toBe('Investigar sono');
    const patient = await asUser(db, PATIENT, (tx) => tx.query('SELECT body FROM anamnesis_notes'));
    expect(patient.rows).toHaveLength(0);
    await expect(asUser(db, PATIENT, (tx) => tx.query('SELECT save_anamnesis_note($1, $2)', [r.id, 'x']))).rejects.toThrow('not_allowed');
  });
});

describe('fim do vínculo', () => {
  it('o nutricionista perde o acesso; o paciente continua com as respostas', async () => {
    await db.query(`UPDATE nutritionist_clients SET status = 'ended', ended_at = now() WHERE client_id = $1`, [PATIENT]);
    const nutri = await asUser(db, NUTRI, (tx) => tx.query('SELECT id FROM anamnesis_responses WHERE client_id = $1', [PATIENT]));
    expect(nutri.rows).toHaveLength(0);
    const notes = await asUser(db, NUTRI, (tx) => tx.query('SELECT body FROM anamnesis_notes'));
    expect(notes.rows).toHaveLength(0);
    const versions = await asUser(db, NUTRI, (tx) => tx.query('SELECT id FROM anamnesis_versions'));
    expect(versions.rows.length).toBeLessThanOrEqual(0);
    const own = await asUser(db, PATIENT, (tx) => tx.query('SELECT id FROM anamnesis_responses'));
    expect(own.rows).toHaveLength(1);
    const r = await responseOf(PATIENT);
    await expect(asUser(db, NUTRI, (tx) => tx.query('SELECT review_anamnesis($1, $2)', [r.id, r.revision]))).rejects.toThrow('not_allowed');
  });
});
