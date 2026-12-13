-- 20_escala_rodizio_she_giu.sql
-- Escala nova da She e da Giu a partir de 14/12/2026 (pedido da She em 13/12):
-- rodízio de 2 semanas (padrão A e padrão B), segunda é folga das duas,
-- sábado de meio período alternado com compensação nos dias da semana anteriores.
--
-- Semana A (14/12, 28/12, 11/01, 25/01...): Giu trabalha ter; She trabalha sábado
-- inteiro e domingo. Sábado da Giu é meio período (compensação da Giu: a definir).
-- Semana B (21/12, 04/01, 18/01...): She trabalha ter; Giu trabalha sábado
-- inteiro e domingo. Sábado da She é meio período; She faz 30 min a mais por dia
-- nos dias da semana que antecedem esse sábado (por isso 8h-17h30 na semana B).
-- 24, 25, 31/12 e 01/01 ficam como folga das duas (X na grade que ela desenhou).
--
-- Os campos fixos seg..dom das duas são limpos: quem vale é o rot. O painel lê
-- rot em rotTurno() (index.html). Antes de 14/12/2026 o histórico não muda,
-- porque rotTurno devolve null e o painel cai no turno fixo de cada dia.
--
-- ATENÇÃO (assunções a confirmar com a She, fáceis de editar depois neste JSON):
-- * domingo de quem trabalha: 9h15-15h30 (mesmo molde do domingo do Guilherme);
-- * sábado de meio período da She: 9h15-13h15 (metade do sábado atual 9h15-18h15);
-- * sábado de meio período da Giu: 12h-15h15 (metade do sábado atual 12h-18h15);
-- * compensação da Giu ainda indefinida: dias de semana dela ficam sem acréscimo.

update docs
set data = data || jsonb_build_object(
      'seg', '', 'ter', '', 'qua', '', 'qui', '', 'sex', '', 'sab', '', 'dom', '',
      'rot', jsonb_build_object(
        'ini', '2026-12-14',
        'a', jsonb_build_object(
          'dom', '9h15-15h30', 'seg', '', 'ter', '',
          'qua', '8h-17h', 'qui', '8h-17h', 'sex', '8h-17h',
          'sab', '9h15-18h15'),
        'b', jsonb_build_object(
          'dom', '', 'seg', '', 'ter', '8h-17h30',
          'qua', '8h-17h30', 'qui', '8h-17h30', 'sex', '8h-17h30',
          'sab', '9h15-13h15 · 1/2'),
        'excecoes', jsonb_build_object(
          '2026-12-24', '', '2026-12-25', '', '2026-12-31', '', '2027-01-01', '')))
    , updated_at = now()
where path = 'equipe' and id = 'mv6uwiuk8p2s';  -- Sheila Rocha (She)

update docs
set data = data || jsonb_build_object(
      'seg', '', 'ter', '', 'qua', '', 'qui', '', 'sex', '', 'sab', '', 'dom', '',
      'rot', jsonb_build_object(
        'ini', '2026-12-14',
        'a', jsonb_build_object(
          'dom', '', 'seg', '', 'ter', '15h15-21h30',
          'qua', '15h15-21h30', 'qui', '15h15-21h30', 'sex', '15h15-21h30',
          'sab', '12h-15h15 · 1/2'),
        'b', jsonb_build_object(
          'dom', '9h15-15h30', 'seg', '', 'ter', '',
          'qua', '15h15-21h30', 'qui', '15h15-21h30', 'sex', '15h15-21h30',
          'sab', '12h-18h15'),
        'excecoes', jsonb_build_object(
          '2026-12-24', '', '2026-12-25', '', '2026-12-31', '', '2027-01-01', '')))
    , updated_at = now()
where path = 'equipe' and id = 'mv47ap839ai9';  -- Giulia Zen (Giu)
