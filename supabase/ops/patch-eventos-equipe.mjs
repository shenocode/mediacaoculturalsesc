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
const leituras = [
 ['const { data: cfgRow } = await admin.from', 'const { data: cfgRow, error: erroConfig } = await admin.from'],
 ['const { data: rows } = await admin.from("docs").select("id,data").eq("path", "agendamentos").limit(5000)', 'const { data: rows, error: erroAgenda } = await admin.from("docs").select("id,data").eq("path", "agendamentos").limit(5000)'],
 ['  const visitas = (rows || [])', '  if (erroConfig || erroAgenda || !Array.isArray(rows)) {\n    return json({ error: "A agenda está indisponível agora. Não foi possível conferir os horários." }, 503);\n  }\n  const visitas = (rows || [])'],
];
for (const [before, after] of leituras) {
  if (code.split(before).length !== 2) throw Error('A versão da leitura da agenda precisa ser revista: ' + before);
  code = code.replace(before, after);
}
process.stdout.write(code);
