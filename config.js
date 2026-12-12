// Preencha com os dados do seu projeto (Supabase > Project Settings > API).
// A chave "anon" pode ficar aqui no site: quem protege os dados são as regras (RLS) do 01_schema.sql.
// NUNCA coloque a chave "service_role" neste arquivo.
window.PAINEL_CONFIG = {
  SUPABASE_URL: 'https://bokdpzexxnkkireapnza.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJva2RwemV4eG5ra2lyZWFwbnphIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMyOTMzMTQsImV4cCI6MjEwODg2OTMxNH0.uW0edslV3XNzoumaDCNbb8ii3Gz4buIA61bAqvxPDDk',
  BUCKET: 'midia',
  // Cota do Supabase: enquanto true, o envio de fotos/vídeos para a galeria fica desativado (e a geração automática de miniaturas pausa).
  // Para reativar, troque por false.
  UPLOAD_GALERIA_BLOQUEADO: false,
  // Enquanto as regras de horário são definidas: true = a supervisão salva a visita no horário escolhido,
  // sem bloqueio do cálculo do ônibus. Para voltar ao bloqueio, troque por false.
  AGENDAMENTO_HORARIO_LIVRE: true,
  // Ligue só depois da RPC de calendário e do patch isolado de disponibilidade.
  EVENTOS_EQUIPE_ATIVOS: false
};
