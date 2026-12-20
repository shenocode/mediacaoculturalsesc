import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const src = await readFile(new URL('../inscricao.js', import.meta.url), 'utf8');
const ini = src.indexOf('/* inscricao-automatica:inicio */');
const fim = src.indexOf('/* inscricao-automatica:fim */');
assert.ok(ini >= 0 && fim > ini);
const ctx = {};
vm.runInNewContext(src.slice(ini, fim) +
  '\nthis.sincronizarSessoes=sincronizarSessoes;this.sessoesFuturas=sessoesFuturas;this.sessaoPassou=sessaoPassou;this.mesVisivel=mesVisivel;', ctx);
const norm = x => JSON.parse(JSON.stringify(x));
const sincronizar = (a, i, h, o, ids, rem) => norm(ctx.sincronizarSessoes(a, i, h, o, ids, rem));

const HOJE = '2026-12-20';
const oficina = {
  id: 'of1', papel: 'aplicar', status: 'Aprovada', titulo: 'Colagem Cotidiana',
  dias: ['2027-01-02', '2027-01-03'], hora: '10:00', fim: '12:00',
  hora2: '14:00', fim2: '16:00', qtd: '14'
};
let r = sincronizar([], [oficina], HOJE);
assert.equal(r.sessoes.length, 4);

// Tirar um horário automático: sincronização NÃO recria
const tirada = { ideiaId: 'of1', data: '2027-01-02', inicio: '10:00', fim: '12:00', tema: 'Colagem Cotidiana' };
const semUma = r.sessoes.filter(s => !(s.data === '2027-01-02' && s.inicio === '10:00'));
r = sincronizar(semUma, [oficina], HOJE, r.oficinas, [], [tirada]);
assert.equal(r.sessoes.length, 3, 'horário tirado não volta');
assert.equal(r.entrou, 0);
assert.ok(!r.sessoes.some(s => s.data === '2027-01-02' && s.inicio === '10:00'));
assert.ok(r.sessoes.some(s => s.data === '2027-01-02' && s.inicio === '14:00'), 'outros horários ficam');

// mesmo se a sessão ainda estiver na configuração, a removida sai
r = sincronizar(r.sessoes.concat([{ id: 'of-of1-2027-01-02-1000', data: '2027-01-02', inicio: '10:00', fim: '12:00', tema: 'Colagem Cotidiana', vagas: '14', origem: 'oficina', ideiaId: 'of1' }]),
  [oficina], HOJE, r.oficinas, [], [tirada]);
assert.equal(r.sessoes.length, 3, 'removida presente na config é retirada pela sincronização');

// restaurar = tirar da lista de removidas; volta na sincronização
r = sincronizar(r.sessoes, [oficina], HOJE, r.oficinas, [], []);
assert.equal(r.sessoes.length, 4, 'restaurado volta');
assert.equal(r.entrou, 1);

// duplicada manual do horário tirado também sai (não fica card órfão),
// mas com inscrição ela é preservada
const manualDup = { id: 'm9', data: '2027-01-02', inicio: '10:00', fim: '12:00', tema: 'Colagem Cotidiana', vagas: '' };
r = sincronizar(semUma.concat([manualDup]), [oficina], HOJE, {}, [], [tirada]);
assert.ok(!r.sessoes.some(s => s.id === 'm9'), 'manual duplicada do horário tirado sai');
r = sincronizar(semUma.concat([manualDup]), [oficina], HOJE, {}, ['m9'], [tirada]);
assert.ok(r.sessoes.some(s => s.id === 'm9'), 'com inscrição, manual é preservada');

// filtro de meses múltiplo: só exibição
assert.equal(ctx.mesVisivel('2027-01', null), true, 'sem filtro = todos');
assert.equal(ctx.mesVisivel('2027-01', []), true);
assert.equal(ctx.mesVisivel('2027-01', ['2027-01', '2027-02']), true, 'janeiro+fevereiro juntos');
assert.equal(ctx.mesVisivel('2027-02', ['2027-01', '2027-02']), true);
assert.equal(ctx.mesVisivel('2026-12', ['2027-01', '2027-02']), false, 'dezembro escondido');
assert.ok(src.includes('data-mes-filtro'), 'checkboxes de meses na configuração');
assert.ok(src.includes('Desmarcar só esconde da tela; nada é apagado.'));
assert.ok(src.includes('el.hidden = !mesVisivel'), 'filtro só esconde o bloco do mês');

// datas passadas somem do público automaticamente
const lista = [
  { id: 'a', data: '2027-01-14', inicio: '10:00' },
  { id: 'b', data: '2027-01-15', inicio: '10:00' },
  { id: 'c', data: '2027-01-15', inicio: '14:00' },
  { id: 'd', data: '2027-01-16', inicio: '10:00' }
];
assert.deepEqual(norm(ctx.sessoesFuturas(lista, '2027-01-15', '09:00')).map(s => s.id), ['b', 'c', 'd'],
  'a partir de 15/1, datas anteriores somem');
assert.deepEqual(norm(ctx.sessoesFuturas(lista, '2027-01-15', '11:00')).map(s => s.id), ['c', 'd'],
  'no dia, horário já iniciado some');
assert.equal(ctx.sessaoPassou({ data: '2027-01-15', inicio: '10:00' }, '2027-01-15', '10:00'), true);
assert.ok(src.includes('PUB.sessoes = sessoesFuturas(PUB.sessoes, hj, hr)'), 'público filtra passadas');
assert.ok(src.includes('já passou · não aparece mais no formulário público'), 'configuração marca já passou');

// Tirar: confirmação explica e avisa inscrições; lista de tirados com Restaurar
assert.ok(src.includes('Só este dia e horário saem. A oficina continua cadastrada'));
assert.ok(src.includes('não volta sozinho'));
assert.ok(src.includes('inscrições confirmadas') || src.includes('inscrição confirmada'));
assert.ok(src.includes('Horários automáticos tirados'));
assert.ok(src.includes('data-insact=restaurar-sessao'));
assert.ok(src.includes('removidas: REMOVIDAS || []'), 'removidas salvas na configuração');

console.log('inscricao-tirar-filtro-passadas: PASS');
