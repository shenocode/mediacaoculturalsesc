-- Perfil limitado. Não cria contas, não muda papéis de pessoas existentes.
begin;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('supervisao','equipe','pendente','agendamentos'));

create or replace function public.is_agendamentos() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from public.profiles where id = auth.uid() and role = 'agendamentos');
$$;
revoke all on function public.is_agendamentos() from public;
grant execute on function public.is_agendamentos() to anon, authenticated;

-- Não expor nem mudar uma ficha excepcional que ainda contenha campos privados
-- no documento principal. Os campos novos de acompanhante ficam em agendsup.
drop policy if exists docs_agendamentos_leitura on public.docs;
create policy docs_agendamentos_leitura on public.docs as restrictive for select using (
  (path <> 'agendsup' or public.is_sup()) and
  (not public.is_agendamentos() or (
    path not in ('notas','inscricoes')
    and not (path = 'agendamentos' and data ?| array['acompNome','acompFone'])
    and not (path = 'destaques' and coalesce(data->>'oculto','') like 'Oculto%')
    and not (path = 'ideias' and coalesce(data->>'status','') in ('Rascunho','Nova'))
  ))
);

drop policy if exists docs_agendamentos_inserir on public.docs;
create policy docs_agendamentos_inserir on public.docs as restrictive for insert to authenticated with check (
  not public.is_agendamentos() or (path='agendamentos' and not (data ?| array['acompNome','acompFone']))
);
drop policy if exists docs_agendamentos_atualizar on public.docs;
create policy docs_agendamentos_atualizar on public.docs as restrictive for update to authenticated using (
  not public.is_agendamentos() or path='agendamentos'
) with check (
  not public.is_agendamentos() or (path='agendamentos' and not (data ?| array['acompNome','acompFone']))
);
drop policy if exists docs_agendamentos_excluir on public.docs;
create policy docs_agendamentos_excluir on public.docs as restrictive for delete to authenticated using (
  not public.is_agendamentos() or path='agendamentos'
);
drop policy if exists docs_agendamentos_gerir on public.docs;
create policy docs_agendamentos_gerir on public.docs for all to authenticated
using (path='agendamentos' and public.is_agendamentos())
with check (path='agendamentos' and public.is_agendamentos());

-- Remove, junto com a visita excluída, o contato privado vinculado ao seu ID.
-- A função é para o gatilho, não oferece acesso aos dados de acompanhamento.
create or replace function public.limpar_acomp_agendamento() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.docs where path = 'agendsup' and id = old.id;
  return old;
end;
$$;
revoke all on function public.limpar_acomp_agendamento() from public, anon, authenticated;
drop trigger if exists docs_limpar_acomp_agendamento on public.docs;
create trigger docs_limpar_acomp_agendamento after delete on public.docs
for each row when (old.path = 'agendamentos') execute function public.limpar_acomp_agendamento();
commit;
