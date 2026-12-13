-- Consulta somente leitura da configuração do aviso interno, restrita à supervisão.
-- Instalar esta função não ativa nem muda a configuração existente.
begin;
create or replace function public.aviso_interno_visita_consulta()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  papel text;
begin
  select p.role into papel from public.profiles p where p.id = auth.uid();
  if papel is distinct from 'supervisao' then
    return '{}'::jsonb;
  end if;
  return coalesce(
    (select v::jsonb from public.painel_secrets where k = 'visita_aviso_interno_v2'),
    '{}'::jsonb
  );
end;
$$;
revoke all on function public.aviso_interno_visita_consulta() from public, anon;
grant execute on function public.aviso_interno_visita_consulta() to authenticated;
commit;
