import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const h=readFileSync('index.html','utf8');
const cut=(a,b)=>h.slice(h.indexOf(a),h.indexOf(b,h.indexOf(a)+a.length));
let ui={};
const context={relGarantirCSS(){},relUiLoad:()=>ui,ISO:n=>n<0?'2026-12-13':'2026-12-19',REL_TIT:{},REL_CAD:[],relDocInner:()=>'<table id=doc-table></table>',relLancamentoHTML:()=>'<table id=first-table></table>',REL_GRAF:[{id:'faixa',label:'Faixa etária'},{id:'tipo',label:'Tipo de instituição'}],relHintTexto:()=>'',REL_PLANILHA:'',esc:String,relListaHTML:()=>''};
const render=runInNewContext(cut('function relCompHTML(','function relAplicarVis(')+cut('const REP=()=>','document.addEventListener(')+'\nREP',context);
for(const options of [{charts:{faixa:true}},{showGrp:false,showEsp:false,showBus:false,showCad:true,charts:{tipo:true}}]){
  ui=options;const html=render();
  assert.match(html,/id=rf[\s\S]*id=rt[\s\S]*class=rcomp[\s\S]*id=first-table[\s\S]*id=doc-table/);
  for(const [id,key,def] of [['rgrp','showGrp',true],['resp','showEsp',true],['rbus','showBus',true],['rcad','showCad',false]]) assert.equal(html.match(new RegExp('id='+id+' ([^>]*)>'))[1],(options[key]??def)?'checked':'');
  for(const id of ['faixa','tipo'])assert.equal(html.match(new RegExp('data-rchart="'+id+'" ([^>]*)>'))[1],options.charts[id]?'checked':'');
}
console.log('PASS: período, opções, tabelas; padrões e escolhas mantidos.');
