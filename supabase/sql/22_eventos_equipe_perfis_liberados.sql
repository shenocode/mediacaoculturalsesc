begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
do $preflight$
begin
 if not (select relrowsecurity from pg_class where oid='public.docs'::regclass) then raise exception 'RLS inesperadamente inativo'; end if;
 if strpos(pg_get_functiondef('public.agenda_publica()'::regprocedure),'categoriaEvento')=0 then raise exception 'Filtro da agenda publica ausente'; end if;
 if exists (select 1 from pg_policies where schemaname='public' and tablename='docs' and policyname in ('docs_eventos_equipe_perfis_liberados','docs_eventos_equipe_exclusivos')) then raise exception 'Ja existe uma politica para revisar; nada alterado'; end if;
end $preflight$;
create policy docs_eventos_equipe_perfis_liberados on public.docs as restrictive for all to authenticated
using (path is distinct from 'agendamentos' or coalesce(data->>'categoriaEvento','') <> 'equipe' or public.is_member() or public.is_agendamentos())
with check (path is distinct from 'agendamentos' or coalesce(data->>'categoriaEvento','') <> 'equipe' or public.is_member() or public.is_agendamentos());
commit;