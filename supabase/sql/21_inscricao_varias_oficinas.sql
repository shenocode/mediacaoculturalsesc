-- Instala a operação em lote sem habilitar a interface pública.
begin;
do $$
begin
  if to_regprocedure('public.inscrever_encontro(jsonb)') is null or to_regprocedure('public.inscricao_publica()') is null then
    raise exception 'Instale primeiro as funções atuais de inscrição.';
  end if;
end;
$$;
-- Preserva a resposta anterior e acrescenta apenas um sinal booleano; nada é habilitado por esta migração.
create or replace function public.inscricao_multiplas_habilitadas()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select (data->>'ativa')='true' from public.docs where path='config' and id='inscricao-multiplas'),false)
$$;
revoke all on function public.inscricao_multiplas_habilitadas() from public;
grant execute on function public.inscricao_multiplas_habilitadas() to anon, authenticated;
create or replace function public.inscrever_encontro_lote(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cfg jsonb;
  ids text[];
  sid text;
  sess jsonb;
  escolhidas jsonb := '[]';
  resultados jsonb := '[]';
  conflito boolean;
  email_normal text;
begin
  if jsonb_typeof(p->'sessoes') is distinct from 'array' then
    raise exception 'Escolha pelo menos uma oficina.' using errcode='22023';
  end if;
  if jsonb_array_length(p->'sessoes') not between 1 and 20 then
    raise exception 'Escolha de 1 a 20 sessões por envio.' using errcode='22023';
  end if;
  select array_agg(distinct v order by v) into ids from jsonb_array_elements_text(p->'sessoes') x(v);
  if cardinality(ids) <> jsonb_array_length(p->'sessoes') or exists(select 1 from unnest(ids) s where s is null or length(s) not between 1 and 40 or s<>trim(s)) then
    raise exception 'Revise as oficinas selecionadas.' using errcode='22023';
  end if;
  select data into cfg from public.docs where path='config' and id='inscricao' for share;
  if cfg is null or not public.inscricao_multiplas_habilitadas() or coalesce(cfg->>'aberta','true') not in ('true','sim','1') then
    raise exception 'A inscrição em várias oficinas ainda não está disponível.' using errcode='22023';
  end if;
  email_normal := lower(left(trim(coalesce(p->>'email','')),120));
  -- Serializa lotes da mesma pessoa e usa a mesma trava de vagas do fluxo antigo.
  perform pg_advisory_xact_lock(431251,hashtext(email_normal));
  perform pg_advisory_xact_lock(k) from (select distinct hashtext('inscricao:'||id)::bigint k from unnest(ids) id order by k) locks;
  if jsonb_typeof(cfg->'sessoes') is distinct from 'array' then
    raise exception 'As sessões ainda não estão disponíveis.' using errcode='22023';
  end if;
  foreach sid in array ids loop
    select s into sess from jsonb_array_elements(cfg->'sessoes') s where s->>'id'=sid limit 1;
    if (select count(*) from jsonb_array_elements(cfg->'sessoes') s where s->>'id'=sid) <> 1 or coalesce(sess->>'data','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(sess->>'inicio','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(sess->>'fim','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or sess->>'inicio'>=sess->>'fim' then
      raise exception 'Uma sessão selecionada não está mais disponível. Revise a seleção.' using errcode='22023';
    end if;
    select exists(select 1 from jsonb_array_elements(escolhidas) a where a->>'data'=sess->>'data' and a->>'inicio'<sess->>'fim' and sess->>'inicio'<a->>'fim')
      or exists(select 1 from public.docs d where d.path='inscricoes' and coalesce(d.data->>'status','') <> 'cancelada' and lower(d.data->>'email')=email_normal and d.data->>'data'=sess->>'data' and d.data->>'inicio'<sess->>'fim' and sess->>'inicio'<d.data->>'fim' and d.data->>'sessao'<>sid) into conflito;
    if conflito then
      raise exception 'Os horários se sobrepõem: % (% às %).', left(coalesce(nullif(sess->>'tema',''),'Oficina'),80),sess->>'inicio',sess->>'fim' using errcode='22023';
    end if;
    escolhidas := escolhidas || jsonb_build_array(sess);
  end loop;
  for sess in select x from jsonb_array_elements(escolhidas) x order by x->>'data',x->>'inicio' loop
    begin
      resultados := resultados || jsonb_build_array(public.inscrever_encontro((p-'sessoes') || jsonb_build_object('sessao',sess->>'id')));
    exception when sqlstate '22023' then
      raise exception '% (% às %): %', left(coalesce(nullif(sess->>'tema',''),'Oficina'),65),sess->>'inicio',sess->>'fim',left(sqlerrm,100) using errcode='22023';
    end;
  end loop;
  return jsonb_build_object('inscricoes',resultados);
end;
$$;
revoke all on function public.inscrever_encontro_lote(jsonb) from public;
grant execute on function public.inscrever_encontro_lote(jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
