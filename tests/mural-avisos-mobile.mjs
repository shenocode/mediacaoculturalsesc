import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

// post-it não estoura a largura: pode encolher na grade e quebra palavras/links longos
assert.match(index, /\.pit\{[^}]*min-width:0;[^}]*overflow-wrap:anywhere;/, 'post-it encolhe e quebra texto longo');
assert.match(index, /\.pit p\{[^}]*overflow-wrap:anywhere;[^}]*font:700 16\.5px\/1\.4/, 'texto do post-it maior e quebrando links');

// formato mais quadrado: altura mínima maior, sem teto (texto longo cresce)
assert.match(index, /\.pit\{[^}]*min-height:150px;/, 'post-it mais quadrado no desktop');
assert.doesNotMatch(index, /\.pit\{[^}]*max-height/, 'sem teto de altura escondendo texto');

// mobile: duas colunas que cabem na tela, fonte grande, formulário em largura cheia
assert.match(index, /@media\(max-width:700px\)\{\.avm\{border-width:10px\}\.avm-notes\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/, 'mobile em 2 colunas sem corte lateral');
assert.match(index, /\.pit\{transform:none;min-height:160px;padding:26px 12px 14px\}\.pit p\{font-size:16px\}/, 'mobile quadrado com fonte de 16px');
assert.match(index, /\.avm form\.pitadd\{grid-column:1\/-1\}/, 'novo post-it ocupa a largura toda no mobile');
assert.match(index, /@media\(max-width:340px\)\{\.avm-notes\{grid-template-columns:minmax\(0,1fr\)\}\}/, 'telas muito estreitas em 1 coluna');

// visual preservado: cores, alfinete e título do mural
for (const marca of ['.pit.p{background:#ffc6de}', '.pitpin{position:absolute', 'src="avisos-mural.jpg"']) {
  assert.ok(index.includes(marca), 'visual preservado: ' + marca);
}

console.log('mural-avisos-mobile: PASS');
