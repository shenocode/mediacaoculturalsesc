import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const s=readFileSync('index.html','utf8');
const source=s.slice(s.indexOf('function copiaIdeia('),s.indexOf('function peCard('));
assert.ok(source.length>0,'copiaIdeia não encontrada');
const ctx={
 papelOf:i=>i.papel||'aplicar',
 IFA:[['titulo'],['dias'],['hora'],['fim'],['hora2'],['fim2'],['med'],['espaco'],['qtd'],['sinopse']],
 IFP:[['titulo'],['autor'],['data'],['hora'],['fim'],['med'],['espaco'],['apres']],
};
runInNewContext(source,ctx);
const copia=ctx.copiaIdeia;

// Oficina "aplicar": whitelist, rascunho, sem id/parecer/aprovadaEm/inscrições
const of={id:'abc',papel:'aplicar',titulo:'Cartões de Natal',status:'Aprovada',parecer:'ok',aprovadaEm:123,
 uid:'outra',ts:111,capa:'data:image/png;base64,x',dias:['2026-12-19'],data:'2026-12-19',dt:'2026-12-19T10:00',
 hora:'10:00',fim:'12:00',hora2:'14:00',fim2:'16:00',dur:120,mediador:'Sheila',autor:'Sheila',espaco:'Ateliê',
 qtd:'20',sinopse:'texto',inscritos:['a','b'],campoInventado:'não copia'};
const c=copia(of,'eu',999);
assert.equal(c.titulo,'Cartões de Natal (cópia)');
assert.equal(c.status,'Rascunho');
assert.equal(c.papel,'aplicar');
assert.equal(c.uid,'eu');assert.equal(c.ts,999);
assert.equal(c.capa,of.capa);
assert.deepEqual(c.dias,['2026-12-19']);assert.notEqual(c.dias,of.dias);
assert.equal(c.data,'2026-12-19');assert.equal(c.dt,'2026-12-19T10:00');
assert.equal(c.hora2,'14:00');assert.equal(c.dur,120);assert.equal(c.mediador,'Sheila');
assert.equal(c.sinopse,'texto');assert.equal(c.qtd,'20');
for(const k of ['id','parecer','aprovadaEm','inscritos','campoInventado','med'])assert.ok(!(k in c),k+' não deveria ser copiado');

// Oficina "participar"
const p=copia({id:'p1',papel:'participar',titulo:'Aula aberta',status:'Aprovada',autor:'Educadora',data:'2027-01-10',hora:'09:00',fim:'11:00',parecer:'x'},'eu',5);
assert.equal(p.papel,'participar');assert.equal(p.status,'Rascunho');
assert.equal(p.titulo,'Aula aberta (cópia)');assert.equal(p.autor,'Educadora');
assert.equal(p.capa,'');assert.ok(!('parecer' in p));assert.ok(!('id' in p));

// Ativação cotidiana
const cot=copia({id:'c1',papel:'cotidiana',titulo:'Jogo da memória',desc:'d',mat:'m',grupo:'g1',sugerida:'Sheila',status:'Aprovada',parecer:'x',aprovadaEm:1},'eu',7);
assert.equal(cot.papel,'cotidiana');assert.equal(cot.status,'Rascunho');
assert.equal(cot.titulo,'Jogo da memória (cópia)');
assert.equal(cot.desc,'d');assert.equal(cot.mat,'m');assert.equal(cot.grupo,'g1');assert.equal(cot.sugerida,'Sheila');
for(const k of ['id','parecer','aprovadaEm'])assert.ok(!(k in cot),k+' não deveria ser copiado');

// Título vazio não gera espaço inicial
assert.equal(copia({papel:'aplicar',titulo:''},'eu',1).titulo,'(cópia)');

// Card e handler: ícones presentes, ações tratadas antes de [data-io]
assert.match(s,/data-idup=/);assert.match(s,/data-iedit=/);assert.match(s,/data-idelcard=/);
assert.match(s,/aria-label="Duplicar \$\{nome\}"/);
assert.ok(s.indexOf("closest('[data-idup]')")<s.indexOf("closest('[data-io]')"));
assert.match(s,/Cópia criada como rascunho/);
console.log('PASS: duplicar copia whitelist, nasce Rascunho, sem id/parecer/aprovadaEm, título com (cópia) e papel preservado.');
