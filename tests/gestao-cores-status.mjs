import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('logistica.js','utf8');
const idx=readFileSync('index.html','utf8');
// mapa de cores e usos
const c0=js.indexOf('  function corStatus('), c1=js.indexOf('\n  }',c0)+4;
const corStatus=runInNewContext(`${js.slice(c0,c1)}\ncorStatus`,{});
assert.equal(JSON.stringify(corStatus('Solicitado')),JSON.stringify(['#fff3cd','#8a5a00','#e0a800',true]));
assert.equal(JSON.stringify(corStatus('A conferir')),JSON.stringify(corStatus('Solicitado')),'legado herda Solicitado');
assert.equal(JSON.stringify(corStatus('Confirmado')),JSON.stringify(corStatus('Agendado')),'legado herda Agendado');
assert.equal(JSON.stringify(corStatus('Realizado')),JSON.stringify(['#e8e8ef','#4a4b63','#c9c9d9',false]));
// chip do calendário usa a cor do status
assert.match(js,/var cs = corStatus\(v\.status \|\| 'Agendado'\);\n        return '<button type=button class="logchip" style="background:'/);
// grade detalhada com rótulo colorido
assert.match(js,/<span class=sttag style="background:/);
// legenda atualizada
assert.match(js,/A cor mostra o status: âmbar tracejado é pedido em análise/);
// busca com a mesma cor
assert.match(idx,/const stc=s=>/);
assert.match(idx,/style="border-left:6px/);
assert.match(idx,/class=tag style="background:\$\{c\[0\]\};color:\$\{c\[1\]\}"/);
console.log('PASS: cores por status no calendário, na visão detalhada e na busca; legados herdam as cores novas.');
