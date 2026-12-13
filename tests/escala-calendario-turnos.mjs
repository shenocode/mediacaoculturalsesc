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

// Execute o render real: o dia 1 deve vir depois das células vazias, não apenas de strings vazias.
const render = s.slice(s.indexOf('function nomeCel'), s.indexOf("document.addEventListener('click',e=>{const b=e.target.closest('[data-escm]')"));
function renderMonth(year, month) {
  const root = {innerHTML: ''};
  const ctx = {MY:null, MYEMAIL:'', CUR:'escala', isEd:true, ESCM: new Date(year, month - 1, 1, 12), $: () => root,
    ymd: () => 'fixture', esc: String, equipeNoDia: () => [], feriadoDe: () => false, ferMarca: () => ''};
  runInNewContext(render + '\ndrawEscalaCal();', ctx);
  const grid = root.innerHTML.split('<div class="cg escg">')[1];
  return [...grid.matchAll(/<div class=ch0>([^<]+)<\/div>|<div aria-hidden="true"><\/div>|<div class="cd escd[^"]*"><b>(\d+)<\/b>/g)]
    .map(m => m[1] ?? (m[2] ? Number(m[2]) : null));
}
const week = ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
const dez = renderMonth(2026, 12);
assert.deepEqual(dez, [...week, null, ...Array.from({length: 31}, (_, i) => i + 1)]);
assert.equal(week[(dez.indexOf(1) - 7) % 7], 'Ter');
assert.equal(week[(dez.indexOf(25) - 7) % 7], 'Sex');
assert.equal(week[(dez.indexOf(31) - 7) % 7], 'Qui');
assert.deepEqual(renderMonth(2027, 2).slice(7, 14), [1,2,3,4,5,6,7]); // segunda-feira
assert.deepEqual(renderMonth(2026, 11).slice(7, 14), [null,null,null,null,null,null,1]); // domingo

function preview(user, email, area='escala', isEd=true) {
  const root={innerHTML:''}, people=[
    {kind:'normal', turno:'8h-17h', m:{nome:'Sheila Rocha',email:'  SHEILA@example.test '}},
    {kind:'horario', turno:'11h45-18h', m:{nome:'Giulia Zen',email:'giu@example.test'}},
    {kind:'folga', turno:'', m:{nome:'Pessoa sem turno',email:'folga@example.test'}},
    {kind:'normal', turno:'8h-17h', m:{nome:'Pessoa sem conta'}}];
  const ctx={MY:user, MYEMAIL:email, CUR:area, isEd, ESCM:new Date(2026,11,1),
    $:()=>root, ymd:()=> 'fixture', esc:String, equipeNoDia:()=>people, feriadoDe:()=>false, ferMarca:()=>''};
  runInNewContext(render+'\ndrawEscalaCal();',ctx);
  return root.innerHTML;
}
const she=preview('a','sheila@example.test');
assert.equal((she.match(/class="eschip mine" data-esc="Sheila Rocha/g)||[]).length,31);
assert.doesNotMatch(she,/class="eschip mine" data-esc="Giulia Zen/);
const giu=preview('b','giu@example.test','time',false);
assert.equal((giu.match(/class="eschip mine readonly"[^>]*><span class="esc-own-sr">Seu turno: <\/span><b>Giu/g)||[]).length,31);
assert.doesNotMatch(giu,/data-esc=/);
assert.doesNotMatch(preview('a','sheila@example.test','time',true),/data-esc=/);
for(const html of [preview(null,'sheila@example.test'),preview('a',''),preview('a','folga@example.test')]) assert.doesNotMatch(html, /class="eschip[^"\n]*mine/);
console.log('escala-calendario-turnos: ok');
