-- Perfil limitado. Não cria contas, não muda papéis de pessoas existentes.
begin;
do $$ begin
  if to_regprocedure('public.salvar_acomp_agendamento(text,text,text)') is null then
    raise exception 'Aplique primeiro 12_agendsup_supervisao.sql';
  end if;
end $$;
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

-- Mantém a tabela privada fechada para equipe, anônimo e gestor. Só a
-- leitura/gravação da ficha individual, mediada por estas funções, é liberada.
create or replace function public.contato_acomp_agendamento(p_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_sup() or public.is_agendamentos()) then
    raise exception 'Sem acesso ao contato do acompanhante' using errcode = '42501';
  end if;
  return (select jsonb_build_object('acompNome', a.data->'acompNome', 'acompFone', a.data->'acompFone')
          from public.docs a join public.docs v on v.path='agendamentos' and v.id=a.id
          where a.path='agendsup' and a.id=p_id
            and (public.is_sup() or not (v.data ?| array['acompNome','acompFone'])));
end;
$$;
create or replace function public.salvar_acomp_agendamento(p_id text, p_nome text, p_fone text)
returns void language plpgsql security definer set search_path = '' as $$
declare visita jsonb;
begin
  if not (public.is_sup() or public.is_agendamentos()) then
    raise exception 'Sem acesso ao contato do acompanhante' using errcode = '42501';
  end if;
  select data into visita from public.docs where path='agendamentos' and id=p_id for update;
  if visita is null or (not public.is_sup() and visita ?| array['acompNome','acompFone']) then
    raise exception 'Agendamento não encontrado';
  end if;
  if coalesce(p_nome,'')='' and coalesce(p_fone,'')='' then
    delete from public.docs where path='agendsup' and id=p_id;
  else
    if visita->>'estendida' is distinct from 'true' then
      raise exception 'O contato só é usado na permanência estendida';
    end if;
    insert into public.docs (path,id,data,updated_at)
    values ('agendsup',p_id,jsonb_build_object('agendamento',p_id,'acompNome',left(coalesce(p_nome,''),160),'acompFone',left(coalesce(p_fone,''),50)),now())
    on conflict (path,id) do update set data=excluded.data,updated_at=excluded.updated_at;
  end if;
end;
$$;
revoke all on function public.contato_acomp_agendamento(text), public.salvar_acomp_agendamento(text,text,text) from public, anon;
grant execute on function public.contato_acomp_agendamento(text), public.salvar_acomp_agendamento(text,text,text) to authenticated;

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
