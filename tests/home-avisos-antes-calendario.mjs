import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

// Nova ordem vale no desktop e no mobile: quadro de avisos primeiro,
// calendário de agendamento logo depois (regra global, fora de media query).
assert.ok(index.includes('.hgrid>.hc.avisos{order:-2}.hm .hgrid>.hc.calh{order:-1}'),
  'avisos (order -2) antes do calendário (order -1) no desktop e no mobile');

// Layout preservado: grade no desktop, coluna no mobile.
assert.ok(index.includes('.hgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin:12px 0}'),
  'desktop: grade da Home inalterada');
assert.ok(index.includes('@media(max-width:700px){.hgrid{display:flex;flex-direction:column}'),
  'mobile: Home em coluna');

// Post-its do PR #122 preservados (2 colunas no celular, fonte maior).
assert.ok(index.includes('.avm-notes{grid-template-columns:repeat(2,minmax(0,1fr))'),
  'post-its em 2 colunas no celular (PR #122)');
assert.ok(index.includes('.pit p{font-size:16px}'), 'fonte dos post-its no mobile (PR #122)');

// Links dentro dos avisos viram clicáveis (nova aba), com o restante escapado.
assert.ok(index.includes('<p>${avisoHtml(t)}</p>'), 'post-it renderiza com avisoHtml');
assert.ok(index.includes('.pit a{color:#1a4f9c;text-decoration:underline;overflow-wrap:anywhere;cursor:pointer}'),
  'link do post-it sublinhado e com quebra de link longo');
// O arraste do post-it já ignora cliques em links.
assert.ok(index.includes("e.target.closest('button,a,input,textarea,label')"),
  'clique no link não dispara arraste do post-it');

const esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linha = index.split('\n').find(l => l.startsWith('function avisoHtml('));
assert.ok(linha, 'função avisoHtml existe');
const avisoHtml = new Function('esc', linha + '; return avisoHtml;')(esc);

assert.equal(
  avisoHtml('Planilha: https://drive.google.com/file/d/abc/view?usp=sharing fim'),
  'Planilha: <a href="https://drive.google.com/file/d/abc/view?usp=sharing" target="_blank" rel="noopener">https://drive.google.com/file/d/abc/view?usp=sharing</a> fim');
assert.equal(
  avisoHtml('Veja (https://exemplo.com/doc).'),
  'Veja (<a href="https://exemplo.com/doc" target="_blank" rel="noopener">https://exemplo.com/doc</a>).');
assert.equal(
  avisoHtml('<script>alert(1)</script> sem link'),
  '&lt;script&gt;alert(1)&lt;/script&gt; sem link',
  'HTML do aviso é escapado, não injetado');
assert.equal(
  avisoHtml('a & b http://exemplo.com/?x=1&y=2'),
  'a &amp; b <a href="http://exemplo.com/?x=1&amp;y=2" target="_blank" rel="noopener">http://exemplo.com/?x=1&amp;y=2</a>');

// Carimbo de build atualizado para a proteção contra cache (PR #121).
const build = /<meta name="painel-build" content="(\d+)">/.exec(index);
assert.ok(build && build[1] > '202612221048', 'painel-build mais novo que o anterior do PR #123');

console.log('home-avisos-antes-calendario: ok');
