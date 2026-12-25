-- SQL 30: título e texto editáveis do formulário público de agendamento.
-- Executar uma vez, com aval da supervisão, depois do merge do PR.
-- Recria salvar_config_agendamentos (SQL 29) aceitando também as chaves
-- 'tituloFormulario' (até 120) e 'textoFormulario' (até 8000).
-- Sem salvar nada, o formulário mostra o título/texto padrão do código.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';

create or replace function public.salvar_config_agendamentos(p_patch jsonb, p_esperado jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  cfg jsonb;
  resultado jsonb;
  novo jsonb;
  por_dia jsonb;
  por_mes jsonb;
  mes record;
  slot record;
  item record;
  dia record;
  horas jsonb;
  listas jsonb := '[]'::jsonb;
  minimo integer;
  maximo integer;
begin
  if not (coalesce(public.is_sup(), false) or coalesce(public.is_agendamentos(), false)) then
    raise exception 'Sem permissão para editar a configuração de agendamentos.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' or p_patch = '{}'::jsonb
     or jsonb_typeof(p_esperado) is distinct from 'object'
     or octet_length(p_patch::text) > 250000 or octet_length(p_esperado::text) > 250000
     or (select array_agg(key order by key) from jsonb_object_keys(p_patch) as k(key)) is distinct from
        (select array_agg(key order by key) from jsonb_object_keys(p_esperado) as k(key)) then
    raise exception 'Alteração de configuração inválida.' using errcode = '22023';
  end if;

  select d.data into cfg from public.docs d where d.path='config' and d.id='logistica' for update;
  if not found or jsonb_typeof(cfg) is distinct from 'object' then
    raise exception 'A configuração existente de agendamentos não foi encontrada.' using errcode = '55000';
  end if;
  resultado := cfg;
  for item in select key, value from jsonb_each(p_patch) loop
    novo := item.value;
    if item.key = 'grades' then
      por_dia := coalesce(cfg->'grades','{}'::jsonb);
      if jsonb_typeof(novo) is distinct from 'object' or jsonb_typeof(por_dia) is distinct from 'object'
         or jsonb_typeof(p_esperado->'grades') is distinct from 'object'
         or (select count(*) from jsonb_object_keys(novo)) not between 1 and 104
         or (select array_agg(key order by key) from jsonb_object_keys(novo) as k(key)) is distinct from
            (select array_agg(key order by key) from jsonb_object_keys(p_esperado->'grades') as k(key)) then
        raise exception 'Use de 1 a 104 datas válidas.' using errcode = '22023';
      end if;
      for dia in select key, value from jsonb_each(novo) loop
        if dia.key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or dia.key::date::text <> dia.key then
          raise exception 'Data inválida na grade.' using errcode = '22023';
        end if;
        if coalesce(por_dia->dia.key,'null'::jsonb) is distinct from (p_esperado->'grades')->dia.key then
          raise exception 'A grade desta data foi alterada. Recarregue antes de salvar.' using errcode = '40001';
        end if;
        if dia.value = 'null'::jsonb then
          por_dia := por_dia - dia.key;
        else
          listas := listas || jsonb_build_array(dia.value);
          por_dia := jsonb_set(por_dia, array[dia.key], dia.value, true);
        end if;
      end loop;
      resultado := jsonb_set(resultado, '{grades}', por_dia, true);
      continue;
    end if;

    if item.key = 'meses' then
      por_mes := coalesce(cfg->'meses','{}'::jsonb);
      if jsonb_typeof(novo) is distinct from 'object' or jsonb_typeof(por_mes) is distinct from 'object'
         or jsonb_typeof(p_esperado->'meses') is distinct from 'object'
         or (select count(*) from jsonb_object_keys(novo)) not between 1 and 24
         or (select array_agg(key order by key) from jsonb_object_keys(novo) as k(key)) is distinct from
            (select array_agg(key order by key) from jsonb_object_keys(p_esperado->'meses') as k(key)) then
        raise exception 'Use de 1 a 24 meses válidos.' using errcode = '22023';
      end if;
      for mes in select key, value from jsonb_each(novo) loop
        if mes.key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
          raise exception 'Mês inválido na grade.' using errcode = '22023';
        end if;
        if coalesce(por_mes->mes.key,'null'::jsonb) is distinct from (p_esperado->'meses')->mes.key then
          raise exception 'A grade deste mês foi alterada. Recarregue antes de salvar.' using errcode = '40001';
        end if;
        if jsonb_typeof(mes.value) is distinct from 'array' or jsonb_array_length(mes.value) > 24
           or exists (select 1 from jsonb_array_elements(mes.value) as h(v)
                      where jsonb_typeof(v) <> 'object'
                         or (v->>'hora') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                         or (coalesce(v->>'fim','') <> '' and ((v->>'fim') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or (v->>'fim') <= (v->>'hora')))
                         or length(coalesce(v->>'rotulo','')) > 160)
           or (select count(distinct v->>'hora') from jsonb_array_elements(mes.value) as h(v)) <> jsonb_array_length(mes.value) then
          raise exception 'Informe horários únicos do mês no formato HH:MM.' using errcode = '22023';
        end if;
        por_mes := jsonb_set(por_mes, array[mes.key], mes.value, true);
      end loop;
      resultado := jsonb_set(resultado, '{meses}', por_mes, true);
      continue;
    end if;

    if item.key = 'horarios' then
      listas := listas || jsonb_build_array(novo);
    elsif item.key = 'tituloFormulario' then
      if jsonb_typeof(novo) is distinct from 'string' or length(novo #>> '{}') not between 1 and 120 then
        raise exception 'Título do formulário inválido.' using errcode = '22023';
      end if;
    elsif item.key = 'textoFormulario' then
      if jsonb_typeof(novo) is distinct from 'string' or length(novo #>> '{}') not between 1 and 8000 then
        raise exception 'Texto do formulário inválido.' using errcode = '22023';
      end if;
    elsif item.key = 'enderecoSesc' then
      if jsonb_typeof(novo) is distinct from 'string' or length(novo #>> '{}') > 300 then
        raise exception 'Endereço inválido.' using errcode = '22023';
      end if;
    elsif item.key in ('durPadrao','durMin','margem','lotacao') then
      minimo := case item.key when 'durPadrao' then 20 when 'durMin' then 15 when 'margem' then 0 else 1 end;
      maximo := case item.key when 'margem' then 60 when 'lotacao' then 80 else 240 end;
      if jsonb_typeof(novo) is distinct from 'number' or (novo #>> '{}') !~ '^[0-9]+$'
         or (novo #>> '{}')::numeric not between minimo and maximo then
        raise exception 'Valor fora do limite da configuração.' using errcode = '22023';
      end if;
    else
      raise exception 'Campo fora da configuração de agendamentos.' using errcode = '42501';
    end if;
    if coalesce(cfg->item.key,'null'::jsonb) is distinct from p_esperado->item.key then
      raise exception 'Outra pessoa alterou esta configuração. Recarregue antes de salvar.' using errcode = '40001';
    end if;
    resultado := jsonb_set(resultado, array[item.key], novo, true);
  end loop;

  for horas in select value from jsonb_array_elements(listas) loop
    if jsonb_typeof(horas) is distinct from 'array' then
      raise exception 'Lista de horários inválida.' using errcode = '22023';
    end if;
    if jsonb_array_length(horas) not between 1 and 1440
       or exists (select 1 from jsonb_array_elements(horas) as h(v) where jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
       or (select count(distinct v) from jsonb_array_elements(horas) as h(v)) <> jsonb_array_length(horas) then
      raise exception 'Informe horários únicos no formato HH:MM.' using errcode = '22023';
    end if;
  end loop;
  if (p_patch ?| array['durMin','durPadrao']) and (resultado->>'durMin')::numeric > (resultado->>'durPadrao')::numeric then
    raise exception 'A duração mínima não pode passar da duração padrão.' using errcode = '22023';
  end if;
  if resultado is distinct from cfg then
    update public.docs set data=resultado,updated_at=now() where path='config' and id='logistica';
  end if;
  -- Devolve somente os campos da área de agendamentos; não propaga chaves adicionais.
  return (select jsonb_object_agg(key,value) from jsonb_each(resultado) where key in ('enderecoSesc','horarios','durPadrao','durMin','margem','lotacao','grades','meses','tituloFormulario','textoFormulario'));
end;
$fn$;
revoke all on function public.salvar_config_agendamentos(jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.salvar_config_agendamentos(jsonb,jsonb) to authenticated;
commit;
