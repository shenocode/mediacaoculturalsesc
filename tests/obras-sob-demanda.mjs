import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const code = html.slice(html.indexOf('let obrasSub='), html.indexOf('function show(t)'));
let subscriptions = [], cancelled = 0, renders = [];
const ctx = {
  CUR: 'agendamentos', S: {}, SOGAL: false, SOVIS: false, SOINS: false, OPEN: null,
  document: { addEventListener() {} },
  db: { collection(path) { assert.equal(path, 'obras'); return { onSnapshot(ok,err) { subscriptions.push({ok,err}); return () => cancelled++; } }; } },
  $: () => null, draw: n => renders.push(n), drawCad: () => renders.push('caderno'), modal: () => renders.push('ficha'), toast: () => renders.push('erro'),
};
const snap = id => ({docs:[{id,data:()=>({titulo:'Obra de teste',img:'imagem-fictícia'})}]});
runInNewContext(code, ctx);
assert.equal(subscriptions.length, 0);
const boot = html.slice(html.indexOf('(SOVIS||SOINS?[]:SOGAL?'), html.indexOf('.forEach(c=>db.collection(c).onSnapshot'));
assert.ok(boot.includes("c!='obras'"));
ctx.CUR = 'obras';
const first = ctx.obrasCarregar();
assert.equal(first,ctx.obrasCarregar());
assert.equal(subscriptions.length,1);
ctx.obrasParar();
assert.equal(await first,false);
subscriptions[0].ok(snap('old'));
assert.equal(ctx.S.obras,undefined,'resposta atrasada não deve repintar a página');
ctx.CUR = 'caderno';
const second = ctx.obrasCarregar();
subscriptions[1].ok(snap('new'));
assert.equal(await second,true);
assert.equal(ctx.S.obras[0].id,'new');
assert.deepEqual(renders,['caderno']);
assert.equal(await ctx.obrasCarregar(),true);
assert.equal(subscriptions.length,2);
ctx.obrasParar();
assert.equal(cancelled,2);
const retry = ctx.obrasCarregar();
subscriptions[2].err();
assert.equal(await retry,false);
const last = ctx.obrasCarregar();
subscriptions[3].ok(snap('retry'));
assert.equal(await last,true);
assert.equal(ctx.S.obras[0].id,'retry');
console.log('OK: zero leitura ao iniciar, deduplicação, descarte de resposta antiga, renderização e recuperação após erro');
