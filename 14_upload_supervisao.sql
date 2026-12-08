-- Envio de arquivos (galeria, capas, vídeos, PDFs) para toda a supervisão.
-- Antes: só o e-mail sherocha03@gmail.com podia enviar (11_upload_somente_supervisao.sql).
-- Agora: qualquer conta com papel 'supervisao' em public.profiles (is_sup()).
-- Leitura pública (midia_read) e exclusão (midia_delete) continuam como estavam.
-- Rode no SQL Editor do Supabase. Junto com a mudança no supabase-shim.js (podeEnviar olha o papel, não uma lista de e-mail).

drop policy if exists midia_insert on storage.objects;
create policy midia_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'midia'
    and public.is_sup()
  );
