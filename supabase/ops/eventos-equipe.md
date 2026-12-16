# Eventos da equipe e disponibilidade

O seletor começa desligado em produção. Faça a preparação primeiro, com revisão e merge da supervisão sem alterar a flag (nem sua versão no HTML). Depois do merge e do aval para a janela de publicação, confira a fonte que está no ar e preserve uma cópia para reversão.

Ordem de publicação:

1. Confirmar que não há novas reservas em conflito com os intervalos aprovados. Guardar uma cópia privada dos registros a converter, sem publicá-los no repositório.
2. Antes de categorizar qualquer evento, instalar o filtro de agenda anônima (SQL15) e a política de perfis (SQL22), que mantém o acesso de Equipe, Supervisão e Agendamentos e exclui contas pendentes. Em produção, ambos já foram aplicados em 16/12/2026; não reexecutar sem conferir o estado do banco. Aplicar somente o delta de disponibilidade à função servida; confirmar a versão publicada e fazer leitura de disponibilidade sem criar reservas reais.
3. Corrigir e categorizar os eventos existentes em uma transação que valide os registros e interrompa em caso de novos conflitos. Conferir que os eventos aparecem com login, somem da agenda anônima e que somente os marcados para bloquear fecham horários.
4. Só então abrir um PR separado para ligar a flag e atualizar a versão de cache de `config.js`. O seletor aparece depois do merge desse segundo PR. Se algum teste falhar, manter o seletor desligado. Se for preciso reverter após converter dados, restaurar os registros antes de retirar o filtro da agenda anônima ou a regra de disponibilidade.

### Formações aprovadas

Reaproveitar os cinco registros existentes, sem criar novas linhas. Não registrar uma visita de grupo em nome da equipe.

| Dia | Encontro | Horário | Bloqueia visitas? |
| --- | --- | --- | --- |
| 06/01/2027 | Remoto, novas estagiárias | 09h–12h e 13h–16h; pausa para almoço registrada na observação | Não |
| 07/01/2027 | Remoto, novas estagiárias | 09h–12h e 13h–16h; pausa para almoço registrada na observação | Não |
| 08/01/2027 | Remoto, equipe da manhã | 10h–13h; em duplas se houver visita agendada | Não |
| 08/01/2027 | Remoto, Giulia | 16h–17h30 | Não |
| 18/02/2027 | Presencial, toda a equipe | 08h–17h (provisório) | Sim; não deve retirar a opção de 19h |

O curso de 08/01 fica em observação, sem horário fixo e sem bloquear a agenda. Antes da conversão, reconfirmar os registros e o estado da agenda. Qualquer divergência interrompe a operação inteira; não corrigir registros não relacionados nem cancelar agendamentos.

### Verificações

Ao publicar, confirmar que o RPC legado `solicitar_visita` continua sem permissão para a rota pública: ele não valida a disponibilidade. Não reabilitá-lo como contingência. A função pública deve continuar recusando reservas quando a leitura da configuração ou da agenda falhar. Para os testes, use somente consultas de leitura em produção e dados fictícios para testar envio ou alteração.

No seletor “Evento interno”, Equipe e Supervisão escolhem Sim ou Não para bloquear horários de grupos. O evento continua na escala das pessoas marcadas independentemente dessa escolha. Na interface do perfil Agendamentos, a ficha de evento é de consulta; as ações de visita de grupo permanecem como antes. O PR só muda a interface e documenta a política de produção; não aplica uma nova política ao banco. Eventos internos não vão para a agenda anônima, não contam como visitas realizadas e não reservam ônibus. As inscrições de oficinas são separadas e não fazem parte desta publicação.

Para gerar a versão isolada para revisão, `node supabase/ops/patch-eventos-equipe.mjs /caminho/do/index.ts-publicado > /tmp/index-eventos.ts`. O script confere as âncoras e não aplica nada em produção. Não use esse arquivo se a versão publicada mudar após a conferência.
