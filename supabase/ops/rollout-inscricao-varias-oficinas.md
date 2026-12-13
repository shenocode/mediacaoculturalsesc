# Liberação da inscrição em várias oficinas

O formulário antigo deve continuar disponível durante toda a liberação. O PR não aplica SQL automaticamente e não habilita o lote. Não reexecute `12_inscricoes.sql` para instalar o lote e não altere os dados atuais de `config/inscricao`.

1. A She faz o merge. Confirme que o site serve `inscricao.js?v=9` e `supabase-shim.js?v=insc-6`, que abre o fluxo de uma sessão e que o número do Educativo não reapareceu. Não envie inscrição fictícia no banco real.
2. Na instância do Supabase usada pelo formulário público, aplique somente `supabase/sql/21_inscricao_varias_oficinas.sql`. A migração acrescenta duas funções, sem alterar o fluxo de uma sessão ou ativar a interface. Ela aborta se a função antiga estiver ausente. Verifique as permissões de `anon` e `authenticated` no banco e consulte `inscricao_multiplas_habilitadas` pela API pública: deve retornar `false`, sem erro. Confirme que `inscricao_publica` ainda devolve as sessões corretamente.
3. Depois dessas verificações, ative separadamente. Execute apenas com autorização para liberar a versão pública:

   ```sql
   insert into public.docs(path,id,data)
   values ('config','inscricao-multiplas','{"ativa":true}'::jsonb)
   on conflict (path,id) do update
   set data=public.docs.data || excluded.data, updated_at=now();
   ```

4. Confira a API (`true`) e o formulário público anônimo. Escolha horários de dois dias e confira o contador e o botão, sem enviar o formulário. Confirme que o endereço continua o mesmo e que o contato do Educativo continua oculto. O envio completo e o rollback foram exercitados com dados fictícios em ambiente isolado, não com vagas reais.

## Voltar ao fluxo de uma sessão

Sem alterar as inscrições existentes, desligue apenas o sinal da inscrição em lote:

```sql
update public.docs
set data=data || '{"ativa":false}'::jsonb, updated_at=now()
where path='config' and id='inscricao-multiplas';
```

Confirme a API (`false`) e o seletor de dia único na página recarregada. Uma aba que ainda estiver aberta no modo múltiplo não deve criar reservas após o desligamento: a função verifica o sinal no banco em cada chamada.

## Teste local do SQL

Com `@electric-sql/pglite` disponível no ambiente Node, rode `node tests/inscricao-varias-oficinas.mjs` a partir da raiz do repositório. O teste só usa banco temporário em memória.
