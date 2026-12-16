import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const s = readFileSync(process.argv[2] ?? 'index.html','utf8');

// fld e fldv conhecem o tipo 'sec'
assert.equal((s.match(/if\(t=='sec'\)return `<h4 class=fsec>\$\{esc\(l\)\}<\/h4>`;/g) || []).length, 2, 'sec em fld e fldv');
assert.ok(s.includes('.fsec{grid-column:1/-1;'), 'CSS da seção');

// array de agendamentos: categorias na ordem e todos os campos preservados uma vez
const start = s.indexOf("agendamentos:{t:'Agendamentos");
assert.ok(start > 0, 'seção agendamentos');
const trecho = s.slice(s.indexOf('f:[', start), s.indexOf(',r:i=>', start));
const TIPOS = new Set(['text','agdata','slot','number','select','textarea','ends','busbox','estbox','drv','contatoVisita','lotacaoVisita','meds','posmed','sec']);
const ordem = [...trecho.matchAll(/\['([^']*)','([^']*)','([^']*)'/g)].map(m => [m[1], m[2], m[3]]).filter(x => TIPOS.has(x[2]));
const secs = ordem.filter(x => x[2] === 'sec').map(x => x[1]);
assert.deepEqual(secs, ['O grupo', 'Transporte', 'A visita', 'Responsável pelo agendamento', 'Equipe do Sesc e pós-visita'], 'categorias na ordem');
const nomes = ordem.filter(x => x[2] !== 'sec').map(x => x[0]);
const esperados = ['escola','tipo','serie','alunos','pcd','transporte','enderecos','data','hora','interesse','obs','resp','cargo','contato','contatoTipo','email','telEscola','busbox','estendida','motorista','motoristaContato','med','pos'];
assert.deepEqual(nomes, esperados, 'todos os campos, na nova ordem, sem duplicar nem perder');
assert.equal(new Set(nomes).size, nomes.length, 'sem campo duplicado');

// cabeçalhos usam nome vazio: não entram no FormData nem viram coluna
assert.ok(s.includes("['','O grupo','sec']"), 'cabeçalho sem nome de campo');

console.log('PASS: ficha de agendamento separada em 5 categorias, todos os campos preservados.');
