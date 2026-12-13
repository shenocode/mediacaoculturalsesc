-- Rascunho: aplicar antes de gravar novos contatos pelo formulário público.
begin;
create or replace function public.contato_acomp_agendamento(p_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_sup() or public.is_agendamentos()) then
    raise exception 'Sem acesso ao contato do acompanhante' using errcode = '42501';
  end if;
  return (select jsonb_build_object('acompNome', a.data->'acompNome', 'acompFone', a.data->'acompFone')
          from public.docs a join public.docs v on v.path='agendamentos' and v.id=a.id
          where a.path='agendsup' and a.id=p_id and a.data ?| array['acompNome','acompFone']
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
    update public.docs set data=data - 'acompNome' - 'acompFone',updated_at=now()
    where path='agendsup' and id=p_id and data ?| array['visitaAcompNome','visitaAcompFone'];
    delete from public.docs where path='agendsup' and id=p_id
    and not (data ?| array['visitaAcompNome','visitaAcompFone']);
  else
    if visita->>'estendida' is distinct from 'true' then
      raise exception 'O contato só é usado na permanência estendida';
    end if;
    insert into public.docs (path,id,data,updated_at)
    values ('agendsup',p_id,jsonb_build_object('agendamento',p_id,'acompNome',left(coalesce(p_nome,''),160),'acompFone',left(coalesce(p_fone,''),50)),now())
    on conflict (path,id) do update set data=public.docs.data || excluded.data,updated_at=excluded.updated_at;
  end if;
end;
$$;
commit;
