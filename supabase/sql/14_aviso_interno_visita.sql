-- Opt-in: instalar esta função não ativa nem muda a configuração existente.
-- A chave de configuração dedicada é privada, e só o backend pode ler a função.
begin;
create or replace function public.aviso_interno_visita()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select v::jsonb from public.painel_secrets where k = 'visita_aviso_interno_v2'),
    '{}'::jsonb
  );
$$;
revoke all on function public.aviso_interno_visita() from public, anon, authenticated;
grant execute on function public.aviso_interno_visita() to service_role;
commit;
