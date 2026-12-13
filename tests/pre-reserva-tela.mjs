import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('logistica.js','utf8');

// sucesso(): texto do PDF, quadro simples, sem itinerário
const i0=js.indexOf('  function sucesso(r, d) {'), i1=js.indexOf('\n  }\n  async function enviarPublico(',i0)+5;
const fn=js.slice(i0,i1);
for(const t of ['Pré-reserva enviada!','Memória Afetiva e Latinidades','Até lá, sua visita ainda não está confirmada','agendamentoexposicao.piracicaba@sescsp.org.br','Esperamos receber seu grupo em breve!','Solicitante: ','Data e horário solicitados:','Baixar confirmação da pré-reserva']) assert.ok(fn.includes(t),t);
assert.ok(!fn.includes('data-logres')&&!fn.includes('vbus-r'),'sem bloco de itinerário na página');
assert.ok(!fn.includes('embarque na origem'),'sem horários de ônibus na página');

const html=runInNewContext(`${fn}\nsucesso(r,d);document.getElementById('visita-pub').innerHTML`,{
 document:{getElementById:()=>({innerHTML:''})},
 esc:s=>String(s), diaSemana:()=>'terça-feira', fdBr:()=>'05/01/2027',
 comprovanteVisita:()=>({toDataURL:()=>''}),
 r:{}, d:{escola:'EM Exemplo',resp:'Maria Exemplo',data:'2027-01-05',hora:'14:00',transporte:'Transporte próprio'},
}).catch?null:null;

// comprovante (canvas): sem itinerário/horários de ônibus
const c0=js.indexOf('  function comprovanteVisita('), c1=js.indexOf('  async function salvarComprovanteVisita(',c0);
const cv=js.slice(c0,c1);
for(const proibido of ['embarques','embOrigem','embSesc','Parada às','Chegada ao Sesc','Saída do Sesc','estendida','Mediação até']) assert.ok(!cv.includes(proibido),proibido);
for(const t of ['Pré-reserva enviada!','Solicitante: ','Data e horário solicitados:','Até a confirmação da equipe, sua visita ainda não está agendada','agendamentoexposicao.piracicaba@sescsp.org.br']) assert.ok(cv.includes(t),t);
assert.match(js,/confirmacao-pre-reserva-letras-filetes\.png/);
console.log('PASS: tela e comprovante de pré-reserva com o texto do PDF, quadro simples e sem itinerário do ônibus.');
