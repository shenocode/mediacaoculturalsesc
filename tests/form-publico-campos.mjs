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

// Uma falha no INSERT único impede continuar para o envio do aviso.
const b0=ts.indexOf('  // Um único INSERT'), b1=ts.indexOf('\n  let emailEnviado',b0);
assert.ok(b0>0&&b1>b0);
const bloco=ts.slice(b0,b1);
async function sim(body,falha=false){
  const env={admin:{from:table=>{assert.equal(table,'docs');return {insert:async r=>{inserts.push(r);return {error:falha}}}}},texto:(v,n)=>String(v??'').trim().slice(0,n),body,id:'sv-teste',ficha:{escola:'Fictícia'},json:(_data,status)=>status};
  const inserts=[];
  const status=await runInNewContext(stripTypeScriptTypes(`(async()=>{\n${bloco}\nreturn 204})()`),env);
  return {inserts,status};
}
const dados={acompNome:'  Ana Exemplo ',acompFone:'1990000000'};
const ok=await sim(dados);
assert.equal(ok.status,204);
assert.equal(ok.inserts.length,1);
assert.equal(JSON.stringify(ok.inserts[0].map(({updated_at, ...row})=>{assert.ok(Date.parse(updated_at));return row;})),JSON.stringify([
  {path:'agendamentos',id:'sv-teste',data:{escola:'Fictícia'}},
  {path:'agendsup',id:'sv-teste',data:{agendamento:'sv-teste',visitaAcompNome:'Ana Exemplo',visitaAcompFone:'1990000000'}},
]));
assert.equal((await sim(dados,true)).status,500);
assert.equal((await sim({})).inserts[0].length,1,'compatível com formulário anterior');
const parcial=await sim({acompNome:'Ana'});
assert.equal(parcial.status,400);
assert.equal(parcial.inserts.length,0);
console.log('PASS: ficha e contato privado em um único INSERT; falha para o envio e não vaza dados.');
