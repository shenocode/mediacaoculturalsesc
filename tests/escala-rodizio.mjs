import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
const s = readFileSync(process.argv[2] ?? 'index.html','utf8');

// Escala em rodízio de 2 semanas: helper presente e ligado nos pontos de leitura de turno
assert.ok(s.includes('function rotTurno(m,day)'), 'helper rotTurno');
assert.ok(s.includes('sem%2?r.b:r.a'), 'alternância A/B por paridade da semana');
for (const trecho of [
  'const rt=rotTurno(q,day);if(rt!==null)return rt;',   // defTurno
  'rot=rotTurno(m,day),contrato=',                       // pessoaNoDia
  'const rt=rotTurno(m,day);if(rt!==null)return rt;const k=WK[day.getDay()]', // turnoBase
  'rt===null?String(m[k]||\'\').trim():rt',          // onDuty
  'rotTurno(m,day)===null?String(m[WK[day.getDay()]]',   // abrirDia
  'if(i.rot&&i.rot.ini)return rotSum(i)',                // card da equipe
  '!!(m.rot&&m.rot.ini)||WK.some',                       // temHorario
]) assert.ok(s.includes(trecho), 'ligação: ' + trecho);

// Comportamento do helper com um cadastro fictício no formato da migração
const bloco = s.slice(s.indexOf('function rotTurno'), s.indexOf('function ajusteTurno'));
const env = {
  ymd: d => d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2),
  WK: ['dom','seg','ter','qua','qui','sex','sab'],
};
runInNewContext(bloco + '\nthis.f = rotTurno;', env);
const rot = {
  ini: '2026-12-14',
  a: {dom:'9h15-15h30', seg:'', ter:'', qua:'8h-17h', qui:'8h-17h', sex:'8h-17h', sab:'9h15-18h15'},
  b: {dom:'', seg:'', ter:'8h-17h30', qua:'8h-17h30', qui:'8h-17h30', sex:'8h-17h30', sab:'9h15-13h15 · 1/2'},
  excecoes: {'2026-12-24':'', '2026-12-25':'', '2026-12-31':'', '2027-01-01':''},
};
const m = {nome:'Sheila Rocha', rot};
const f = env.f, D = iso => iso;
assert.equal(f(m, D('2026-12-13')), null, 'antes do início o rodízio não se aplica');
assert.equal(f({nome:'Sem Rodizio'}, D('2026-12-16')), null, 'sem rot devolve null');
assert.equal(f(m, D('2026-12-14')), '', 'segunda A: folga');
assert.equal(f(m, D('2026-12-15')), '', 'terça A: folga da She');
assert.equal(f(m, D('2026-12-16')), '8h-17h', 'quarta A');
assert.equal(f(m, D('2026-12-19')), '9h15-18h15', 'sábado A cheio');
assert.equal(f(m, D('2026-12-20')), '9h15-15h30', 'domingo A');
assert.equal(f(m, D('2026-12-22')), '8h-17h30', 'terça B com 30 min a mais');
assert.equal(f(m, D('2026-12-24')), '', 'exceção 24/12: folga');
assert.equal(f(m, D('2026-12-25')), '', 'exceção 25/12: folga');
assert.equal(f(m, D('2026-12-26')), '9h15-13h15 · 1/2', 'sábado B meio período');
assert.equal(f(m, D('2026-12-28')), '', 'semana de 28/12 volta ao padrão A');
assert.equal(f(m, D('2026-12-30')), '8h-17h', 'quarta de 30/12 é semana A');
assert.equal(f(m, D('2027-01-01')), '', 'exceção 01/01: folga');
assert.equal(f(m, D('2027-01-05')), '8h-17h30', 'semana de 04/01 é B');
assert.equal(f(m, D('2027-01-11')), '', 'semana de 11/01 é A');

// pt() entende o turno com o sufixo "· 1/2" (faixa cinza no horário certo)
const b2 = s.slice(s.indexOf('function pt(t)'), s.indexOf('}', s.indexOf('return b>a?[a,b]:null')) + 1);
const env2 = {};
runInNewContext(b2 + '\nthis.p = pt;', env2);
const p1=env2.p('9h15-13h15 · 1/2');assert.ok(p1[0]===9.25&&p1[1]===13.25, 'pt lê o intervalo antes do sufixo');
const p2=env2.p('8h-17h30');assert.ok(p2[0]===8&&p2[1]===17.5, 'pt lê 17h30');

console.log('escala-rodizio: ok');
