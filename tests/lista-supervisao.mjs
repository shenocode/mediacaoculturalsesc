import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const ini = index.indexOf('/* lista-supervisao:inicio */');
const fim = index.indexOf('/* lista-supervisao:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro presente');
const ctx = {};
vm.runInNewContext(index.slice(ini, fim) + '\nthis.supLista=supLista;', ctx);
const lista = (e, l, a, mine) => JSON.parse(JSON.stringify(ctx.supLista(e, l, a, mine)));

const equipe = [
  { nome: 'Larissa', nick: 'Lari', funcao: 'Estagiário/a' },
  { nome: 'Guilherme', nick: 'Gui', funcao: 'Estagiário/a' },
  { nome: 'Lu', funcao: 'Coordenação', email: 'lu@exemplo.br' },
];
const logins = [
  { id: 'u1', nome: 'Larissa Dias', email: 'lari@exemplo.br' },
  { id: 'u2', nome: 'Guilherme', email: 'gui@exemplo.br' },
];
const acessos = [
  { email: 'novo@exemplo.br', nome: 'Pessoa Nova', role: 'agendamentos' },
  { email: 'lu@exemplo.br', nome: 'Lu', role: 'equipe' },
];

const rows = lista(equipe, logins, acessos, () => false);
assert.equal(rows.length, 4, 'sem duplicar cadastro x login');
const lari = rows.find(r => r.nome === 'Lari');
assert.ok(lari && lari.email === 'lari@exemplo.br' && lari.id === 'u1', 'Lari fundida com Larissa Dias, marcável');
const gui = rows.find(r => r.nome === 'Gui');
assert.ok(gui && gui.email === 'gui@exemplo.br', 'Gui fundido com Guilherme, marcável');
const nova = rows.find(r => r.nome === 'Pessoa Nova');
assert.ok(nova, 'membro novo só com acesso aparece');
assert.equal(nova.sub, 'Supervisão de agendamentos', 'função do perfil exibida');
assert.ok(nova.email, 'caixinha marcável com e-mail');
assert.equal(rows.find(r => r.nome === 'Lu').sub, 'Coordenação', 'função cadastrada prevalece');

// pessoa logada fora da lista; função nova cadastrada na equipe aparece
const rows2 = lista(
  [{ nome: 'Ana', funcao: 'Supervisão de agendamentos', email: 'ana@exemplo.br' }],
  [], [], (id, email) => email === 'ana@exemplo.br');
assert.equal(rows2.length, 0, 'quem está logado não se marca');

assert.ok(index.includes("'Supervisão de agendamentos'"), 'função disponível no cadastro');
assert.ok(index.includes('S.acessosInfo'), 'acessos completos guardados no boot');
console.log('lista-supervisao: PASS');
