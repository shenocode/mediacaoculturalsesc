-- 20_escala_rodizio_she_giu.sql
-- Escala nova da She e da Giu a partir de 14/12/2026 (pedido da She em 13/12):
-- rodízio de 2 semanas (padrão A e padrão B), segunda é folga das duas,
-- sábado de meio período alternado com compensação nos dias da semana anteriores.
--
-- Semana A (14/12, 28/12, 11/01, 25/01...): Giu trabalha ter; She trabalha sábado
-- inteiro e domingo. Sábado da Giu é meio período (compensação da Giu: a definir).
-- Semana B (21/12, 04/01, 18/01...): She trabalha ter; Giu trabalha sábado
-- inteiro e domingo. Sábado da She é meio período; para fechar 40h na semana B
-- (ter–sex 32h + 4h do sábado = 36h), She faz 1h a mais por dia de ter a sex
-- (por isso 8h-18h na semana B: 9h de trabalho + 1h de almoço).
-- 24, 25, 31/12 e 01/01 ficam como folga das duas (X na grade que ela desenhou).
--
-- Os campos fixos seg..dom das duas são limpos: quem vale é o rot. O painel lê
-- rot em rotTurno() (index.html). Antes de 14/12/2026 o histórico não muda,
-- porque rotTurno devolve null e o painel cai no turno fixo de cada dia.
--
-- Confirmado pela She (13/12): o domingo de trabalho dela cumpre 8h, no mesmo
-- molde do sábado inteiro (9h15-18h15, com 1h de almoço). O ajuste antigo de
-- 23/12 e 30/12 saiu do código; ela ajusta pontuais na mão pelo painel.
-- Ainda assumido (marcado com * no PDF): domingo da Giu 9h15-15h30 (molde do
-- domingo do Guilherme) e as metades dos sábados de meio período (She 9h15-13h15,
-- Giu 12h-15h15). Compensação da Giu: a definir, dias dela sem acréscimo.

update docs
set data = data || jsonb_build_object(
      'seg', '', 'ter', '', 'qua', '', 'qui', '', 'sex', '', 'sab', '', 'dom', '',
      'rot', jsonb_build_object(
        'ini', '2026-12-14',
        'a', jsonb_build_object(
          'dom', '9h15-18h15', 'seg', '', 'ter', '',
          'qua', '8h-17h', 'qui', '8h-17h', 'sex', '8h-17h',
          'sab', '9h15-18h15'),
        'b', jsonb_build_object(
          'dom', '', 'seg', '', 'ter', '8h-18h',
          'qua', '8h-18h', 'qui', '8h-18h', 'sex', '8h-18h',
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
