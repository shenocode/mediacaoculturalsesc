import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const src = await readFile(new URL('../inscricao.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const sql26 = await readFile(new URL('../supabase/sql/26_inscricao_capa_mini.sql', import.meta.url), 'utf8');
const ini = src.indexOf('/* inscricao-automatica:inicio */');
const fim = src.indexOf('/* inscricao-automatica:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro presente');
const ctx = {};
vm.runInNewContext(src.slice(ini, fim) +
  '\nthis.metaOficina=metaOficina;this.capaPrecisaMiniatura=capaPrecisaMiniatura;' +
  'this.planoMiniatura=planoMiniatura;this.CAPA_LIMITE=CAPA_LIMITE;this.sincronizarSessoes=sincronizarSessoes;' +
  'this.capaPublica=capaPublica;this.precisaCapaMini=precisaCapaMini;this.metaOficina=metaOficina;', ctx);
const norm = x => JSON.parse(JSON.stringify(x));

// causa: capa de upload é data URI; foto detalhada passa do limite e era omitida
const grande = 'data:image/jpeg;base64,' + 'a'.repeat(200000);
const pequena = 'data:image/jpeg;base64,' + 'a'.repeat(50000);
assert.equal(ctx.capaPrecisaMiniatura(grande), true, 'data URI grande precisa de miniatura');
assert.equal(ctx.capaPrecisaMiniatura(pequena), false, 'data URI pequena viaja como está');
assert.equal(ctx.capaPrecisaMiniatura('https://exemplo.test/foto.jpg'), false, 'URL externa não miniaturiza');
assert.equal(ctx.capaPrecisaMiniatura(''), false, 'sem capa, sem miniatura');
assert.equal(ctx.CAPA_LIMITE, 120000, 'mesmo limite da RPC inscricao_publica');

// plano de compressão: degraus decrescentes de largura e qualidade
const plano = norm(ctx.planoMiniatura());
assert.deepEqual(plano[0], { max: 640, qualidade: 0.72 }, 'primeiro degrau igual à miniatura do cadastro');
for (let k = 1; k < plano.length; k++) {
  assert.ok(plano[k].max < plano[k - 1].max && plano[k].qualidade < plano[k - 1].qualidade,
    'degraus cada vez menores');
}

// mapa: URL externa e data URI pequena preservadas; grande sem miniatura continua omitida (rede de segurança)
assert.equal(ctx.metaOficina({ titulo: 'Kit', capa: 'https://exemplo.test/foto.jpg' }).capa,
  'https://exemplo.test/foto.jpg', 'capa URL preservada no mapa');
assert.equal(ctx.metaOficina({ titulo: 'Kit', capa: pequena }).capa, pequena, 'capa pequena preservada');
assert.equal(ctx.metaOficina({ titulo: 'Kit', capa: grande }).capa, '', 'grande sem miniatura não viaja');
// com a miniatura gerada na sincronização, a capa entra no mapa
const mini = 'data:image/jpeg;base64,' + 'b'.repeat(60000);
const base = { id: 'of1', papel: 'aplicar', status: 'Aprovada', titulo: 'Kit de cartões postais',
  dias: ['2027-01-05'], hora: '16:00', fim: '18:00', qtd: 14 };
const r = norm(ctx.sincronizarSessoes([], [{ ...base, capa: mini }], '2026-12-20'));
assert.equal(r.oficinas.of1.capa, mini, 'miniatura da capa grande chega ao mapa dos cards');

// sincronização prepara as capas antes de gravar, sem alterar o cadastro
for (const marca of ['prepararCapas', 'miniaturaCapa', 'await prepararCapas(lista || [])',
  'toDataURL(\'image/jpeg\'', 'Object.assign({}, i, { capaMini: mini })']) {
  assert.ok(src.includes(marca), 'sincronização contém ' + marca);
}

// renderização: img com a capa e fallback decente
assert.ok(src.includes('<img class=inscard-foto src="\' + esc(g.capa)'), 'card renderiza img com a capa');
assert.ok(src.includes('class="inscard-foto inscard-semfoto"'),
  'fallback sem foto com classe entre aspas (sem aspas a letra ficava solta no canto)');
assert.ok(!src.includes('class=inscard-foto inscard-semfoto'), 'classe sem aspas removida');
assert.ok(src.includes("classList.contains('inscard-foto')") && src.includes('data-letra'),
  'imagem que falha vira bloco com a letra inicial');
assert.match(index, /inscricao\.js\?v=17/, 'bump de versão do inscricao.js');

// capaMini gravada no cadastro: foto pública sem depender da sincronização
const miniCad = 'data:image/jpeg;base64,' + 'c'.repeat(70000);
assert.ok(miniCad.length <= ctx.CAPA_LIMITE, 'capaMini dentro do limite');
assert.equal(ctx.capaPublica({ capa: grande, capaMini: miniCad }), miniCad,
  'capaMini tem prioridade sobre a capa grande');
assert.equal(ctx.metaOficina({ titulo: 'Kit', capa: grande, capaMini: miniCad }).capa, miniCad,
  'mapa usa a capaMini do cadastro');
assert.equal(ctx.capaPublica({ capa: 'https://exemplo.test/foto.jpg', capaMini: '' }),
  'https://exemplo.test/foto.jpg', 'URL externa dispensa miniatura');
assert.equal(ctx.precisaCapaMini({ capa: grande }), true, 'capa grande sem miniatura precisa de backfill');
assert.equal(ctx.precisaCapaMini({ capa: grande, capaMini: miniCad }), false, 'com capaMini, nada a fazer');
assert.equal(ctx.precisaCapaMini({ capa: 'https://exemplo.test/foto.jpg' }), false, 'URL não precisa');
const r2 = norm(ctx.sincronizarSessoes([], [{ ...base, capa: grande, capaMini: miniCad }], '2026-12-20'));
assert.equal(r2.oficinas.of1.capa, miniCad, 'sincronização leva a capaMini ao mapa');
// salvar/aprovar gera capaMini; backfill ao abrir oficinas/catálogo
for (const marca of ['capaMiniPara', 'backfillCapaMini', 'INS.gerarCapaMini', 'd.capaMini=miniOf',
  'd.capaMini=miniIsv', 'capaMini:i.capaMini']) {
  assert.ok(index.includes(marca), 'painel contém ' + marca);
}
assert.ok(src.includes('gerarCapaMini: gerarCapaMini'), 'inscricao.js exporta gerarCapaMini');
// SQL 26: RPC lê capaMini do cadastro, preservando datas passadas fora
assert.ok(sql26.includes("ideia->>'capaMini'"), 'SQL 26 lê capaMini do cadastro');
assert.ok(sql26.includes("path = 'ideias'"), 'SQL 26 busca a oficina no cadastro');
assert.ok(sql26.includes('America/Sao_Paulo'), 'SQL 26 preserva a regra de datas passadas');
assert.ok(sql26.includes('length(ideia->>\'capaMini\') <= 120000'), 'SQL 26 respeita o limite');

// sincronização não apaga o publicado: leitura sem capa/faixa mantém o mapa anterior
const mapaAntes = { of1: { titulo: base.titulo, capa: miniCad, sinopse: 'Sinopse publicada.', faixa: 'A partir de 8 anos', local: 'Área do Educativo' } };
const r3 = norm(ctx.sincronizarSessoes([], [{ ...base, capa: grande, idade: '', classif: 'Não informado' }], '2026-12-20', mapaAntes));
assert.equal(r3.oficinas.of1.capa, miniCad, 'capa anterior preservada quando a leitura vem sem miniatura');
assert.equal(r3.oficinas.of1.sinopse, 'Sinopse publicada.', 'sinopse anterior preservada');
assert.equal(r3.oficinas.of1.faixa, 'A partir de 8 anos', 'faixa anterior preservada');
// leitura parcial (lista sem as oficinas vinculadas) não sincroniza nem apaga
assert.ok(src.includes('Leitura parcial não pode apagar o formulário'), 'guarda contra lista parcial na sincronização');
// geração de miniatura que falha não apaga a capaMini anterior no cadastro
assert.ok(index.includes('mini||undefined'), 'capaMiniPara não grava vazio por cima');
assert.ok(index.includes('capaPrecisaMiniatura(capaNova))return undefined'), 'capa nova grande sem miniatura preserva a anterior');
// SQL 27: RPC monta card do cadastro mesmo sem entrada no mapa
const sql27 = await readFile(new URL('../supabase/sql/27_inscricao_capa_mapa.sql', import.meta.url), 'utf8');
assert.ok(sql27.includes("not (oficinas ? chave)"), 'SQL 27 cobre sessão sem entrada no mapa');
assert.ok(sql27.includes("ideia->>'capa'"), 'SQL 27 tem capa de reserva do cadastro');
assert.ok(sql27.includes('America/Sao_Paulo'), 'SQL 27 preserva datas passadas fora');

console.log('OK: capaMini no cadastro, mapa preservado na sincronização, SQL 26/27; card com img e fallback decente');

// meses visíveis no público: padrão só janeiro/2027, fevereiro reativável na configuração
const sql28 = await readFile(new URL('../supabase/sql/28_inscricao_meses_publicos.sql', import.meta.url), 'utf8');
assert.ok(sql28.includes('mesesPublicos') && sql28.includes('2027-01'), 'SQL 28 filtra meses com padrão janeiro');
assert.ok(sql28.includes("not (oficinas ? chave)"), 'SQL 28 preserva a capa de reserva da 27');
assert.ok(src.includes("MESES_PUBLICOS_PADRAO = ['2027-01']"), 'padrão só janeiro no cliente');
assert.ok(src.includes('Meses visíveis no formulário público'), 'configuração de meses na supervisão');
assert.ok(src.includes('sessoesDosMesesPublicos(sessoesFuturas'), 'público filtra sessões pelos meses visíveis');
assert.match(index, /inscricao\.js\?v=17/, 'bump v17');
console.log('OK: meses públicos padrão janeiro/2027, fevereiro reativável');
