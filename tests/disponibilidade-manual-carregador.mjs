import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=readFileSync('logistica.js','utf8');
const a=code.indexOf('  function atualizarDisponManual('), b=code.indexOf('  async function conferirManual(',a);
assert.ok(a>=0 && b>a);
let timer=0;
const fila=new Map(), respostas=[], exibicoes=[];
const f={isConnected:true,querySelector:()=>box};
const box={hidden:false};
const carregar=runInNewContext(code.slice(a,b)+'\natualizarDisponManual',{
  formularioManual:()=>true,
  erroLotacaoVisita:f=>f.lotacaoInvalida?'Informe de 30 a 44 pessoas.':'',
  fichaAnterior:()=>null,
  pedidoManual:f=>({data:'2027-01-12',endereco:f.endereco}),
  mostrarSugestoesManual:(_f,p,r)=>exibicoes.push([p.endereco,r]),
  setTimeout:callback=>{fila.set(++timer,callback);return timer},clearTimeout:id=>fila.delete(id),
  window:{painelLogistica:p=>new Promise(resolve=>respostas.push({p,resolve}))},
});
function iniciar(){ const job=fila.entries().next().value;assert.ok(job);fila.delete(job[0]);return job[1](); }
f.endereco='Rua A'; carregar(f); carregar(f);
assert.equal(fila.size,1); assert.equal(timer,1);
const req1=iniciar(); carregar(f); carregar(f);
assert.equal(fila.size,0); assert.equal(respostas.length,1);
f.endereco='Rua B'; carregar(f); const req2=iniciar();
const listaB={manualV1:true,horarios:[{hora:'14:00',estado:'livre'}]};
respostas[1].resolve(listaB);await req2;
respostas[0].resolve({manualV1:true,horarios:[{hora:'09:00',estado:'livre'}]});await req1;
assert.equal(f._manualConsulta,listaB); assert.deepEqual(exibicoes.at(-1),['Rua B',listaB]);
carregar(f);assert.equal(respostas.length,2);assert.equal(fila.size,0);
f.endereco='Rua C';f.lotacaoInvalida=true;carregar(f);assert.equal(fila.size,0,'lotação bloqueia consulta');
console.log('PASS: uma consulta por conjunto de dados; mudança consulta de novo; resposta atrasada não sobrescreve o resultado.');
