# Aviso interno de nova solicitação

O novo aviso tem remetente, destinatário e cópia independentes. O recibo do solicitante e o ofício não mudam. A migração `14_aviso_interno_visita.sql` só disponibiliza leitura para o backend: sem configuração ativa, a função usa a configuração anterior. O painel de supervisão continua gerindo a configuração legada, inclusive o remetente do recibo, e não mostra a nova configuração.

## Publicação separada do ônibus

O código publicado de `supabase/functions/logistica-visita/index.ts` foi conferido em 11/12/2026 e bate byte a byte com o commit `eb5a251`. **Não publique o arquivo inteiro de `main`** enquanto o novo cálculo de ônibus estiver em espera. Antes de qualquer publicação, confirme novamente o código publicado. Pegue somente o diff desse arquivo no PR e aplique ao código atualmente publicado; se ele mudou ou o patch não aplicar limpo, pare e reavalie. A alteração da função é só na composição do aviso interno. O patch também fica no `main` quando este PR for integrado, para não ser perdido numa futura publicação do cálculo.

1. Confirmar domínio verificado no Resend e que a credencial de envio em uso pode usar o novo remetente. Não girar a chave nem trocar o plano sem aprovação.
2. Com autorização, aplicar a migração e publicar só o patch compatível com a versão em produção. Verificar em leitura a versão e a disponibilidade pública, sem submeter pedido. Ainda não haverá mudança nos avisos.
3. Após aprovação da ativação, criar ou atualizar **só** a chave privada `visita_aviso_interno_v2` com um JSON (`ativo: true`, `de`, `para` e `cc`), com endereços aprovados e `para` diferente de `cc`. Conferir sem expor a chave do Resend; a configuração legada não muda. Qualquer envio de teste é uma autorização separada. Em caso de falha, desative o novo aviso (`ativo: false`) e o aviso volta para a configuração legada sem novo deploy.

Teste local, sem conta nem e-mail real: `node tests/aviso-interno.mjs [caminho-opcional-do-codigo-da-funcao]`.
