import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const src = await readFile(new URL('../inscricao.js', import.meta.url), 'utf8');
const ini = src.indexOf('/* inscricao-automatica:inicio */');
const fim = src.indexOf('/* inscricao-automatica:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro da inscrição automática presente');
const ctx = {};
vm.runInNewContext(src.slice(ini, fim) + '\nthis.sessoesDaOficina=sessoesDaOficina;this.sincronizarSessoes=sincronizarSessoes;', ctx);
const norm = x => JSON.parse(JSON.stringify(x));
const sessoesDaOficina = (i, h) => norm(ctx.sessoesDaOficina(i, h));
const sincronizarSessoes = (a, i, h, o, ids) => norm(ctx.sincronizarSessoes(a, i, h, o, ids));

const HOJE = '2026-12-20';
const base = {
  id: 'of1', papel: 'aplicar', status: 'Aprovada', titulo: 'Kit de cartões postais',
  dias: ['2027-01-05', '2027-01-07'], hora: '16:00', fim: '18:00',
  hora2: '19:00', fim2: '21:00', qtd: '20'
};

// aprovada gera dias x horários, id determinístico e estável
const geradas = sessoesDaOficina(base, HOJE);
assert.equal(geradas.length, 4);
assert.deepEqual(geradas.map(s => s.id), [
  'of-of1-2027-01-05-1600', 'of-of1-2027-01-05-1900',
  'of-of1-2027-01-07-1600', 'of-of1-2027-01-07-1900'
]);
assert.deepEqual(sessoesDaOficina(base, HOJE), geradas, 'id determinístico estável');
assert.ok(geradas.every(s => s.tema === base.titulo && s.vagas === '20' && s.origem === 'oficina' && s.ideiaId === 'of1'));

// sem qtd = sem limite; data passada não gera
assert.equal(sessoesDaOficina({ ...base, qtd: '' }, HOJE)[0].vagas, '');
assert.equal(sessoesDaOficina({ ...base, dias: ['2026-12-19', '2027-01-05'] }, HOJE).length, 2);

// só aprovada de aplicar gera
for (const status of ['Rascunho', 'Em análise', 'Ajustes solicitados', 'Arquivada', 'Em piloto']) {
  assert.equal(sessoesDaOficina({ ...base, status }, HOJE).length, 0, status + ' não gera');
}
assert.equal(sessoesDaOficina({ ...base, papel: 'participar' }, HOJE).length, 0, 'participar não gera');
assert.equal(sessoesDaOficina({ ...base, papel: 'cotidiana' }, HOJE).length, 0, 'cotidiana não gera');
assert.equal(sessoesDaOficina({ ...base, titulo: ' ' }, HOJE).length, 0, 'sem título não gera');

// sincronização inicial: entra tudo, manual alheia preservada
const manual = { id: 'm1', data: '2027-01-09', inicio: '10:00', fim: '11:30', tema: '', vagas: '' };
let r = sincronizarSessoes([manual], [base], HOJE);
assert.equal(r.entrou, 4);
assert.equal(r.sessoes.length, 5);
assert.ok(r.sessoes.some(s => s.id === 'm1' && !s.ideiaId), 'manual sem vínculo preservada');
assert.equal(r.mudou, true);

// idempotente (com o mapa de oficinas já gravado)
r = sincronizarSessoes(r.sessoes, [base], HOJE, r.oficinas);
assert.equal(r.mudou, false);
assert.equal(r.entrou + r.saiu + r.adotou, 0);

// adoção de manual equivalente (mesma data+início, tema semelhante) mantém o id
const manualEquiv = { id: 'm2', data: '2027-01-05', inicio: '16:00', fim: '18:00', tema: 'kit de cartoes postais', vagas: '15' };
r = sincronizarSessoes([manualEquiv], [base], HOJE);
assert.equal(r.adotou, 1);
assert.equal(r.entrou, 3);
const adotada = r.sessoes.find(s => s.data === '2027-01-05' && s.inicio === '16:00');
assert.equal(adotada.id, 'm2', 'adoção preserva id (inscrições existentes)');
assert.equal(adotada.ideiaId, 'of1');
assert.equal(adotada.vagas, '20', 'vagas passam a ser as da oficina');

