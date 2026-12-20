-- Foto de capa sempre visível no formulário público.
-- Preserva todo o comportamento das migrações 24 e 25 (cards + datas
-- passadas fora, fuso America/Sao_Paulo) e passa a ler a miniatura da
-- capa (capaMini) direto do cadastro da oficina, com prioridade sobre a
-- capa do mapa config/inscricao. Assim, oficina salva/aprovada já nasce
-- com foto pública, sem depender de a supervisão abrir Inscrição
-- Oficinas para sincronizar o mapa. Sem esta migração o formulário
-- continua funcionando pelo mapa (a sincronização grava a miniatura
-- nele); com ela, o backfill feito por qualquer membro da equipe ao
-- abrir a área de oficinas já reflete no público. Recomendada.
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
  if jsonb_typeof(cfg->'sessoes') = 'array' then
    for i in 0 .. jsonb_array_length(cfg->'sessoes') - 1 loop
      item := cfg->'sessoes'->i;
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
          else '' end;
        oficinas := oficinas || jsonb_build_object(left(chave, 80), jsonb_build_object(
          'titulo', left(coalesce(meta->>'titulo', ''), 160),
          'capa', capa_pub,
          'sinopse', left(coalesce(meta->>'sinopse', ''), 700),
          'faixa', left(coalesce(meta->>'faixa', ''), 80),
          'local', left(coalesce(meta->>'local', ''), 160)
        ));
      end if;
    end loop;
  end if;
  return jsonb_build_object(
    'titulo', left(coalesce(cfg->>'titulo', 'Inscrição Mediação + Oficina'), 120),
    'subtitulo', left(coalesce(cfg->>'subtitulo', 'exposição Letras&Filetes'), 120),
    'intro', left(coalesce(cfg->>'intro', ''), 800),
    'aberta', coalesce(cfg->>'aberta', 'true') in ('true', 'sim', '1'),
    'whats', left(regexp_replace(coalesce(cfg->>'whats', '19976030128'), '\D', '', 'g'), 13),
    'banner', left(coalesce(cfg->>'banner', ''), 500),
    'sessoes', sessoes,
    'oficinas', oficinas,
    'perguntas', case when jsonb_typeof(cfg->'perguntas') = 'array' then cfg->'perguntas' else '[]'::jsonb end
  );
end;
$$;

revoke all on function public.inscricao_publica() from public;
grant execute on function public.inscricao_publica() to anon, authenticated;
commit;
