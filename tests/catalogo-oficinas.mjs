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
  ['rasc', 'kit', 'nov', 'out', 'semdata'],
  'catálogo inclui janeiro, outubro/novembro ocultos nos meses, rascunho e sem data, em ordem alfabética');
assert.ok(!todas.some(o => o.id == 'part' || o.id == 'cot'),
  'participar e cotidiana ficam fora');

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

// Navegação e tela
assert.ok(index.includes("['catalogo','Catálogo de oficinas']"),
  'item no submenu Programa Educativo');
assert.ok(index.includes("catalogo:['Catálogo de oficinas',[]]"), 'aba registrada');
assert.ok(index.includes("t=='catalogo'?CATPAN()"), 'tela do catálogo renderiza');
assert.ok(index.includes("if(t=='catalogo')drawCat()"), 'catálogo desenha ao abrir');
assert.ok(index.includes("CUR=='catalogo'?drawCat():drawI()"),
  'atualização de ideias redesenha o catálogo');
assert.ok(index.includes('id=cat-q') && index.includes('id=cat-st'),
  'busca e filtro de status na tela');

// Botão repetir reaproveita o duplicar existente (cópia em rascunho + edição)
assert.ok(index.includes('Repetir em outro mês'), 'botão repetir presente');
assert.ok(/cat-rep" data-idup=/.test(index),
  'repetir chama o mesmo fluxo de duplicar (data-idup)');
assert.ok(index.includes("toast('Cópia criada como rascunho')"),
  'cópia nasce rascunho, sem inscrição automática');

console.log('catalogo-oficinas: PASS');
