import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const ini = index.indexOf('/* o-que-oferecemos-mes:inicio */');
const fim = index.indexOf('/* o-que-oferecemos-mes:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro presente');
const ctx = {};
vm.runInNewContext(index.slice(ini, fim) +
  '\nthis.ooMesesOficinas=ooMesesOficinas;this.ooEmailMes=ooEmailMes;this.ooCartazesMes=ooCartazesMes;', ctx);
const norm = x => JSON.parse(JSON.stringify(x));
const mesesDe = lista => norm(ctx.ooMesesOficinas(lista));

const terQui = ['2027-01-05', '2027-01-07', '2027-01-12', '2027-01-14', '2027-01-19', '2027-01-21', '2027-01-26', '2027-01-28'];
const quaSex = ['2027-01-06', '2027-01-08', '2027-01-13', '2027-01-15', '2027-01-20', '2027-01-22', '2027-01-27', '2027-01-29'];
const oficinas = [
  { id: 'kit', papel: 'aplicar', status: 'Aprovada', titulo: 'Kit de cartões postais', dias: terQui, hora: '16:00', fim: '18:00', idade: 'A partir de 14 anos', sinopse: 'Postais com carimbos de filetes.', capa: 'https://exemplo.test/kit.jpg' },
  { id: 'barcos', papel: 'aplicar', status: 'Aprovada', titulo: 'Desenho de letras em barcos de papel', dias: terQui, hora: '19:00', fim: '21:00', classif: 'Livre', sinopse: 'Dobraduras personalizadas com os nomes.' },
  { id: 'baloes', papel: 'aplicar', status: 'Aprovada', titulo: 'Balões fileteados', dias: quaSex, hora: '16:00', fim: '18:00', idade: 'Livre / Família', sinopse: 'Balões em dobradura com ornamentos em filetes.' },
  { id: 'cartazes', papel: 'aplicar', status: 'Aprovada', titulo: 'Cartazes-manifesto', dias: quaSex, hora: '19:00', fim: '21:00', classif: '12 anos', sinopse: 'Ideias e reivindicações em palavras e cores.' },
  { id: 'colagem', papel: 'aplicar', status: 'Aprovada', titulo: 'Colagem cotidiana', dias: ['2027-01-02', '2027-01-10', '2027-01-16', '2027-01-24', '2027-01-30'], hora: '10:00', fim: '12:00', hora2: '14:00', fim2: '16:00', idade: 'Livre / Família', sinopse: 'Composições com recortes.' },
  { id: 'bingo', papel: 'aplicar', status: 'Aprovada', titulo: 'Bingo “Vamos às compras”', dias: ['2027-01-03', '2027-01-09', '2027-01-17', '2027-01-23', '2027-01-31'], hora: '10:00', fim: '12:00', hora2: '14:00', fim2: '16:00', idade: 'Livre / Família', sinopse: 'Cartelas que se completam com as obras sorteadas.' },
  // mês seguinte, um dia só
  { id: 'fev', papel: 'aplicar', status: 'Aprovada', titulo: 'Oficina de fevereiro', dias: ['2027-02-13'], hora: '10:00', fim: '12:00', sinopse: 'Encontro único.' },
  // não entram: status/papel errados
  { id: 'rasc', papel: 'aplicar', status: 'Rascunho', titulo: 'Rascunho', dias: terQui, hora: '16:00', fim: '18:00' },
  { id: 'cot', papel: 'cotidiana', status: 'Aprovada', titulo: 'Ativação', dias: terQui, hora: '16:00', fim: '18:00' }
];

const meses = mesesDe(oficinas);
assert.deepEqual(meses.map(m => m.chave), ['2027-01', '2027-02'], 'meses separados e ordenados');
const jan = meses[0];
assert.equal(jan.nome, 'Janeiro de 2027');
assert.equal(jan.oficinas.length, 6, 'só aprovadas de aplicar');
assert.deepEqual(jan.padroes.map(p => p.rotulo), ['Terças e quintas', 'Quartas e sextas', 'Sábados e domingos'], 'padrões iguais ao print');

