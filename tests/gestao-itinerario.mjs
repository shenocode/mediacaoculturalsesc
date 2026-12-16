import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
const s = readFileSync(process.argv[2] ?? 'logistica.js','utf8');

// Estrutura: estado, botões só na visão detalhada, coluna Conferência só no modo ônibus
assert.ok(s.includes('var soOnibus = false;'), 'estado soOnibus');
assert.ok(s.includes("(visaoDetalhe ? '<button type=button class=\"btn g\" data-logact=cal-onibus>'"), 'botão itinerário só na visão detalhada');
assert.ok(s.includes('data-logact=cal-pdf aria-haspopup=dialog>Gerar PDF do itinerário</button>'), 'botão gerar PDF');
assert.ok(s.includes("(soOnibus ? '<th>Conferência</th>' : '')"), 'coluna Conferência condicional');
assert.ok(s.includes('if (soOnibus) visitas = visitas.filter(ehOnibus);'), 'filtro de ônibus na grade');
assert.ok(s.includes('Não há visitas com ônibus do Sesc neste mês.'), 'mensagem de vazio no modo ônibus');
assert.ok(s.includes("if (act === 'cal-onibus')"), 'ação cal-onibus');
assert.ok(s.includes("if (act === 'cal-pdf') { e.preventDefault(); abrirPeriodoItinerario(b); return; }"), 'ação cal-pdf');

// PDF: título, orientações e e-mail de contato; fonte legível (nada abaixo de 10.5pt)
assert.ok(s.includes('<h1>Itiner\\u00e1rio do \\u00f4nibus</h1>'), 'título do PDF');
assert.match(s,/class=it-cab><img class=it-logo alt="Sesc"/);
assert.match(s,/logo\.decode\(\)\.then\(imprimir, imprimir\)/);
assert.ok(s.includes('dados do motorista (nome e telefone)'), 'orientação sobre motorista');
assert.ok(s.includes('agendamentoexposicao.piracicaba@sescsp.org.br'), 'e-mail de contato no PDF');
assert.ok(s.includes('<th>Contato</th><th>Status</th></tr></thead><tbody>'), 'PDF mostra o status de cada visita');
const fonts = [...s.matchAll(/font-size:(\d+(?:\.\d+)?)pt/g)].map(m => Number(m[1]));
assert.ok(fonts.length >= 5 && Math.min(...fonts) >= 10.5, 'fontes do PDF legíveis');

// Comportamento: conflitosOnibus e conferenciaHtml com dados fictícios
const bloco = s.slice(s.indexOf('  function conflitosOnibus'), s.indexOf('  function dataItinerarioValida'));
function run(visitas) {
  const env = {
    pegarDe: v => (Array.isArray(v.embarques) ? v.embarques : []).map(x => x && x.hora).filter(Boolean)[0] || '',
    enderecoDe: v => String(v.endereco || '').trim() || (Array.isArray(v.embarques) ? v.embarques : []).map(x => x && x.endereco).filter(Boolean).join(' · '),
    esc: x => String(x),
  };
  env.visitas = visitas;
  runInNewContext(bloco + '\nthis.r = {conflitos: conflitosOnibus(this.visitas), conf: this.visitas.map(v => conferenciaHtml(v, conflitosOnibus(this.visitas)[v.id]))};', env);
  return env.r;
}
const A = {id:'a', data:'2026-12-15', hora:'09:00', embSesc:'12:00', embarques:[{hora:'08:10', endereco:'Rua A, 1'}], escola:'Esc A', status:'Agendado'};
const Bcedo = {id:'b', data:'2026-12-15', hora:'10:00', embSesc:'11:00', embarques:[{hora:'11:30', endereco:'Rua B, 2'}], escola:'Esc B', status:'Agendado'};
let r = run([A, Bcedo]);
assert.equal(r.conflitos.b, 'possível conflito: horário de pegar antes da saída do Sesc da visita anterior (o sistema trata todos como o mesmo ônibus)', 'possível conflito detectado');
assert.ok(!r.conflitos.a, 'primeira visita sem conflito');
const Bok = {...Bcedo, embarques:[{hora:'12:30', endereco:'Rua B, 2'}]};
r = run([A, Bok]);
assert.equal(Object.keys(r.conflitos).length, 0, 'sem conflito quando dá tempo de voltar');
assert.equal(r.conf[0], '<span class=confok>OK</span>', 'visita completa confere OK');
const faltando = {id:'c', data:'2026-12-16', hora:'09:00', status:'Solicitado', transporte:'Ônibus do Sesc'};
r = run([faltando]);
assert.ok(r.conf[0].includes('sem horário de pegar') && r.conf[0].includes('sem endereço de embarque') && r.conf[0].includes('sem saída do Sesc'), 'faltas sinalizadas');
const pend = {id:'d', data:'2026-12-16', hora:'09:00', embSesc:'10:30', embarques:[{hora:'08:00', endereco:'Rua C'}], logisticaPendente:true};
r = run([pend]);
assert.ok(r.conf[0].includes('embarque a confirmar'), 'logisticaPendente sinalizada');

// Datas escolhidas, inclusivas, sem depender do mês que está na tela.
const ini=s.indexOf('  function dataItinerarioValida('), fim=s.indexOf('  function abrirPeriodoItinerario(',ini);
const bus='Ônibus do Sesc';
const ficticias=[
  {...A,data:'2027-01-02',id:'fora-depois',transporte:bus},
  {...A,data:'2027-01-01',id:'fim',transporte:bus},
  {...A,data:'2026-12-31',id:'solicitado',transporte:bus,status:'Solicitado',hora:'15:00'},
  {...A,data:'2026-12-31',id:'inicio',transporte:bus},
  {...A,data:'2026-12-31',id:'proprio',transporte:'Transporte próprio'},
  {...A,data:'2026-12-31',id:'cancelado',transporte:bus,status:'Cancelado'},
  {...A,data:'2026-12-30',id:'fora-antes',transporte:bus}
];
const filtro=runInNewContext(s.slice(ini,fim)+'\n({visitasItinerario,dataItinerarioValida})',{API:{visitas:()=>ficticias},ehOnibus:v=>v.transporte===bus});
const ids=(a,b)=>Array.from(filtro.visitasItinerario(a,b),v=>v.id);
assert.deepEqual(ids('2026-12-31','2027-01-01'),['inicio','solicitado','fim']);
assert.deepEqual(ids('2027-01-01','2027-01-01'),['fim']);
assert.deepEqual(ids('2027-01-03','2027-01-04'),[]);
for(const s of ['', '1/1/2027','2027-02-29','2027-02-31','0000-01-01'])assert.equal(filtro.dataItinerarioValida(s),false);
assert.equal(filtro.dataItinerarioValida('2028-02-29'),true);

// Nada de função ou migração neste lote (conferido fora: git diff --name-only)
console.log('PASS: itinerário do ônibus — filtro, conferência com inconsistências e PDF legível.');
