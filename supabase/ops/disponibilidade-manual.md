# Disponibilidade de agendamento manual

O PR muda o formulário e prepara uma nova ação interna, `dispon_manual`. A ação só consulta; exige login com perfil de supervisão, equipe ou gestão de agendamentos. O público continua com os próprios formulários, regras de dias/lotação e envio. Esta mudança não ativa permanência estendida no público, evento interno, nem mexe em agendamentos gravados.

O merge da página troca a ordem dos campos. Na função anterior, a página sinaliza que a consulta antecipada não está ativa e conserva a conferência anterior ao salvar. O cálculo novo só aparece depois de publicar separadamente a ação interna e confirmar que a função está respondendo à versão esperada. Não publique o `index.ts` do repositório inteiro, porque a função servida contém mudanças e avisos que não podem ser substituídos.

Depois de aprovação específica para publicar a função:
1. Baixe e guarde a fonte realmente servida. Compare o contrato do cálculo, incluindo duração, permanência, versões públicas e avisos. Use `node supabase/ops/patch-disponibilidade-manual.mjs COPIA_PUBLICADA > CANDIDATA` e revise o diff. Deve haver somente o bloco interno novo. Se as âncoras, parâmetros, comportamento ou testes não coincidirem, pare.
2. Exercite a candidata em ambiente isolado com dados fictícios. Confira consulta interna por perfil, verificação na hora de salvar, resultado pendente, e que o caminho público (incluindo pré-reserva e avisos) está intacto. Confira também edição sem conflito com a própria ficha e repetição em outra data.
3. Depois de publicar só a candidata revisada, confira leitura em sessão interna sem gravar, e o formulário público sem enviar. Se necessário, restaure a fonte guardada. Não use uma visita falsa no painel de produção.

O salvamento manual consulta novamente antes de gravar, mas consulta e gravação são operações separadas (como antes). Este PR não cria uma trava transacional contra duas gravações simultâneas. Um ajuste desse tipo precisa de proposta própria de banco e revisão de todas as exceções internas.
