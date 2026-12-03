-- Já aplicada no Supabase (SQL Editor) em 03/12/2026.
-- listar_acessos passa a devolver só os e-mails da equipe que TÊM conta em auth.users.
-- Assim o card da Equipe só mostra "Acesso liberado" quando a conta existe de verdade;
-- sem conta, aparece o botão "Autorizar acesso". Mesma assinatura, o código do painel não muda.

create or replace function public.listar_acessos()
returns table (email text, nome text, role text)
language sql
stable
security definer
set search_path = public, auth
as $fn$
  select t.email, t.nome, t.role
  from public.team_emails t
  where public.is_sup()
    and exists (select 1 from auth.users u where lower(u.email) = lower(t.email));
$fn$;
