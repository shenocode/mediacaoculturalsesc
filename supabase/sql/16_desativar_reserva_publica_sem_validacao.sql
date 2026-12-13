-- Aplicar depois que o formulário sem fallback estiver publicado e verificado.
-- Impede que versões antigas registrem pedidos fora da checagem de disponibilidade.
begin;
revoke execute on function public.solicitar_visita(jsonb) from public, anon, authenticated;
commit;
