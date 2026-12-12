import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
const s = readFileSync(process.argv[2] ?? 'logistica.js','utf8');

// Formulário da grade de um dia ganha repetição semanal
assert.ok(s.includes('<input type=checkbox name=repSem> Repetir semanalmente'), 'checkbox repetir semanalmente');
assert.ok(s.includes('Até<input name=repAte type=date>'), 'campo até');
assert.ok(s.includes('function datasSemanais(dia, ate)'), 'helper de datas semanais');
assert.ok(s.includes("return avisar('Escolha até quando repetir.');"), 'exige data final');
assert.ok(s.includes('A repetição passa de 2 anos'), 'limite de segurança');
assert.ok(s.includes('datas.forEach(function (d) { delete body.grades[d]; })'), 'limpar-dia cobre a série');

// datasSemanais: toda quarta da data até o fim, inclusive
const bloco = s.slice(s.indexOf('  function datasSemanais'), s.indexOf('  function diaSemana'));
const env = {diaChave: (y,m,d) => y + '-' + ('0'+(m+1)).slice(-2) + '-' + ('0'+d).slice(-2)};
runInNewContext(bloco + '\nthis.f = datasSemanais;', env);
const quartas = env.f('2026-12-16','2027-01-07');
assert.deepEqual([...quartas], ['2026-12-16','2026-12-23','2026-12-30','2027-01-06'], 'toda quarta no intervalo');
assert.deepEqual([...env.f('2026-12-16','2026-12-16')], ['2026-12-16'], 'um único dia');
assert.deepEqual([...env.f('2026-12-16','2026-12-15')], [], 'fim antes do início não gera data');

// Prévia e confirmações antes de sobrescrever ou limpar
assert.ok(s.includes('data-rephint hidden'), 'hint de prévia no formulário');
assert.ok(s.includes('function atualizarRepHint(f)'), 'função de prévia');
assert.ok(s.includes("e.target.name === 'repSem' || e.target.name === 'repAte'"), 'prévia reage aos campos');
assert.ok(s.includes('serão substituídas: '), 'submit confirma antes de substituir grades salvas');
assert.ok(s.includes('todas voltam a usar a lista geral. Continuar?'), 'limpar confirma antes de apagar a série');

// atualizarRepHint com dados fictícios: lista as datas e avisa das já salvas
const bloco2 = s.slice(s.indexOf('  function atualizarRepHint'), s.indexOf('  function diaSemana'));
function hintPara(datasGrades, dia, ate, marcado=true) {
  const hint = {hidden:true, textContent:''};
  const env = {
    datasSemanais: (d, a) => { const out=[]; let p=d.split('-'), x=new Date(+p[0],+p[1]-1,+p[2]); const l=a.split('-'), fim=new Date(+l[0],+l[1]-1,+l[2]); while (x<=fim) { out.push(x.getFullYear()+'-'+('0'+(x.getMonth()+1)).slice(-2)+'-'+('0'+x.getDate()).slice(-2)); x.setDate(x.getDate()+7); } return out; },
    cfgAtual: () => ({grades: datasGrades}),
    fdBr: iso => iso.split('-').reverse().join('/'),
    diaSemana: () => 'quarta-feira',
  };
  const btS = {textContent:'Salvar este dia'}, btC = {textContent:'Usar a lista geral neste dia'};
  env.f = {querySelector: sel => sel === '[data-rephint]' ? hint : sel === '[data-repsave]' ? btS : sel === '[data-repclear]' ? btC : null, elements: {data:{value:dia}, repSem:{checked:marcado}, repAte:{value:ate}}};
  env.__bts = btS; env.__btc = btC;
  runInNewContext(bloco2 + '\nthis.go = function(){ atualizarRepHint(this.f); };', env);
  env.go();
  return {hint, btS: env.__bts, btC: env.__btc};
}
let r = hintPara({}, '2026-12-16', '2027-01-07');
assert.equal(r.hint.hidden, false, 'hint visível');
assert.ok(r.hint.textContent.includes('4 datas') && r.hint.textContent.includes('16/12, 23/12, 30/12, 06/01'), 'prévia lista as datas');
assert.ok(r.hint.textContent.includes('Nenhuma delas tem grade específica'), 'sem aviso quando não há grade salva');
assert.equal(r.btS.textContent, 'Salvar a série', 'botão salvar reflete a série');
assert.equal(r.btC.textContent, 'Usar a lista geral na série', 'botão limpar reflete a série');
r = hintPara({'2026-12-23':['08:00']}, '2026-12-16', '2027-01-07');
assert.ok(r.hint.textContent.includes('1 delas já tem grade específica salva e será substituída'), 'avisa substituição');
r = hintPara({}, '2026-12-16', '2027-01-07', false);
assert.equal(r.hint.hidden, true, 'sem caixa marcada, sem prévia');
assert.equal(r.btS.textContent, 'Salvar este dia', 'botão salvar volta ao dia');
assert.equal(r.btC.textContent, 'Usar a lista geral neste dia', 'botão limpar volta ao dia');

console.log('PASS: grade de um dia com repetição semanal, prévia das datas e confirmação antes de sobrescrever ou limpar.');
