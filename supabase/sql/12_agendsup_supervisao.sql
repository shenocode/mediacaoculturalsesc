-- Aplica a proteção e habilita a gravação da ficha privada na mesma transação.
begin;

drop policy if exists docs_agendsup_supervisao on public.docs;
create policy docs_agendsup_supervisao on public.docs as restrictive
  for all using (path <> 'agendsup' or public.is_sup())
  with check (path <> 'agendsup' or public.is_sup());

create or replace function public.salvar_acomp_agendamento(p_id text, p_nome text, p_fone text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_sup() then
    raise exception 'Somente a supervisão pode gravar este contato' using errcode = '42501';
  end if;
  if not exists (select 1 from public.docs where path = 'agendamentos' and id = p_id) then
    raise exception 'Agendamento não encontrado';
  end if;
  if coalesce(p_nome, '') = '' and coalesce(p_fone, '') = '' then
    delete from public.docs where path = 'agendsup' and id = p_id;
  else
    insert into public.docs (path, id, data, updated_at)
    values ('agendsup', p_id, jsonb_build_object('agendamento', p_id, 'acompNome', left(coalesce(p_nome,''),160), 'acompFone', left(coalesce(p_fone,''),50)), now())
    on conflict (path, id) do update set data = excluded.data, updated_at = excluded.updated_at;
  end if;
end;
$$;
revoke all on function public.salvar_acomp_agendamento(text,text,text) from public, anon;
grant execute on function public.salvar_acomp_agendamento(text,text,text) to authenticated;

commit;
