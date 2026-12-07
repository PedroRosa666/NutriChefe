// Funil de ativação (20261211120000_activation_funnel.sql): só o administrador lê, só contagens,
// sem demonstração nem administradores; registro = diário ou "Comi"/"Outra coisa".
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './harness';

const id = (n: number) => `00000000-0000-4000-8000-0000000a${String(n).padStart(4, '0')}`;
const ADMIN = id(1);
// Pacientes
const P_UNCONFIRMED = id(10); // perfil e registros, sem confirmar o e-mail
const P_CONFIRMED = id(11); // só confirmou
const P_PROFILE = id(12); // perfil de saúde completo, sem registro
const P_SAMEDAY = id(13); // 3 registros no mesmo dia
const P_ACTIVE = id(14); // 3 dias diferentes na 1ª semana (um deles por "Comi")
const P_LATE = id(15); // 2 dias na 1ª semana e 1 no dia 8
const P_SKIPPED = id(16); // só "Pulei" e "Comi" em 2 dias
const P_MIXED = id(17); // diário + Comi no dia 1, diário no dia 2
const P_RECENT = id(18); // 3 dias atrás, registrou
const P_OLD = id(19); // criado há 100 dias
const P_DEMO = id(20);
const ADMIN_PATIENT = ADMIN;
// Nutricionistas e pacientes deles
const N_PLAN = id(30); // CRN aprovado, paciente, plano; paciente registrou só antes do plano
const N_ACTIVE = id(31); // paciente registrou depois do plano dele
const N_OTHER = id(32); // paciente registrou depois do plano de outro nutricionista
const N_DEMO_ONLY = id(33); // CRN aprovado, só paciente demo
const N_CRN_SENT = id(34); // só enviou o CRN
const PN1 = id(40);
const PN2 = id(41);
const PN3 = id(42);
const PN_DEMO = id(43);

let db: PGlite;
const ALL_IDS = [ADMIN, P_UNCONFIRMED, P_CONFIRMED, P_PROFILE, P_SAMEDAY, P_ACTIVE, P_LATE, P_SKIPPED, P_MIXED,
  P_RECENT, P_OLD, P_DEMO, N_PLAN, N_ACTIVE, N_OTHER, N_DEMO_ONLY, N_CRN_SENT, PN1, PN2, PN3, PN_DEMO];

type Raw = { days: number; client: { steps: { key: string; count: number }[]; too_recent: number };
  nutritionist: { steps: { key: string; count: number }[] } };
const toMap = (steps: { key: string; count: number }[]) => Object.fromEntries(steps.map((s) => [s.key, s.count]));
async function raw(days = 90): Promise<Raw> {
  return asUser(db, ADMIN, async (tx) =>
    (await tx.query<{ f: Raw }>('SELECT admin_activation_funnel($1::int) AS f', [days])).rows[0].f);
}
async function funnel(days = 90) {
  const r = await raw(days);
  return { client: toMap(r.client.steps), tooRecent: r.client.too_recent, nutritionist: toMap(r.nutritionist.steps) };
}

const daysAgo = (n: number) => `now() - interval '${n} days'`;

