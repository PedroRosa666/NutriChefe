// Achados baixos da auditoria de 12/11 (20261130120000_security_low_findings.sql):
// tentativas de convite com limite, nome travado com CRN aprovado e teto do registro de erros.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const NUTRI = '00000000-0000-4000-8000-0000000007a1';
const PATIENT = '00000000-0000-4000-8000-0000000007a2';
const GUESSER = '00000000-0000-4000-8000-0000000007a3';
const ADMIN = '00000000-0000-4000-8000-0000000007a4';

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${NUTRI}'), ('${PATIENT}'), ('${GUESSER}'), ('${ADMIN}');
    INSERT INTO profiles (id, full_name, user_type) VALUES
      ('${NUTRI}', 'Dra. Ana', 'Nutritionist'), ('${PATIENT}', 'Carla', 'Client'),
      ('${GUESSER}', 'Gustavo', 'Client'), ('${ADMIN}', 'Admin', 'Client');
    UPDATE profiles SET crn_status = 'approved' WHERE id = '${NUTRI}';
    INSERT INTO app_admins (user_id) VALUES ('${ADMIN}');
    -- Em produção cada um edita o próprio perfil (política antiga, fora das migrations do teste).
    GRANT UPDATE (full_name) ON profiles TO authenticated;
    CREATE POLICY "own profile update (teste)" ON profiles FOR UPDATE TO authenticated USING (true);
  `);
}, 60000);

const redeem = (uid: string, code: string) =>
  asUser(db, uid, async (tx) => (await tx.query<{ id: string | null }>('SELECT redeem_nutritionist_invite($1) AS id', [code])).rows[0].id);

describe('convite: tentativas', () => {
  it('código errado devolve NULL e conta; na 11ª tentativa da hora, bloqueia', async () => {
    for (let i = 0; i < 10; i++) expect(await redeem(GUESSER, `ZZZZ${i}000`)).toBeNull();
    await expect(redeem(GUESSER, 'ZZZZ9999')).rejects.toThrow('too_many_attempts');
    const code = await asUser(db, NUTRI, async (tx) =>
      (await tx.query<{ code: string }>('SELECT * FROM create_nutritionist_invite()')).rows[0].code);
    // Bloqueado até com o código certo; outro paciente não é afetado.
    await expect(redeem(GUESSER, code)).rejects.toThrow('too_many_attempts');
    expect(await redeem(PATIENT, code)).toBe(NUTRI);
  });

  it('tentativas de mais de uma hora não contam', async () => {
    await db.query(`UPDATE invite_redeem_failures SET created_at = now() - interval '2 hours'`);
    expect(await redeem(GUESSER, 'ZZZZ0000')).toBeNull();
  });

  it('ninguém lê a tabela de tentativas', async () => {
    await expect(asUser(db, GUESSER, (tx) => tx.query('SELECT * FROM invite_redeem_failures'))).rejects.toThrow();
  });
});

describe('nome com CRN aprovado', () => {
  const rename = (uid: string, target: string, name: string) =>
    asUser(db, uid, (tx) => tx.query('UPDATE profiles SET full_name = $1 WHERE id = $2', [name, target]));
  const nameOf = async (id: string) =>
    (await db.query<{ full_name: string }>('SELECT full_name FROM profiles WHERE id = $1', [id])).rows[0].full_name;

  it('a nutricionista aprovada não troca o próprio nome', async () => {
    await expect(rename(NUTRI, NUTRI, 'Outra Pessoa')).rejects.toThrow('name_locked');
    expect(await nameOf(NUTRI)).toBe('Dra. Ana');
  });

  it('o administrador troca; paciente troca o próprio nome à vontade', async () => {
    await rename(ADMIN, NUTRI, 'Dra. Ana Lima');
    expect(await nameOf(NUTRI)).toBe('Dra. Ana Lima');
    await rename(PATIENT, PATIENT, 'Carla Souza');
    expect(await nameOf(PATIENT)).toBe('Carla Souza');
  });

  it('sem CRN aprovado o nome é livre', async () => {
    await db.query(`UPDATE profiles SET crn_status = 'pending' WHERE id = $1`, [NUTRI]);
    await rename(NUTRI, NUTRI, 'Ana L.');
    expect(await nameOf(NUTRI)).toBe('Ana L.');
  });
});

describe('client_errors com teto', () => {
  const report = (message: string, agent = 'x') =>
    db.transaction(async (tx) => {
      await tx.exec('SET LOCAL ROLE anon');
      await tx.query('INSERT INTO client_errors (message, user_agent) VALUES ($1, $2)', [message, agent]);
    });
  const count = async () => (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM client_errors')).rows[0].n;

  it('mensagem repetida em 10 minutos não grava de novo, mesmo variando o navegador', async () => {
    await report('quebrou', 'a');
    await report('quebrou', 'b');
    expect(await count()).toBe(1);
  });

  it('sem login, para em 200 por hora sem dar erro', async () => {
    for (let i = 0; i < 230; i++) await report(`erro ${i}`);
    expect(await count()).toBe(200);
  });
});
