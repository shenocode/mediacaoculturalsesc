import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const ini = index.indexOf('/* pausa-por-data:inicio */');
const fim = index.indexOf('/* pausa-por-data:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro presente');
const ctx = {};
vm.runInNewContext(index.slice(ini, fim) +
  '\nthis.pausaResolver=pausaResolver;this.pausaExcecaoValida=pausaExcecaoValida;', ctx);
const norm = x => JSON.parse(JSON.stringify(x));

// padrão seg–sex da Sheila e exceção do caso real (22/12 e 05/01, turno 12h30–21h30)
const padrao = { pessoa: 'Sheila Rocha', hora: '12:45', min: '60', qual: 'seg a sex', pausa: 1 };
const excecao = { data: '2026-12-22', pessoa: 'Sheila Rocha', tipo: 'Pausa deste dia', marca: 'pausa', pausaHora: '18:30', pausaMin: '60' };

// exceção vence o padrão
assert.deepEqual(norm(ctx.pausaResolver(padrao, excecao, 'Sheila Rocha')),
  { pessoa: 'Sheila Rocha', hora: '18:30', min: '60', qual: 'só neste dia', pausa: 1, excecao: 1 });

// sem exceção usa o padrão; limpar a exceção (rec some) volta ao padrão
assert.deepEqual(norm(ctx.pausaResolver(padrao, null, 'Sheila Rocha')), padrao);
assert.deepEqual(norm(ctx.pausaResolver(padrao, undefined, 'Sheila Rocha')), padrao);

// exceção vale mesmo sem pausa padrão cadastrada
assert.equal(ctx.pausaResolver(null, excecao, 'Sheila Rocha').hora, '18:30');
assert.equal(ctx.pausaResolver(null, null, 'Sheila Rocha'), null);

// exceção inválida/incompleta não vence o padrão
assert.equal(ctx.pausaExcecaoValida({ pausaHora: '', pausaMin: '60' }), false);
assert.equal(ctx.pausaExcecaoValida({ pausaHora: '18:30', pausaMin: '0' }), false);
assert.deepEqual(norm(ctx.pausaResolver(padrao, { pausaHora: '18:30' }, 'Sheila Rocha')), padrao);

// duração é normalizada
assert.equal(ctx.pausaResolver(padrao, { pessoa: 'Sheila Rocha', pausaHora: '18:30', pausaMin: 45.4 }).min, '45');

// busca da exceção é por pessoa E data (não vaza para outra pessoa/data)
assert.ok(index.includes("x.data==d&&nm(x.pessoa)==nm(nome)&&marcaTipo(x)==='pausa'"),
  'pausaExcecaoDe filtra data + pessoa + marca pausa');
assert.ok(index.includes("x.marca==='pausa'"), 'marcaTipo reconhece pausa');
assert.ok(index.includes("x.tipo==='Pausa deste dia'"), 'marcaTipo reconhece pelo tipo');

// exibição usa o resolver do dia em todas as visões
assert.ok(index.includes('pausaDoDia(r.p,day)'), 'visão Dia usa pausaDoDia');
assert.ok(index.includes('pausaDoDia(n,d)'), 'grade Semana (equipe × dias) usa pausaDoDia');
assert.ok(index.includes('pausaSlotsDoDia(day)'), 'lista de pausas do dia inclui exceção sem padrão');
assert.ok(index.includes('p=when?pausaDoDia(nome,when)'), 'aviso de choque em agendamento usa a exceção');

// editor do dia: campos, botões e voltar ao padrão
for (const marca of ['id=mk-pausa-hora', 'id=mk-pausa-min', 'id=ef-pausa-hora', 'id=ef-pausa-min',
  'data-mk="pausa"', 'data-mk="pausa-limpar"', 'Pausa deste dia', 'Pausa padrão']) {
  assert.ok(index.includes(marca), 'editor tem ' + marca);
}

// salvamento grava a exceção e o histórico registra
assert.ok(index.includes("tipo:'Pausa deste dia',marca:'pausa',pausaHora:hora,pausaMin:min"),
  'grava registro de exceção na coleção trocas');
assert.ok(index.includes("pausa:'Pausa'"), 'histórico rotula a pausa');
assert.ok(index.includes("pausaFaixa(x.pausaHora,x.pausaMin)+' (só neste dia)'"),
  'histórico mostra a faixa da exceção');

// mudar turno/folga/troca não apaga a exceção de pausa; pausa não vira turno extra
assert.ok(index.includes("mineT.filter(x=>marcaTipo(x)!=='pausa')"),
  'folga/horário preservam a exceção de pausa');
assert.ok(index.includes("marcaTipo(x)!=='horario'&&marcaTipo(x)!=='pausa')"),
  'pausa não entra como cobertura/turno extra');

// pausa fora do turno avisa sem bloquear (confirmação), duração validada
assert.ok(index.includes('fica fora do turno de'), 'avisa pausa fora do turno');
assert.ok(index.includes('Salvar mesmo assim?'), 'aviso não bloqueia salvamento legítimo');
assert.ok(index.includes('entre 5 e 240 minutos'), 'duração validada');

console.log('pausa-por-data: PASS');
