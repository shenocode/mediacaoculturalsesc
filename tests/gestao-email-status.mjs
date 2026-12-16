import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const idx=readFileSync('index.html','utf8');
const log=readFileSync('logistica.js','utf8');
// Status: Confirmado e A conferir não existem mais nas telas (decisão da supervisão); seguem ocupando até a migração.
assert.match(idx,/st:\['Solicitado','Agendado','Realizado','Cancelado'\]/);
assert.match(log,/var OCUPA = \{ Solicitado: 1, Agendado: 1, Confirmado: 1, Realizado: 1, 'A conferir': 1 \};/);
// Janela de transição: Confirmado fora das telas, mas ainda bloqueando até a migração remapear.
assert.match(idx,/st:\['Solicitado','Agendado','Realizado','Cancelado'\]/);
assert.ok(!idx.includes("st:['Solicitado','Agendado','Confirmado'"),'Confirmado fora do seletor');
for(const t of ['Confirmado','OFICIO_ATIVO','enviarOficioConfirmacao','vaiConfirmar']) assert.ok(!idx.includes(t),t);
assert.doesNotMatch(log,/d\.status === 'Confirmado'/,'regra da estendida não usa mais Confirmado');
// Visita estendida: a saída do Sesc passa a ser exigida para marcar Agendado.
assert.match(log,/d\.status === 'Agendado' && \(r\.pendente \|\| r\.extensaoPendente\)\) return 'Defina a saída do Sesc antes de agendar a visita estendida\.'/);
assert.match(idx,/st==='Agendado'&&item\.estendida/);
// Importação de documentos: grava Solicitado e vive dentro da área do desenvolvedor.
assert.ok(!idx.includes("status:'A conferir'"),'importação não grava mais A conferir');
assert.match(idx,/status:'Solicitado',ts:Date\.now\(\)/);
assert.ok(log.indexOf('id=logdev')<log.indexOf('id=agdoc'),'importação dentro da área do desenvolvedor');
assert.ok(log.indexOf('id=agdoc')<log.indexOf('</details></section>'),'importação antes do fim da área');
assert.doesNotMatch(log,/com status <b>A conferir<\/b>/);
// Configuração de e-mail agora vive dentro da área do desenvolvedor.
assert.ok(log.indexOf('id=logdev')<log.indexOf('id=logmail'),'logmail dentro da área do desenvolvedor');
assert.equal((log.match(/E-mail das solicitações/g)||[]).length,1);
assert.ok(log.indexOf('id=logmail')<log.indexOf('</details></section>'),'logmail antes do fim da área');
// O formulário continua sendo alimentado pelo mesmo carregamento (sem mudança de envio).
assert.match(log,/document\.getElementById\('logmail'\)/);
// Legenda fiel ao efeito real: remetente e contato nos envios à escola; aviso interno tem caixa própria.
assert.match(log,/Se o aviso interno de novas solicitações .* for desativado, esse aviso volta a chegar no e-mail abaixo\./);
assert.doesNotMatch(log,/O e-mail abaixo recebe as solicitações\./);
// Migração de transição existe e só remapeia Confirmado.
const mig=readFileSync('supabase/sql/17_agendamentos_status_confirmado.sql','utf8');
assert.match(mig,/data->>'status' = 'Confirmado'/);
assert.match(mig,/data->>'status' = 'A conferir'/);
// Versão de cache atualizada.
assert.match(idx,/logistica\.js\?v=\d+/);
// Destinatários do aviso interno: só leitura, ao vivo, restrito à supervisão, sem endereço no bundle.
const mig18=readFileSync('supabase/sql/18_aviso_interno_consulta.sql','utf8');
assert.match(mig18,/aviso_interno_visita_consulta/);
assert.match(mig18,/is distinct from 'supervisao'/);
assert.doesNotMatch(mig18,/@/,'migração não carrega endereços');
const shim=readFileSync('supabase-shim.js','utf8');
assert.match(shim,/painelAvisoInternoConsulta/);
for(const [file,f] of [['index.html',idx],['logistica.js',log],['supabase-shim.js',shim]]){
  const anterior=execFileSync('git',['show','origin/main:'+file],{encoding:'utf8'});
  assert.equal(f.split('agendamentoexposicao.piracicaba').length,anterior.split('agendamentoexposicao.piracicaba').length,'não adicionar endereço de aviso ao bundle');
}
for(const f of [log,shim]) assert.ok(!/shero[^\s@]*@gmail/.test(f),'Gmail pessoal fora dos arquivos novos');
assert.ok(idx.split('sherocha03@gmail.com').length-1 <= 1,'Gmail pessoal: só a ocorrência pré-existente');
assert.match(log,/Aviso interno de novas solicitações/);
assert.match(log,/<b>Para:<\/b>/);
assert.match(log,/<b>Cc:<\/b>/);
assert.match(log,/Só consulta/);
// Sem fallback enganoso: a lista só aparece com dados lidos; caso contrário mostra indisponível.
assert.match(log,/if \(!r \|\| !r\.para \|\| !r\.cc\) \{ msg\.textContent = 'A consulta da configuração ainda não está disponível aqui\.'/);
assert.doesNotMatch(log,/avisopara.*REMETENTE/);
console.log('PASS: e-mail e importação na área do desenvolvedor; Confirmado e A conferir fora das telas e ocupando até a migração; migração pronta.');
