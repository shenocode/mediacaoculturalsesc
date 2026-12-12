import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';import {stripTypeScriptTypes} from 'node:module';import assert from 'node:assert/strict';
const f=readFileSync('supabase/functions/logistica-visita/index.ts','utf8');const p=f.replace(/^import .*;\n/m,'').replace(/^export /gm,'');let h;let duration=60;let visits=[];let writes=[];const admin={from(){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:{data:{lotacao:44,durPadrao:duration,horarios:['10:00','11:00','11:30']}}}),limit:async()=>({data:visits}),insert:async r=>{writes.push(r);return {error:null}}}},rpc:async()=>({data:null})};runInNewContext(stripTypeScriptTypes(p),{Request,Response,URL,crypto,Deno:{env:{get:k=>k==='LOGISTICA_SEM_SERVIDOR'?undefined:k==='LOGISTICA_FORMULARIO_LEGADO'?undefined:'f'},serve:f=>h=f},createClient:()=>admin});
const data='2027-02-11';const body={escola:'Grupo fictício',data,hora:'10:00',alunos:'36',email:'grupo@example.invalid',transporte:'Transporte próprio',lgpd:true,ciencia:true};
async function go(acao,fields={}){const r=await h(new Request('http://fixture.invalid/',{method:'POST',body:JSON.stringify({...body,...fields,acao})}));return {s:r.status,d:await r.json()};}
visits=[{id:'fixture',data:{data,hora:'11:00',fim:'12:30',status:'Agendado'}}];
assert.ok((await go('abrir')).d.disponiveis.includes('10:00'),'Gestão mantém configuração de 60');
assert.equal((await go('calcular')).d.fim,'11:00','Gestão ainda calcula 60');
let r=await go('abrir_publico');assert.equal(r.d.janelaConflitoPublica,90);assert.ok(!r.d.disponiveis.includes('10:00'));
assert.ok(!(await go('viaveis',{transporte:'Ônibus do Sesc'})).d.viaveis.includes('10:00'));
assert.equal((await go('enviar_v2')).s,409);assert.equal(writes.length,0);
visits=[{id:'fixture',data:{data,hora:'11:30',fim:'13:00',status:'Agendado'}}];assert.ok((await go('abrir_publico')).d.disponiveis.includes('10:00'));assert.equal((await go('enviar_v2')).s,200);assert.equal(writes.at(-1)[0].data.fim,'11:00','a janela de conflito não reescreve o fim');
visits=[{id:'fixture',data:{data,hora:'08:00',fim:'10:00',status:'Agendado'}}];assert.ok((await go('abrir_publico')).d.disponiveis.includes('10:00'),'encostar no fim real pode');
visits=[{id:'fixture',data:{data,hora:'08:00',fim:'10:01',status:'Agendado'}}];assert.ok(!(await go('abrir_publico')).d.disponiveis.includes('10:00'),'um minuto de sobreposição bloqueia');
console.log('PASS: abertura pública, horários de ônibus e envio público exigem janela de 90; preserva o fim existente, permite encostar, não altera duração gravada nem cálculo interno.');
