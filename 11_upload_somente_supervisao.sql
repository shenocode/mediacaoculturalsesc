-- Envio de arquivos (galeria, capas, vídeos, PDFs) só para o e-mail da supervisão.
-- Antes: qualquer membro da equipe podia enviar (is_member()).
-- Leitura pública e exclusão (is_sup) continuam como estavam.
-- Para liberar outra pessoa, adicione o e-mail na lista abaixo e rode de novo.

drop policy if exists midia_insert on storage.objects;
create policy midia_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'midia'
    and lower(coalesce(auth.jwt() ->> 'email', '')) in ('sherocha03@gmail.com')
  );
