-- Permanência estendida: contato do acompanhante só para a supervisão.
--
-- O path 'agendsup' guarda nome e telefone de quem acompanha o grupo nas
-- outras atividades (pessoa fora da equipe). Escrita já é exclusiva da
-- supervisão pelas regras atuais: 'agendsup' não está em team_writable(),
-- então docs_insert/update/delete só passam com is_sup().
--
-- Este script fecha a LEITURA: recria a policy docs_select igual à atual,
-- apenas excluindo 'agendsup' para quem não é supervisão.
-- Rode no SQL Editor do Supabase depois do merge, antes de usar os campos.

drop policy if exists docs_select on public.docs;

create policy docs_select on public.docs for select using (
  is_sup()
  or (
    path <> 'notas'
    and path <> 'inscricoes'
    and path <> 'agendsup'
    and not (path = 'destaques' and coalesce(data ->> 'oculto', '') like 'Oculto%')
    and not (
      path = 'ideias'
      and coalesce(data ->> 'status', '') in ('Rascunho', 'Nova')
      and coalesce(data ->> 'uid', '') <> coalesce(auth.uid()::text, '')
    )
    and not (path = 'agendamentos' and auth.uid() is null)
  )
);

-- Conferência depois de rodar:
--   select * from pg_policies where tablename = 'docs' and policyname = 'docs_select'
--     and qual like '%agendsup%';  -- tem que devolver 1 linha (a policy nova)
