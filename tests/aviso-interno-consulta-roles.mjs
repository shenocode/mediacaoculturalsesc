// Acesso à consulta do aviso interno (migração 18): anon, comum, limitada e supervisão.
// In a scratch directory: npm install @electric-sql/pglite
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; grant usage on schema auth to public;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
  create table public.profiles (id uuid primary key, role text not null);
  insert into public.profiles values
    ('00000000-0000-0000-0000-000000000001','supervisao'),
    ('00000000-0000-0000-0000-000000000002','equipe'),
    ('00000000-0000-0000-0000-000000000003','agendamentos'),
    ('00000000-0000-0000-0000-000000000004','pendente');
  create table public.painel_secrets (k text primary key, v text);
  insert into public.painel_secrets values ('visita_aviso_interno_v2',
    '{"ativo":true,"de":"sesc@exemplo-ficticio.test","para":"agendamentos@exemplo-ficticio.test","cc":"copia@exemplo-ficticio.test"}');
  create table public.docs (path text, id text, data jsonb, updated_at timestamptz, primary key(path,id));
`);
const as = async (role, n = '') => db.exec(`reset role; set test.uid='${n ? `00000000-0000-0000-0000-00000000000${n}` : ''}'; set role ${role};`);
const apply = (file) => readFile(new URL('../'+file,import.meta.url),'utf8').then(sql=>db.exec(sql));
await apply('supabase/sql/14_aviso_interno_visita.sql');
await apply('supabase/sql/18_aviso_interno_consulta.sql');
const consulta = async () => (await db.query('select public.aviso_interno_visita_consulta() as r')).rows[0].r;
const envio = async () => (await db.query('select public.aviso_interno_visita() as r')).rows[0].r;

// Sem login: nenhuma das duas funções é alcançável, e a tabela de segredos fica fechada.
await as('anon');
await assert.rejects(consulta, {code:'42501'});
await assert.rejects(envio, {code:'42501'});
await assert.rejects(db.query("select * from public.painel_secrets"), {code:'42501'});

// Usuária comum (equipe) e conta limitada (agendamentos): consulta devolve vazio; função de envio continua fechada.
for (const n of ['2','3','4']) {
  await as('authenticated', n);
  assert.deepEqual(await consulta(), {}, 'papel sem supervisão não lê a configuração');
  await assert.rejects(envio, {code:'42501'}, 'função usada pelo envio continua só do backend');
  await assert.rejects(db.query("select * from public.painel_secrets"), {code:'42501'});
}

// Autenticado sem perfil: vazio também.
await as('authenticated', '9');
assert.deepEqual(await consulta(), {});

// Supervisão: lê exatamente os campos da mesma linha que o envio usa.
await as('authenticated', '1');
const r = await consulta();
assert.equal(r.de, 'sesc@exemplo-ficticio.test');
assert.equal(r.para, 'agendamentos@exemplo-ficticio.test');
assert.equal(r.cc, 'copia@exemplo-ficticio.test');
assert.equal(r.ativo, true);
await assert.rejects(envio, {code:'42501'}, 'mesmo a supervisão não chama a função do backend');
console.log('PASS: consulta do aviso interno restrita à supervisão; envio e segredos fechados; sem login sem acesso.');
