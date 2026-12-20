# Liberação do layout em cards da inscrição

O formulário novo (cards de oficinas) funciona mesmo antes da migração SQL:
sem ela, agrupa por tema e não mostra foto/sinopse. A migração só acrescenta
`ideiaId` em cada sessão e o mapa `oficinas` (título, capa, sinopse, faixa,
local) ao retorno de `inscricao_publica()`.

1. Faça o merge do PR e confirme que o site serve `inscricao.js?v=11`.
   Abra o formulário público: os cards devem aparecer (talvez sem foto).
   Não envie inscrição fictícia no banco real.
2. Como supervisão, abra Programa Educativo > Inscrição Oficinas uma vez:
   a sincronização grava `oficinas` em `config/inscricao` e as sessões
   automáticas passam a mostrar o selo "⧉ Automática".
3. No Supabase, aplique somente `supabase/sql/24_inscricao_cards_oficinas.sql`.
   Ela aborta se `inscricao_publica()` não existir e não altera dados.
4. Recarregue o formulário público anônimo: cards com foto, sinopse, faixa
   etária e local; selecionar dias/horários em mais de uma oficina e conferir
   o resumo, sem enviar.

## Voltar atrás

Reaplicar a definição anterior de `inscricao_publica()` (a de
`12_inscricoes.sql`) remove foto/sinopse do retorno; o formulário volta a
agrupar por tema. Nenhuma inscrição ou sessão é alterada.
