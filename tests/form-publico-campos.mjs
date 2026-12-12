import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
const js=readFileSync('logistica.js','utf8');
const idx=readFileSync('index.html','utf8');
const ts=readFileSync('supabase/functions/logistica-visita/index.ts','utf8');

// Formulário público tem os campos novos, todos com asterisco
for(const [nome,rot] of [['name=cargo','Cargo do responsável pelo agendamento \\*'],['name=telEscola','Telefone da escola \\*'],['name=acompNome','Nome de quem acompanhará o grupo'],['name=acompFone','Telefone de quem acompanhará o grupo'],['name=interesse','interesse pedagógico específico para esta visita\\? \\*']]){
  assert.ok(js.includes(nome),nome); assert.match(js,new RegExp(rot),rot);
}
assert.match(js,/fica restrito à supervisão/);
// coletarPublico envia os campos
assert.match(js,/cargo: val\('cargo'\)/);
assert.match(js,/acompNome: val\('acompNome'\)/);
// validações
for(const m of ['Informe o cargo do responsável','Informe o telefone da escola','Informe quem acompanhará o grupo','Informe o telefone de quem acompanhará','interesse pedagógico']) assert.ok(js.includes(m),m);

// Painel mostra os campos novos na ficha
for(const c of ["['cargo','Cargo do responsável','text']","['telEscola','Telefone da escola','text']","['interesse','Interesse pedagógico','textarea']"]) assert.ok(idx.includes(c),c);

// Função grava os campos novos na ficha e o acompanhante em agendsup (privado)
assert.match(ts,/cargo: texto\(body\.cargo, 120\)/);
assert.match(ts,/telEscola: texto\(body\.telEscola, 40\)/);
assert.match(ts,/interesse: texto\(body\.interesse, 500\)/);
assert.doesNotMatch(ts,/acompNome: texto\(body\.acompNome/,'acompanhante não vai para a ficha pública');
assert.match(ts,/path: "agendsup"/);

// Simula o trecho do acompanhante na função: escreve em agendsup, falha não derruba o envio
const b0=ts.indexOf('  // Contato de quem acompanha o grupo'), b1=ts.indexOf('\n  let emailEnviado',b0);
assert.ok(b0>0&&b1>b0,'trecho localizado');
const bloco=ts.slice(b0,b1);
async function sim(falha){
  const gravados=[],errs=[];
  const env={admin:{from:()=>({upsert:async r=>{gravados.push(r);return {error:falha?{message:'rls'}:null}}})},texto:(v,n)=>String(v??'').trim().slice(0,n),body:{acompNome:'  Ana Exemplo ',acompFone:'1990000000'},id:'sv-teste',console:{error:(...a)=>errs.push(a.join(' '))}};
  await runInNewContext(stripTypeScriptTypes(`(async()=>{\n${bloco}\n})()`),env);
  return {gravados,errs};
}
const ok=await sim(false);
assert.equal(ok.gravados.length,1);
assert.equal(ok.gravados[0].path,'agendsup');
assert.equal(ok.gravados[0].id,'sv-teste');
assert.equal(JSON.stringify(ok.gravados[0].data),JSON.stringify({agendamento:'sv-teste',acompNome:'Ana Exemplo',acompFone:'1990000000'}));
assert.equal(ok.errs.length,0);
const bad=await sim(true);
assert.equal(bad.errs.length,1,'falha registrada em log, sem lançar');

console.log('PASS: campos novos no formulário e na função; acompanhante restrito à supervisão em agendsup.');
