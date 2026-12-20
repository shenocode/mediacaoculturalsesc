import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const src = await readFile(new URL('../inscricao.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const ini = src.indexOf('/* inscricao-automatica:inicio */');
const fim = src.indexOf('/* inscricao-automatica:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro presente');
const ctx = {};
vm.runInNewContext(src.slice(ini, fim) + '\nthis.agruparOficinas=agruparOficinas;', ctx);
const agrupar = (s, o) => JSON.parse(JSON.stringify(ctx.agruparOficinas(s, o)));

const sessoes = [
  { id: 'of-a-2027-01-05-1600', data: '2027-01-05', inicio: '16:00', fim: '18:00', tema: 'Kit de cartões', vagas: 20, usadas: 3, ideiaId: 'a' },
  { id: 'of-a-2027-01-05-1900', data: '2027-01-05', inicio: '19:00', fim: '21:00', tema: 'Kit de cartões', vagas: 20, usadas: 20, ideiaId: 'a' },
  { id: 'of-a-2027-01-07-1600', data: '2027-01-07', inicio: '16:00', fim: '18:00', tema: 'Kit de cartões', vagas: 20, usadas: 0, ideiaId: 'a' },
  { id: 'm1', data: '2027-01-09', inicio: '10:00', fim: '11:30', tema: '', vagas: null, usadas: 0 },
  { id: 'm2', data: '2027-01-10', inicio: '10:00', fim: '11:30', tema: 'Bingo', vagas: null, usadas: 0 },
  { id: 'm3', data: '2027-01-10', inicio: '14:00', fim: '15:30', tema: 'bingo', vagas: null, usadas: 0 }
];
const oficinas = { a: { titulo: 'Kit de cartões postais', capa: 'https://exemplo.test/a.jpg', sinopse: 'Postais com carimbos.', faixa: 'A partir de 14 anos', local: 'Área do Educativo' } };

const grupos = agrupar(sessoes, oficinas);
assert.equal(grupos.length, 3, 'oficina + manual genérica + manual com tema');
const kit = grupos.find(g => g.ideiaId === 'a');
assert.equal(kit.titulo, 'Kit de cartões postais', 'título vem do mapa de oficinas');
assert.equal(kit.capa, 'https://exemplo.test/a.jpg');
assert.equal(kit.sinopse, 'Postais com carimbos.');
assert.equal(kit.faixa, 'A partir de 14 anos');
assert.equal(kit.local, 'Área do Educativo');
assert.deepEqual(kit.dias.map(d => d.data), ['2027-01-05', '2027-01-07']);
assert.deepEqual(kit.dias[0].sessoes.map(s => s.id), ['of-a-2027-01-05-1600', 'of-a-2027-01-05-1900'], 'ids preservados');
const generica = grupos.find(g => g.titulo === 'Mediação + Oficina');
assert.ok(generica && !generica.capa && !generica.sinopse, 'manual sem tema vira card genérico sem foto');
const bingo = grupos.find(g => g.titulo === 'Bingo');
assert.equal(bingo.sessoes.length, 2, 'manuais com mesmo tema agrupam (caixa-insensível)');
assert.equal(grupos[0].ideiaId, 'a', 'ordenado pela primeira data');

// manual antiga com sufixo de faixa etária cai no card da oficina, sem duplicar horário
const comDuplicada = agrupar([
  ...sessoes,
  { id: 'm9', data: '2027-01-05', inicio: '16:00', fim: '18:00', tema: 'Kit de cartões postais (a partir de 14 anos)', vagas: null, usadas: 2 },
  { id: 'm10', data: '2027-01-06', inicio: '16:00', fim: '18:00', tema: 'Kit de cartões postais (a partir de 14 anos)', vagas: null, usadas: 0 }
], oficinas);
assert.equal(comDuplicada.length, 3, 'manual de mesmo tema-base não abre card duplicado');
const kitDup = comDuplicada.find(g => g.ideiaId === 'a');
assert.equal(kitDup.capa, 'https://exemplo.test/a.jpg', 'card fundido mantém foto');
assert.equal(kitDup.sinopse, 'Postais com carimbos.', 'card fundido mantém sinopse');
const slot = kitDup.sessoes.filter(s => s.data === '2027-01-05' && s.inicio === '16:00');
assert.equal(slot.length, 1, 'mesmo dia+início aparece uma vez só');
assert.equal(slot[0].id, 'of-a-2027-01-05-1600', 'fica a sessão vinculada');
assert.equal(slot[0].usadas, 5, 'usadas somadas (3 + 2) para não subestimar vagas');
assert.ok(kitDup.sessoes.some(s => s.id === 'm10'), 'manual em data extra entra no mesmo card');
// manual só com sufixo, sem oficina correspondente: título limpo e faixa extraída
const soManual = agrupar([
  { id: 'm11', data: '2027-01-09', inicio: '10:00', fim: '12:00', tema: 'Balões fileteados (livre/família)', vagas: null, usadas: 0 }
], {});
assert.equal(soManual[0].titulo, 'Balões fileteados');
assert.equal(soManual[0].faixa, 'Livre/família');

// sem mapa (RPC antiga): agrupa pelo tema, sem quebrar
const semMapa = agrupar(sessoes.map(({ ideiaId, ...resto }) => resto), {});
assert.equal(semMapa.find(g => g.titulo === 'Kit de cartões').sessoes.length, 3);

// HTML/handlers do layout
for (const marca of ['inscards', 'data-insact=abrir-card', 'data-insact=ver-dia', 'data-insact=continuar',
  'aria-expanded', 'name=sessoes', 'name=sessao', 'insbarra', 'data-ins-sel', 'inscard-sinopse']) {
  assert.ok(src.includes(marca), 'layout contém ' + marca);
}
assert.ok(src.indexOf('cardsHTML(PUB') < src.indexOf('id=ins-dados'), 'cards antes dos dados pessoais');
assert.match(index, /inscricao\.js\?v=13/, 'bump de versão do inscricao.js');
assert.match(index, /\['inscPrevia','Precisa de inscrição prévia','check'\]/, 'caixinha no formulário da oficina');

console.log('OK: agrupamento em cards, mapa de oficinas, manual genérica e handlers do layout');
