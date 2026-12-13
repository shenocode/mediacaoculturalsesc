import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync('logistica.js','utf8');
const idx=readFileSync('index.html','utf8');
// Título da página antes das seções
assert.match(js,/return '<h2 class=logsec>Gestão dos agendamentos<\/h2>' \+ calendarioHtml\(\)/);
// Botões de mês com setas e cor própria
assert.match(js,/class="btn mn" data-logact=cal-mes data-dir=-1 aria-label="Mês anterior" title="Mês anterior">←</);
assert.match(js,/class="btn mn" data-logact=cal-mes data-dir=1 aria-label="Próximo mês" title="Próximo mês">→</);
assert.match(js,/\.btn\.mn\{background:#c4301b/);
// Compartilhar link: submenu com copiar e WhatsApp
assert.match(js,/data-logact=compartilhar/);
assert.match(js,/data-sharewa/);
assert.match(js,/wa\.me\/\?text=/);
assert.match(js,/act === 'compartilhar'/);
assert.match(js,/Copiar link<\/button>/);
// Busca: data primeiro, ordem crescente, filtro por status
assert.match(idx,/<b>\$\{fd\(i\.data\)\}/);
assert.match(idx,/String\(x\.data\|\|''\)\.localeCompare\(String\(y\.data/);
assert.match(idx,/id=agqst/);
assert.match(idx,/!stF\|\|\(i\.status\|\|'Agendado'\)===stF/);
assert.match(idx,/e\.target\.id=='agqst'\)draw\('agendamentos'\)/);
console.log('PASS: Gestão lote 1 — título, setas de mês, compartilhar link, busca com data primeiro, crescente e filtro por status.');