// manual com tema vazio no mesmo horário NÃO é adotada (mediação genérica)
r = sincronizarSessoes([{ id: 'm3', data: '2027-01-05', inicio: '16:00', fim: '18:00', tema: '', vagas: '' }], [base], HOJE);
assert.equal(r.adotou, 0);
assert.equal(r.sessoes.length, 5);

// edição de data substitui sem duplicar e preserva id da sessão mantida
const antes = sincronizarSessoes([], [base], HOJE).sessoes;
const editada = { ...base, dias: ['2027-01-07', '2027-01-12'] };
r = sincronizarSessoes(antes, [editada], HOJE);
assert.equal(r.sessoes.length, 4);
assert.equal(r.entrou, 2);
assert.equal(r.saiu, 2);
assert.ok(r.sessoes.some(s => s.id === 'of-of1-2027-01-07-1600'));

// sair de aprovada remove vinculadas futuras, preserva manuais e vinculadas passadas
const passada = { id: 'of-of1-2026-12-10-1600', data: '2026-12-10', inicio: '16:00', fim: '18:00', tema: base.titulo, vagas: '20', origem: 'oficina', ideiaId: 'of1' };
r = sincronizarSessoes([...antes, manual, passada], [{ ...base, status: 'Em análise' }], HOJE);
assert.equal(r.saiu, 4);
assert.deepEqual(r.sessoes.map(s => s.id).sort(), ['m1', passada.id].sort());

// excluir a oficina (some da lista) tem o mesmo efeito
r = sincronizarSessoes(antes, [], HOJE);
assert.equal(r.sessoes.length, 0);
assert.equal(r.saiu, 4);

