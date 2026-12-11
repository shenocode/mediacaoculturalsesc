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
  create table public.profiles (id uuid primary key, role text not null);
  insert into public.profiles values ('00000000-0000-0000-0000-000000000001','supervisao'), ('00000000-0000-0000-0000-000000000002','equipe');
  create function public.is_sup() returns boolean language sql stable security definer set search_path = public as $$
    select coalesce((select role = 'supervisao' from public.profiles where id = auth.uid()), false) $$;
  create function public.is_member() returns boolean language sql stable security definer set search_path = public as $$
    select coalesce((select role in ('supervisao','equipe') from public.profiles where id = auth.uid()), false) $$;
  create table public.docs (path text, id text, data jsonb, updated_at timestamptz, primary key(path,id));
  alter table public.docs enable row level security;
  grant select on public.docs to anon; grant select, insert, update, delete on public.docs to authenticated;
  create policy docs_select on public.docs for select using (public.is_sup() or not (path='agendamentos' and auth.uid() is null));
  create policy docs_write on public.docs for all to authenticated using (public.is_sup() or (public.is_member() and path='agendamentos')) with check (public.is_sup() or (public.is_member() and path='agendamentos'));
  insert into public.docs values ('agendamentos','fixture','{"escola":"Grupo fictício"}',now());
`);
const as = async (role, n = '') => db.exec(`reset role; set test.uid='${n ? `00000000-0000-0000-0000-00000000000${n}` : ''}'; set role ${role};`);
const rows = async (path) => (await db.query('select data from public.docs where path=$1',[path])).rows;
const save = (nome, fone) => db.query('select public.salvar_acomp_agendamento($1,$2,$3)', ['fixture',nome,fone]);
await as('authenticated',1);
await assert.rejects(save('Contato fictício','0000'), {code:'42883'});
assert.deepEqual(await rows('agendsup'), []);
await db.exec('reset role');
await db.exec(await readFile(new URL('../supabase/sql/12_agendsup_supervisao.sql',import.meta.url),'utf8'));
await as('authenticated',1);
await save('Contato fictício','0000');
assert.equal((await rows('agendsup'))[0].data.acompNome,'Contato fictício');
await save('Contato atualizado','1111');
assert.equal((await rows('agendsup'))[0].data.acompFone,'1111');
await as('authenticated',2);
assert.equal((await rows('agendamentos')).length, 1);
assert.deepEqual((await rows('agendamentos'))[0].data,{escola:'Grupo fictício'});
assert.deepEqual(await rows('agendsup'), []);
await assert.rejects(save('Não permitido','2222'), {code:'42501'});
await as('anon');
assert.deepEqual(await rows('agendsup'), []);
await assert.rejects(save('Não permitido','3333'), {code:'42501'});
await as('authenticated',1);
await save('','');
assert.deepEqual(await rows('agendsup'), []);
await db.close();
console.log('PASS: antes da migração, supervisão, equipe, anônimo e limpeza');
