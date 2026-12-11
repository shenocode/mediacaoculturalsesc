// In a scratch directory: npm install @electric-sql/pglite
// Run with Node from a checkout that can resolve that package.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated;
  create schema auth; grant usage on schema auth to public;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
  create table public.profiles (id uuid primary key, role text not null check (role in ('supervisao','equipe','pendente')));
  insert into public.profiles values ('00000000-0000-0000-0000-000000000001','supervisao'), ('00000000-0000-0000-0000-000000000002','equipe');
  create function public.is_sup() returns boolean language sql stable security definer set search_path = public as $$
    select coalesce((select role = 'supervisao' from public.profiles where id = auth.uid()), false) $$;
  create function public.is_member() returns boolean language sql stable security definer set search_path = public as $$
    select coalesce((select role in ('supervisao','equipe') from public.profiles where id = auth.uid()), false) $$;
  create table public.docs (path text, id text, data jsonb, updated_at timestamptz, primary key(path,id));
  alter table public.docs enable row level security;
  grant select on public.docs to anon; grant select, insert, update, delete on public.docs to authenticated;
  create policy docs_select on public.docs for select using (public.is_sup() or (
    path not in ('notas','inscricoes')
    and not (path='agendamentos' and auth.uid() is null)
    and not (path='destaques' and coalesce(data->>'oculto','') like 'Oculto%')
    and not (path='ideias' and coalesce(data->>'status','') in ('Rascunho','Nova') and coalesce(data->>'uid','') <> coalesce(auth.uid()::text,''))));
  create table public.user_docs (owner uuid, data text);
  alter table public.user_docs enable row level security;
  grant select,insert on public.user_docs to authenticated;
  create policy user_docs_all on public.user_docs for all using (owner=auth.uid() and public.is_member());
  create policy docs_write on public.docs for all to authenticated using (public.is_sup() or (public.is_member() and path='agendamentos')) with check (public.is_sup() or (public.is_member() and path='agendamentos'));
  insert into public.docs values ('agendamentos','fixture','{"escola":"Grupo fictício","status":"Solicitado","estendida":true,"contato":"dado enviado pela escola","obs":"dado enviado pela escola"}',now());
  insert into public.docs values ('agendamentos','legado','{"acompNome":"campo legado não permitido"}',now());
  insert into public.docs values ('agendsup','fixture','{"acompNome":"somente supervisão","acompFone":"0000"}',now()), ('notas','privada','{}',now()), ('inscricoes','privada','{}',now()), ('obras','publica','{}',now()), ('ideias','draft','{"status":"Rascunho","uid":"00000000-0000-0000-0000-000000000003"}',now());
`);
const as = async (role, n = '') => db.exec(`reset role; set test.uid='${n ? `00000000-0000-0000-0000-00000000000${n}` : ''}'; set role ${role};`);
const rows = async (path) => (await db.query('select data from public.docs where path=$1',[path])).rows;
const apply = (file) => readFile(new URL('../'+file,import.meta.url),'utf8').then(sql=>db.exec(sql));
await apply('10_agenda_publica.sql');
await assert.rejects(apply('supabase/sql/13_acesso_agendamentos.sql'), /Aplique primeiro/);
await db.exec('rollback');
await apply('supabase/sql/12_agendsup_supervisao.sql');
await apply('supabase/sql/13_acesso_agendamentos.sql');
await db.exec(`insert into public.profiles values ('00000000-0000-0000-0000-000000000003','agendamentos');
  insert into public.user_docs values ('00000000-0000-0000-0000-000000000003','não público');`);
await as('authenticated',3);
assert.deepEqual(await rows('agendamentos'),[{data:{escola:'Grupo fictício',status:'Solicitado',estendida:true,contato:'dado enviado pela escola',obs:'dado enviado pela escola'}}]);
for(const path of ['agendsup','notas','inscricoes','ideias']) assert.deepEqual(await rows(path),[],path);
assert.equal((await rows('obras')).length,1);
assert.deepEqual((await db.query('select * from public.user_docs')).rows,[]);
await db.query(`insert into public.docs values ('agendamentos','nova','{"status":"Agendado"}',now())`);
for(const state of ['Confirmado','Cancelado']) assert.equal((await db.query("update public.docs set data=jsonb_set(data,'{status}',to_jsonb($1::text)) where path='agendamentos' and id='nova' returning id",[state])).rows.length,1);
assert.equal((await db.query("delete from public.docs where path='agendamentos' and id='nova' returning id")).rows.length,1);
assert.equal((await db.query("update public.docs set data='{}' where path='agendamentos' and id='legado' returning id")).rows.length,0);
assert.equal((await db.query("delete from public.docs where path='obras' returning id")).rows.length,0);
for(const path of ['obras','config','agendsup','inscricoes','notas']) await assert.rejects(db.query("insert into public.docs values ($1,'bloqueado','{}',now())",[path]),{code:'42501'});
await assert.rejects(db.query(`update public.docs set data=data || '{"acompFone":"0000"}'::jsonb where path='agendamentos' and id='fixture'`),{code:'42501'});
assert.deepEqual((await db.query("select * from public.agenda_publica() where id = 'fixture'")).rows,[]);
await as('anon');
assert.deepEqual(await rows('agendamentos'),[]);
assert.deepEqual(await rows('agendsup'),[]);
await as('authenticated',2);
assert.equal((await rows('agendamentos')).length,2);
assert.deepEqual(await rows('agendsup'),[]);
assert.equal((await db.query("update public.docs set data=data where path='agendamentos' returning id")).rows.length,2);
await as('authenticated',1);
assert.equal((await rows('agendsup'))[0].data.acompFone,'0000');
const contato=async (id='fixture') => (await db.query('select public.contato_acomp_agendamento($1) as contato',[id])).rows[0].contato;
const editar=(id='fixture', nome='Acompanhante',fone='9999')=>db.query('select public.salvar_acomp_agendamento($1,$2,$3)',[id,nome,fone]);
await as('anon');
await assert.rejects(contato(),{code:'42501'});
await assert.rejects(editar(),{code:'42501'});
await as('authenticated',2);
await assert.rejects(contato(),{code:'42501'});
await assert.rejects(editar(),{code:'42501'});
await as('authenticated',3);
assert.deepEqual(await contato(),{acompNome:'somente supervisão',acompFone:'0000'});
assert.equal(await contato('inexistente'),null);
await assert.rejects(editar('inexistente'),/Agendamento não encontrado/);
await editar();
assert.equal((await contato()).acompFone,'9999');
assert.deepEqual(await rows('agendsup'),[]);
assert.ok(!(await rows('agendamentos'))[0].data.acompFone);
await editar('fixture','','');
assert.equal(await contato(),null);
await as('authenticated',1);
await db.query("select public.salvar_acomp_agendamento('fixture','Contato','1234')");
assert.equal((await rows('agendsup'))[0].data.acompFone,'1234');
await as('authenticated',3);
assert.equal((await db.query("delete from public.docs where path='agendamentos' and id='fixture' returning id")).rows.length,1);
await as('authenticated',1);
assert.deepEqual(await rows('agendsup'),[]);
await db.close();
console.log('PASS: leitura e gestão de Agendamentos; áreas públicas; contato privado e demais papéis preservados.');
