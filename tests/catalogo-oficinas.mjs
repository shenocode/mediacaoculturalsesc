import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const ini = index.indexOf('/* catalogo-oficinas:inicio */');
const fim = index.indexOf('/* catalogo-oficinas:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro presente');
const ctx = {};
vm.runInNewContext(index.slice(ini, fim) + '\nthis.catFiltrar=catFiltrar;', ctx);
const norm = x => JSON.parse(JSON.stringify(x));
const filtrar = (lista, op) => norm(ctx.catFiltrar(lista, op));

// Itens como a tela entrega: papel e statusLabel já resolvidos.
const oficinas = [
  { id: 'kit', papel: 'aplicar', statusLabel: 'Aprovada', titulo: 'Kit de cartões postais', dias: ['2027-01-05'] },
  { id: 'out', papel: 'aplicar', statusLabel: 'Aprovada', titulo: 'Oficina de outubro', dias: ['2026-10-13'] },
  { id: 'nov', papel: 'aplicar', statusLabel: 'Aprovada', titulo: 'Oficina de novembro', dias: ['2026-11-10'] },
  { id: 'rasc', papel: 'aplicar', statusLabel: 'Rascunho', titulo: 'Bordado livre', dias: ['2027-03-02'] },
  { id: 'semdata', papel: 'aplicar', statusLabel: 'Em análise', titulo: 'Zootropo de papel' },
  { id: 'part', papel: 'participar', statusLabel: 'Aprovada', titulo: 'Oficina para participar', dias: ['2027-01-05'] },
  { id: 'cot', papel: 'cotidiana', statusLabel: 'Aprovada', titulo: 'Ativação cotidiana', dias: ['2027-01-05'] },
];

const todas = filtrar(oficinas, {});
assert.deepEqual(todas.map(o => o.id),
  ['cot', 'rasc', 'kit', 'nov', 'out', 'semdata'],
  'catálogo inclui janeiro, outubro/novembro ocultos nos meses, rascunho, sem data e ativações, em ordem alfabética');
assert.ok(!todas.some(o => o.id == 'part'), 'participar fica fora');
assert.deepEqual(filtrar(oficinas, { tipo: 'aplicar' }).map(o => o.id),
  ['rasc', 'kit', 'nov', 'out', 'semdata'], 'filtro só oficinas');
assert.deepEqual(filtrar(oficinas, { tipo: 'cotidiana' }).map(o => o.id), ['cot'],
  'filtro só ativações');

assert.deepEqual(filtrar(oficinas, { busca: 'cartoes' }).map(o => o.id), ['kit'],
  'busca ignora acento');
assert.deepEqual(filtrar(oficinas, { busca: 'OFICINA DE' }).map(o => o.id), ['nov', 'out'],
  'busca ignora caixa');
assert.deepEqual(filtrar(oficinas, { status: 'Rascunho' }).map(o => o.id), ['rasc'],
  'filtro por status');
assert.deepEqual(filtrar(oficinas, { status: 'Aprovada', busca: 'novembro' }).map(o => o.id), ['nov'],
  'busca + status combinam');
assert.deepEqual(filtrar(oficinas, { busca: 'inexistente' }), [], 'busca sem resultado');
assert.deepEqual(filtrar([], {}), [], 'lista vazia');

// Catálogo na própria página de oficinas, abaixo do mês selecionado;
// item do submenu removido, aba antiga abre a mesma página
assert.ok(!index.includes("['catalogo','Catálogo de oficinas']"),
  'sem item redundante no submenu Programa Educativo');
assert.ok(index.includes("catalogo:['Oficinas e ativações',['ideias']]"), 'aba antiga registrada como alias');
assert.ok(index.includes("t=='ideias'||t=='catalogo'?IPAN()"), 'aba antiga abre a página de oficinas');
assert.ok(index.includes('id=pe-catalogo') && index.includes('Catálogo de oficinas e ativações'),
  'seção do catálogo na página');
const trechoIPAN = index.slice(index.indexOf('const IPAN='), index.indexOf('const PROG_ATIV_HINT='));
assert.ok(trechoIPAN.indexOf('id=pe-grade') < trechoIPAN.indexOf('catSecao('),
  'catálogo abaixo do mês selecionado');
assert.ok(index.includes('function drawI(){peGrade();drawCat();'),
  'atualização de ideias redesenha mês e catálogo');
assert.ok(index.includes('id=cat-q') && index.includes('id=cat-st') && index.includes('id=cat-tipo'),
  'busca, filtro de status e filtro de tipo na tela');
assert.ok(index.includes('Só oficinas') && index.includes('Só ativações'), 'opções do filtro de tipo');

// Botão repetir reaproveita o duplicar existente (cópia em rascunho + edição)
assert.ok(index.includes('Repetir em outro mês'), 'botão repetir presente');
assert.ok(/cat-rep" data-idup=/.test(index),
  'repetir chama o mesmo fluxo de duplicar (data-idup)');
assert.ok(index.includes('op.catalogo&&MEMBER&&!cot'),
  'repetir em outro mês só nas oficinas, não nas ativações');
assert.ok(index.includes("toast('Cópia criada como rascunho')"),
  'cópia nasce rascunho, sem inscrição automática');

console.log('catalogo-oficinas: PASS');
