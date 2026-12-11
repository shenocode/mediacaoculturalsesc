import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
const code = readFileSync(process.argv[2] ?? 'supabase/functions/logistica-visita/index.ts','utf8');
const send = code.slice(code.indexOf('type Anexo = '),code.indexOf('function dataBr('));
const block = code.slice(code.indexOf('    // Separado do recibo da escola'),code.indexOf('\n  } else {\n    emailAviso =',code.indexOf('    // Separado do recibo da escola')));
assert.ok(send.includes('payload.cc') && block.includes('aviso_interno_visita'));
const expected = {ativo:true,de:'sesc@example.org',para:'agenda@example.net',cc:'copia@example.com'};
const legacy = 'legado@example.com';
const sender = 'antigo@example.org';
async function simulate(data, overrides={}) {
  const delivered=[];const errs=[];
  const env={admin:{rpc:async name=>{assert.equal(name,'aviso_interno_visita');return data===null?{data:null,error:{code:'PGRST202'}}:{data};}},texto:(v,n)=>String(v??'').trim().slice(0,n),emailOk:s=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s),inbox:legacy,resend:'fake',de:sender,escola:'Escola fictícia',quando:'segunda-feira',body:{contato:''},email:'escola@example.test',transporte:'Próprio',html:x=>x,linkFicha:()=>'/fixture',req:{},id:'fixture',console:{error:s=>errs.push(s)},fetch:async (url,options)=>{assert.equal(url,'https://api.resend.com/emails');delivered.push(JSON.parse(options.body));return overrides.fail?{ok:false,json:async()=>({message:'private provider detail'})}:{ok:true};}};
  await runInNewContext(stripTypeScriptTypes(`${send}\n(async()=>{\n${block}\n})()`),env);
  return {delivered,errs};
}
for(const data of [null,{}, {...expected,ativo:false},{...expected,cc:expected.para},{...expected,de:'inválido'}]) {
  const {delivered}=await simulate(data); assert.equal(delivered.length,1);assert.equal(delivered[0].from,sender);assert.deepEqual(delivered[0].to,[legacy]);assert.equal('cc'in delivered[0],false);
}
const {delivered}=await simulate(expected);assert.equal(delivered.length,1);assert.equal(delivered[0].from,expected.de);assert.deepEqual(delivered[0].to,[expected.para]);assert.deepEqual(delivered[0].cc,[expected.cc]);assert.ok(delivered[0].subject.startsWith('Nova solicitação'));
const {errs} = await simulate(expected,{fail:true}); assert.deepEqual(errs,['aviso interno de agendamento recusado pelo provedor']);
console.log('PASS: instalação inerte, retorno ao fluxo anterior, To/CC, sem envio real e sem dados no log.');
