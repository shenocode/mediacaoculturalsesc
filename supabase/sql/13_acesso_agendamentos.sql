-- Perfil limitado: não cria nem altera contas. Atribuição somente após aprovação separada.
begin;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('supervisao','equipe','pendente','agendamentos'));

create or replace function public.is_agendamentos() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from public.profiles where id = auth.uid() and role = 'agendamentos');
$$;
revoke all on function public.is_agendamentos() from public;
grant execute on function public.is_agendamentos() to anon, authenticated;

-- A leitura de fichas comuns usa uma lista explícita de campos. Novos campos
-- no documento original não aparecem automaticamente para o perfil limitado.
create or replace function public.agendamentos_consulta()
returns table(id text, data jsonb)
language sql stable security definer set search_path = '' as $$
  select d.id::text, jsonb_strip_nulls(jsonb_build_object(
    'escola',d.data->'escola','data',d.data->'data','hora',d.data->'hora','fim',d.data->'fim',
    'status',d.data->'status','alunos',d.data->'alunos','mediador',d.data->'mediador',
    'transporte',d.data->'transporte','estendida',d.data->'estendida'))
  from public.docs d where d.path = 'agendamentos' and public.is_agendamentos();
$$;
revoke all on function public.agendamentos_consulta() from public, anon;
grant execute on function public.agendamentos_consulta() to authenticated;

-- O papel limitado usa a mesma regra de consulta do público nas demais áreas.
-- Sem acesso direto à carga de agendamentos; protege também agendsup se o SQL
-- do PR #59 ainda não tiver sido ativado.
drop policy if exists docs_agendamentos_leitura on public.docs;
create policy docs_agendamentos_leitura on public.docs as restrictive for select using (
  (path <> 'agendsup' or public.is_sup()) and
  (not public.is_agendamentos() or (
    path not in ('agendamentos','notas','inscricoes')
    and not (path = 'destaques' and coalesce(data->>'oculto','') like 'Oculto%')
    and not (path = 'ideias' and coalesce(data->>'status','') in ('Rascunho','Nova'))
  ))
);
-- Nenhuma escrita direta de documentos para o papel limitado. Os formulários
-- abertos ao público continuam usando as mesmas funções públicas.
drop policy if exists docs_agendamentos_inserir on public.docs;
create policy docs_agendamentos_inserir on public.docs as restrictive for insert to authenticated with check (not public.is_agendamentos());
drop policy if exists docs_agendamentos_atualizar on public.docs;
create policy docs_agendamentos_atualizar on public.docs as restrictive for update to authenticated using (not public.is_agendamentos()) with check (not public.is_agendamentos());
drop policy if exists docs_agendamentos_excluir on public.docs;
create policy docs_agendamentos_excluir on public.docs as restrictive for delete to authenticated using (not public.is_agendamentos());
commit;