beforeAll(async () => {
  db = await createTestDb();
  const users: [string, string, number, boolean, boolean][] = [
    // id, tipo, criado há N dias, confirmado, demo
    [ADMIN, 'Client', 30, true, false],
    [P_UNCONFIRMED, 'Client', 30, false, false],
    [P_CONFIRMED, 'Client', 30, true, false],
    [P_PROFILE, 'Client', 30, true, false],
    [P_SAMEDAY, 'Client', 30, true, false],
    [P_ACTIVE, 'Client', 30, true, false],
    [P_LATE, 'Client', 30, true, false],
    [P_SKIPPED, 'Client', 30, true, false],
    [P_MIXED, 'Client', 30, true, false],
    [P_RECENT, 'Client', 3, true, false],
    [P_OLD, 'Client', 100, true, false],
    [P_DEMO, 'Client', 30, true, true],
    [N_PLAN, 'Nutritionist', 30, true, false],
    [N_ACTIVE, 'Nutritionist', 30, true, false],
    [N_OTHER, 'Nutritionist', 30, true, false],
    [N_DEMO_ONLY, 'Nutritionist', 30, true, false],
    [N_CRN_SENT, 'Nutritionist', 30, true, false],
    [PN1, 'Client', 200, true, false],
    [PN2, 'Client', 200, true, false],
    [PN3, 'Client', 200, true, false],
    [PN_DEMO, 'Client', 200, true, true],
  ];
  for (const [uid, type, age, confirmed, demo] of users) {
    await db.exec(`
      INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('${uid}', '${uid}@x.com', ${confirmed ? 'now()' : 'NULL'});
      INSERT INTO profiles (id, full_name, user_type, created_at, is_demo) VALUES ('${uid}', 'Pessoa', '${type}', ${daysAgo(age)}, ${demo});
    `);
  }
  await db.exec(`INSERT INTO app_admins (user_id) VALUES ('${ADMIN}')`);

  // Perfil de saúde completo para todos os pacientes que passam da etapa 3 (o admin também, para provar que não conta).
  for (const uid of [ADMIN_PATIENT, P_UNCONFIRMED, P_PROFILE, P_SAMEDAY, P_ACTIVE, P_LATE, P_SKIPPED, P_MIXED, P_RECENT, P_OLD, P_DEMO]) {
    await db.exec(`INSERT INTO client_health_profiles (user_id, weight_kg, height_cm, birth_date) VALUES ('${uid}', 70, 170, '1990-01-01')`);
  }
  // Perfil incompleto não conta: P_CONFIRMED só tem o peso.
  await db.exec(`INSERT INTO client_health_profiles (user_id, weight_kg) VALUES ('${P_CONFIRMED}', 70)`);

  const log = (uid: string, dayOffsetFromCreation: number) => db.query(
    `INSERT INTO nutrition_log_entries (user_id, entry_date, recipe_title, servings, per_serving)
     SELECT $1, ((p.created_at AT TIME ZONE 'America/Sao_Paulo')::date + $2::int), 'Café', 1, '{}' FROM profiles p WHERE p.id = $1`,
    [uid, dayOffsetFromCreation]);
  const plans: Record<string, string> = {};
  const planFor = async (uid: string) => {
    if (!plans[uid]) {
      plans[uid] = (await db.query<{ id: string }>(
        `INSERT INTO meal_plans (client_id, created_by, title) VALUES ($1, $1, 'Minha semana') RETURNING id`, [uid])).rows[0].id;
    }
    return plans[uid];
  };
  const check = async (uid: string, dayOffset: number, status: string, meal = 'lunch') => db.query(
    `INSERT INTO meal_plan_checks (client_id, plan_id, check_date, meal, status)
     SELECT $1, $2, ((p.created_at AT TIME ZONE 'America/Sao_Paulo')::date + $3::int), $4, $5 FROM profiles p WHERE p.id = $1`,
    [uid, await planFor(uid), dayOffset, meal, status]);

  await log(P_UNCONFIRMED, 0); await log(P_UNCONFIRMED, 1); await log(P_UNCONFIRMED, 2);
  await log(P_SAMEDAY, 1); await log(P_SAMEDAY, 1); await log(P_SAMEDAY, 1);
  await log(P_ACTIVE, 0); await log(P_ACTIVE, 3); await check(P_ACTIVE, 6, 'ate');
  await log(P_LATE, 0); await log(P_LATE, 1); await log(P_LATE, 7);
  await check(P_SKIPPED, 0, 'skipped'); await check(P_SKIPPED, 1, 'skipped'); await check(P_SKIPPED, 2, 'other');
  await check(P_SKIPPED, 3, 'ate');
  await log(P_MIXED, 0); await check(P_MIXED, 0, 'ate'); await log(P_MIXED, 1);
  await log(P_RECENT, 0); await log(P_RECENT, 1); await log(P_RECENT, 2);
  await log(P_OLD, 0); await log(P_OLD, 1); await log(P_OLD, 2);
  await log(P_DEMO, 0); await log(P_DEMO, 1); await log(P_DEMO, 2);
  await log(ADMIN_PATIENT, 0); await log(ADMIN_PATIENT, 1); await log(ADMIN_PATIENT, 2);

  // Nutricionistas: CRN enviado (N_CRN_SENT pendente; os outros aprovados).
  for (const [uid, status] of [[N_PLAN, 'approved'], [N_ACTIVE, 'approved'], [N_OTHER, 'approved'], [N_DEMO_ONLY, 'approved'], [N_CRN_SENT, 'pending']]) {
    await db.exec(`INSERT INTO nutritionist_verifications (user_id, full_name, crn_region, crn_number, card_path, selfie_path, status)
      VALUES ('${uid}', 'Pessoa Nutri', 3, '12345', 'c', 's', '${status}')`);
  }
  // Vínculos: N_PLAN-PN1, N_ACTIVE-PN2, N_OTHER-PN3 e N_ACTIVE-PN3 (outro nutricionista publica para PN3), N_DEMO_ONLY-PN_DEMO.
  await db.exec(`INSERT INTO nutritionist_clients (nutritionist_id, client_id) VALUES
    ('${N_PLAN}', '${PN1}'), ('${N_ACTIVE}', '${PN2}'), ('${N_OTHER}', '${PN3}'), ('${N_ACTIVE}', '${PN3}')`);
  // O banco já impede vínculo entre demo e conta real (demo_link_guard); o funil filtra mesmo assim,
  // então o vínculo entra com os gatilhos desligados para provar o filtro.
  await db.exec(`SET session_replication_role = replica;
    INSERT INTO nutritionist_clients (nutritionist_id, client_id) VALUES ('${N_DEMO_ONLY}', '${PN_DEMO}');
    SET session_replication_role = origin;`);
  const publish = async (nutri: string, patient: string, ago: number) => {
    const plan = (await db.query<{ id: string }>(
      `INSERT INTO meal_plans (client_id, created_by, title) VALUES ($1, $2, 'Plano') RETURNING id`, [patient, nutri])).rows[0].id;
    await db.query(
      `INSERT INTO meal_plan_versions (plan_id, client_id, number, plan_revision, valid_from, content, published_by, published_at)
       VALUES ($1, $2, 1, 1, current_date, '{}'::jsonb, $3, now() - make_interval(days => $4))`, [plan, patient, nutri, ago]);
  };
  // N_PLAN publica há 5 dias; PN1 registrou há 10 dias (antes do plano).
  await publish(N_PLAN, PN1, 5);
  await db.query(`INSERT INTO nutrition_log_entries (user_id, entry_date, recipe_title, servings, per_serving) VALUES ($1, current_date - 10, 'x', 1, '{}')`, [PN1]);
  // N_ACTIVE publica há 5 dias para PN2; PN2 registra hoje.
  await publish(N_ACTIVE, PN2, 5);
  await db.query(`INSERT INTO nutrition_log_entries (user_id, entry_date, recipe_title, servings, per_serving) VALUES ($1, current_date, 'x', 1, '{}')`, [PN2]);
  // N_OTHER publica há 2 dias para PN3; N_ACTIVE publicou para PN3 há 20 dias; PN3 registrou há 10 dias
  // (depois do plano de N_ACTIVE, antes do plano de N_OTHER).
  await publish(N_OTHER, PN3, 2);
  await publish(N_ACTIVE, PN3, 20);
  await db.query(`INSERT INTO nutrition_log_entries (user_id, entry_date, recipe_title, servings, per_serving) VALUES ($1, current_date - 10, 'x', 1, '{}')`, [PN3]);
  // N_DEMO_ONLY publica para o paciente demo, que registra hoje.
  await db.exec('SET session_replication_role = replica');
  await publish(N_DEMO_ONLY, PN_DEMO, 5);
  await db.query(`INSERT INTO nutrition_log_entries (user_id, entry_date, recipe_title, servings, per_serving) VALUES ($1, current_date, 'x', 1, '{}')`, [PN_DEMO]);
  await db.exec('SET session_replication_role = origin');
});

