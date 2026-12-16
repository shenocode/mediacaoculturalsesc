import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync('oficio-download.js','utf8'), idx=readFileSync('index.html','utf8');
const ctx={TextEncoder};runInNewContext(js,ctx);
const v={id:'fixture',data:'2027-01-05',escola:'Grupo ficticio',alunos:'36',serie:'11 a 13 anos',resp:'Pessoa responsavel de teste',hora:'13:00',fim:'14:30',status:'Agendado',transporte:'Ônibus do Sesc',embarques:[{endereco:'Estrada local km 5',hora:'12:10'}],embSesc:'14:40',visitaAcompNome:'CONTATOSIGILOSO',obs:'NOTASINTERNAS',pcd:'DADOSMEDICOS',motoristaContato:'CONTATODOMOTORISTA',voltaLimite:'17:59',email:'EXTRANAOAPROVADO'};
const pdf=(x,previa)=>new TextDecoder().decode(ctx.OficioDownload.pdf(x,previa));
const um=pdf([v]);assert.match(um,/05\/01\/2027/);assert.match(um,/12:10/);assert.match(um,/14:40/);assert.match(um,/\/Count 1/);
assert.doesNotMatch(um,/CONTATOSIGILOSO|NOTASINTERNAS|EXTRANAOAPROVADO|DADOSMEDICOS|CONTATODOMOTORISTA|17:59/);
assert.match(um,/agendamentoexposicao\.piracicaba@sescsp\.org\.br/);assert.match(um,/202 668 Tm/);
assert.match(um,/\/Subtype \/Image \/Width 160 \/Height 80/);
assert.match(um,/\[\/ASCIIHexDecode \/FlateDecode\]/);
assert.match(um,/\/XObject << \/Im1 /);
assert.match(um,/q 52 0 0 26 53 660 cm \/Im1 Do Q/);assert.match(um,/Assinatura \| Sesc Piracicaba/);assert.match(um,/Grupo ficticio/);assert.match(um,/Total de pessoas: 36/);assert.match(um,/11 a 13 anos/);assert.match(um,/Pessoa responsavel de teste/);
assert.doesNotMatch(pdf([{...v,alunos:'',resp:'',serie:''}]),/Total de pessoas:|chega com o grupo:/);
assert.match(pdf([v,{...v,transporte:'Transporte próprio'}]),/\/Count 2/);
for(const status of ['Solicitado','Confirmado','Cancelado','Realizado']) assert.throws(()=>pdf([{...v,status}]),/Agendado/);
for(const change of [{embSesc:''},{logisticaPendente:true},{extensaoPendente:true},{embarques:[{hora:'12:10'}]}]) assert.throws(()=>pdf([{...v,...change}]),/Confira endereço/);
assert.throws(()=>pdf([]),/Selecione/);
assert.match(idx,/const podeOficio=!!isEd&&canArea\('agendamentos'\)&&stF==='Agendado'/);
assert.match(idx,/isEd&&i.status==='Agendado'&&!eventoEquipe\(i\)\?` <button type=button class="btn g" data-oficio-id/);
assert.match(idx,/if\(!isEd\|\|!canArea\('agendamentos'\)\|\|!window.OficioDownload\)return/);
assert.ok(idx.includes("querySelectorAll('[data-oficio-item]:checked')"));
assert.doesNotMatch(js,/fetch\(|XMLHttpRequest|mailto:/);
const semMarca=pdf([v],false);
assert.doesNotMatch(semMarca,/PR\\311VIA PARA REVIS/);
assert.match(semMarca,/202 694 Tm/);
assert.match(semMarca,/q 52 0 0 26 53 686 cm \/Im1 Do Q/);
assert.match(semMarca,/Of\\355cio de confirma/);
assert.match(semMarca,/agendamentoexposicao\.piracicaba@sescsp\.org\.br/);
console.log('PASS: ofício individual e em lote, Agendado salvo, Supervisão e itinerário confirmado; sem e-mail ou dados não aprovados.');

// As caixas de seleção continuam ligadas aos rótulos e só aparecem em Agendado.
const draw = idx.match(/^function drawAg.*$/m)[0];
const list = {innerHTML:''}, search = {value:''}, filter = {value:'Agendado'};
const scope = {list, row:v, GESTOR_AG:false, isEd:true, canArea:()=>true,
  $:s=>({'#agq':search,'#agqst':filter}[s]), agLinha:()=>'', esc:String, eventoEquipe:i=>i?.categoriaEvento==='equipe', podeEditarItemAg:()=>true,
  CFG:{agendamentos:{st:['Solicitado','Agendado','Realizado','Cancelado']}}};
runInNewContext(draw+'\ndrawAg(list,[row]);',scope);
assert.match(list.innerHTML,/<label class=oficio-check><input type=checkbox data-oficio-todos><span>Selecionar todos os resultados<\/span><\/label>/);
assert.match(list.innerHTML,/<label class=oficio-check><input type=checkbox data-oficio-item="fixture"><span>Selecionar ofício<\/span><\/label>/);
filter.value='Realizado';
runInNewContext(draw+'\ndrawAg(list,[{...row,status:"Realizado"}]);',scope);
assert.doesNotMatch(list.innerHTML,/data-oficio-(todos|item|lote)/);

// Limpar só a busca, mantendo o filtro de status e devolvendo o foco.
assert.match(idx, /<button type=button class=agqclear id=agqclear aria-label="Limpar a pesquisa"/);
let draws=0, focuses=0;
search.value='SENAC'; filter.value='Agendado'; search.focus=()=>focuses++;
Object.assign(scope,{draw:area=>{assert.equal(area,'agendamentos');draws++;}});
runInNewContext(idx.match(/^function agBuscar.*$/m)[0]+'\n'+idx.match(/^function agLimparBusca.*$/m)[0]+'\nagLimparBusca();',scope);
assert.equal(search.value,''); assert.equal(filter.value,'Agendado');
assert.equal(draws,1); assert.equal(focuses,1);
