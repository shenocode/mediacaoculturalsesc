import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const ini = index.indexOf('/* protecao-cache:inicio */');
const fim = index.indexOf('/* protecao-cache:fim */');
assert.ok(ini >= 0 && fim > ini, 'bloco puro presente');
const ctx = { URL };
vm.runInNewContext(index.slice(ini, fim) +
  '\nthis.painelDecidirAtualizacao=painelDecidirAtualizacao;this.painelUrlAtualizada=painelUrlAtualizada;', ctx);
const decidir = ctx.painelDecidirAtualizacao;

// carimbo de build e metas de no-cache no head, antes do CSS (dentro do Range buscado)
const build = /<meta name="painel-build" content="(\d+)">/.exec(index);
assert.ok(build, 'meta painel-build presente');
assert.ok(index.indexOf('painel-build') < 8192, 'carimbo dentro dos primeiros 8 KB');
for (const marca of ['http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"',
  'http-equiv="Pragma" content="no-cache"', 'http-equiv="Expires" content="0"']) {
  assert.ok(index.includes(marca), 'meta de no-cache: ' + marca);
}

// versão igual ou servidor ilegível: nada acontece
assert.equal(decidir({ atual: '2', servidor: '2', idadeMs: 0 }), 'nada', 'versão igual = nada');
assert.equal(decidir({ atual: '2', servidor: '', idadeMs: 0 }), 'nada', 'sem leitura do servidor = nada');
assert.equal(decidir({ atual: '', servidor: '3', idadeMs: 0 }), 'nada', 'sem carimbo local = nada');

// servidor mais novo, página recém-aberta e sem edição: recarrega uma vez
assert.equal(decidir({ atual: '2', servidor: '3', tentou: '', sujo: false, idadeMs: 500 }),
  'recarregar', 'servidor novo + início do uso = recarregar');

// trava anti-loop: já tentou recarregar para essa versão e continua desencontrado
assert.equal(decidir({ atual: '2', servidor: '3', tentou: '3', sujo: false, idadeMs: 500 }),
  'avisar', 'já tentou essa versão = só avisar, nunca ciclo');
assert.equal(decidir({ atual: '2', servidor: '4', tentou: '3', sujo: false, idadeMs: 500 }),
  'recarregar', 'versão ainda mais nova pode recarregar de novo');

// edição aberta/não salva: nunca recarregar sozinho
assert.equal(decidir({ atual: '2', servidor: '3', tentou: '', sujo: true, idadeMs: 500 }),
  'avisar', 'edição aberta = não recarregar');

// página já em uso há algum tempo: só avisar com botão
assert.equal(decidir({ atual: '2', servidor: '3', tentou: '', sujo: false, idadeMs: 60000 }),
  'avisar', 'uso em andamento = avisar');

// URL de atualização preserva parâmetros (ex.: ?inscricao=1) e hash
assert.equal(ctx.painelUrlAtualizada('https://exemplo.test/?inscricao=1#topo', '3'),
  'https://exemplo.test/?inscricao=1&__v=3#topo', 'cache-bust sem perder inscrição/hash');

// verificação leve e segura na página
for (const marca of ["cache:'no-store'", "Range:'bytes=0-8191'", '__vcheck=',
  "sessionStorage.setItem('painel-build-reload'", 'Atualizar agora',
  "typeof window.typing==='function'"]) {
  assert.ok(index.includes(marca), 'verificação contém ' + marca);
}

console.log('protecao-cache: PASS');
