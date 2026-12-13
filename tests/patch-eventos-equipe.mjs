import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const full=readFileSync('supabase/functions/logistica-visita/index.ts','utf8');
const additions=[
  '\n  categoriaEvento?: "equipe" | "grupo";\n  bloqueiaGrupos?: boolean;',
  '\n    categoriaEvento: d.categoriaEvento === "equipe" ? "equipe" : "grupo",\n    bloqueiaGrupos: d.bloqueiaGrupos !== false,',
  '\n  if (v.categoriaEvento === "equipe" && v.bloqueiaGrupos === false) return false;',
];
const base=additions.reduce((s,delta)=>{assert.equal(s.split(delta).length,2);return s.replace(delta,'');},full);
const tmp=mkdtempSync(join(tmpdir(),'eventos-equipe-'));
try {
  const input=join(tmp,'index.ts');
  const run=source=>{writeFileSync(input,source);return spawnSync(process.execPath,['supabase/ops/patch-eventos-equipe.mjs',input],{encoding:'utf8'});};
  let r=run(base);assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,full);
  r=run(full);assert.notEqual(r.status,0);assert.equal(r.stdout,'');
  r=run(base.replace('erroAgenda || !Array.isArray(rows)','false'));assert.notEqual(r.status,0);assert.equal(r.stdout,'');
} finally {rmSync(tmp,{recursive:true,force:true});}
console.log('PASS: delta isolado e sem sobrescrever a proteção de leitura.');
