import assert from 'node:assert';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../logistica.js', import.meta.url), 'utf8');
assert.match(src, /TITULO_FORM_PADRAO = 'Pedir uma visita'/);
assert.match(src, /agendamentoexposicao\.piracicaba@sescsp\.org\.br/);
assert.match(src, /id=logtexto/);
assert.ok(src.indexOf('Texto do formulário de agendamento') < src.indexOf('Ônibus e horários de visita'));
// renderer: extrai e testa escape + negrito + tópico + e-mail
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fn = src.match(/function inlineTexto[\s\S]*?\n  function cfgAtual/)[0].replace(/\n  function cfgAtual$/,'');
const textoFormHtml = new Function('esc','TEXTO_FORM_PADRAO', fn + '; return textoFormHtml;')(esc, '# Padrão');
const html = textoFormHtml('# Título <script>\n\n**Atenção:** oi\n\n## Infos:\n\n- **Transporte:** fale a@b.com.br');
assert.ok(!html.includes('<script>'));
assert.match(html, /<h3>Título &lt;script&gt;<\/h3>/);
assert.match(html, /<strong>Atenção:<\/strong>/);
assert.match(html, /<li><strong>Transporte:<\/strong> fale <a href="mailto:a@b\.com\.br">/);
assert.match(textoFormHtml(''), /<h3>Padrão<\/h3>/);
console.log('texto-formulario OK');
