// Lista de pacientes numa consulta só (20261113120000_patients_overview.sql).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const NUTRI = '00000000-0000-4000-8000-0000000006a1';
const PATIENT = '00000000-0000-4000-8000-0000000006a2';
const STRANGER = '00000000-0000-4000-8000-0000000006a3';

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${NUTRI}', 'n@x.com'), ('${PATIENT}', 'p@x.com'), ('${STRANGER}', 's@x.com');
    INSERT INTO profiles (id, full_name, user_type) VALUES ('${NUTRI}', 'Nutri', 'Nutritionist'), ('${PATIENT}', 'Ana', 'Client'),
      ('${STRANGER}', 'Bia', 'Nutritionist');
    INSERT INTO nutritionist_clients (nutritionist_id, client_id, status) VALUES ('${NUTRI}', '${PATIENT}', 'active');
    INSERT INTO nutrition_goals (user_id, calories) VALUES ('${PATIENT}', 1800);
    -- Dois registros hoje, um há 3 dias e um há 20 dias (fora da semana, mas é o histórico).
    INSERT INTO nutrition_log_entries (user_id, entry_date, recipe_title, servings, per_serving) VALUES
      ('${PATIENT}', app_today(), 'Café', 1, '{"calories": 400}'),
      ('${PATIENT}', app_today(), 'Almoço', 2, '{"calories": 300}'),
      ('${PATIENT}', app_today() - 3, 'Jantar', 1, '{"calories": 500}'),
      ('${PATIENT}', app_today() - 20, 'Antigo', 1, '{"calories": 999}');
  `);
});

describe('patients_overview', () => {
  it('resume a semana e guarda o último registro', async () => {
    const rows = await asUser(db, NUTRI, async (tx) =>
      (await tx.query<{ client_id: string; days7: number; kcal7: string; goal_kcal: string; last_log: string; pending_swaps: number; unread_messages: number }>(
        'SELECT * FROM patients_overview()'
      )).rows
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].client_id).toBe(PATIENT);
    expect(rows[0].days7).toBe(2);
    expect(Number(rows[0].kcal7)).toBe(400 + 600 + 500);
    expect(Number(rows[0].goal_kcal)).toBe(1800);
    expect(rows[0].pending_swaps).toBe(0);
    expect(rows[0].unread_messages).toBe(0);
  });

  it('paciente parado há mais de 7 dias ainda mostra o último registro', async () => {
    await db.query(`DELETE FROM nutrition_log_entries WHERE user_id = $1 AND entry_date > app_today() - 10`, [PATIENT]);
    const row = await asUser(db, NUTRI, async (tx) =>
      (await tx.query<{ days7: number; last_log: string | null }>('SELECT days7, last_log::text FROM patients_overview()')).rows[0]
    );
    expect(row.days7).toBe(0);
    expect(row.last_log).not.toBeNull();
  });

  it('conta anamnese para revisar e pedidos de agenda que esperam o nutricionista (fila e lista)', async () => {
    await db.exec(`
      -- O vínculo já cria a anamnese (rascunho): passa a enviada.
      INSERT INTO anamnesis_responses (client_id, nutritionist_id, form_version, status) VALUES ('${PATIENT}', '${NUTRI}', 1, 'submitted')
        ON CONFLICT (client_id, nutritionist_id) DO UPDATE SET status = 'submitted', submitted_revision = anamnesis_responses.revision, submitted_at = now();
      INSERT INTO appointments (id, nutritionist_id, client_id, starts_at) VALUES
        ('00000000-0000-4000-8000-0000000006b1', '${NUTRI}', '${PATIENT}', now() + interval '3 days'),
        ('00000000-0000-4000-8000-0000000006b2', '${NUTRI}', '${PATIENT}', now() + interval '4 days');
      -- Remarcação esperando o nutricionista (conta) e outra com proposta dele em aberto (a vez é do paciente: não conta).
      INSERT INTO reschedule_requests (appointment_id, client_id, nutritionist_id, appointment_starts_at, proposed_starts_at)
        SELECT id, client_id, nutritionist_id, starts_at,
               CASE WHEN id = '00000000-0000-4000-8000-0000000006b2' THEN now() + interval '5 days' END
        FROM appointments WHERE nutritionist_id = '${NUTRI}';
      INSERT INTO appointment_requests (nutritionist_id, client_id, starts_at, duration_min)
        VALUES ('${NUTRI}', '${PATIENT}', now() + interval '6 days', 60);
    `);
    const [attention, overview] = await asUser(db, NUTRI, async (tx) => [
      (await tx.query<{ anamnesis_to_review: number; scheduling_requests: number }>('SELECT anamnesis_to_review, scheduling_requests FROM patients_attention()')).rows[0],
      (await tx.query<{ anamnesis_to_review: number; scheduling_requests: number }>('SELECT anamnesis_to_review, scheduling_requests FROM patients_overview()')).rows[0],
    ]);
    expect(attention).toEqual({ anamnesis_to_review: 1, scheduling_requests: 2 });
    expect(overview).toEqual({ anamnesis_to_review: 1, scheduling_requests: 2 });
  });

  it('outro nutricionista não vê os pacientes de ninguém', async () => {
    const rows = await asUser(db, STRANGER, async (tx) => (await tx.query('SELECT * FROM patients_overview()')).rows);
    expect(rows).toHaveLength(0);
  });
});
