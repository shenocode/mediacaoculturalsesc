import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('logistica.js','utf8');
function fun(nome){const ini=js.indexOf('  function '+nome+'(');assert(ini>=0);return js.slice(ini,js.indexOf('\n  }',ini)+4)}
const ctx={};
runInNewContext(['telefoneVisitaBr','validarContatoPublico','zapEscola'].map(fun).join('\n'),ctx);
const {telefoneVisitaBr,validarContatoPublico,zapEscola}=ctx;
for(const [valor,destino] of [
  ['(11) 91234-0000','5511912340000'],['+55 (11) 91234-0000','5511912340000'],['5511912340000','5511912340000'],
  ['(19) 3000-0000','551930000000'],['+55 19 3000-0000','551930000000'],['(55) 91234-0000','5555912340000'],
  ['91234-0000',''],['3000-0000',''],['+55 91234-0000',''],['(01) 91234-0000',''],['+1 (212) 555-0100',''],
  ['(11) 91234-0000 ramal 2',''],['11912340000000',''],['','']
]) assert.equal(telefoneVisitaBr(valor),destino,valor);
const input={value:'91234-0000',attrs:{},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}};
const msg={textContent:''},zap={style:{},removeAttribute(k){delete this[k]}};
const form={id:'vpub',elements:{contato:input,contatoTipo:{value:'WhatsApp'}},querySelector(q){return q==='#vcontato-erro'?msg:zap}};
assert.match(validarContatoPublico(form),/Informe o DDD/);assert.equal(input.attrs['aria-invalid'],'true');
input.value='(11) 91234-0000';assert.equal(validarContatoPublico(form),'');assert.equal(msg.textContent,'');assert.equal(input.attrs['aria-invalid'],undefined);
zapEscola(form);assert.equal(zap.href,undefined,'sem atalho no formulário público');
form.id='bkf';zapEscola(form);assert.equal(zap.href,'https://wa.me/5511912340000');assert.equal(input.value,'(11) 91234-0000');
form.elements.contatoTipo.value='Fixo (sem WhatsApp)';zapEscola(form);assert.equal(zap.href,undefined);assert.match(zap.textContent,/Número fixo/);
form.elements.contatoTipo.value='WhatsApp';input.value='91234-0000';zapEscola(form);assert.equal(zap.href,undefined);assert.equal(input.value,'91234-0000','não regrava número legado');
console.log('PASS: validação do DDD, 55 sem duplicar, distinção fixo/WhatsApp e dados legados intactos.');