const tq = jan.padroes[0];
assert.equal(tq.inicio, '2027-01-05');
assert.equal(tq.fim, '2027-01-28');
assert.deepEqual(tq.oficinas.map(o => o.titulo), ['Kit de cartões postais', 'Desenho de letras em barcos de papel']);
assert.equal(tq.oficinas[0].horarios[0].rotulo, '16 às 18h');
assert.equal(tq.oficinas[1].horarios[0].rotulo, '19 às 21h');
assert.equal(tq.oficinas[0].faixa, 'A partir de 14 anos');
assert.equal(tq.oficinas[1].faixa, 'Livre', 'classificação vira faixa');

const qs = jan.padroes[1];
assert.equal(qs.inicio, '2027-01-06');
assert.equal(qs.fim, '2027-01-29');
assert.equal(qs.oficinas[1].faixa, 'A partir dos 12 anos');

const sd = jan.padroes[2];
assert.equal(sd.inicio, '2027-01-02');
assert.equal(sd.fim, '2027-01-31');
assert.deepEqual(sd.oficinas.map(o => o.id).sort(), ['bingo', 'colagem'], 'revezamento no mesmo padrão');
assert.deepEqual(sd.oficinas[0].horarios.map(h => h.rotulo), ['10 às 12h', '14 às 16h'], 'dois horários do dia');

const fev = meses[1];
assert.equal(fev.padroes.length, 1);
assert.equal(fev.padroes[0].rotulo, 'Sábado, 13/02', 'oficina de um dia só');
assert.equal(fev.oficinas[0].datas.length, 1);

// e-mail no padrão da Sheila
const email = ctx.ooEmailMes(jan, { obs: 'Revezar os períodos aos fins de semana.' });
for (const trecho of ['Mari,', 'Atividades "Entre Letras&Filetes"', 'mês de janeiro',
  'Terças e Quintas'.replace('Q', 'q'), 'Das 16 às 18h', 'KIT DE CARTÕES POSTAIS',
  'Postais com carimbos de filetes.', 'A partir de 14 anos', 'Quartas e sextas',
  'Sábados e domingos', 'Das 10 às 12h', 'Das 14 às 16h', 'COLAGEM COTIDIANA',
  'BINGO “VAMOS ÀS COMPRAS”', 'Obs:\nRevezar os períodos aos fins de semana.']) {
  assert.ok(email.includes(trecho), 'e-mail contém: ' + trecho);
}
assert.ok(email.indexOf('Das 10 às 12h') < email.indexOf('COLAGEM COTIDIANA'), 'horários antes dos títulos no fim de semana');

// cartazes: semana x fim de semana
const cartazes = norm(ctx.ooCartazesMes(jan));
assert.deepEqual(cartazes.semana.padroes.map(p => p.rotulo), ['Terças e quintas', 'Quartas e sextas']);
assert.equal(cartazes.semana.oficinas.length, 4);
assert.equal(cartazes.fimSemana.calendario.length, 10, 'grade dia a dia do fim de semana');
assert.equal(cartazes.fimSemana.calendario[0].data, '2027-01-02');
assert.equal(cartazes.fimSemana.calendario[0].oficina.id, 'colagem');
assert.equal(cartazes.fimSemana.calendario[1].oficina.id, 'bingo');
assert.deepEqual(cartazes.fimSemana.horarios, ['10 às 12h', '14 às 16h']);

// repetição semanal expande até o fim do mês
const rep = mesesDe([{ id: 'rep', papel: 'aplicar', status: 'Aprovada', titulo: 'Semanal', dias: ['2027-02-02'], repetir: 'Sim — no mesmo dia da semana', hora: '16:00', fim: '18:00' }]);
assert.deepEqual(rep[0].oficinas[0].datas, ['2027-02-02', '2027-02-09', '2027-02-16', '2027-02-23']);

// interface ligada
for (const marca of ['data-oo-email', 'data-oo-cartazes', 'data-oo-mes', 'ooEmailAbrir', 'ooCartazesAbrir',
  'contenteditable="true"', '@page{size:A4 portrait', 'Salvar PDF (A4 retrato)', 'ooFotoCartaz',
  'descricaoBreve', 'Outras oficinas']) {
  assert.ok(index.includes(marca), 'interface contém ' + marca);
}

console.log('OK: meses, padrões de janeiro, e-mail e cartazes semana/fim de semana');
