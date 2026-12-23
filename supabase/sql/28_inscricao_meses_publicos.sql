-- Meses visíveis no formulário público (padrão: só janeiro/2027).
-- Preserva as migrações 24-27 (cards, datas passadas fora, fuso
-- America/Sao_Paulo, capaMini e capa de reserva do cadastro) e
-- acrescenta: a RPC só devolve sessões dos meses marcados em
-- config/inscricao.mesesPublicos (ausente/inválido = ['2027-01']) e
-- devolve mesesPublicos para o cliente filtrar também. Sessões e
-- inscrições dos outros meses continuam guardadas, só não aparecem.
begin;
do $$
begin
  if to_regprocedure('public.inscricao_publica()') is null then
    raise exception 'Instale primeiro as funções atuais de inscrição.';
  end if;
end;
$$;

create or replace function public.inscricao_publica()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  cfg jsonb;
  sessoes jsonb := '[]'::jsonb;
  oficinas jsonb := '{}'::jsonb;
  item jsonb;
  meta jsonb;
  chave text;
  i int;
  usadas int;
  vagas int;
  ideia jsonb;
  capa_pub text;
  meses_publicos jsonb;
begin
  select data into cfg from public.docs where path = 'config' and id = 'inscricao';
  if cfg is null then
    cfg := jsonb_build_object(
      'titulo', 'Inscrição Mediação + Oficina',
      'subtitulo', 'exposição Letras&Filetes',
      'intro', 'Inscrição para o encontro. Escolha um dia e um horário.',
      'aberta', true,
      'whats', '19976030128',
      'banner', '',
      'sessoes', '[]'::jsonb,
      'perguntas', '[]'::jsonb
    );
  end if;
  select coalesce(jsonb_agg(m order by m), '["2027-01"]'::jsonb) into meses_publicos
  from (select distinct left(v, 7) as m
        from jsonb_array_elements_text(
          case when jsonb_typeof(cfg->'mesesPublicos') = 'array' then cfg->'mesesPublicos' else '[]'::jsonb end) as v
        where left(v, 7) ~ '^\d{4}-\d{2}$') t;
  if jsonb_typeof(cfg->'sessoes') = 'array' then
    for i in 0 .. jsonb_array_length(cfg->'sessoes') - 1 loop
      item := cfg->'sessoes'->i;
      if not (meses_publicos ? left(coalesce(item->>'data', ''), 7)) then
        continue;
      end if;
      if coalesce(item->>'data', '') ~ '^\d{4}-\d{2}-\d{2}$'
         and (item->>'data' < to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
              or (item->>'data' = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
                  and coalesce(item->>'inicio', '') ~ '^\d{2}:\d{2}$'
                  and item->>'inicio' <= to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI'))) then
        continue;
      end if;
      select coalesce(sum(1 + case
               when jsonb_typeof(d.data->'acompanhantes') = 'array' then jsonb_array_length(d.data->'acompanhantes')
               else 0 end), 0)
        into usadas
      from public.docs d
      where d.path = 'inscricoes'
        and coalesce(d.data->>'status', '') <> 'cancelada'
        and d.data->>'sessao' = coalesce(item->>'id', '');
      vagas := case when coalesce(item->>'vagas', '') ~ '^[0-9]+$' then (item->>'vagas')::int else null end;
      sessoes := sessoes || jsonb_build_array(jsonb_build_object(
        'id', left(coalesce(item->>'id', ''), 40),
        'data', left(coalesce(item->>'data', ''), 10),
        'inicio', left(coalesce(item->>'inicio', ''), 5),
        'fim', left(coalesce(item->>'fim', ''), 5),
        'tema', left(coalesce(item->>'tema', ''), 160),
        'vagas', vagas,
        'usadas', usadas,
        'ideiaId', left(coalesce(item->>'ideiaId', ''), 80)
      ));
    end loop;
  end if;
  if jsonb_typeof(cfg->'oficinas') = 'object' then
    for chave, meta in select * from jsonb_each(cfg->'oficinas') loop
      if jsonb_typeof(meta) = 'object' then
        select data into ideia from public.docs where path = 'ideias' and id = chave;
        capa_pub := case
          when coalesce(ideia->>'status', '') = 'Aprovada'
               and coalesce(ideia->>'capaMini', '') ~ '^data:image/'
               and length(ideia->>'capaMini') <= 120000 then ideia->>'capaMini'
          when coalesce(meta->>'capa', '') ~ '^https?://' then left(meta->>'capa', 500)
          when coalesce(meta->>'capa', '') ~ '^data:image/' and length(meta->>'capa') <= 120000 then meta->>'capa'
          when coalesce(ideia->>'status', '') = 'Aprovada'
               and coalesce(ideia->>'capa', '') ~ '^https?://' then left(ideia->>'capa', 500)
          when coalesce(ideia->>'status', '') = 'Aprovada'
               and coalesce(ideia->>'capa', '') ~ '^data:image/'
               and length(ideia->>'capa') <= 120000 then ideia->>'capa'
          else '' end;
        oficinas := oficinas || jsonb_build_object(left(chave, 80), jsonb_build_object(
          'titulo', left(coalesce(nullif(meta->>'titulo', ''), ideia->>'titulo', ''), 160),
          'capa', capa_pub,
          'sinopse', left(coalesce(nullif(meta->>'sinopse', ''), ideia->>'sinopse', ideia->>'apres', ideia->>'desc', ''), 700),
          'faixa', left(coalesce(nullif(meta->>'faixa', ''), ideia->>'idade',
            case when coalesce(ideia->>'classif', '') <> 'Não informado' then ideia->>'classif' end, ''), 80),
          'local', left(coalesce(nullif(meta->>'local', ''), ideia->>'espaco', ''), 160)
        ));
      end if;
    end loop;
  end if;
  -- Sessão vinculada sem entrada no mapa: monta o card do cadastro.
  for i in 0 .. jsonb_array_length(sessoes) - 1 loop
    chave := sessoes->i->>'ideiaId';
    if coalesce(chave, '') <> '' and not (oficinas ? chave) then
      select data into ideia from public.docs where path = 'ideias' and id = chave;
      if coalesce(ideia->>'status', '') = 'Aprovada' then
        capa_pub := case
          when coalesce(ideia->>'capaMini', '') ~ '^data:image/'
               and length(ideia->>'capaMini') <= 120000 then ideia->>'capaMini'
          when coalesce(ideia->>'capa', '') ~ '^https?://' then left(ideia->>'capa', 500)
          when coalesce(ideia->>'capa', '') ~ '^data:image/'
               and length(ideia->>'capa') <= 120000 then ideia->>'capa'
          else '' end;
        oficinas := oficinas || jsonb_build_object(left(chave, 80), jsonb_build_object(
          'titulo', left(coalesce(ideia->>'titulo', ''), 160),
          'capa', capa_pub,
          'sinopse', left(coalesce(ideia->>'sinopse', ideia->>'apres', ideia->>'desc', ''), 700),
          'faixa', left(coalesce(ideia->>'idade',
            case when coalesce(ideia->>'classif', '') <> 'Não informado' then ideia->>'classif' end, ''), 80),
          'local', left(coalesce(ideia->>'espaco', ''), 160)
        ));
      end if;
    end if;
  end loop;
  return jsonb_build_object(
    'titulo', left(coalesce(cfg->>'titulo', 'Inscrição Mediação + Oficina'), 120),
    'subtitulo', left(coalesce(cfg->>'subtitulo', 'exposição Letras&Filetes'), 120),
    'intro', left(coalesce(cfg->>'intro', ''), 800),
    'aberta', coalesce(cfg->>'aberta', 'true') in ('true', 'sim', '1'),
    'whats', left(regexp_replace(coalesce(cfg->>'whats', '19976030128'), '\D', '', 'g'), 13),
    'banner', left(coalesce(cfg->>'banner', ''), 500),
    'sessoes', sessoes,
    'mesesPublicos', meses_publicos,
    'oficinas', oficinas,
    'perguntas', case when jsonb_typeof(cfg->'perguntas') = 'array' then cfg->'perguntas' else '[]'::jsonb end
  );
end;
$$;

revoke all on function public.inscricao_publica() from public;
grant execute on function public.inscricao_publica() to anon, authenticated;
commit;
