-- Inscrições do Encontro Letras & Filetes.
-- O público envia pela função inscrever_encontro (não grava direto na tabela).
-- A lista completa fica só com a supervisão. O formulário público lê só a configuração.

drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs for select
  using (
    public.is_sup()
    or (
      path <> 'notas'
      and path <> 'inscricoes'
      and not (
        path = 'destaques'
        and coalesce(data->>'oculto', '') like 'Oculto%'
      )
      and not (
        path = 'ideias'
        and coalesce(data->>'status', '') in ('Rascunho', 'Nova')
        and coalesce(data->>'uid', '') <> coalesce(auth.uid()::text, '')
      )
      and not (
        path = 'agendamentos'
        and auth.uid() is null
      )
    )
  );

insert into public.docs (path, id, data)
select 'config', 'inscricao', jsonb_build_object(
  'titulo', 'Inscrição Mediação + Oficina',
  'subtitulo', 'exposição Letras&Filetes',
  'intro', 'Inscrição para o encontro. Escolha um dia e um horário.',
  'aberta', true,
  'email', 'sherocha03@gmail.com',
  'whats', '19976030128',
  'banner', '',
  'sessoes', '[]'::jsonb,
  'perguntas', '[]'::jsonb
)
where not exists (
  select 1 from public.docs where path = 'config' and id = 'inscricao'
);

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
  item jsonb;
  i int;
  usadas int;
  vagas int;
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
        'usadas', usadas
      ));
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
    'perguntas', case when jsonb_typeof(cfg->'perguntas') = 'array' then cfg->'perguntas' else '[]'::jsonb end
  );
end;
$$;

