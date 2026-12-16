// Acrescenta só a consulta interna a uma cópia da função publicada. Não grava nem publica.
import { readFileSync } from 'node:fs';
const file = process.argv[2];
if (!file) throw Error('Informe uma cópia da função atualmente publicada.');
const base = readFileSync(file, 'utf8');
const reviewed = readFileSync(new URL('../functions/logistica-visita/index.ts', import.meta.url), 'utf8');
const marker = '  // Consulta da equipe, sem gravação.';
const anchor = '  if (acao === "enviar" || acao === "viaveis") {';
const inicio = reviewed.indexOf(marker);
const fim = reviewed.indexOf(anchor, inicio);
if (inicio < 0 || fim <= inicio || base.includes('"dispon_manual"') || base.split(anchor).length !== 2) throw Error('A versão precisa de revisão antes de receber esta mudança.');
if (!/JANELA_PUBLICA_MIN\s*=\s*90/.test(base) || !/calcularUm\([^]*?durJanela\s*=/.test(base) || !/function ocupaHorario\(/.test(base) || !base.includes('const acaoPedido = texto(body.acao, 20);')) throw Error('O motor publicado não corresponde ao revisado. Não aplique o patch automaticamente.');
process.stdout.write(base.replace(anchor, reviewed.slice(inicio, fim) + anchor));
