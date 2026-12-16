import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const code=readFileSync('logistica.js','utf8');
const index=readFileSync('index.html','utf8');
const a=code.indexOf('  function enterEnderecoManual(');
const b=code.indexOf('  function onInput(',a);
assert.ok(b>a);
const form={manual:true};
const calls=[];
const run=runInNewContext(code.slice(a,b)+'\nenterEnderecoManual',{
  campoEmbarqueManual:el=>!!el?.form?.manual&&['end','endBairro','endCep'].includes(el.name),
  atualizarEnderecoManual:f=>calls.push(f)
});
function event(change={}) {
  const e={key:'Enter',target:{name:'end',form,closest:()=>null},defaultPrevented:false,preventDefault(){this.defaultPrevented=true},...change};
  run(e);
  return e;
}
assert.equal(event().defaultPrevented,true);
assert.deepEqual(calls,[form]);
for(const p of [{key:'Tab'},{isComposing:true},{keyCode:229},{defaultPrevented:true},{target:{name:'end',form:{id:'vpub'}}},{target:{name:'hora',form}}]) event(p);
assert.deepEqual(calls,[form]);
assert.match(code,/if \(campoEmbarqueManual\(e\.target\)\) \{[^}]*atualizarEnderecoManual\(f\)/);
assert.match(code,/function endsHtml\([^]*?\+ mapHtml\(\) \+ '<\/div>';/);
assert.match(code,/function preparar\([^]*?if \(!d\.data\) return falta\('data', 'Informe a data\.'\);\s*if \(ocupa && !horaOk\(d\.hora\)\) return falta\('hora', 'Informe o horário da visita no Sesc\.'/);
assert.match(index,/script src="logistica\.js\?v=\d+"/);
console.log('PASS: Enter só no endereço manual, sem interferir em composição ou formulário público; mapa aberto; data antes do horário.');