create or replace function public.inscrever_encontro(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg jsonb;
  sessoes jsonb;
  sess jsonb;
  i int;
  nome text;
  email text;
  whats text;
  idade int;
  dia text;
  achou boolean := false;
  vagas int;
  usadas int;
  pessoas int := 1;
  acomp jsonb := '[]'::jsonb;
  item text;
  idade_ac int;
  menor boolean := false;
  resp text;
  respostas jsonb := '[]'::jsonb;
  perg jsonb;
  j int;
  valor text;
  novo text;
  protocolo text;
  body jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Envio inválido' using errcode = '22023';
  end if;
  select data into cfg from public.docs where path = 'config' and id = 'inscricao';
  if cfg is null or coalesce(cfg->>'aberta', 'true') not in ('true', 'sim', '1') then
    raise exception 'As inscrições estão encerradas' using errcode = '22023';
  end if;
  nome := left(trim(coalesce(p->>'nome', '')), 120);
  email := lower(left(trim(coalesce(p->>'email', '')), 120));
  whats := left(regexp_replace(coalesce(p->>'whats', ''), '\D', '', 'g'), 13);
  dia := trim(coalesce(p->>'sessao', ''));
  if length(nome) < 5 or position(' ' in nome) = 0 then
    raise exception 'Informe o nome completo' using errcode = '22023';
  end if;
  if email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then
    raise exception 'Informe um e-mail válido' using errcode = '22023';
  end if;
  if whats !~ '^[0-9]{10,13}$' then
    raise exception 'Informe o WhatsApp com DDD' using errcode = '22023';
  end if;
  begin
    idade := (p->>'idade')::int;
  exception when others then
    idade := null;
  end;
  if idade is null or idade < 1 or idade > 120 then
    raise exception 'Informe a idade' using errcode = '22023';
  end if;
  if idade < 18 then menor := true; end if;
  if coalesce(p->>'lgpd', '') not in ('true', 'sim', '1') then
    raise exception 'Autorize o uso dos dados para concluir a inscrição' using errcode = '22023';
  end if;
  sessoes := cfg->'sessoes';
  if jsonb_typeof(sessoes) = 'array' then
    for i in 0 .. jsonb_array_length(sessoes) - 1 loop
      if coalesce(sessoes->i->>'id', '') = dia then
        sess := sessoes->i;
        achou := true;
      end if;
    end loop;
  end if;
  if not achou or coalesce(sess->>'data', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Escolha um dia e um horário' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'acompanhantes') = 'array' then
    if jsonb_array_length(p->'acompanhantes') > 5 then
      raise exception 'Dá para incluir até 5 acompanhantes' using errcode = '22023';
    end if;
    for i in 0 .. jsonb_array_length(p->'acompanhantes') - 1 loop
      item := left(trim(coalesce(p->'acompanhantes'->i->>'nome', '')), 120);
      if item = '' then continue; end if;
      if length(item) < 5 or position(' ' in item) = 0 then
        raise exception 'Informe o nome completo de cada acompanhante' using errcode = '22023';
      end if;
      begin
        idade_ac := (p->'acompanhantes'->i->>'idade')::int;
      exception when others then
        idade_ac := null;
      end;
      if idade_ac is null or idade_ac < 1 or idade_ac > 120 then
        raise exception 'Informe a idade de cada acompanhante' using errcode = '22023';
      end if;
      if idade_ac < 18 then menor := true; end if;
      acomp := acomp || jsonb_build_array(jsonb_build_object('nome', item, 'idade', idade_ac));
      pessoas := pessoas + 1;
    end loop;
  end if;
  resp := left(trim(coalesce(p->>'responsavel', '')), 120);
  if menor and (length(resp) < 5 or position(' ' in resp) = 0 or coalesce(p->>'respOk', '') not in ('true', 'sim', '1')) then
    raise exception 'Informe o responsável legal e autorize o tratamento dos dados de menor de 18 anos' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('inscricao:' || dia)::bigint);
  if exists (
    select 1 from public.docs d
    where d.path = 'inscricoes'
      and coalesce(d.data->>'status', '') <> 'cancelada'
      and d.data->>'sessao' = dia
      and lower(d.data->>'email') = email
  ) then
    raise exception 'Este e-mail já está inscrito neste horário' using errcode = '22023';
  end if;
  select coalesce(sum(1 + case
           when jsonb_typeof(d.data->'acompanhantes') = 'array' then jsonb_array_length(d.data->'acompanhantes')
           else 0 end), 0)
    into usadas
  from public.docs d
  where d.path = 'inscricoes'
    and coalesce(d.data->>'status', '') <> 'cancelada'
    and d.data->>'sessao' = dia;
  vagas := case when coalesce(sess->>'vagas', '') ~ '^[0-9]+$' then (sess->>'vagas')::int else null end;
  if vagas is not null and vagas > 0 and usadas + pessoas > vagas then
    raise exception 'Esse horário não tem vagas para todo o grupo' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'respostas') = 'array' and jsonb_typeof(cfg->'perguntas') = 'array' then
    for j in 0 .. least(jsonb_array_length(cfg->'perguntas'), 12) - 1 loop
      perg := cfg->'perguntas'->j;
      valor := '';
      for i in 0 .. jsonb_array_length(p->'respostas') - 1 loop
        if coalesce(p->'respostas'->i->>'id', '') = coalesce(perg->>'id', '') then
          valor := left(trim(coalesce(p->'respostas'->i->>'valor', '')), 500);
        end if;
      end loop;
      if coalesce(perg->>'obrig', '') in ('true', 'sim', '1') and valor = '' then
        raise exception 'Responda: %', left(coalesce(perg->>'rotulo', 'pergunta'), 80) using errcode = '22023';
      end if;
      if valor <> '' then
        respostas := respostas || jsonb_build_array(jsonb_build_object(
          'id', left(coalesce(perg->>'id', ''), 40),
          'rotulo', left(coalesce(perg->>'rotulo', ''), 160),
          'valor', valor
        ));
      end if;
    end loop;
  end if;
  novo := 'in' || substr(md5(random()::text || clock_timestamp()::text), 1, 14);
  protocolo := 'LF-' || upper(substr(novo, 3, 6));
  body := jsonb_build_object(
    'nome', nome,
    'email', email,
    'whats', whats,
    'idade', idade,
    'acompanhantes', acomp,
    'sessao', dia,
    'data', sess->>'data',
    'inicio', left(coalesce(sess->>'inicio', ''), 5),
    'fim', left(coalesce(sess->>'fim', ''), 5),
    'tema', left(coalesce(sess->>'tema', ''), 160),
    'responsavel', case when menor then resp else '' end,
    'respostas', respostas,
    'status', 'confirmada',
    'compareceu', false,
    'protocolo', protocolo,
    'lgpdAceite', to_char(clock_timestamp(), 'YYYY-MM-DD"T"HH24:MI:SSOF'),
    'ts', (extract(epoch from clock_timestamp()) * 1000)::bigint
  );
  insert into public.docs (path, id, data) values ('inscricoes', novo, body);
  return jsonb_build_object(
    'id', novo,
    'protocolo', protocolo,
    'nome', nome,
    'acompanhantes', acomp,
    'data', sess->>'data',
    'inicio', left(coalesce(sess->>'inicio', ''), 5),
    'fim', left(coalesce(sess->>'fim', ''), 5),
    'tema', left(coalesce(sess->>'tema', ''), 160),
    'titulo', left(coalesce(cfg->>'titulo', 'Inscrição Mediação + Oficina'), 120),
    'subtitulo', left(coalesce(cfg->>'subtitulo', 'exposição Letras&Filetes'), 120),
    'whats', left(regexp_replace(coalesce(cfg->>'whats', '19976030128'), '\D', '', 'g'), 13)
  );
end;
$$;

revoke all on function public.inscricao_publica() from public;
revoke all on function public.inscrever_encontro(jsonb) from public;
grant execute on function public.inscricao_publica() to anon, authenticated;
grant execute on function public.inscrever_encontro(jsonb) to anon, authenticated;