// gatilhos e preservação do vínculo no formulário de configuração
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
assert.match(index, /function sincInsc\(/, 'helper de sincronização no index');
assert.ok((index.match(/sincInsc\(/g) || []).length >= 6, 'gatilhos: status, excluir, cotidiana, criar, editar');
assert.match(src, /data-ideia/, 'linha da sessão preserva ideiaId');
assert.match(src, /item\.origem = 'oficina'/, 'lerSessoes preserva origem');
assert.match(src, /sincronizar\(null, \{ avisar: true \}\)/, 'backfill ao abrir a configuração');

// caixinha "Precisa de inscrição prévia": desligada não gera e remove as vinculadas
assert.equal(sessoesDaOficina({ ...base, inscPrevia: false }, HOJE).length, 0, 'inscPrevia=false não gera');
assert.equal(sessoesDaOficina({ ...base, inscPrevia: true }, HOJE).length, 4, 'inscPrevia=true gera');
r = sincronizarSessoes(antes, [{ ...base, inscPrevia: false }], HOJE);
assert.equal(r.sessoes.length, 0, 'desligar a caixinha remove sessões futuras');
assert.equal(r.saiu, 4);

// mapa de oficinas para os cards: foto/sinopse/faixa/local propagados
const comMeta = { ...base, capa: 'https://exemplo.test/foto.jpg', sinopse: 'Criar postais com carimbos.', idade: 'A partir de 14 anos', espaco: 'Área do Educativo' };
r = sincronizarSessoes([], [comMeta], HOJE);
assert.deepEqual(r.oficinas.of1, {
  titulo: base.titulo, capa: 'https://exemplo.test/foto.jpg',
  sinopse: 'Criar postais com carimbos.', faixa: 'A partir de 14 anos', local: 'Área do Educativo'
});
r = sincronizarSessoes(r.sessoes, [comMeta], HOJE, r.oficinas);
assert.equal(r.mudou, false, 'idempotente também no mapa de oficinas');
// capa data URI gigante não viaja; classificação vira faixa quando idade vazia
r = sincronizarSessoes([], [{ ...base, capa: 'data:image/jpeg;base64,' + 'a'.repeat(130000), idade: '', classif: 'Livre' }], HOJE);
assert.equal(r.oficinas.of1.capa, '');
assert.equal(r.oficinas.of1.faixa, 'Livre');

// tema manual com sufixo de faixa etária é adotado (caso real de janeiro)
const manualSufixo = { id: 'm9', data: '2027-01-05', inicio: '16:00', fim: '18:00', tema: 'Kit de cartões postais (a partir de 14 anos)', vagas: '' };
r = sincronizarSessoes([manualSufixo], [base], HOJE);
assert.equal(r.adotou, 1, 'manual com sufixo de faixa etária adotada');
assert.equal(r.sessoes.find(s => s.data === '2027-01-05' && s.inicio === '16:00').id, 'm9');

// duplicada exata ao lado da já vinculada sai; id com inscrição é preservado
const vinculadas = sincronizarSessoes([], [base], HOJE).sessoes;
r = sincronizarSessoes([...vinculadas, manualSufixo], [base], HOJE, sincronizarSessoes([], [base], HOJE).oficinas);
assert.equal(r.duplicadas, 1, 'duplicada manual removida');
assert.equal(r.sessoes.length, 4);
assert.ok(!r.sessoes.some(s => s.id === 'm9'), 'sem inscrição, fica o id automático');
r = sincronizarSessoes([...vinculadas, manualSufixo], [base], HOJE, {}, ['m9']);
assert.equal(r.duplicadas, 1);
assert.ok(r.sessoes.some(s => s.id === 'm9' && s.ideiaId === 'of1'), 'id manual com inscrição passa para a vinculada');
assert.equal(r.sessoes.length, 4, 'sem duplicar a opção de horário');
// manual em data extra (fora das desejadas) não é removida
r = sincronizarSessoes([...vinculadas, { ...manualSufixo, id: 'm10', data: '2027-01-06' }], [base], HOJE);
assert.equal(r.duplicadas, 0);
assert.ok(r.sessoes.some(s => s.id === 'm10' && !s.ideiaId), 'manual em outra data preservada');

// sinopse: fallback para apresentação/descrição quando o campo Sinopse está vazio
r = sincronizarSessoes([], [{ ...base, sinopse: '', apres: '  Postais   com carimbos\ne mensagens. ' }], HOJE);
assert.equal(r.oficinas.of1.sinopse, 'Postais com carimbos e mensagens.', 'sinopse vem da apresentação');
r = sincronizarSessoes([], [{ ...base, sinopse: '', apres: '', desc: 'Descrição da oficina.' }], HOJE);
assert.equal(r.oficinas.of1.sinopse, 'Descrição da oficina.', 'sinopse vem da descrição');
// mapa mudou (sinopse nova) mesmo sem mudar sessão: regrava
const soMapa = sincronizarSessoes(vinculadas, [{ ...base, apres: 'Nova apresentação.' }], HOJE,
  { of1: { titulo: base.titulo, capa: '', sinopse: '', faixa: '', local: '' } });
assert.equal(soMapa.mudou, true, 'diferença só no mapa também grava');
assert.equal(soMapa.oficinas.of1.sinopse, 'Nova apresentação.');

// selo de sessão automática visível e repintura após sincronizar
assert.match(src, /insauto/, 'selo de sessão automática na configuração');
assert.match(src, /pintarSessoes\(r\.sessoes\)/, 'lista repintada após sincronizar (selo sem recarregar)');
assert.match(index, /inscPrevia/, 'caixinha no cadastro da oficina');
assert.match(index, /Precisa de inscrição prévia/, 'rótulo da caixinha');

console.log('OK: aprovada gera sessões, demais status/papéis não, adoção, edição, saída de aprovada e idempotência');
