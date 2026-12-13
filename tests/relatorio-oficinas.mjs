import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const s=readFileSync('index.html','utf8');
const source=s.slice(s.indexOf('function relOfChave('),s.indexOf('function relLancamentoHTML('));
const store=new Map(), S={ideias:[
 {id:'ag',titulo:'Jogo da memória Letras e Filetes',status:'Aprovada',dates:['2026-12-05','2026-12-12','2026-12-13','2026-12-19']},
 {id:'arch',titulo:'Arquivada',status:'Arquivada',dates:['2026-12-12']},
 {id:'n',titulo:'Ideia nova',status:'Nova',dates:['2026-12-12']},
 {id:'p',titulo:'Para participar',participar:true,status:'Aprovada',dates:['2026-12-12']},
]};
const ctx={S,MY:'fixture',localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},ofNaCal:i=>!i.participar,ofOcorrencias:i=>i.dates,ofLabel:i=>i.status,relData:d=>d,
 esc:x=>String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),toast:()=>{}};
runInNewContext(source,ctx);
const f='2026-12-07',t='2026-12-13',a=ctx.relOfLinhas(f,t,'');
assert.deepEqual(Array.from(a,x=>x.data),['2026-12-12','2026-12-13']);assert.equal(ctx.relOfSaida(a),'');
const manual={id:'m:1',nome:'<Avulsa>',data:'2026-12-13',manual:true,qtd:'',obs:' Realizada '};
assert.equal(ctx.relOfGravar('',[{...a[0],qtd:'0'},manual]),true);
const output=ctx.relOfSaida(ctx.relOfLinhas(f,t,''));
assert.match(output,/<td class=qtd data-col=Participantes>0<\/td>/);assert.match(output,/&lt;Avulsa>/);assert.equal((output.match(/data-oficina-final/g)||[]).length,2);
assert.equal(ctx.relOfSaida(ctx.relOfLinhas(f,t,'outro-relatorio')),'');
const input=ctx.relOfEntrada(f,t,'');assert.match(input,/Cadastrar oficina manualmente/);assert.match(input,/data-rel-of-remover/);
assert.equal(ctx.relOfQtd(''), '');assert.equal(ctx.relOfQtd('-1'), '');assert.equal(ctx.relOfQtd('0'), '0');
ctx.relOfGravar('salvo',[{...a[0],qtd:'14'},manual]);S.ideias=[];
assert.equal(ctx.relOfLinhas(f,t,'salvo').length,2);
assert.match(s,/table\.rdias tbody tr:not\(\[data-oficina-final\]\)/);
assert.match(s,/oficinas,cadernos,totCad,membrosCad/);
console.log('PASS: ocorrências, oficina avulsa, notas, zero explícito, seção vazia e reabertura do relatório.');
