import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
const s = readFileSync(process.argv[2] ?? 'index.html','utf8');

// Calendário de turnos no Cadastro da equipe (pedido da She, 13/12)
assert.ok(s.includes('function drawEscalaCal()'), 'render do calendário de turnos');
assert.ok(s.includes("t=='escala'?'<div id=escalacal></div>'+panel('equipe')"), 'card entra no topo da aba Cadastro da equipe');
assert.ok(s.includes("if(t=='escala')drawEscalaCal();"), 'redesenha ao abrir a aba');
assert.ok(s.includes('data-escm=-1') && s.includes('data-escm=1'), 'setas de mês');
assert.ok(s.includes('data-esc="${esc(x.m.nome)}|${iso}"'), 'célula liga no ajuste de turno (abrirDia)');
assert.ok(s.includes('equipeNoDia(day)'), 'células saem do estado real do dia');
assert.ok(s.includes('ferMarca(iso,'), 'feriados marcados');

// Nomes completos nas células: Sheila e Giu (pedido dela), nick ou primeiro nome para os demais
const bloco = s.slice(s.indexOf('function nomeCel'), s.indexOf('function drawEscalaCal'));
const env = {};
runInNewContext(bloco + '\nthis.f = nomeCel;', env);
assert.equal(env.f({nome:'Sheila Rocha', nick:'She'}), 'Sheila');
assert.equal(env.f({nome:'Giulia Zen', nick:'Giu'}), 'Giu');
assert.equal(env.f({nome:'Guilherme Arduini', nick:'Gui'}), 'Gui');
assert.equal(env.f({nome:'Sem Nick'}), 'Sem');

// Navegação de mês respeita o mês aberto
assert.ok(s.includes('ESCM.setMonth(ESCM.getMonth()+Number(b.dataset.escm))'), 'setas trocam o mês');

console.log('escala-calendario-turnos: ok');
