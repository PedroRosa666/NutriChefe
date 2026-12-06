// AGEN B: partes puras da tela de horários e do .ics (AGEN 06: o mesmo instante em qualquer fuso).
import { describe, expect, it } from 'vitest';
import { groupSlotsByDay, rulesProblem, windowSlotTimes } from '../../services/availability';
import { buildIcs } from '../../services/appointments';

describe('prévia de uma faixa (mesma regra do banco)', () => {
  it('divide a faixa pela duração + intervalo e só conta consulta que termina até o fim', () => {
    expect(windowSlotTimes('08:00', '12:00', 60, 0)).toEqual(['08:00', '09:00', '10:00', '11:00']);
    expect(windowSlotTimes('08:00', '12:00', 50, 10)).toEqual(['08:00', '09:00', '10:00', '11:00']);
    expect(windowSlotTimes('08:00', '12:00', 60, 15)).toEqual(['08:00', '09:15', '10:30']);
    // Valores do banco vêm com segundos.
    expect(windowSlotTimes('14:00:00', '15:30:00', 45, 0)).toEqual(['14:00', '14:45']);
  });
  it('faixa curta, invertida ou vazia não vira horário', () => {
    expect(windowSlotTimes('08:00', '08:30', 60, 0)).toEqual([]);
    expect(windowSlotTimes('12:00', '08:00', 60, 0)).toEqual([]);
    expect(windowSlotTimes('', '12:00', 60, 0)).toEqual([]);
  });
});

describe('janelas da semana', () => {
  it('fim antes do início ou janelas que se cruzam no mesmo dia são recusadas', () => {
    expect(rulesProblem([{ weekday: 1, start_time: '09:00', end_time: '12:00' }])).toBeNull();
    expect(rulesProblem([{ weekday: 1, start_time: '12:00', end_time: '09:00' }])).toBe('order');
    expect(
      rulesProblem([
        { weekday: 1, start_time: '09:00', end_time: '12:00' },
        { weekday: 1, start_time: '11:00', end_time: '13:00' },
      ]),
    ).toBe('overlap');
    // Encostar não é cruzar; dias diferentes não se comparam.
    expect(
      rulesProblem([
        { weekday: 1, start_time: '09:00', end_time: '12:00' },
        { weekday: 1, start_time: '12:00', end_time: '13:00' },
        { weekday: 2, start_time: '10:00', end_time: '11:00' },
      ]),
    ).toBeNull();
  });

  it('horários livres agrupados pelo dia local, na ordem', () => {
    const a = new Date(2030, 0, 7, 9, 0).toISOString();
    const b = new Date(2030, 0, 7, 10, 0).toISOString();
    const c = new Date(2030, 0, 8, 9, 0).toISOString();
    expect(groupSlotsByDay([a, b, c])).toEqual([
      { day: '2030-01-07', slots: [a, b] },
      { day: '2030-01-08', slots: [c] },
    ]);
  });
});

describe('.ics da consulta', () => {
  const base = { id: 'abc', starts_at: '2030-03-10T12:00:00.000Z', duration_min: 45, location: 'Rua A, 1', notes: '', status: 'scheduled' as const, revision: 1 };

  it('instante em UTC, mesmo UID e SEQUENCE pela revisão', () => {
    const ics = buildIcs(base, 'Consulta', new Date('2030-03-01T00:00:00Z'));
    expect(ics).toContain('DTSTART:20300310T120000Z');
    expect(ics).toContain('DTEND:20300310T124500Z');
    expect(ics).toContain('UID:abc@nutrichef');
    expect(ics).toContain('SEQUENCE:0');
    expect(ics).toContain('LOCATION:Rua A\\, 1');
    expect(ics).not.toContain('DESCRIPTION:Rua');
    expect(ics.split('\r\n')[0]).toBe('BEGIN:VCALENDAR');

    const moved = buildIcs({ ...base, starts_at: '2030-03-11T15:30:00.000Z', revision: 3 }, 'Consulta');
    expect(moved).toContain('UID:abc@nutrichef');
    expect(moved).toContain('SEQUENCE:2');
    expect(moved).toContain('DTSTART:20300311T153000Z');
  });

  it('consulta cancelada sai como cancelada', () => {
    expect(buildIcs({ ...base, status: 'canceled', revision: 2 }, 'Consulta')).toContain('STATUS:CANCELLED');
  });
});
