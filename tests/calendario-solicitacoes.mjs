import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('supabase-shim.js','utf8');
const html=readFileSync('index.html','utf8');
const s=js.slice(js.indexOf('  var caches = {};'),js.indexOf('  var PLANILHA_PATHS'));
const refs=js.slice(js.indexOf('  function docRef('),js.indexOf('  /* ---------- usuário ---------- */'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function harness(role){
  const requests=[],writes=[];let uid='';
  const latch=(dest,id)=>new Promise(resolve=>dest.push({id,resolve}));
  const sb={from(table){assert.equal(table,'docs');let path;return {select(){return this},eq(k,v){if(k==='path')path=v;return this},limit(){return latch(requests,path)},upsert(row){uid=row.id;return latch(writes,row.id)},delete(){return this},then(resolve){return latch(writes,uid).then(resolve)}}},
    rpc(n){if(n==='agenda_publica')return latch(requests,'agenda_publica');if(n==='doc_update')return latch(writes,n);throw Error(n)}, channel(){return {on(){return this},subscribe(){return this}}}};
  const ok=async p=>{const r=await p;if(r.error)throw r.error;return r};
  const methods=runInNewContext(s+refs+'\n({collection,apply,snap})',{
    sb,ok,ok2:f=>ok(f()),ME:{role},document:{addEventListener(){}},isUserPath:()=>false,clone:x=>x,strip:x=>x,splitDel:x=>({patch:x,del:[]}),planilhaTocar(){},console
  });
  return {requests,writes,...methods};
}
const pronto={data:'2026-12-16',hora:'14:00',escola:'Grupo fictício',status:'Agendado',contato:'fixture'};
const id='fic-1';
for(const role of ['supervisao','agendamentos']){
  const t=harness(role), p=role==='agendamentos'?'agendamentos/gestao':'agendamentos';let snaps=[],erros=[];
  t.collection(p).onSnapshot(s=>snaps.push(s),e=>erros.push(e));
  if(role==='agendamentos')t.collection('agendamentos').onSnapshot(()=>{});
  assert.equal(snaps.length,0);assert.equal(t.requests[0].id,'agendamentos');
  const saving=t.collection('agendamentos').doc(id).set(pronto);
  assert.equal(snaps.length,0); // gravação ainda não confirmada.
  t.writes[0].resolve({data:null});await saving;
  assert.equal(snaps.at(-1).docs[0].id,id);assert.equal(snaps.at(-1).leituraCompleta,false);
  if(role==='agendamentos')assert.equal(t.snap('agendamentos').docs.length,0,'ficha privada não entra na assinatura pública');
  // Uma resposta atrasada capturada antes de salvar não apaga a visita.
  t.requests[0].resolve({data:[]});if(role==='agendamentos')t.requests[1].resolve({data:[]});await tick();
  assert.equal(snaps.at(-1).docs[0].id,id);assert.equal(snaps.at(-1).leituraConcluida,true);
  const retry=t.collection(p).recarregar();t.requests.at(-1).resolve({error:{message:'fixture falhou'}});await assert.rejects(retry);assert.equal(erros.length,1);assert.equal(t.snap(p).docs[0].id,id);
  const retry2=t.collection(p).recarregar();t.requests.at(-1).resolve({data:[]});await retry2;assert.equal(snaps.at(-1).leituraConcluida,true);assert.equal(snaps.at(-1).docs.length,0);
}
assert.match(html,/if\(c==='agendamentos'&&!GESTOR_AG\)agEstadoDaLeitura\('normal',s\)/);
assert.match(html,/function agEstadoDaLeitura\([^]*?window\.LOG\?\.pintarCal\(\)/);
console.log('PASS: leitura inicial, atualização somente após confirmação, resposta antiga, falha/releitura e separação de permissões.');
