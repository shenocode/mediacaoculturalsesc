import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const h=readFileSync('index.html','utf8');
const cfg=readFileSync('config.js','utf8');
const start=h.indexOf('const eventosEquipeAtivos='),end=h.indexOf('const camposSoGrupo=',start);
const helpers=h.slice(start,end);
const scope=(MEMBER,GESTOR_AG,active)=>({MEMBER,GESTOR_AG,canArea:()=>MEMBER||GESTOR_AG,window:{PAINEL_CONFIG:{EVENTOS_EQUIPE_ATIVOS:active}},evento:{categoriaEvento:'equipe',bloqueiaGrupos:false}});
for(const [member,gestor,active,show,editEvent,editVisit] of [
  [true,false,true,true,true,true],[false,true,true,false,false,true],
  [false,false,true,false,false,false],[true,false,false,false,true,true],
]){
  const result=runInNewContext(helpers+`\n[camposEventoEquipe(evento),podeEditarItemAg(evento),podeEditarItemAg({})]`,scope(member,gestor,active));
  assert.equal(result[0].includes('Evento interno'),show);
  if(show)assert.match(result[0],/<option value=nao selected>/);
  assert.equal(result[1],editEvent);assert.equal(result[2],editVisit);
}
assert.match(cfg,/EVENTOS_EQUIPE_ATIVOS: true/);
assert.match(h,/config\.js\?v=6/);
assert.match(h,/if\(eventoEquipe\(i\)&&!podeEditarEventoEquipe\(\)\)\{/);
assert.match(h,/data-bk="\$\{esc\(i.id\)\}" type=button>Ver evento/);
console.log('PASS: Equipe e Supervisão editam eventos; Agendamentos consulta o evento e continua editando visitas.');
