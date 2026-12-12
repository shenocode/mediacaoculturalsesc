import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('logistica.js','utf8');
const idx=readFileSync('index.html','utf8');

// Estrutura do formulário público
const i0=js.indexOf('  function publico() {'), i1=js.indexOf('\n  }',i0)+4;
const pub=js.slice(i0,i1);
const html=runInNewContext(`${pub}\npublico()`,{TIPOS:['Particular','Escola Estadual'],esc:s=>s,mapHtml:()=>'',rowEnd:()=>''});
// Opção do ônibus mantém o valor usado pelas comparações, com a nota de Piracicaba no rótulo.
assert.match(html,/<option value="Ônibus do Sesc">Ônibus do Sesc \(só grupos de Piracicaba\)<\/option>/);
// Aviso 30–44 ao escolher ônibus.
assert.match(html,/no mínimo 30 e no máximo 44 pessoas/);
assert.match(html,/class=vbusaviso data-tr hidden/);
// Sem embarque em dois lugares e sem permanência estendida no público.
assert.ok(!html.includes('name=varios'),'sem varios');
assert.ok(!html.includes('name=estendida'),'sem estendida');
assert.ok(!html.includes('mais-end'),'sem incluir outro endereço');
// Endereço completo: rua/número, bairro e CEP separados.
for(const n of ['name=end','name=bairro','name=cep']) assert.ok(html.includes(n),n);
// Caixa de ciência antes da LGPD, com o texto dela.
assert.match(html,/NÃO GARANTE O AGENDAMENTO DA VISITA/);
assert.ok(html.indexOf('vaviso')<html.indexOf('name=lgpd'),'caixa antes da LGPD');
// Cabeçalho centralizado.
assert.match(html,/<h2 class=vph>/);
assert.match(js,/\.vpub \.vph\{text-align:center\}/);
// Asterisco em todos, exceto Observações.
assert.ok(/Observações da visita</.test(html) && !/Observações da visita \*</.test(html),'obs sem asterisco');
for(const l of ['Escola ou grupo \\*','Transporte \\*','Data \\*','Nº de pessoas \\*','Responsável pelo agendamento \\*','E-mail do responsável pelo agendamento \\*']) assert.match(html,new RegExp(l),l);

// Bloqueio de dias (funções reais extraídas)
const b0=js.indexOf('  function pascoaDom('), b1=js.indexOf('  function coletarPublico(',b0);
const bl=js.slice(b0,b1);
const blq=runInNewContext(`${bl}\n({bloqueioDiaPublico,feriadosBR})`,{});
// 2027-01-04 é segunda; 2027-01-05 terça; 2027-01-09 sábado; 2027-01-10 domingo; 2026-12-25 sexta (natal).
assert.match(blq.bloqueioDiaPublico('2027-01-04','Transporte próprio'),/segundas não há visita/);
assert.equal(blq.bloqueioDiaPublico('2027-01-05','Transporte próprio'),'');
assert.match(blq.bloqueioDiaPublico('2027-01-09','Ônibus do Sesc'),/sábados e domingos/);
assert.match(blq.bloqueioDiaPublico('2027-01-10','Ônibus do Sesc'),/sábados e domingos/);
assert.equal(blq.bloqueioDiaPublico('2027-01-09','Transporte próprio'),'');
assert.match(blq.bloqueioDiaPublico('2026-12-25','Ônibus do Sesc'),/feriados/);
assert.equal(blq.bloqueioDiaPublico('2026-12-25','Transporte próprio'),'');
assert.ok(blq.feriadosBR(2027).includes('2027-04-21'),'tiradentes 2027');

// endsDe compõe bairro/CEP só no público
const e0=js.indexOf('  function endsDe('), e1=js.indexOf('\n  }',e0)+4;
const endsDe=runInNewContext(`${js.slice(e0,e1)}\nendsDe`,{});
const mkEl=v=>({value:v});
const fPub={id:'vpub',querySelectorAll:()=>[mkEl('  Rua A, 100 ')],elements:{bairro:mkEl('Centro'),cep:mkEl('13400-000')}};
assert.equal(JSON.stringify(endsDe(fPub)),JSON.stringify(['Rua A, 100, Centro, CEP 13400-000, Piracicaba']));
const fPainel={id:'bkf',querySelectorAll:()=>[mkEl('Rua A, 100')],elements:{}};
assert.equal(JSON.stringify(endsDe(fPainel)),JSON.stringify(['Rua A, 100']));

// enviarPublico valida os novos obrigatórios e o dia bloqueado
const v0=js.indexOf('  async function enviarPublico('), v1=js.indexOf('  function onChange(',v0);
const fn=js.slice(v0,v1);
for(const msg of ['Informe o número de pessoas','Informe a faixa etária','Informe o responsável pelo agendamento','Se não houver, escreva 0','endereço completo de embarque: rua e número, bairro e CEP','bloqueioDiaPublico(d.data, d.transporte)']) assert.ok(fn.includes(msg),msg);

// onChange limpa data bloqueada
assert.match(js,/if \(bl\) \{ avisar\(bl \+ ' Escolha outra data\.'\); f\.elements\.data\.value = ''; \}/);

// Botão de ajuda com novas tentativas nas páginas públicas
assert.match(idx,/for\(let tent=0;tent<3;tent\+\+\)/);
assert.match(idx,/logistica\.js\?v=20/);

console.log('PASS: formulário público — rótulo do ônibus, aviso 30–44, sem varios/estendida, endereço completo, bloqueio de dias, asteriscos, caixa LGPD, ajuda robusta.');
