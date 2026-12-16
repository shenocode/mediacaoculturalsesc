import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('logistica.js','utf8');
const start=js.indexOf('  function gradeHtml('),end=js.indexOf('  function calendarioHtml(',start);
assert.ok(start>0&&end>start,'gradeHtml encontrada');
const fn=js.slice(start,end);
const env={
 esc:s=>String(s),
 mesCal:new Date(2027,0,1),
 diaSemana:()=>'segunda-feira',
 fdBr:d=>d,
 pegarDe:()=>'',
 enderecoDe:()=>'',
 ehOnibus:v=>v.transporte==='Ônibus do Sesc',
 soOnibus:false,
 corStatus:s=>({Solicitado:['#fff3cd','#8a5a00','#e0a800',1]}[s]||['#d7f3ea','#0c6b5a','#9ed9c8',0]),
};
const visitas=[
 {id:'ag-111',data:'2027-01-05',hora:'09:00',fim:'10:30',escola:'Escola Exemplo',alunos:30,status:'Agendado',transporte:'Transporte próprio'},
 {id:'ag-222',data:'2027-01-05',hora:'13:00',fim:'14:30',escola:'Escola Exemplo',alunos:35,status:'Confirmado',transporte:'Ônibus do Sesc'},
];
const html=runInNewContext(`${fn}\ngradeHtml(visitas)`,{...env,visitas});
// Cada linha abre a ficha pelo id único, mesmo com a mesma instituição.
assert.match(html,/<tr class="logrow" data-bk="ag-111"/);
assert.match(html,/<tr class="logrow bus" data-bk="ag-222"/);
assert.equal((html.match(/data-bk="ag-111"/g)||[]).length,2); // linha e botão do nome
assert.equal((html.match(/data-bk="ag-222"/g)||[]).length,2);
assert.match(html,/Clique na linha/);
// Realce ao passar o mouse e cursor de clique.
assert.match(js,/tr\.logrow\{cursor:pointer\}/);
assert.match(js,/tr\.logrow:hover td\{background:#fdf1d0\}/);
// O handler global do painel continua abrindo a ficha por data-bk.
const idx=readFileSync('index.html','utf8');
assert.match(idx,/closest\('\[data-bk\]'\)/);
assert.match(idx,/logistica\.js\?v=\d+/);
console.log('PASS: linha da visão detalhada abre a ficha pelo id; mesma instituição não confunde.');
