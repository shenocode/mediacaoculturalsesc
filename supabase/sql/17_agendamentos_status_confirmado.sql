-- Transição de status aprovada pela supervisão em 11/12/2026:
-- "Confirmado" vira "Agendado" (agendado já significa confirmado) e
-- "A conferir" vira "Solicitado" (importação de documentos, se usada, entra como solicitado).
-- Aplicar antes de mesclar o PR que remove os dois status das telas.
-- Em 11/12 os 2 registros Confirmado já foram convertidos pelo painel;
-- estas duas instruções cobrem qualquer registro restante e são inertes se não houver nenhum.
update public.docs
   set data = jsonb_set(data, '{status}', '"Agendado"'), updated_at = now()
 where path = 'agendamentos' and data->>'status' = 'Confirmado';
update public.docs
   set data = jsonb_set(data, '{status}', '"Solicitado"'), updated_at = now()
 where path = 'agendamentos' and data->>'status' = 'A conferir';
