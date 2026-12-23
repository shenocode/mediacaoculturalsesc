import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const logistica = await readFile(new URL('../logistica.js', import.meta.url), 'utf8');
const edge = await readFile(new URL('../supabase/functions/logistica-visita/index.ts', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const sql29 = await readFile(new URL('../supabase/sql/29_agendamento_grade_mes.sql', import.meta.url), 'utf8');

// Cardápio de janeiro/2027 igual no painel e no servidor, sem oficinas.
for (const [nome, src] of [['logistica.js', logistica], ['edge', edge]]) {
  assert.ok(src.includes("'2027-01'") || src.includes('"2027-01"'), `${nome}: mês padrão janeiro/2027`);
  for (const hora of ['09:00', '12:00', '15:00', '18:00']) {
    assert.ok(src.includes(hora), `${nome}: horário ${hora}`);
  }
  for (const fim of ['10:30', '15:00', '16:30', '19:30']) {
    assert.ok(src.includes(fim), `${nome}: fim ${fim}`);
  }
  assert.ok(src.includes('Horário estendido'), `${nome}: rótulo do horário estendido`);
  assert.ok(!src.includes("hora: '16:00'") && !src.includes('hora: "16:00"'), `${nome}: oficina das 16h fora`);
  assert.ok(!src.includes("hora: '19:00'") && !src.includes('hora: "19:00"'), `${nome}: oficina das 19h fora`);
}

// Estendido termina às 15h: não bloqueia o horário das 15h.
assert.ok(logistica.includes("fim: '15:00'"), 'cliente: estendido até 15h');
assert.ok(edge.includes('fim: "15:00"'), 'servidor: estendido até 15h');
assert.ok(!logistica.includes("fim: '15:30'") && !edge.includes('fim: "15:30"'), 'estendido não vai até 15h30');

// Grade do mês substitui a lista geral; grade do dia continua acima dela;
// mês salvo vazio volta à lista geral (reversível pela configuração).
assert.ok(logistica.includes('function slotsDia(dia)'), 'cliente: slots por dia');
assert.ok(edge.includes('export function slotsDia'), 'servidor: slots por dia');
assert.ok(edge.includes('export function durSlot'), 'servidor: duração própria do horário');
assert.ok(logistica.includes("id=logmes") || logistica.includes('id="logmes"') || logistica.includes("id=logmes>"), 'configuração: grade de um mês');
assert.ok(logistica.includes('limpar-mes'), 'configuração: voltar à lista geral');

// SQL 29 aceita a chave meses sem ampliar permissões.
assert.ok(sql29.includes("item.key = 'meses'"), 'SQL 29: chave meses');
assert.ok(sql29.includes("'grades','meses'"), 'SQL 29: devolve meses');
assert.ok(sql29.includes('create or replace function public.salvar_config_agendamentos'), 'SQL 29: recria a RPC');

// Bump de cache do painel e do módulo de logística.
assert.ok(index.includes('content="202612231900"'), 'painel-build atualizado');
assert.ok(index.includes('logistica.js?v=37'), 'logistica.js versionado');

console.log('agendamento-grade-mes: OK');
