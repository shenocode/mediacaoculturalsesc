import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const ini = index.indexOf('/* o-que-oferecemos-mes:inicio */');
const fim = index.indexOf('/* o-que-oferecemos-mes:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro presente');
const ctx = {};
vm.runInNewContext(index.slice(ini, fim) +
  '\nthis.ooMesesOficinas=ooMesesOficinas;this.ooEmailMes=ooEmailMes;this.ooCartazesMes=ooCartazesMes;this.MES_INICIAL=MES_INICIAL;this.ooMesVisivel=ooMesVisivel;this.ooAplicarOverrides=ooAplicarOverrides;this.ooChaveOverride=ooChaveOverride;this.ooTabelasOcultas=ooTabelasOcultas;this.ooAlternarTabelas=ooAlternarTabelas;this.ooMesSelecionado=ooMesSelecionado;this.ooCapasEmail=ooCapasEmail;', ctx);
const norm = x => JSON.parse(JSON.stringify(x));
const mesesDe = lista => norm(ctx.ooMesesOficinas(lista));

const terQui = ['2027-01-05', '2027-01-07', '2027-01-12', '2027-01-14', '2027-01-19', '2027-01-21', '2027-01-26', '2027-01-28'];
const quaSex = ['2027-01-06', '2027-01-08', '2027-01-13', '2027-01-15', '2027-01-20', '2027-01-22', '2027-01-27', '2027-01-29'];
const oficinas = [
  { id: 'kit', papel: 'aplicar', status: 'Aprovada', titulo: 'Kit de cartões postais', dias: terQui, hora: '16:00', fim: '18:00', idade: 'A partir de 14 anos', qtd: 20, sinopse: 'Postais com carimbos de filetes.', capa: 'https://exemplo.test/kit.jpg' },
  { id: 'barcos', papel: 'aplicar', status: 'Aprovada', titulo: 'Desenho de letras em barcos de papel', dias: terQui, hora: '19:00', fim: '21:00', classif: 'Livre', sinopse: 'Dobraduras personalizadas com os nomes.' },
  { id: 'baloes', papel: 'aplicar', status: 'Aprovada', titulo: 'Balões fileteados', dias: quaSex, hora: '16:00', fim: '18:00', idade: 'Livre / Família', sinopse: 'Balões em dobradura com ornamentos em filetes.' },
  { id: 'cartazes', papel: 'aplicar', status: 'Aprovada', titulo: 'Cartazes-manifesto', dias: quaSex, hora: '19:00', fim: '21:00', classif: '12 anos', sinopse: 'Ideias e reivindicações em palavras e cores.' },
  { id: 'colagem', papel: 'aplicar', status: 'Aprovada', titulo: 'Colagem cotidiana', dias: ['2027-01-02', '2027-01-10', '2027-01-16', '2027-01-24', '2027-01-30'], hora: '10:00', fim: '12:00', hora2: '14:00', fim2: '16:00', idade: 'Livre / Família', qtd: 25, sinopse: 'Composições com recortes.', capa: 'data:image/png;base64,iVBORw0KGgo=' },
  { id: 'bingo', papel: 'aplicar', status: 'Aprovada', titulo: 'Bingo “Vamos às compras”', dias: ['2027-01-03', '2027-01-09', '2027-01-17', '2027-01-23', '2027-01-31'], hora: '10:00', fim: '12:00', hora2: '14:00', fim2: '16:00', idade: 'Livre / Família', sinopse: 'Cartelas que se completam com as obras sorteadas.' },
  // mês seguinte, um dia só
  { id: 'fev', papel: 'aplicar', status: 'Aprovada', titulo: 'Oficina de fevereiro', dias: ['2027-02-13'], hora: '10:00', fim: '12:00', sinopse: 'Encontro único.' },
  // não entram: status/papel errados
  { id: 'rasc', papel: 'aplicar', status: 'Rascunho', titulo: 'Rascunho', dias: terQui, hora: '16:00', fim: '18:00' },
  { id: 'cot', papel: 'cotidiana', status: 'Aprovada', titulo: 'Ativação', dias: terQui, hora: '16:00', fim: '18:00' },
  { id: 'part', papel: 'participar', status: 'Aprovada', titulo: 'Oficina para participar', dias: terQui, hora: '16:00', fim: '18:00' }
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

// e-mail na lógica dos cards: um bloco por oficina, dias+datas+horários juntos
const email = ctx.ooEmailMes(jan, { obs: 'Revezar os períodos aos fins de semana.' });
for (const trecho of ['Mari,', 'Atividades "Entre Letras&Filetes"', 'mês de janeiro',
  'COLAGEM COTIDIANA',
  'Sábados e domingos — 2, 10, 16, 24 e 30 de janeiro · 10 às 12h e 14 às 16h',
  'Composições com recortes.', 'Faixa etária: Livre / Família · 25 vagas por sessão',
  'BINGO “VAMOS ÀS COMPRAS”',
  'Sábados e domingos — 3, 9, 17, 23 e 31 de janeiro · 10 às 12h e 14 às 16h',
  'KIT DE CARTÕES POSTAIS',
  'Terças e quintas — 5, 7, 12, 14, 19, 21, 26 e 28 de janeiro · 16 às 18h',
  'Postais com carimbos de filetes.', 'Faixa etária: A partir de 14 anos · 20 vagas por sessão',
  'Obs:\nRevezar os períodos aos fins de semana.',
  'Inscrição gratuita: https://mediacaosesc.sherocha.com.br/?inscricao=1']) {
  assert.ok(email.includes(trecho), 'e-mail contém: ' + trecho);
}
assert.ok(!email.includes('Das 10 às 12h'), 'sem horário solto, sem data');
assert.ok(email.indexOf('COLAGEM COTIDIANA') < email.indexOf('BINGO'), 'ordem dos cards: primeira data');
assert.ok(email.indexOf('BINGO') < email.indexOf('KIT DE CARTÕES'), 'ordem dos cards mantida');
assert.ok(email.trimEnd().endsWith('Equipe do espaço educativo da exposição Letras&Filetes'), 'assinatura no fechamento');
assert.ok(email.indexOf('Inscrição gratuita:') > email.indexOf('CARTAZES-MANIFESTO'), 'link depois dos blocos');
// oficina sem vagas/faixa não ganha linha vazia
const blocoBarcos = email.split('\n\n').find(b => b.startsWith('DESENHO DE LETRAS'));
assert.ok(blocoBarcos.includes('Faixa etária: Livre'), 'faixa do barcos');
assert.ok(!blocoBarcos.includes('vagas por sessão'), 'sem qtd, sem linha de vagas');

// fevereiro: fim de semana com todas as datas (o problema relatado)
const fevEmailMes = mesesDe([
  { id: 'fds', papel: 'aplicar', status: 'Aprovada', titulo: 'Oficina de fim de semana',
    dias: ['2027-02-06', '2027-02-07', '2027-02-13', '2027-02-14', '2027-02-20', '2027-02-21', '2027-02-27', '2027-02-28'],
    hora: '10:00', fim: '12:00', idade: 'Livre / Família', qtd: 15,
    sinopse: 'Encontros de sábado e domingo.', capa: 'https://exemplo.test/fds.jpeg' },
  { id: 'semcapa', papel: 'aplicar', status: 'Aprovada', titulo: 'Oficina sem capa',
    dias: ['2027-02-03'], hora: '16:00', fim: '18:00', apres: 'Apresentação vira sinopse.' }
])[0];
const emailFev = ctx.ooEmailMes(fevEmailMes);
assert.ok(emailFev.includes(
  'OFICINA DE FIM DE SEMANA\nSábados e domingos — 6, 7, 13, 14, 20, 21, 27 e 28 de fevereiro · 10 às 12h\n' +
  'Encontros de sábado e domingo.\nFaixa etária: Livre / Família · 15 vagas por sessão'),
  'fevereiro: bloco completo com datas');
assert.ok(emailFev.includes('OFICINA SEM CAPA\nQuarta, 3 de fevereiro · 16 às 18h\nApresentação vira sinopse.'),
  'dia único com data e sinopse de apres');
console.log('--- exemplo e-mail fevereiro ---\n' + emailFev + '--- fim do exemplo ---');

// padrões diferentes na mesma oficina: cada padrão com suas datas e horários
const multi = ctx.ooEmailMes({
  nomeCurto: 'Fevereiro',
  oficinas: [{ id: 'm', titulo: 'Oficina mista', sinopse: 'Dois padrões.', faixa: 'Livre', vagas: 10,
    datas: ['2027-02-02', '2027-02-06', '2027-02-09', '2027-02-13'],
    horarios: [{ rotulo: '16 às 18h' }], capa: '' }],
  padroes: [
    { chave: 'sem:2', rotulo: 'Terças', diasSemana: [2],
      oficinas: [{ id: 'm', horarios: [{ rotulo: '16 às 18h' }] }] },
    { chave: 'sem:6', rotulo: 'Sábados', diasSemana: [6],
      oficinas: [{ id: 'm', horarios: [{ rotulo: '10 às 12h' }] }] }
  ]
});
assert.ok(multi.includes('Terças — 2 e 9 de fevereiro · 16 às 18h'), 'padrão de terça com datas');
assert.ok(multi.includes('Sábados — 6 e 13 de fevereiro · 10 às 12h'), 'padrão de sábado com datas');

// capas do e-mail: baixar com nome da oficina; sem capa indicada
const capasJan = norm(ctx.ooCapasEmail(jan));
assert.equal(capasJan.find(c => c.id === 'kit').arquivo, 'capa-kit-de-cartoes-postais.jpg', 'arquivo da capa do kit');
assert.equal(capasJan.find(c => c.id === 'colagem').arquivo, 'capa-colagem-cotidiana.png', 'extensão do data URI');
assert.equal(capasJan.find(c => c.id === 'barcos').capa, '', 'barcos sem capa');
assert.equal(capasJan.find(c => c.id === 'barcos').arquivo, '', 'sem capa, sem arquivo');
const capasFev = norm(ctx.ooCapasEmail(fevEmailMes));
assert.equal(capasFev.find(c => c.id === 'fds').arquivo, 'capa-oficina-de-fim-de-semana.jpg', 'jpeg vira jpg no nome');
for (const marca of ['Baixar capa', 'sem capa cadastrada', 'Baixar todas as capas', 'data-oo-capa', 'ooBaixarCapa']) {
  assert.ok(index.includes(marca), 'janela do e-mail contém ' + marca);
}

// cartazes: sequência única do mês, sem separar semana/fim de semana
const cartazes = norm(ctx.ooCartazesMes(jan));
assert.equal(cartazes.oficinas.length, 6, 'todas as oficinas do mês na mesma sequência');
assert.deepEqual(cartazes.oficinas.map(o => o.id),
  ['colagem', 'bingo', 'barcos', 'kit', 'baloes', 'cartazes'],
  'ordem pela primeira data do mês, depois título');
assert.ok(cartazes.nota.includes('revezam os períodos'), 'aviso de revezamento mantido');
assert.equal(norm(ctx.ooCartazesMes({ oficinas: jan.oficinas.filter(o => o.id === 'kit') })).nota, '',
  'sem oficina de fim de semana, sem aviso');

// repetição semanal expande até o fim do mês
const rep = mesesDe([{ id: 'rep', papel: 'aplicar', status: 'Aprovada', titulo: 'Semanal', dias: ['2027-02-02'], repetir: 'Sim — no mesmo dia da semana', hora: '16:00', fim: '18:00' }]);
assert.deepEqual(rep[0].oficinas[0].datas, ['2027-02-02', '2027-02-09', '2027-02-16', '2027-02-23']);

// interface ligada
for (const marca of ['data-oo-email', 'data-oo-cartazes', 'id=oo-mes-sel', 'ooEmailAbrir', 'ooCartazesAbrir',
  'contenteditable="true"', '@page{size:A4 portrait', 'Salvar PDF (A4 retrato)', 'ooCartazCard',
  'descricaoBreve', 'Catálogo de oficinas e ativações']) {
  assert.ok(index.includes(marca), 'interface contém ' + marca);
}

// corte de exibição: começa em dezembro de 2026, outubro/novembro ocultos
assert.equal(ctx.MES_INICIAL, '2026-12');
assert.equal(ctx.ooMesVisivel('2026-10'), false, 'outubro de 2026 oculto');
assert.equal(ctx.ooMesVisivel('2026-11'), false, 'novembro de 2026 oculto');
assert.equal(ctx.ooMesVisivel('2026-12'), true, 'dezembro de 2026 aparece');
assert.equal(ctx.ooMesVisivel('2027-01'), true, 'janeiro de 2027 aparece');
const corte = mesesDe([
  { id: 'out', papel: 'aplicar', status: 'Aprovada', titulo: 'Outubro', dias: ['2026-10-06'], hora: '16:00', fim: '18:00' },
  { id: 'nov', papel: 'aplicar', status: 'Aprovada', titulo: 'Novembro', dias: ['2026-11-03'], hora: '16:00', fim: '18:00' },
  { id: 'dez', papel: 'aplicar', status: 'Aprovada', titulo: 'Dezembro', dias: ['2026-12-01'], hora: '16:00', fim: '18:00' },
  { id: 'vira', papel: 'aplicar', status: 'Aprovada', titulo: 'Vira o mês', dias: ['2026-11-30', '2026-12-07'], hora: '16:00', fim: '18:00' },
  { id: 'jan', papel: 'aplicar', status: 'Aprovada', titulo: 'Janeiro', dias: ['2027-01-05'], hora: '16:00', fim: '18:00' }
]);
assert.deepEqual(corte.map(m => m.chave), ['2026-12', '2027-01'], 'só dezembro em diante');
assert.deepEqual(corte[0].oficinas.map(o => o.id).sort(), ['dez', 'vira'], 'quem atravessa nov/dez aparece em dezembro');
assert.deepEqual(corte[0].oficinas.find(o => o.id === 'vira').datas, ['2026-12-07'], 'datas de novembro não vazam para dezembro');

// seletor de mês: só o mês selecionado aparece, já expandido (sem botões de
// meses nem meses recolhidos embaixo)
const mesesSel = [{ chave: '2026-12' }, { chave: '2027-01' }, { chave: '2027-02' }];
assert.equal(ctx.ooMesSelecionado(mesesSel, '', '2026-12-20'), '2026-12', 'padrão: mês atual');
assert.equal(ctx.ooMesSelecionado(mesesSel, '2027-02', '2026-12-20'), '2027-02', 'escolha da sessão vence');
assert.equal(ctx.ooMesSelecionado(mesesSel, '2026-10', '2026-12-20'), '2026-12', 'escolha fora da lista cai no atual');
assert.equal(ctx.ooMesSelecionado(mesesSel, '', '2026-11-15'), '2026-12', 'antes da lista: próximo mês com conteúdo');
assert.equal(ctx.ooMesSelecionado(mesesSel, '', '2027-05-01'), '2027-02', 'depois da lista: último mês');
assert.equal(ctx.ooMesSelecionado([], '', '2026-12-20'), '', 'sem meses, sem seleção');
for (const marca of ['id=oo-mes-sel', 'Selecionar o mês', 'oo-mes-selecionado', 'ooMesSalvar(e.target.value);peGrade()']) {
  assert.ok(index.includes(marca), 'seletor de mês contém ' + marca);
}
assert.ok(!index.includes('data-oo-mes='), 'sem botões de meses');
assert.ok(!index.includes('data-oo-toggle'), 'sem meses recolhíveis');
assert.ok(!index.includes('oo-meses-abertos'), 'sem estado de meses abertos');
const trechoGrade = index.slice(index.indexOf('function peGradeView'), index.indexOf('function ooMesPorChave'));
assert.ok(trechoGrade.includes('ooMesHTML(sel,g)'), 'só o mês selecionado é renderizado');
assert.ok(!trechoGrade.includes('meses.map(m=>ooMesHTML'), 'não renderiza todos os meses');
// botões do topo removidos (geração é por mês): sem PDF/CSV nem Filtros órfãos
assert.ok(!index.includes('PDF do Programa Educativo</button>'), 'sem botão PDF do topo');
assert.ok(!index.includes('Baixar planilha (CSV)'), 'sem botão CSV do topo');
assert.ok(!index.includes('id=pe-filtros'), 'sem Filtros do topo (catálogo tem busca/filtros próprios)');
// catálogo abaixo do mês, na mesma página
const trechoIPAN = index.slice(index.indexOf('const IPAN='), index.indexOf('const PROG_ATIV_HINT='));
assert.ok(trechoIPAN.indexOf('id=pe-grade') < trechoIPAN.indexOf('catSecao('), 'catálogo abaixo do mês selecionado');
// botões de gerar ficam no cabeçalho do mês, antes do corpo
const hd = index.indexOf('function ooMesHTML');
assert.ok(index.indexOf('data-oo-email', hd) < index.indexOf('oo-mes-corpo', hd), 'gerar e-mail/cartazes no cabeçalho do mês');
// lista de oficinas por mês usa o mesmo corte
assert.ok(/function ofGrupo[\s\S]{0,400}ooMesVisivel/.test(index), 'ofGrupo respeita o corte');
assert.ok(!index.includes("ofGrupo(i)!='zz0'"), 'catálogo inclui também os meses ocultos na seção por mês');

// área de oficinas só mostra as cadastradas para aplicar
assert.ok(!jan.oficinas.some(o => o.id === 'part'), 'participar fora de “O que oferecemos”');
assert.ok(index.includes('const SHOW_OF_PARTICIPAR=false;'), 'seção “Oficinas para participar” oculta');
assert.ok(!index.includes("'oficinas para participar'"), 'sem KPI de oficinas para participar no Início');
assert.ok(!index.includes('<span>Para participar</span>'), 'sem contador “Para participar” no Início');
assert.ok(index.includes("i.papel=='aplicar'||i.papel=='cotidiana'"), 'catálogo só com aplicar e cotidianas');
assert.ok(!index.includes("put('#l-part'"), 'sem renderização da lista participar');
assert.ok(index.includes("filter(i=>papelOf(i)=='aplicar').sort(ofPorData)"), 'planilha CSV só com aplicar');
// seletor de papel: aplicar não oferece participar; registro antigo pode converter
assert.ok(index.includes('<input type=hidden name=papel value=aplicar>'), 'edição de aplicar sem opção participar');
assert.ok(index.includes('const papelSel=part?'), 'seletor completo só p/ registro participar antigo');
// rascunho de aplicar continua acessível no catálogo
assert.ok(index.includes("if(s=='Rascunho'||s=='Nova'||s=='Em análise')return 'zz2'"), 'rascunho de aplicar no grupo visível');
assert.ok(index.includes('function drawI(){peGrade();drawCat();'), 'página desenha mês selecionado + catálogo');


// janeiro NÃO mexe: grade manual aprovada (PR #105), sem overrides nem migração
assert.ok(index.includes('g.faixas.map(peBand)'), 'janeiro exibe a grade manual salva');
assert.ok(index.includes("data-peedit>Editar grade"), 'janeiro mantém o Editar grade manual');
assert.ok(index.includes('Grade de janeiro aprovada'), 'editor de janeiro é o manual');
assert.ok(!index.includes('ooOverridesDoLegado'), 'sem migração de textos de janeiro');
assert.ok(!index.includes('peOverridesEfetivos'), 'sem overrides derivados em janeiro');
assert.ok(index.includes("return m&&!m.manual?ooMesEfetivo(m,peGradeData()):m"), 'e-mail/cartazes: override só fora de janeiro');
assert.ok(index.includes('function peFaixasEfetivas(){return peGradeData().faixas}'), 'PDF usa a grade manual de janeiro');

// fevereiro em diante: automático + edição como exceção
assert.ok(index.includes("m.chave>='2027-02'"), 'botão de editar tabelas só de fevereiro em diante');
assert.ok(index.includes('data-oo-edit='), 'editar acessível nos meses automáticos');
const fevOficinas = [
  { id: 'fev1', papel: 'aplicar', status: 'Aprovada', titulo: 'Oficina de fevereiro', dias: ['2027-02-02', '2027-02-04', '2027-02-09', '2027-02-11'], hora: '16:00', fim: '18:00', idade: 'Livre', sinopse: 'Sinopse do cadastro.' },
  { id: 'fev2', papel: 'aplicar', status: 'Aprovada', titulo: 'Outra de fevereiro', dias: ['2027-02-02', '2027-02-04', '2027-02-09', '2027-02-11'], hora: '19:00', fim: '21:00', sinopse: 'Outra sinopse.' }
];
const fevMes = mesesDe(fevOficinas)[0];
assert.equal(fevMes.chave, '2027-02');
assert.deepEqual(fevMes.padroes.map(p => p.rotulo), ['Terças e quintas'], 'fevereiro automático por padrão de dias');
const chaveFev = ctx.ooChaveOverride('2027-02', fevMes.padroes[0].chave, 'fev1');
assert.equal(chaveFev, '2027-02|sem:2,4|fev1', 'chave mês|padrão|id');
const fevOv = norm(ctx.ooAplicarOverrides(fevMes, { [chaveFev]: { sinopse: 'Texto editado pela supervisão.' } }));
assert.equal(fevOv.padroes[0].oficinas[0].sinopse, 'Texto editado pela supervisão.', 'override de fevereiro vence');
assert.equal(fevOv.padroes[0].oficinas[0].titulo, 'Oficina de fevereiro', 'campo não editado segue automático');
assert.equal(fevOv.padroes[0].oficinas[1].sinopse, 'Outra sinopse.', 'outra oficina intacta');
assert.equal(fevOv.oficinas.find(o => o.id === 'fev1').sinopse, 'Texto editado pela supervisão.', 'e-mail/cartazes coerentes com a tabela');
const fevSemOv = norm(ctx.ooAplicarOverrides(fevMes, {}));
assert.equal(fevSemOv.padroes[0].oficinas[0].sinopse, 'Sinopse do cadastro.', 'voltar ao automático desfaz a exceção');
// oficina nova aprovada em fevereiro aparece sozinha; quem sai de aprovada some
const fevNova = mesesDe([...fevOficinas, { id: 'fev3', papel: 'aplicar', status: 'Aprovada', titulo: 'Nova de fevereiro', dias: ['2027-02-16', '2027-02-18'], hora: '14:00', fim: '15:30', sinopse: 'Recém-aprovada.' }])[0];
assert.ok(fevNova.padroes[0].oficinas.some(o => o.id === 'fev3'), 'oficina nova entra na tabela de fevereiro sozinha');
const fevSem = mesesDe(fevOficinas.map(o => o.id === 'fev1' ? { ...o, status: 'Em análise' } : o))[0];
assert.ok(!fevSem.oficinas.some(o => o.id === 'fev1'), 'saiu de aprovada, some da tabela de fevereiro');
// salvamento sem colisão: janeiro preserva overrides de fev+ e vice-versa
assert.ok(index.includes('{overrides:g.overrides}:{}'), 'salvar janeiro preserva exceções de fev+');
assert.ok(index.includes('doc={...g.bruto,overrides'), 'salvar fev+ preserva a grade de janeiro');
assert.ok(index.includes("k.startsWith(chave+'|')"), 'salvar fev+ substitui só as exceções do mês');
// edição como exceção na interface (fev+)
for (const marca of ['data-override=', 'data-ov-clear', 'Voltar ao automático',
  'se atualizam sozinhas a partir das oficinas aprovadas', 'ooMesEfetivo', 'ooMesEdit', 'peFaixasEfetivas']) {
  assert.ok(index.includes(marca), 'edição/exceção contém ' + marca);
}


// novo modelo de cartaz: um card por oficina, foto -> descrição -> dias/datas/horário
const iniCz = index.indexOf('function ooCartazDatas');
const fimCz = index.indexOf('function ooCartazesAbrir');
assert.ok(iniCz >= 0 && fimCz > iniCz, 'render de cartaz presente');
const ctxCz = {
  esc: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  safe: u => /^(https?:\/\/|\/|data:image\/(jpeg|png|webp);base64,)/.test(u || '') ? u : '#',
  location: { origin: 'https://exemplo.test' }
};
vm.runInNewContext(index.slice(ini, fim) + '\n' + index.slice(iniCz, fimCz) +
  '\nthis.ooCartazMes=ooCartazMes;this.ooCartazCSS=ooCartazCSS;this.ooSinopseCartaz=ooSinopseCartaz;', ctxCz);
// folha única do mês: cabeçalho no modelo da supervisão (faixa vermelha,
// ATIVIDADES "ENTRE LETRAS&FILETES", mês grande, GRÁTIS), semana e fim de semana juntos
const folhasJan = ctxCz.ooCartazMes(jan, ctx.ooCartazesMes(jan));
assert.equal((folhasJan.match(/class=cz-card>/g) || []).length, 6, 'os 6 cards do mês na mesma sequência');
assert.equal((folhasJan.match(/<article class=sheet>/g) || []).length, 3, 'paginação de 2 cards altos por folha A4 (6 oficinas = 3 folhas)');
assert.ok(folhasJan.includes('LETRAS &amp; FILETES') && folhasJan.includes('SESC PIRACICABA'), 'faixa vermelha do topo');
assert.ok(folhasJan.includes('ATIVIDADES "ENTRE LETRAS&amp;FILETES"'), 'kicker do cabeçalho');
assert.ok(folhasJan.includes('>JANEIRO<'), 'mês em fonte filete grande');
assert.ok(folhasJan.includes('>GRÁTIS<'), 'GRÁTIS abaixo do mês');
assert.ok(!folhasJan.includes('ATIVIDADES DE JANEIRO'), 'sem o título antigo');
assert.ok(!folhasJan.includes('Oficinas de terça a sexta') && !folhasJan.includes('Atividades nos fins de semana'),
  'sem títulos de separação semana/fim de semana');
assert.ok(folhasJan.indexOf('Colagem cotidiana') < folhasJan.indexOf('Kit de cartões postais'),
  'card de fim de semana e de semana na mesma folha, por ordem de data');
assert.ok(folhasJan.includes('cz-foto') && folhasJan.includes('https://exemplo.test/kit.jpg'), 'foto da capa no card');
assert.ok(folhasJan.includes('cz-semfoto'), 'sem capa vira bloco colorido com o nome');
assert.ok(folhasJan.includes('cz-foto-wrap') && folhasJan.includes('class="cz-tag cz-faixa"'), 'faixa etária como selo sobre a foto');
assert.ok(!folhasJan.includes('cz-pill') && !folhasJan.includes('cz-meta'), 'sem pill de faixa no corpo do card');
assert.ok(folhasJan.indexOf('cz-foto') < folhasJan.indexOf('Composições com recortes'), 'descrição abaixo da foto');
assert.ok(folhasJan.includes('Terças e quintas') && folhasJan.includes('5, 7, 12, 14, 19, 21, 26 e 28 de janeiro'), 'dias e datas do mês no card');
assert.ok(folhasJan.includes('Sábados e domingos'), 'dias do fim de semana no card');
assert.ok(folhasJan.includes('16 às 18h') && folhasJan.includes('A partir de 14 anos'), 'horário em destaque e faixa etária');
assert.ok((folhasJan.match(/class=cz-hora /g) || []).length >= 8, 'dois períodos nos cards de fim de semana');
assert.ok(folhasJan.includes('cz-nota') && folhasJan.includes('revezam os períodos da manhã e da tarde'), 'aviso de revezamento editável');
// fevereiro: mesmo título com o mês certo
const folhasFev = ctxCz.ooCartazMes(fev, ctx.ooCartazesMes(fev));
assert.ok(folhasFev.includes('>FEVEREIRO<'), 'mês de fevereiro no cabeçalho');
assert.ok(folhasFev.includes('Confira dias e horários na inscrição.'), 'fim de semana sem revezamento: aviso simples editável');
// tudo editável na prévia: título, subtítulo, card, dias, datas, horários, nota e rodapé
assert.ok((folhasJan.match(/contenteditable="true"/g) || []).length >= 40, 'campos editáveis na prévia');
for (const trecho of ['cz-kicker', 'cz-sub', 'cz-dias', 'cz-datas', 'cz-hora', 'cz-qr',
  'Inscrição gratuita', 'Espaço educativo da exposição · Sesc Piracicaba']) {
  assert.ok(folhasJan.includes(trecho), 'cartaz contém ' + trecho);
}
// QR fixo da inscrição já vem embutido (data URI) no rodapé de cada folha, sem espaço reservado
assert.ok((folhasJan.match(/src="data:image\/png;base64,[A-Za-z0-9+/=]{1000,}"/g) || []).length >= 3, 'QR padrão embutido no rodapé de cada folha');
assert.ok(!folhasJan.includes('QR<br>inscrição'), 'sem placeholder de QR');
// muitas oficinas degradam para folhas adicionais de 2 cards, sem apertar
const dadosJan = ctx.ooCartazesMes(jan);
const muitas = { ...dadosJan, oficinas: Array.from({ length: 9 }, (_, k) => ({ ...dadosJan.oficinas[k % 6], id: 'm' + k })) };
assert.equal((ctxCz.ooCartazMes(jan, muitas).match(/<article class=sheet>/g) || []).length, 5, '9 oficinas viram 5 folhas de até 2 cards');
const cssCz = ctxCz.ooCartazCSS();
assert.ok(cssCz.includes('@page{size:A4 portrait') && cssCz.includes('.bar{display:none}'), 'PDF A4 retrato sem barra de instruções');
assert.ok(cssCz.includes('print-color-adjust:exact') && cssCz.includes('-webkit-print-color-adjust:exact'), 'PDF imprime cores de fundo (faixa vermelha, fundo bege, selo)');
assert.ok(cssCz.includes('grid-template-columns:1fr 1fr'), 'cards em grade de 2 colunas');
assert.ok(cssCz.includes('.cz-foto{width:100%;height:38cqw'), 'foto grande no card alto de 2 por folha');
assert.ok(cssCz.includes('.cz-tag{position:absolute'), 'selo posicionado sobre a imagem');
assert.ok(index.includes("ooSinopseCartaz(of.sinopseCompleta||of.sinopse||of.descricaoBreve||'',260)"), 'sinopse completa do cadastro no card alto');
assert.ok(cssCz.includes('.cz-desc{flex:1;min-height:0;overflow:hidden;margin:0;font-size:2.05cqw'), 'sinopse legível no card alto');
// sinopse breve: poucas linhas completas, nunca corte no meio da frase
const sinLonga = 'A oficina propõe explorar a escrita bordada como desenho e memória afetiva. Cada participante cria uma palavra bordada em tecido, aprendendo pontos básicos e compondo cores e texturas. Ao final, a peça pode virar quadro, flâmula ou presente.';
const sinBreve = ctxCz.ooSinopseCartaz(sinLonga, 200);
assert.ok(sinBreve.length <= 200 && sinBreve.endsWith('.'), 'sinopse longa resumida dentro do limite, fechando a frase');
assert.ok(sinLonga.startsWith(sinBreve), 'sinopse breve é trecho fiel do cadastro');
assert.ok(!sinBreve.includes('…'), 'sem reticências de corte no meio da frase');
assert.equal(ctxCz.ooSinopseCartaz('Composições com recortes.', 200), 'Composições com recortes.', 'sinopse curta entra inteira');
assert.equal(ctxCz.ooSinopseCartaz('', 200), '', 'sem sinopse no cadastro, card sem sinopse inventada');
const semPonto = ctxCz.ooSinopseCartaz('palavra '.repeat(60).trim(), 200);
assert.ok(semPonto.length <= 201 && semPonto.endsWith('.') && !semPonto.endsWith('palavra…'), 'frase única longa fecha sem palavra solta');
// no card renderizado, a sinopse breve aparece completa (não o corte de 90 caracteres)
const folhasSin = ctxCz.ooCartazMes(fev, { oficinas: [{ id: 's1', titulo: 'Letras bordadas', sinopseCompleta: sinLonga, faixa: '+16', datas: ['2027-02-20', '2027-02-21'], horarios: [{ rotulo: '10 às 12h' }], capa: '' }], nota: '' });
assert.ok(sinLonga.length <= 260 && folhasSin.includes(sinLonga), 'card alto mostra a sinopse inteira, sem corte');
assert.ok(folhasSin.includes('class="cz-tag cz-faixa" contenteditable="true">+16<'), 'selo da faixa sobre a foto no card');

// ocultar/mostrar tabelas por mês: ocultas por padrão, só exibição,
// sem apagar grade nem cards
assert.equal(ctx.ooTabelasOcultas({}, '2027-01'), true, 'tabelas ocultas por padrão');
assert.equal(ctx.ooTabelasOcultas(null, '2027-01'), true, 'sem estado salvo, ocultas');
assert.equal(ctx.ooTabelasOcultas({ '2027-01': true }, '2027-01'), true, 'true já salvo continua oculto');
assert.equal(ctx.ooTabelasOcultas({ '2027-01': false }, '2027-01'), false, 'false explícito mostra neste mês');
assert.equal(ctx.ooTabelasOcultas({ '2027-01': false }, '2027-02'), true, 'mostrar é por mês; outro mês segue oculto');
const mostrarJan = norm(ctx.ooAlternarTabelas({}, '2027-01'));
assert.deepEqual(mostrarJan, { '2027-01': false }, 'mostrar grava false explícito');
assert.deepEqual(norm(ctx.ooAlternarTabelas(mostrarJan, '2027-01')), { '2027-01': true },
  'ocultar de novo volta ao padrão');
assert.deepEqual(norm(ctx.ooAlternarTabelas(mostrarJan, '2027-02')), { '2027-01': false, '2027-02': false },
  'mostrar outro mês não mexe no anterior');
for (const marca of ['data-oo-tabelas=', "'Mostrar tabelas':'Ocultar tabelas'", 'ooAlternarTabelasMes',
  'tabelasOcultas', 'aria-pressed="${ocultas?']) {
  assert.ok(index.includes(marca), 'ocultar tabelas contém ' + marca);
}
// botão no cabeçalho do mês, junto de gerar/editar e fora do corpo recolhível
assert.ok(index.indexOf('data-oo-tabelas', hd) > index.indexOf('data-oo-email', hd), 'botão junto das ações do mês');
assert.ok(index.indexOf('data-oo-tabelas', hd) < index.indexOf('oo-mes-corpo', hd), 'botão no cabeçalho do mês');
// com tabelas ocultas somem só as tabelas; cards continuam no corpo do mês
assert.ok(index.includes("${ocultas?'':`<div class=pe-offers>${tabelas}</div>`}"), 'tabelas somem quando ocultas');
const trechoMes = index.slice(hd, index.indexOf('function peGradeView', hd));
assert.ok(trechoMes.indexOf('Oficinas aprovadas de') > trechoMes.indexOf('pe-offers'), 'cards fora do bloco de tabelas');
assert.ok(!/ocultas\?[^:]*Oficinas aprovadas/.test(trechoMes), 'cards não dependem das tabelas');
// persistência sem colisão: preferência não apaga grade de janeiro nem overrides
assert.ok(index.includes('doc={...g.bruto,tabelasOcultas,grade:PE_GRADE'), 'alternar preserva o documento inteiro');
assert.ok(index.includes('{tabelasOcultas:g.tabelasOcultas}:{}'), 'salvar janeiro preserva a preferência');
assert.ok(index.includes('tabelasOcultas:g.tabelasOcultas&&typeof g.tabelasOcultas'), 'estado lido de config/programa');
// e-mail, cartazes e PDF não são afetados pela ocultação
assert.ok(!/function ooMesPorChave[\s\S]{0,200}tabelasOcultas/.test(index), 'e-mail/cartazes ignoram a ocultação');
assert.ok(!/function peFaixasEfetivas[\s\S]{0,120}tabelasOcultas/.test(index), 'PDF ignora a ocultação');

console.log('OK: meses, padrões de janeiro, e-mail, cartazes, corte dez/2026, seletor de mês e catálogo na página, janeiro manual preservado, fevereiro automático com overrides, cartazes em cards por oficina, ocultar tabelas por mês');
