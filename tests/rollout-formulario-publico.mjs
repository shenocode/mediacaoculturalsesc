import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';import {runInNewContext} from 'node:vm';import {stripTypeScriptTypes} from 'node:module';
const path='supabase/functions/logistica-visita/index.ts';const old=f=>execFileSync('git',['show','bf779d0:'+f],{encoding:'utf8'}), novo=f=>readFileSync(f,'utf8');
const dem={escola:'Grupo fictício',data:'2027-01-05',hora:'10:00',alunos:'40',tipo:'Outros',serie:'Adultos',resp:'Pessoa teste',cargo:'Professora',telEscola:'1900000000',interesse:'Nenhum',acompNome:'Contato privado fictício',acompFone:'1990000000',contato:'1990000001',email:'fixture@example.invalid',pcd:'Não',transporte:'Ônibus do Sesc',lgpd:true,ciencia:true};
function payload(get,n){const js=get('logistica.js');const fields=Object.fromEntries(Object.entries({...dem,alunos:String(n)}).map(([k,v])=>[k,{value:v,checked:v===true}]));return runInNewContext(js.slice(js.indexOf('  function coletarPublico('),js.indexOf('  var ULTIMO'))+'\ncoletarPublico({elements:fields});',{fields,endsDe:()=>['Rua Fictícia, 10, Piracicaba, SP']});}
async function executar(source,body,lotacao, {errorRows=false,visitas=[],insertError=false,ponte=false,acao='enviar'}={}){const grava=[];const rpc=[];let h;const admin={from(table){assert.equal(table,'docs');let v;return {select(){return this},eq(field,val){if(field==='path')v=val;return this},maybeSingle:async()=>({data:{data:{lotacao,horarios:['10:00','11:30']}}}),limit:async()=>({data:errorRows?null:visitas,error:errorRows?{message:'fixture indisponível'}:null}),insert:async rows=>{grava.push(rows);return {error:insertError?{message:'fixture insert'}:null}}}},rpc:async name=>{rpc.push(name);return {data:null}}};
const code=source.replace(/^import .*;\n/m,'').replace(/^export /gm,'');
runInNewContext(stripTypeScriptTypes(code),{Request,Response,URL,crypto,Deno:{env:{get:k=>k==='LOGISTICA_SEM_SERVIDOR'?undefined:k==='LOGISTICA_FORMULARIO_LEGADO'?(ponte?'on':undefined):'fixture'},serve:f=>h=f},createClient:()=>admin,fetch:()=>{throw Error('No network in fixture');}});
const r=await h(new Request('http://fixture.invalid/',{method:'POST',body:JSON.stringify({acao,...body})}));return {status:r.status,body:await r.json(),grava:JSON.parse(JSON.stringify(grava)),rpc};}
const a=payload(old,40),n=payload(novo,44),ns=novo(path),os=old(path);
const run=(fonte,dados,o={})=>executar(fonte,dados,o.cap||44,o);
assert.equal((await run(os,a,{cap:40})).status,200);
assert.equal((await run(ns,a,{ponte:true})).status,200);
assert.equal((await run(ns,a)).status,400);
assert.equal((await run(ns,{...a,ciencia:false},{ponte:true})).status,400);
assert.equal((await run(ns,{...n,ciencia:undefined},{acao:'enviar_v2',ponte:true})).status,400);
let r=await run(os,n,{acao:'enviar_v2'});assert.equal(r.status,400);assert.equal(r.grava.length,0);
assert.notEqual((await run(os,n,{acao:'abrir'})).body.formularioPublicoV2,true);
assert.equal((await run(ns,n,{acao:'abrir',cap:40})).body.lotacao,40);
assert.equal((await run(ns,n,{acao:'abrir'})).body.formularioPublicoV2,true);
r=await run(ns,n,{acao:'enviar_v2',cap:40});assert.equal(r.status,409);assert.equal(r.grava.length,0);
r=await run(ns,n,{acao:'enviar_v2'});assert.equal(r.status,200);assert.equal(r.grava[0].length,2);assert.equal(r.grava[0][1].path,'agendsup');assert.ok(!JSON.stringify(r.grava[0][0]).includes('Contato privado fictício'));
r=await run(ns,n,{acao:'enviar_v2',insertError:true});assert.equal(r.status,500);assert.ok(!r.rpc.includes('chave_resend'));
console.log('PASS matriz com servidor completo: legado na ponte, corte final, versão nova não grava no servidor antigo, teto 40/44 e contato privado atômico');
