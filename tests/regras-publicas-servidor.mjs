import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';

const source = readFileSync('supabase/functions/logistica-visita/index.ts', 'utf8');
const validators = source.slice(source.indexOf('function domingoPascoaUtc('), source.indexOf('function lgpdOk('));
const handler = source.slice(source.indexOf('if (Deno.env.get("LOGISTICA_SEM_SERVIDOR")'), source.indexOf('  const { data: cfgRow, error: erroConfig }'));
let handle;
let next = 0;
runInNewContext(stripTypeScriptTypes(validators + handler + '\n next(); return new Response(null, {status: 204});\n});'), {
  Date:class extends Date {constructor(...v){super(...(v.length?v:['2026-12-12T01:30:00Z']));}},
  JANELA_PUBLICA_MIN:90,
  DIA:/^\d{4}-\d{2}-\d{2}$/,
  Deno:{env:{get:k=>k === 'LOGISTICA_SEM_SERVIDOR' ? undefined : 'test'},serve:f=>{handle=f}},
  createClient:()=>({}),
  texto:(v,n)=>String(v??'').trim().slice(0,n),
  json:(v,status)=>Response.json(v,{status}),
  Response,
  next:()=>{next++},
});
async function check(body, status, message) {
  const before=next;
  const response=await handle(new Request('http://localhost/', {method:'POST',body:JSON.stringify(body)}));
  assert.equal(response.status,status);
  assert.equal(next-before,status===204?1:0);
  if (message) assert.match((await response.json()).error,message);
}
await check({acao:'viaveis',data:'2026-12-10'},400,/já passou/);
await check({acao:'viaveis',data:'2026-12-11'},204);
const bus={acao:'enviar',transporte:'Ônibus do Sesc',ciencia:true,lgpd:true,alunos:'30'};
for (const data of ['2027-03-26','2027-04-21','2027-05-27','2027-07-09','2027-12-08']) {
  await check({...bus,data},400,/feriados/);
  await check({...bus,data,transporte:'Transporte próprio'},204);
}
for (const data of ['2027-01-04','2027-01-09','2027-06-13']) await check({...bus,data},400,/segundas, sábados e domingos/);
await check({...bus,data:'2027-01-04',transporte:'Transporte próprio'},400,/segundas/);
await check({...bus,data:'2027-02-30'},400,/data válida/);
await check({...bus,data:'2027-02-09'},400,/Carnaval/);
await check({acao:'viaveis',data:'2027-02-09'},400,/Carnaval/);
await check({...bus,data:'2027-02-09',transporte:'Transporte próprio'},204);
await check({...bus,data:'2027-02-08'},400,/segundas/);
for(const data of ['2027-02-10','2027-02-11']) await check({...bus,data},204);
for (const ciencia of [undefined,false,'true']) await check({...bus,data:'2027-01-05',ciencia},400,/declaração de ciência/);
await check({acao:'viaveis',data:'2027-03-26'},400,/feriados/);
await check({acao:'viaveis',data:'2027-01-05'},204);
for(const alunos of [29,45,30.5,'',undefined,'4e1']) await check({...bus,data:'2027-01-05',alunos},400,/30 a 44/);
for(const alunos of [30,40,41,44]) await check({...bus,data:'2027-01-05',alunos},204);
await check({...bus,data:'2027-01-05',alunos:45,transporte:'Transporte próprio'},204);
await check({acao:'viaveis',data:'2027-01-05',alunos:'45'},400,/30 a 44/);
const calc = source.slice(source.indexOf('export async function calcularUm('), source.indexOf('  if (op.estendida && op.saidaSesc'));
const earlyCalc=runInNewContext(stripTypeScriptTypes(calc.replace('export async','async')+`
return vazio({ok:true});
}
calcularUm`),{toMin:()=>600,horariosDia:()=>['10:00'],vazio:r=>r});
for(const n of [30,40,41,44]) {
 const args=['',{lotacao:40},[],'2027-01-05','10:00',[],String(n),'Ônibus do Sesc',''];
 const vigente=await earlyCalc(...args);
 if(n<=40) assert.equal(vigente.ok,true); else assert.match(vigente.motivo,/40 pessoas/);
 args[1]={lotacao:44};assert.equal((await earlyCalc(...args)).ok,true);
}
for (const acao of ['calcular','abrir','confirmar']) await check({acao,data:'2027-03-26'},204);
console.log('PASS: dias e ciência no caminho público, antes de calcular ou gravar; operações internas inalteradas.');