describe('acesso', () => {
  it('não administrador recebe not_allowed', async () => {
    await expect(asUser(db, P_ACTIVE, (tx) => tx.query('SELECT admin_activation_funnel(90)'))).rejects.toThrow(/not_allowed/);
  });

  it('período fora de 30/90/365 é recusado', async () => {
    await expect(raw(45)).rejects.toThrow(/invalid_period/);
  });

  it('a resposta não traz ids', async () => {
    const text = JSON.stringify(await raw(365));
    for (const uid of ALL_IDS) expect(text).not.toContain(uid);
  });
});

describe('pacientes', () => {
  it('demo e admin não contam', async () => {
    const f = await funnel(90);
    // 9 pacientes reais criados nos últimos 90 dias (P_UNCONFIRMED..P_RECENT)
    expect(f.client.signed_up).toBe(9);
  });

  it('cadastro sem confirmação para na etapa 1', async () => {
    const f = await funnel(90);
    expect(f.client.confirmed).toBe(8);
  });

  it('perfil de saúde incompleto não conta', async () => {
    const f = await funnel(90);
    // confirmados com perfil completo: P_PROFILE, P_SAMEDAY, P_ACTIVE, P_LATE, P_SKIPPED, P_MIXED, P_RECENT
    expect(f.client.health_profile).toBe(7);
  });

  it('"Pulei" não é registro, "Outra coisa" e "Comi" são', async () => {
    const f = await funnel(90);
    // com registro: P_SAMEDAY, P_ACTIVE, P_LATE, P_SKIPPED, P_MIXED, P_RECENT
    expect(f.client.first_log).toBe(6);
  });

  it('uso de verdade: 3 dias diferentes na 1ª semana; mesmo dia, dia 8 e fontes repetidas não contam', async () => {
    const f = await funnel(90);
    // P_ACTIVE (diário 0 e 3 + Comi 6) e P_SKIPPED (Outra coisa 2 + Comi 3 + ... só 2 dias) -> só P_ACTIVE
    expect(f.client.active).toBe(1);
  });

  it('conta com menos de 7 dias vai para too_recent', async () => {
    const f = await funnel(90);
    expect(f.tooRecent).toBe(1);
  });

  it('"últimos 30 dias" são 30 dias de calendário: criada há 30 dias fica de fora, há 29 entra', async () => {
    const before = (await funnel(30)).client.signed_up;
    const EDGE = id(90);
    const INSIDE = id(91);
    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES ('${EDGE}', 'e@x.com'), ('${INSIDE}', 'i@x.com');
      INSERT INTO profiles (id, full_name, user_type, created_at) VALUES
        ('${EDGE}', 'E', 'Client', ((now() AT TIME ZONE 'America/Sao_Paulo')::date - 30 + time '12:00') AT TIME ZONE 'America/Sao_Paulo'),
        ('${INSIDE}', 'I', 'Client', ((now() AT TIME ZONE 'America/Sao_Paulo')::date - 29 + time '12:00') AT TIME ZONE 'America/Sao_Paulo');
    `);
    try {
      expect((await funnel(30)).client.signed_up).toBe(before + 1);
    } finally {
      await db.exec(`DELETE FROM profiles WHERE id IN ('${EDGE}', '${INSIDE}'); DELETE FROM auth.users WHERE id IN ('${EDGE}', '${INSIDE}');`);
    }
  });

  it('conta fora do período não entra', async () => {
    expect((await funnel(90)).client.signed_up).toBe(9);
    // 365 dias: + P_OLD + PN1, PN2, PN3 (criados há 200 dias)
    const year = await funnel(365);
    expect(year.client.signed_up).toBe(13);
    expect(year.client.active).toBe(2); // + P_OLD
  });
});

describe('nutricionistas', () => {
  it('etapas até o primeiro plano', async () => {
    const f = await funnel(90);
    expect(f.nutritionist.signed_up).toBe(5);
    expect(f.nutritionist.confirmed).toBe(5);
    expect(f.nutritionist.crn_sent).toBe(5);
    expect(f.nutritionist.crn_approved).toBe(4);
    // paciente demo não faz o nutricionista avançar
    expect(f.nutritionist.first_patient).toBe(3);
    expect(f.nutritionist.first_plan).toBe(3);
  });

  it('uso de verdade: só registro depois do plano do próprio nutricionista', async () => {
    const f = await funnel(90);
    // N_ACTIVE (PN2 hoje; PN3 depois do plano dele). N_PLAN: registro antes. N_OTHER: registro antes do plano dele.
    expect(f.nutritionist.active).toBe(1);
  });
});
