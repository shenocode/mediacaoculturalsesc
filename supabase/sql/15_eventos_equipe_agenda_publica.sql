-- Eventos explícitos da equipe continuam no calendário autenticado, não na listagem pública.
-- Não muda registros existentes, nem tira do formulário o bloqueio de eventos marcados como Sim.
begin;
-- Agenda pública: quem não entrou vê as visitas no calendário da home (só leitura).
-- A tabela docs continua fechada para agendamentos sem login (08_email_visita.sql),
-- porque cada ficha tem contato, e-mail e observações. Esta função devolve só o que
-- o calendário precisa: data, horário, grupo, nº de pessoas, status, mediadores e transporte.
-- Contato, e-mail, responsável, PCD e observações NÃO saem daqui.

create or replace function public.agenda_publica()
returns table (id text, data jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select d.id::text,
         jsonb_strip_nulls(jsonb_build_object(
           'data',       d.data->'data',
           'hora',       d.data->'hora',
           'fim',        d.data->'fim',
           'escola',     d.data->'escola',
           'alunos',     d.data->'alunos',
           'status',     d.data->'status',
           'mediador',   d.data->'mediador',
           'transporte', d.data->'transporte',
           'embOrigem',  d.data->'embOrigem',
           'embSesc',    d.data->'embSesc'
         ))
  from public.docs d
  where d.path = 'agendamentos'
    and coalesce(d.data->>'categoriaEvento', '') <> 'equipe'
    and coalesce(d.data->>'status', 'Agendado') <> 'Solicitado'
$$;

revoke all on function public.agenda_publica() from public;
grant execute on function public.agenda_publica() to anon, authenticated;

commit;
