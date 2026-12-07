import { describe, expect, it } from 'vitest';
import { isRefresh, kindGroup, kindOf, operationOf, screenOf } from '../failure-classify';

const BASE = 'https://ptmfcodrlfufrzkxrtxg.supabase.co';
const UUID = '2f1c9a3e-1b2c-4d5e-8f90-123456789abc';

describe('operationOf', () => {
  it('as cinco famílias de operação, sem query', () => {
    expect(operationOf(`${BASE}/rest/v1/rpc/request_appointment`, 'POST')).toBe('rpc:request_appointment');
    expect(operationOf(`${BASE}/rest/v1/nutrition_log_entries?select=*&user_id=eq.${UUID}`, 'GET')).toBe('get nutrition_log_entries');
    expect(operationOf(`${BASE}/rest/v1/meal_plans?id=eq.${UUID}`, 'PATCH')).toBe('patch meal_plans');
    expect(operationOf(`${BASE}/functions/v1/ai-chat`, 'POST')).toBe('fn:ai-chat');
    expect(operationOf(`${BASE}/storage/v1/object/recipe-images/${UUID}/foto.jpg`, 'POST')).toBe('storage:recipe-images');
    expect(operationOf(`${BASE}/auth/v1/token?grant_type=password`, 'POST')).toBe('auth:token');
  });

  it('HEAD, o próprio coletor e endereço de fora não são registrados', () => {
    expect(operationOf(`${BASE}/rest/v1/recipes?select=id`, 'HEAD')).toBeNull();
    expect(operationOf(`${BASE}/rest/v1/rpc/log_operation_failures`, 'POST')).toBeNull();
    expect(operationOf('https://example.com/api', 'GET')).toBeNull();
  });
});

describe('kindOf', () => {
  it('código conhecido pelo corpo, também pelo código do Postgres, sem texto', () => {
    expect(kindOf(409, { code: '23P01', message: 'conflicting key value violates exclusion constraint "x"' })).toBe('slot_taken');
    expect(kindOf(400, { message: 'patient_limit', code: 'P0001' })).toBe('patient_limit');
    expect(kindOf(403, { code: '42501', message: 'permission denied for table x' })).toBe('not_allowed');
  });

  it('códigos do Auth da lista fechada', () => {
    expect(kindOf(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' })).toBe('invalid_credentials');
    expect(kindOf(422, { error_code: 'weak_password' })).toBe('weak_password');
    expect(kindOf(400, { error_code: 'qualquer_outro' })).toBe('http_400');
  });

  it('".single()" sem linha não é falha', () => {
    expect(kindOf(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' })).toBeNull();
  });

  it('corpo que não é JSON (página da Cloudflare) e sem resposta', () => {
    expect(kindOf(502, '<html><body>Bad gateway</body></html>')).toBe('http_502');
    expect(kindOf(500, null)).toBe('http_500');
    expect(kindOf(null, null)).toBe('network');
  });

  it('nunca devolve o texto do erro', () => {
    const k = kindOf(400, { message: 'Ana Souza já tem conta', code: 'XX000' });
    expect(k).toBe('http_400');
  });
});

describe('screenOf', () => {
  it('ids viram :id, também o nome da receita', () => {
    expect(screenOf(`/receita/${UUID}/bolo-de-cenoura`, '')).toBe('/receita/:id/:id');
    expect(screenOf('/nutricionista/12345', '')).toBe('/nutricionista/:id');
  });

  it('só tab, ver e secao ficam da query', () => {
    expect(screenOf('/perfil', `?tab=patients&paciente=${UUID}&ver=plan`)).toBe('/perfil?tab=patients&ver=plan');
    expect(screenOf('/perfil', '?tab=agenda&secao=horarios')).toBe('/perfil?tab=agenda&secao=horarios');
    expect(screenOf('/reset-password', '?token=abc123&type=recovery')).toBe('/reset-password');
  });
});

describe('isRefresh e kindGroup', () => {
  it('renovação de sessão é reconhecida pela query ou pelo corpo', () => {
    expect(isRefresh(`${BASE}/auth/v1/token?grant_type=refresh_token`, null)).toBe(true);
    expect(isRefresh(`${BASE}/auth/v1/token`, '{"grant_type":"refresh_token","refresh_token":"x"}')).toBe(true);
    expect(isRefresh(`${BASE}/auth/v1/token?grant_type=password`, null)).toBe(false);
  });

  it('regra ou dado digitado × defeito ou rede', () => {
    expect(kindGroup('slot_taken')).toBe('rule');
    expect(kindGroup('invalid_credentials')).toBe('rule');
    expect(kindGroup('network')).toBe('defect');
    expect(kindGroup('http_500')).toBe('defect');
    expect(kindGroup('temporarily_unavailable')).toBe('defect');
  });
});
