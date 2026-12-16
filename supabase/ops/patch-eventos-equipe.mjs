// Aplica somente a regra de disponibilidade a uma cópia da função publicada.
// Não acessa Supabase, não grava o arquivo de origem e não faz deploy.
import { readFileSync } from 'node:fs';
const file = process.argv[2];
if (!file) throw Error('Informe o arquivo index.ts da função publicada.');
let code = readFileSync(file, 'utf8');
if (code.includes('bloqueiaGrupos')) throw Error('O arquivo de origem já contém a regra ou precisa ser revisado.');
const changes = [
 ['  logisticaPendente: boolean;', '\n  categoriaEvento?: "equipe" | "grupo";\n  bloqueiaGrupos?: boolean;'],
 ['    logisticaPendente: d.logisticaPendente === true,', '\n    categoriaEvento: d.categoriaEvento === "equipe" ? "equipe" : "grupo",\n    bloqueiaGrupos: d.bloqueiaGrupos !== false,'],
 ['  if (!ocupa(v)) return false;', '\n  if (v.categoriaEvento === "equipe" && v.bloqueiaGrupos === false) return false;'],
];
for (const [before, after] of changes) {
  if (code.split(before).length !== 2) throw Error('Trecho da versão publicada não confere: ' + before);
  code = code.replace(before, before + after);
}
// Esta etapa não adiciona nem reescreve a proteção de leitura da função servida.
// A implantação do formulário público já a exige e revogou a rota antiga.
const guardas = [
 'const { data: cfgRow, error: erroConfig }',
 'const { data: rows, error: erroAgenda }',
 'if ((abrirPublico || acao === "viaveis" || acao === "enviar") && (erroConfig || erroAgenda || !Array.isArray(rows)))',
];
for (const guarda of guardas) {
  if (!code.includes(guarda)) throw Error('A versão publicada não tem a proteção de leitura esperada: ' + guarda);
}
process.stdout.write(code);
