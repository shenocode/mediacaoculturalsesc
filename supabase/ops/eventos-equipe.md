# Eventos da equipe e disponibilidade

O seletor começa desligado em produção. Antes de liberar: aplicar `15_eventos_equipe_agenda_publica.sql` e publicar **apenas** o patch de disponibilidade sobre a versão da função que já estiver no ar, preservando os avisos e o cálculo de ônibus daquela versão. Nunca publicar o arquivo inteiro de `main` enquanto o novo cálculo estiver pausado. Conferir o calendário interno e o endpoint de horários antes de ativar `EVENTOS_EQUIPE_ATIVOS`.

Escolher “Evento da equipe” e responder Sim ou Não sobre bloquear horários de grupos. A escala continua mostrando o evento às pessoas marcadas; dizer Não não torna essas pessoas livres. Eventos internos não vão para a agenda anônima, não entram na contagem de visitas realizadas e não devem ser usados para reservar ônibus. Eventos antigos mantêm o bloqueio atual; não há conversão automática. A revisão de cada formação existente é um passo separado.

Ao publicar, validar também a rota pública de contingência: o RPC legado `solicitar_visita` registra pedidos quando a função está fora do ar e hoje não aplica disponibilidade. Isso já existe e não é alterado por este PR; não ativar o seletor até o formulário novo estar validado e o fallback antigo desativado. Se a leitura de configuração ou agendamentos falhar, o endpoint devolve indisponibilidade e não grava reserva.

Para gerar a versão isolada para revisão, `node supabase/ops/patch-eventos-equipe.mjs /caminho/do/index.ts-publicado > /tmp/index-eventos.ts`. O script confere as âncoras e não aplica nada em produção. Não use esse arquivo se a versão publicada mudar após a conferência.
