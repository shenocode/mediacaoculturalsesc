import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

// No mobile, a Home vira coluna flexível e o quadro de avisos vem antes
// do calendário de agendamento; os demais cards seguem depois.
const mobile = /@media\(max-width:700px\)\{\.hgrid\{display:flex;flex-direction:column\}\.hgrid>\.hc\.avisos\{order:-2\}\.hgrid>\.hc\.calh\{order:-1\}/;
assert.ok(mobile.test(index), 'mobile: avisos (order -2) antes do calendário (order -1)');

// Desktop intacto: a grade continua como estava.
assert.ok(index.includes('.hgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin:12px 0}'),
  'desktop: grade da Home inalterada');

// Post-its do PR #122 preservados (2 colunas no celular, fonte maior).
assert.ok(index.includes('.avm-notes{grid-template-columns:repeat(2,minmax(0,1fr))'),
  'post-its em 2 colunas no celular (PR #122)');
assert.ok(index.includes('.pit p{font-size:16px}'), 'fonte dos post-its no mobile (PR #122)');

// Carimbo de build atualizado para a proteção contra cache (PR #121).
const build = /<meta name="painel-build" content="(\d+)">/.exec(index);
assert.ok(build && build[1] > '202612211523', 'painel-build mais novo que o do PR #122');

console.log('home-avisos-antes-calendario: ok');
