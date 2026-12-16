import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('logistica.js','utf8');
const start=js.indexOf('  async function enviarPublico('),end=js.indexOf('  function onChange(', start);
const fn=js.slice(start,end);
assert.match(fn,/Não envie de novo agora/);
assert.doesNotMatch(fn,/painelSolicitarVisita/);
async function simulate(error,compat={formularioPublicoV2:true,janelaConflitoPublica:90,lotacao:44},transporte='Transporte próprio'){
 const notices=[];let sent=0,legacy=0,done=0;
 const bt={disabled:false,textContent:''};
 const env={f:{querySelector:()=>bt,elements:{end:{value:'Rua fictícia, 1'},bairro:{value:'Centro'},cep:{value:'13400000'}}},window:{painelLogistica:async({acao})=>{if(acao==='abrir_publico'){if(compat instanceof Error)throw compat;return compat;}assert.equal(acao,'enviar_v2');sent++;if(error)throw error;return {pendente:false}},painelSolicitarVisita:async()=>{legacy++}}, coletarPublico:()=>({escola:'Teste',data:'2027-01-10',hora:'10:00',alunos:'30',serie:'5º ano',resp:'Teste',cargo:'Docente',telEscola:'00000000',acompNome:'Teste',acompFone:'00000000',interesse:'não há',pcd:'Sem PCD',ciencia:true,contato:'(11) 91234-0000',email:'teste@example.test',lgpd:true,transporte,estendida:false,enderecos:['Rua fictícia']}),lotacaoPublicaOk:()=>true,validarContatoPublico:()=>'',EMAIL:/@/,bloqueioDiaPublico:()=>'',avisar:n=>notices.push(n),sucesso:()=>{done++}};
 await runInNewContext(`${fn}\nenviarPublico(f)`,env);return {notices,sent,legacy,done,bt};
}
for(const error of [new Error('rede'),{status:404},{status:500}]){const r=await simulate(error);assert.match(r.notices[0],/Não envie de novo/);assert.equal(r.legacy,0);assert.equal(r.sent,1);assert.equal(r.done,0);assert.equal(r.bt.disabled,true);}
for(const status of [409,400]){const r=await simulate({status,message:'Escolha outro horário'});assert.equal(r.notices[0],'Escolha outro horário');assert.equal(r.bt.disabled,false);assert.equal(r.legacy,0);}
assert.equal((await simulate()).done,1);
for(const [compat,transporte] of [[{},'Transporte próprio'],[new Error('pré-checagem'),'Transporte próprio'],[{formularioPublicoV2:true,janelaConflitoPublica:90,lotacao:40},'Ônibus do Sesc']]){
 const r=await simulate(undefined,compat,transporte);assert.equal(r.sent,0);assert.equal(r.done,0);assert.equal(r.bt.disabled,false);assert.match(r.notices[0],/Nenhum pedido foi enviado/);
}
console.log('PASS: nenhuma gravação de contingência; erro ambíguo não incentiva reenvio; sucesso e conflitos preservados.');
