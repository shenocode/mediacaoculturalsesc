import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const src = readFileSync('supabase/functions/logistica-visita/index.ts', 'utf8');
const code = stripTypeScriptTypes(src.replace(/^import .*;\n/m, '').replace(/^export /gm, ''));
const dia = '2027-01-10'; // domingo: a consulta interna não muda os dias permitidos do público.
const visitas = [{id:'vis1', data:{data:dia,hora:'10:00',fim:'11:40',status:'Agendado'}}];
async function consultar(args, {role='equipe', token='interno', erro=false, mapa=null, linhas=visitas}={}) {
  let handle, chamadas=[];
  const admin={auth:{getUser:async()=>({data:{user:{id:'fixture'}}})},from(table){
    chamadas.push(table); let path;
    return {select(){return this},eq(k,v){if(k==='path') path=v;if(k==='data->>data') assert.equal(v,dia);return this},
      maybeSingle:async()=>({data:table==='profiles'?{role}: {data:{horarios:['08:30','09:00','10:00','11:40','14:00'],durPadrao:60,lotacao:44}}}),
      limit:async()=>{assert.equal(path,'agendamentos');return erro?{error:{},data:null}:{data:linhas}}};
  }, rpc:async name=>{assert.equal(name,'chave_mapa');return {data:mapa}}};
  runInNewContext(code,{Request,Response,URL,crypto,createClient:()=>admin,Deno:{serve:f=>handle=f,env:{get:k=>k==='LOGISTICA_SEM_SERVIDOR'?undefined:k==='SUPABASE_ANON_KEY'?'anon':'fixture'}},fetch:()=>{throw Error('No network in fixture')}});
  const r=await handle(new Request('http://fixture.invalid',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:JSON.stringify({acao:'dispon_manual',data:dia,...args})}));
  return {status:r.status,data:await r.json(),chamadas};
}
const statusEm=(r,h)=>r.data.horarios.find(x=>x.hora===h)?.estado;
let r=await consultar({}, {token:'anon'});
assert.equal(r.status,401);assert.deepEqual(r.chamadas,[]);
r=await consultar({}, {role:'pendente'});assert.equal(r.status,403);assert.deepEqual(r.chamadas,['profiles']);
r=await consultar({}, {erro:true});assert.equal(r.status,503);assert.equal(r.data.horarios,undefined);
for(const role of ['equipe','supervisao','agendamentos']) assert.equal((await consultar({}, {role})).status,200);
r=await consultar({transporte:'Transporte próprio'});
assert.equal(r.data.manualV1,true);
assert.equal(statusEm(r,'08:30'),'livre'); // encosta sem cruzar
assert.equal(statusEm(r,'09:00'),'visita_reservada'); // exige 90, não só 60
assert.equal(statusEm(r,'11:40'),'livre'); // respeita o fim real
r=await consultar({transporte:'Ônibus do Sesc'});assert.equal(statusEm(r,'08:30'),'onibus_pendente');assert.equal(statusEm(r,'10:00'),'visita_reservada');
r=await consultar({transporte:'Ônibus do Sesc',enderecos:['Endereço fictício'],alunos:'45'});assert.equal(statusEm(r,'08:30'),'onibus_indisponivel');
r=await consultar({transporte:'Ônibus do Sesc',enderecos:['Endereço fictício'],alunos:'20',hora:'11:40'});assert.equal(r.data.estado,'onibus_pendente');assert.equal(r.data.resultado.pendente,true);
r=await consultar({hora:'10:00',ignoreId:'vis1',soVisita:true});assert.equal(r.data.estado,'livre');
r=await consultar({hora:'09:00',soVisita:true});assert.equal(r.data.estado,'visita_reservada');
r=await consultar({hora:'08:30',fim:'10:10',soVisita:true});assert.equal(r.data.estado,'visita_reservada');
r=await consultar({hora:'17:00',foraGrade:true,soVisita:true});assert.equal(r.data.estado,'fora_grade');
r=await consultar({hora:'17:00',foraGrade:true,soVisita:true},{role:'supervisao'});assert.equal(r.data.estado,'livre');
const temp=mkdtempSync(join(tmpdir(),'dispon-manual-'));
try {
  const base=join(temp,'funcao.ts');
  const ini=src.indexOf('  // Consulta da equipe, sem gravação.');
  const end=src.indexOf('  if (acao === "enviar" || acao === "viaveis") {',ini);
  assert.ok(ini>0 && end>ini);
  const v0=src.slice(0,ini)+src.slice(end);
  writeFileSync(base,v0);
  assert.equal(execFileSync(process.execPath,['supabase/ops/patch-disponibilidade-manual.mjs',base],{encoding:'utf8'}),src);
} finally {rmSync(temp,{recursive:true,force:true});}
console.log('PASS: mesmo intervalo de visita do público; consulta interna por perfil; fora da grade; edição; ônibus pendente e indisponível; última conferência; falha fechada e patch isolado.');
