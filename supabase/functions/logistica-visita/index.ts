import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TIPOS = new Set([
  "Particular",
  "Escola Estadual",
  "Escola Municipal",
  "ONG",
  "Universidade",
  "Empresa",
  "Sesc / funcionários",
  "Outros",
]);

const OCUPA = new Set(["Solicitado", "Agendado", "Confirmado", "Realizado", "A conferir"]);
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const JANELA_PUBLICA_MIN = 90;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

type Ponto = { lat: number; lng: number; endereco: string };
type Embarque = { endereco: string; hora: string };
export type Cfg = {
  enderecoSesc: string;
  horarios: string[];
  durPadrao: number;
  durMin: number;
  margem: number;
  lotacao: number;
  grades: Record<string, string[]>;
  meses: Record<string, SlotMes[]>;
  tituloFormulario: string;
  textoFormulario: string;
};
export type SlotMes = { hora: string; fim: string; rotulo: string };
export type Visita = {
  id: string;
  escola: string;
  data: string;
  hora: string;
  fim: string;
  status: string;
  transporte: string;
  enderecos: string[];
  embarques: Embarque[];
  embOrigem: string;
  embSesc: string;
  busLivreHora: string;
  busLivreEndereco: string;
  logisticaPendente: boolean;
  categoriaEvento?: "equipe" | "grupo";
  bloqueiaGrupos?: boolean;
  estendida: boolean;
  extensaoPendente?: boolean;
  voltaLimite: string;
  voltaMin: number;
};

/** Janela em que o ônibus está comprometido: ida (origem -> Sesc) ou volta (Sesc -> origem). */
export type Janela = { ini: number; fim: number; de: string; para: string; rotulo: string; vid: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function clamp(v: unknown, min: number, max: number, fallback: number) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function horaOk(s: string) {
  return HORA.test(s);
}

/** Aceita 9:00, 9h00, 09:00 etc. */
function normHora(s: unknown) {
  const m = String(s ?? "").trim().match(/^(\d{1,2})\s*[:hH]\s*(\d{2})$/);
  if (!m) return "";
  const h = m[1].padStart(2, "0");
  const mm = m[2];
  const out = h + ":" + mm;
  return horaOk(out) ? out : "";
}

function toMin(s: string) {
  if (!horaOk(s)) return null;
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}

function toHH(mins: number) {
  if (!Number.isFinite(mins)) return "";
  const m = Math.round(mins);
  if (m < 0 || m >= 24 * 60) return "";
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

// Grade especial de um mês (cardápio de janeiro/2027), igual à do painel:
// vale para todos os dias do mês, salvo grade de um dia específico. Editável
// em Gestão dos agendamentos > Grade de um mês; mês salvo vazio volta à geral.
const MESES_PADRAO: Record<string, SlotMes[]> = {
  "2027-01": [
    { hora: "09:00", fim: "10:30", rotulo: "Mediação" },
    { hora: "12:00", fim: "15:00", rotulo: "Horário estendido — tour e atividade extra no Sesc, lanche e mediação" },
    { hora: "15:00", fim: "16:30", rotulo: "Mediação" },
    { hora: "18:00", fim: "19:30", rotulo: "Mediação" },
  ],
};
function normSlotsMes(lista: unknown): SlotMes[] | null {
  if (!Array.isArray(lista)) return null;
  const out: SlotMes[] = [], seen = new Set<string>();
  for (const x of lista as Record<string, unknown>[]) {
    const hora = String(x?.hora || "").trim(), fim = String(x?.fim || "").trim();
    if (!horaOk(hora) || seen.has(hora)) continue;
    seen.add(hora);
    out.push({ hora, fim: horaOk(fim) && fim > hora ? fim : "", rotulo: String(x?.rotulo || "").trim().slice(0, 160) });
  }
  return out.sort((a, b) => a.hora.localeCompare(b.hora));
}
function mesesDe(raw: Record<string, unknown> | null): Record<string, SlotMes[]> {
  const meses: Record<string, SlotMes[]> = {};
  const salvo = raw?.meses && typeof raw.meses === "object" && !Array.isArray(raw.meses)
    ? raw.meses as Record<string, unknown> : {};
  for (const [mes, lista] of Object.entries(salvo)) {
    if (!/^\d{4}-\d{2}$/.test(mes)) continue;
    const slots = normSlotsMes(lista);
    if (slots) meses[mes] = slots;
  }
  for (const mes of Object.keys(MESES_PADRAO)) {
    if (!(mes in meses)) meses[mes] = normSlotsMes(MESES_PADRAO[mes]) || [];
  }
  return meses;
}

export function cfgDe(raw: Record<string, unknown> | null): Cfg {
  const lista = Array.isArray(raw?.horarios) ? raw!.horarios.map((h) => String(h || "").trim()).filter(horaOk) : [];
  const grades: Record<string, string[]> = {};
  const g = raw?.grades;
  if (g && typeof g === "object" && !Array.isArray(g)) {
    for (const [dia, horas] of Object.entries(g as Record<string, unknown>)) {
      if (!DIA.test(dia) || !Array.isArray(horas)) continue;
      const hs = horas.map((h) => String(h || "").trim()).filter(horaOk);
      if (hs.length) grades[dia] = hs;
    }
  }
  const durPadrao = clamp(raw?.durPadrao, 20, 240, 60);
  let durMin = clamp(raw?.durMin, 15, 240, 40);
  if (durMin > durPadrao) durMin = durPadrao;
  return {
    enderecoSesc: String(raw?.enderecoSesc || "").trim(),
    horarios: lista.length ? lista : gradePadrao(),
    durPadrao,
    durMin,
    margem: clamp(raw?.margem, 0, 60, 10),
    lotacao: clamp(raw?.lotacao, 1, 80, 40),
    grades,
    meses: mesesDe(raw),
    tituloFormulario: String(raw?.tituloFormulario || '').trim().slice(0, 120),
    textoFormulario: String(raw?.textoFormulario || '').slice(0, 8000),
  };
}

// Grade padrão: 8:00 às 20:00, de 15 em 15 minutos (igual à do painel).
function gradePadrao(): string[] {
  const o: string[] = [];
  for (let t = 8 * 60; t <= 20 * 60; t += 15) o.push(("0" + Math.floor(t / 60)).slice(-2) + ":" + ("0" + (t % 60)).slice(-2));
  return o;
}

export function slotsDia(cfg: Cfg, dia: string): SlotMes[] {
  if (cfg.grades[dia]?.length) return cfg.grades[dia].map((hora) => ({ hora, fim: "", rotulo: "" }));
  const mes = String(dia || "").slice(0, 7);
  if (mes && cfg.meses[mes]?.length) return cfg.meses[mes];
  return cfg.horarios.map((hora) => ({ hora, fim: "", rotulo: "" }));
}
function horariosDia(cfg: Cfg, dia: string) {
  return slotsDia(cfg, dia).map((x) => x.hora);
}
// Duração própria do horário da grade do mês (ex.: estendido 12h–15h = 180).
export function durSlot(cfg: Cfg, dia: string, hora: string): number {
  const x = slotsDia(cfg, dia).find((y) => y.hora === hora);
  const ini = toMin(hora), fim = x ? toMin(x.fim) : null;
  return ini != null && fim != null && fim > ini ? fim - ini : 0;
}

function texto(v: unknown, max: number) {
  return String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const REMETENTE = "Mediação Cultural Sesc <onboarding@resend.dev>";

/**
 * Envio automático do ofício ao confirmar a visita.
 * Pausado: confirmar só grava o status. O PDF, o texto e a chave do Resend continuam neste arquivo.
 * Para retomar, troque para true e publique a função.
 */
const OFICIO_ATIVO = false;
const SITE_PUBLICO = "https://mediacaosesc.sherocha.com.br";

function emailOk(s: string) {
  return EMAIL.test(s) && s.length <= 120;
}

function html(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));
}


/** Link que abre a ficha no painel. Usa o endereço de quem enviou; se faltar, o site publicado. */
function linkFicha(req: Request, id: string) {
  let origin = SITE_PUBLICO;
  let path = "/";
  const ref = req.headers.get("referer") || "";
  const ori = req.headers.get("origin") || "";
  try {
    const u = new URL(ref || ori || SITE_PUBLICO);
    if (u.protocol === "http:" || u.protocol === "https:") {
      origin = u.origin;
      path = ref && /\.html$/i.test(u.pathname) ? u.pathname : "/";
    }
  } catch { /* fica o site publicado */ }
  return origin + path + "?ficha=" + encodeURIComponent(id) + "#agendamentos";
}


// Regras da solicitação pública em Piracicaba. Não se aplicam a calcular/confirmar.
function domingoPascoaUtc(ano: number): number {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return Date.UTC(ano, Math.floor(n / 31) - 1, n % 31 + 1);
}

function hojePiracicaba(agora = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(agora);
  const parte = (tipo: string) => p.find((x) => x.type === tipo)?.value || "";
  return `${parte("year")}-${parte("month")}-${parte("day")}`;
}

function erroDataPublica(dia: string, onibus: boolean): string {
  const data = new Date(dia + "T12:00:00Z");
  if (!DIA.test(dia) || !Number.isFinite(data.getTime()) || data.toISOString().slice(0, 10) !== dia) return "Informe uma data válida.";
  if (dia < hojePiracicaba()) return "Essa data já passou.";
  const dow = data.getUTCDay();
  if (!onibus) return dow === 1 ? "Às segundas não há visita." : "";
  if (dow === 0 || dow === 1 || dow === 6) return "Com ônibus do Sesc, as visitas não acontecem às segundas, sábados e domingos.";
  // Fechamento do ônibus em 2027; segunda já é bloqueada. Cinzas não entra.
  if (dia === "2027-02-09") return "Com ônibus do Sesc, as visitas não acontecem no Carnaval.";
  // 09/07: SP, Lei 9.497/97; 13/06 e 08/12: Piracicaba, Leis 1.925/72 e 1.470/67.
  const fixos = ["01-01", "04-21", "05-01", "06-13", "07-09", "09-07", "10-12", "11-02", "11-15", "11-20", "12-08", "12-25"];
  const pascoa = domingoPascoaUtc(data.getUTCFullYear());
  // Paixão de Cristo e Corpus Christi: Lei municipal 1.470/67.
  const moveis = [-2, 60].map((off) => new Date(pascoa + off * 86400000).toISOString().slice(0, 10));
  if (fixos.includes(dia.slice(5)) || moveis.includes(dia)) return "Com ônibus do Sesc, as visitas não acontecem em feriados.";
  return "";
}

function erroLotacaoPublica(valor: unknown): string {
  const n = typeof valor === "number" ? valor : (typeof valor === "string" && /^\d+$/.test(valor.trim()) ? Number(valor) : NaN);
  return Number.isInteger(n) && n >= 30 && n <= 44 ? "" : "Para usar o ônibus do Sesc, informe de 30 a 44 pessoas.";
}

function lgpdOk(v: unknown) {
  return v === true || v === "true" || v === "sim" || v === "1";
}

type Anexo = { filename: string; content: string; contentType?: string };

async function enviarEmail(
  key: string,
  de: string,
  para: string,
  assunto: string,
  corpo: string,
  anexos?: Anexo[],
  copia?: string,
) {
  const payload: Record<string, unknown> = { from: de, to: [para], subject: assunto, html: corpo };
  if (copia && copia !== para) payload.cc = [copia];
  if (anexos && anexos.length) {
    payload.attachments = anexos.map((a) => ({
      filename: a.filename,
      content: a.content,
      content_type: a.contentType || "application/pdf",
    }));
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (r.ok) return "";
  let msg = "O envio do e-mail foi recusado.";
  try {
    const j = await r.json();
    const t = typeof j?.message === "string" ? j.message : "";
    if (t) msg = t.slice(0, 180);
  } catch { /* a resposta do Resend veio sem texto */ }
  return msg;
}

function dataBr(dia: string) {
  if (!DIA.test(dia)) return dia;
  return dia.slice(8, 10) + "/" + dia.slice(5, 7) + "/" + dia.slice(0, 4);
}

function bytesB64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function asciiPdf(s: string) {
  return String(s || "")
    .replace(/[ÁÀÂÃÄ]/g, "A").replace(/[áàâãä]/g, "a")
    .replace(/[ÉÈÊË]/g, "E").replace(/[éèêë]/g, "e")
    .replace(/[ÍÌÎÏ]/g, "I").replace(/[íìîï]/g, "i")
    .replace(/[ÓÒÔÕÖ]/g, "O").replace(/[óòôõö]/g, "o")
    .replace(/[ÚÙÛÜ]/g, "U").replace(/[úùûü]/g, "u")
    .replace(/Ç/g, "C").replace(/ç/g, "c").replace(/Ñ/g, "N").replace(/ñ/g, "n")
    .replace(/[—–·•]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, "?");
}

/** PDF simples (Helvetica) com o ofício da confirmação. */
function oficioPdf(ficha: Record<string, unknown>, emailDevolucao: string): Uint8Array {
  const linhas: string[] = [];
  const push = (s: string) => {
    const t = asciiPdf(String(s || "").replace(/[\r\n\t]+/g, " ")).trim();
    if (!t) {
      linhas.push("");
      return;
    }
    const max = 90;
    let rest = t;
    while (rest.length > max) {
      let corte = rest.lastIndexOf(" ", max);
      if (corte < 40) corte = max;
      linhas.push(rest.slice(0, corte).trim());
      rest = rest.slice(corte).trim();
    }
    if (rest) linhas.push(rest);
  };
  const escola = texto(ficha.escola, 160);
  const dia = texto(ficha.data, 10);
  const hora = texto(ficha.hora, 5);
  const fim = texto(ficha.fim, 5);
  const transporte = texto(ficha.transporte, 40);
  const onibus = transporte === "Ônibus do Sesc";
  push("OFICIO - CONFIRMACAO DE AGENDAMENTO DE VISITA");
  push("Mediacao Cultural - Sesc Piracicaba");
  push("");
  push("Instituicao / grupo: " + escola);
  push("Data da visita: " + dataBr(dia));
  push("Horario da visita no Sesc: " + hora + (fim ? " ate " + fim : ""));
  if (texto(ficha.alunos, 6)) push("Numero de pessoas: " + texto(ficha.alunos, 6));
  if (texto(ficha.tipo, 40)) push("Tipo de instituicao: " + texto(ficha.tipo, 40));
  if (texto(ficha.serie, 80)) push("Faixa etaria / serie: " + texto(ficha.serie, 80));
  if (texto(ficha.resp, 120)) push("Responsavel pelo grupo: " + texto(ficha.resp, 120));
  if (texto(ficha.contato, 40)) push("Telefone: " + texto(ficha.contato, 40));
  if (texto(ficha.email, 120)) push("E-mail da instituicao: " + texto(ficha.email, 120));
  if (texto(ficha.pcd, 200)) push("Acessibilidade: " + texto(ficha.pcd, 200));
  push("Transporte: " + (transporte || "Nao informado"));
  if (onibus) {
    const emb = Array.isArray(ficha.embarques) ? ficha.embarques as { endereco?: string; hora?: string }[] : [];
    if (emb.length) {
      emb.forEach((e, i) => {
        push((i === 0 ? "Embarque na origem: " : "Parada de embarque: ") + texto(e.hora, 5) + " - " + texto(e.endereco, 180));
      });
    } else if (texto(ficha.embOrigem, 5)) {
      push("Embarque na origem: " + texto(ficha.embOrigem, 5));
      const ends = Array.isArray(ficha.enderecos) ? ficha.enderecos.map((x) => texto(x, 180)).filter(Boolean) : [];
      if (ends[0]) push("Endereco de embarque: " + ends[0]);
    }
    if (texto(ficha.embSesc, 5)) push("Embarque no destino (volta no Sesc): " + texto(ficha.embSesc, 5));
  }
  if (texto(ficha.obs, 500)) {
    push("");
    push("Observacoes: " + texto(ficha.obs, 500));
  }
  push("");
  push("INSTRUCOES PARA A INSTITUICAO");
  push("1. Imprima este documento no papel timbrado da instituicao.");
  push("2. Assine e carimbe o documento.");
  push("3. Digitalize (foto nitida ou PDF) e envie por e-mail para:");
  push(emailDevolucao || "(e-mail da supervisao a informar)");
  push("4. Guarde o comprovante de envio ate a data da visita.");
  push("");
  push("A visita fica confirmada apos o recebimento do oficio assinado.");

  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const ops: string[] = ["BT", "/F1 11 Tf", "14 TL", "50 800 Td"];
  linhas.forEach((ln, i) => {
    if (i === 0) ops.push("/F1 13 Tf");
    else if (i === 1) ops.push("/F1 10 Tf");
    else if (ln.startsWith("INSTRUCOES")) ops.push("/F1 12 Tf");
    else if (i === 2) ops.push("/F1 11 Tf");
    ops.push("(" + esc(ln || " ") + ") Tj", "T*");
    if (i === 0 || ln.startsWith("INSTRUCOES")) ops.push("/F1 11 Tf");
  });
  ops.push("ET");
  const stream = ops.join("\n");
  const enc = new TextEncoder();
  const streamBytes = enc.encode(stream);
  const pieces = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n",
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj\n",
    "4 0 obj<< /Length " + streamBytes.length + " >>stream\n" + stream + "\nendstream\nendobj\n",
    "5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n",
  ];
  const header = enc.encode("%PDF-1.4\n");
  const parts = [header, ...pieces.map((p) => enc.encode(p))];
  const off = [0];
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) off.push(pos);
    pos += parts[i].length;
  }
  let xref = "xref\n0 " + (pieces.length + 1) + "\n0000000000 65535 f \n";
  for (let i = 1; i < off.length; i++) xref += String(off[i]).padStart(10, "0") + " 00000 n \n";
  const tail = enc.encode(xref + "trailer<< /Size " + (pieces.length + 1) + " /Root 1 0 R >>\nstartxref\n" + pos + "\n%%EOF\n");
  const out = new Uint8Array(pos + tail.length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  out.set(tail, at);
  return out;
}

function visitaDe(id: string, d: Record<string, unknown>): Visita | null {
  const data = texto(d.data, 10);
  const hora = normHora(d.hora) || texto(d.hora, 5);
  if (!DIA.test(data) || !horaOk(hora)) return null;
  const enderecos = Array.isArray(d.enderecos)
    ? d.enderecos.map((x) => texto(x, 180)).filter(Boolean).slice(0, 4)
    : [];
  const embarques = Array.isArray(d.embarques)
    ? d.embarques.map((e) => {
      const o = e && typeof e === "object" ? e as Record<string, unknown> : {};
      return { endereco: texto(o.endereco, 180), hora: normHora(o.hora) || texto(o.hora, 5) };
    }).filter((e) => horaOk(e.hora)).slice(0, 4)
    : [];
  return {
    id,
    escola: texto(d.escola, 160),
    data,
    hora,
    fim: normHora(d.fim) || texto(d.fim, 5),
    status: texto(d.status, 40) || "Agendado",
    transporte: texto(d.transporte, 40),
    enderecos,
    embarques,
    embOrigem: normHora(d.embOrigem) || texto(d.embOrigem, 5),
    embSesc: normHora(d.embSesc) || texto(d.embSesc, 5),
    busLivreHora: normHora(d.busLivreHora) || texto(d.busLivreHora, 5),
    busLivreEndereco: texto(d.busLivreEndereco, 180),
    logisticaPendente: d.logisticaPendente === true,
    categoriaEvento: d.categoriaEvento === "equipe" ? "equipe" : "grupo",
    bloqueiaGrupos: d.bloqueiaGrupos !== false,
    estendida: d.estendida === true,
    extensaoPendente: d.extensaoPendente === true,
    voltaLimite: normHora(d.voltaLimite) || "",
    voltaMin: clamp(d.voltaMin, 0, 600, 0),
  };
}

function ocupa(v: Visita) {
  return OCUPA.has(v.status);
}

/** Um horário só está livre se a visita inteira (durPadrao) couber sem cruzar a
 * reserva, do início ao fim real dela. Pode encostar no limite (uma termina
 * 14:30, a outra começa 14:30). Vale para ônibus e transporte próprio. */
export function ocupaHorario(v: Visita, hora: string, durPadrao: number, durNova = durPadrao) {
  if (!ocupa(v)) return false;
  if (v.categoriaEvento === "equipe" && v.bloqueiaGrupos === false) return false;
  const slot = toMin(hora);
  const ini = toMin(v.hora);
  if (slot == null || ini == null) return false;
  let fimV = toMin(v.fim);
  if (fimV == null || fimV <= ini) fimV = ini + durPadrao;
  return slot < fimV && ini < slot + durNova;
}

function onibus(v: Visita) {
  return ocupa(v) && v.transporte === "Ônibus do Sesc" && !v.logisticaPendente;
}

/** Janelas em que o ônibus fica comprometido com uma visita gravada: a ida
 * (primeiro embarque até a chegada ao Sesc) e a volta (saída do Sesc até a
 * origem). Em visita estendida, a volta acontece muito depois do fim da
 * mediação; entre uma coisa e outra o ônibus está livre no Sesc. */
export function janelasDe(v: Visita, cfg: Cfg): Janela[] {
  const out: Janela[] = [];
  const H = toMin(v.hora);
  const ori = v.enderecos[0] || v.busLivreEndereco || "";
  const emb0 = v.embarques[0];
  const iniIda = toMin(emb0?.hora || "") ?? toMin(v.embOrigem);
  if (iniIda != null && H != null && iniIda <= H) {
    out.push({ ini: iniIda, fim: H, de: emb0?.endereco || ori, para: cfg.enderecoSesc, rotulo: "ida", vid: v.id });
  }
  const s = toMin(v.embSesc);
  if (s != null && !(v.estendida && v.extensaoPendente)) {
    let vmin = v.voltaMin || 0;
    if (!vmin) {
      const bl = toMin(v.busLivreHora);
      if (bl != null && bl > s) vmin = bl - s;
    }
    if (!vmin) vmin = cfg.durPadrao;
    out.push({ ini: s, fim: s + vmin, de: cfg.enderecoSesc, para: ori, rotulo: "volta", vid: v.id });
  }
  if (!out.length && H != null) {
    const bl = toMin(v.busLivreHora) ?? toMin(v.fim) ?? (H + cfg.durPadrao);
    out.push({ ini: H, fim: Math.max(bl, H), de: ori, para: ori, rotulo: "trajeto", vid: v.id });
  }
  return out;
}

const geoCache = new Map<string, Ponto | null>();
type Trecho = { min: number; estimado: boolean };
type Fonte = { nome: "matrix" | "directions" | "osrm" | "reta"; osrmOff: boolean };
const minCache = new Map<string, Trecho>();

function comPrazo<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      () => { clearTimeout(timer); resolve(null); },
    );
  });
}

function minutosReta(a: Ponto, b: Ponto) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const la1 = a.lat * rad;
  const la2 = b.lat * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  if (!Number.isFinite(km)) return 20;
  const min = Math.round((km * 1.35) / 28 * 60) + 2;
  return Math.max(5, min);
}

function kmEntre(a: Ponto, b: Ponto) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function cidadeDe(endereco: string) {
  const uf = /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO|Brasil)$/i;
  const partes = endereco.split(/[,;]/).map((s) => s
    .replace(/\s*[–—-]\s*[A-Za-z]{2}\b/g, "")
    .replace(/\bCEP\b/ig, "")
    .replace(/\d{5}-?\d{3}/g, "")
    .trim()).filter(Boolean);
  for (let i = partes.length - 1; i >= 0; i--) {
    if (partes[i].length > 2 && !uf.test(partes[i]) && !/^\d+$/.test(partes[i])) return partes[i];
  }
  return "";
}

type TerritorioEmbarque = "piracicaba" | "outro-municipio" | "conferir";
type ResultadoGeo = {
  partial_match?: boolean;
  geometry?: { location?: { lat: number; lng: number } };
  address_components?: { types?: string[]; long_name?: string; short_name?: string }[];
};

// Consome a resposta que já existe, sem exigir número convencional (S/N e km
// são endereços legítimos). Não reutiliza nem armazena componentes entre pedidos.
function classificarTerritorio(resultados: ResultadoGeo[], cep: string): TerritorioEmbarque {
  const digitos = (v: string) => v.replace(/\D/g, "");
  const esperado = digitos(cep);
  if (esperado.length !== 8 || resultados.length !== 1 || resultados[0].partial_match) return "conferir";
  const partes = resultados[0].address_components || [];
  const parte = (tipo: string) => partes.find((p) => p.types?.includes(tipo));
  const municipio = parte("administrative_area_level_2") || parte("locality");
  const nome = municipio?.long_name?.trim().toLowerCase();
  const uf = parte("administrative_area_level_1")?.short_name;
  if (!nome || !uf || parte("country")?.short_name !== "BR" || digitos(parte("postal_code")?.long_name || "") !== esperado) return "conferir";
  return nome === "piracicaba" && uf === "SP" ? "piracicaba" : "outro-municipio";
}

// Gancho opcional para a conferência numa futura revisão do fluxo público.
// Sem resposta nova (cache, indisponibilidade), não há classificação segura.
async function geocode(key: string, endereco: string, perto?: Ponto | null, observar?: (resultados: ResultadoGeo[]) => void): Promise<Ponto | null> {
  const bias = perto ? `${perto.lat.toFixed(2)},${perto.lng.toFixed(2)}` : "";
  const k = endereco.trim().toLowerCase() + "|" + bias;
  if (geoCache.has(k)) return geoCache.get(k) || null;
  const u = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  u.searchParams.set("address", endereco);
  u.searchParams.set("region", "br");
  u.searchParams.set("components", "country:BR");
  u.searchParams.set("language", "pt-BR");
  if (perto) {
    const d = 0.35;
    u.searchParams.set("bounds", `${(perto.lat - d).toFixed(4)},${(perto.lng - d).toFixed(4)}|${(perto.lat + d).toFixed(4)},${(perto.lng + d).toFixed(4)}`);
  }
  u.searchParams.set("key", key);
  const r = await fetch(u);
  const j = await r.json().catch(() => null) as { results?: ResultadoGeo[] } | null;
  if (observar) observar(j?.results || []);
  const loc = j?.results?.[0]?.geometry?.location;
  const p = loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng) ? { lat: loc.lat, lng: loc.lng, endereco } : null;
  geoCache.set(k, p);
  return p;
}

async function geocodePerto(key: string, endereco: string, sesc: Ponto, cidade: string): Promise<Ponto | null> {
  const direto = await geocode(key, endereco, sesc);
  if (!direto) return null;
  if (!Number.isFinite(kmEntre(direto, sesc)) || kmEntre(direto, sesc) <= 80) return direto;
  if (!cidade || endereco.toLowerCase().includes(cidade.toLowerCase())) return direto;
  const ajustado = await geocode(key, endereco + ", " + cidade, sesc);
  if (ajustado && kmEntre(ajustado, sesc) < kmEntre(direto, sesc)) return { ...ajustado, endereco };
  return direto;
}

async function minutosMatrix(key: string, a: Ponto, b: Ponto): Promise<number | "denied" | null> {
  const u = new URL("https://maps.googleapis.com/maps/api/distancematrix/json");
  u.searchParams.set("origins", `${a.lat},${a.lng}`);
  u.searchParams.set("destinations", `${b.lat},${b.lng}`);
  u.searchParams.set("mode", "driving");
  u.searchParams.set("language", "pt-BR");
  u.searchParams.set("key", key);
  const r = await fetch(u);
  const j = await r.json().catch(() => null) as { status?: string; rows?: { elements?: { status?: string; duration?: { value?: number } }[] }[] } | null;
  const status = j?.status || "";
  if (status === "REQUEST_DENIED" || status === "OVER_DAILY_LIMIT" || status === "OVER_QUERY_LIMIT") return "denied";
  const el = j?.rows?.[0]?.elements?.[0];
  const seg = el?.duration?.value;
  if (el?.status === "OK" && typeof seg === "number" && seg >= 0) return Math.max(1, Math.round(seg / 60));
  return null;
}

async function minutosDirections(key: string, a: Ponto, b: Ponto): Promise<number | "denied" | null> {
  const u = new URL("https://maps.googleapis.com/maps/api/directions/json");
  u.searchParams.set("origin", `${a.lat},${a.lng}`);
  u.searchParams.set("destination", `${b.lat},${b.lng}`);
  u.searchParams.set("mode", "driving");
  u.searchParams.set("language", "pt-BR");
  u.searchParams.set("key", key);
  const r = await fetch(u);
  const j = await r.json().catch(() => null) as { status?: string; routes?: { legs?: { duration?: { value?: number } }[] }[] } | null;
  const status = j?.status || "";
  if (status === "REQUEST_DENIED" || status === "OVER_DAILY_LIMIT" || status === "OVER_QUERY_LIMIT") return "denied";
  const seg = j?.routes?.[0]?.legs?.[0]?.duration?.value;
  if (status === "OK" && typeof seg === "number" && seg >= 0) return Math.max(1, Math.round(seg / 60));
  return null;
}

async function minutosOsrm(a: Ponto, b: Ponto): Promise<number | null> {
  const u = "https://router.project-osrm.org/route/v1/driving/" + a.lng + "," + a.lat + ";" + b.lng + "," + b.lat + "?overview=false";
  const r = await fetch(u);
  const j = await r.json().catch(() => null) as { code?: string; routes?: { duration?: number }[] } | null;
  const seg = j?.routes?.[0]?.duration;
  if (j?.code === "Ok" && typeof seg === "number" && seg > 0) return Math.max(1, Math.round(seg / 60));
  return null;
}

async function medir(key: string, a: Ponto, b: Ponto, fonte: Fonte): Promise<Trecho> {
  if (fonte.nome === "matrix" && key.length >= 20) {
    const m = await comPrazo(minutosMatrix(key, a, b), 4000);
    if (typeof m === "number") return { min: m, estimado: false };
    if (m === "denied") fonte.nome = "directions";
  }
  if (fonte.nome !== "osrm" && fonte.nome !== "reta" && key.length >= 20) {
    const d = await comPrazo(minutosDirections(key, a, b), 4000);
    if (typeof d === "number") return { min: d, estimado: false };
    if (d === "denied") fonte.nome = "osrm";
  }
  if (!fonte.osrmOff && fonte.nome !== "reta") {
    const o = await comPrazo(minutosOsrm(a, b), 4000);
    if (typeof o === "number") return { min: o, estimado: false };
    fonte.osrmOff = true;
  }
  return { min: minutosReta(a, b), estimado: true };
}

async function minutos(key: string, a: Ponto, b: Ponto, fonte: Fonte): Promise<Trecho> {
  const k = `${a.lat.toFixed(5)},${a.lng.toFixed(5)}|${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;
  const hit = minCache.get(k);
  if (hit) return hit;
  const t = await medir(key, a, b, fonte);
  if (!t.estimado) minCache.set(k, t);
  return t;
}

async function somar(key: string, pontos: Ponto[], margem: number, fonte: Fonte) {
  let total = 0;
  let estimado = false;
  for (let i = 0; i < pontos.length - 1; i++) {
    const m = await minutos(key, pontos[i], pontos[i + 1], fonte);
    total += m.min + margem;
    if (m.estimado) estimado = true;
  }
  return { total, estimado };
}

export type Resultado = {
  ok: boolean;
  pendente: boolean;
  motivo: string;
  embarques: Embarque[];
  embOrigem: string;
  embSesc: string;
  fim: string;
  duracao: number;
  busLivreHora: string;
  busLivreEndereco: string;
  estimativa: boolean;
  encurtada: boolean;
  voltaMin: number;
  extensaoPendente: boolean;
  extensaoMotivo: string;
  extensaoMax: string;
};

function vazio(parcial: Partial<Resultado>): Resultado {
  return {
    ok: false,
    pendente: false,
    motivo: "",
    embarques: [],
    embOrigem: "",
    embSesc: "",
    fim: "",
    duracao: 0,
    busLivreHora: "",
    busLivreEndereco: "",
    estimativa: false,
    encurtada: false,
    voltaMin: 0,
    extensaoPendente: false,
    extensaoMotivo: "",
    extensaoMax: "",
    ...parcial,
  };
}

export async function calcularUm(
  key: string,
  cfg: Cfg,
  visitas: Visita[],
  dia: string,
  hora: string,
  enderecos: string[],
  alunos: string,
  transporte: string,
  ignoreId: string,
  foraDaLista = false,
  op: { estendida?: boolean; voltaLimite?: string; saidaSesc?: string } = {},
  durJanela = cfg.durPadrao,
  durPropria = 0,
): Promise<Resultado> {
  const durEfetiva = durPropria > 0 ? durPropria : cfg.durPadrao;
  const H = toMin(hora);
  if (H == null) return vazio({ motivo: "Escolha um horário da lista." });
  const lista = horariosDia(cfg, dia);
  // Supervisão logada pode calcular fora da lista (ex.: 08:30). Ver horarioLivreSupervisao().
  // Edição de visita já existente no mesmo dia e horário também não bloqueia: o horário
  // fora da lista já foi aceito antes (ex.: ajuste da supervisão).
  const mesma = visitas.some((v) => v.id === ignoreId && v.data === dia && v.hora === hora);
  if (!foraDaLista && !mesma && !lista.includes(hora)) return vazio({ motivo: "Esse horário não está aberto neste dia." });
  const outras = visitas.filter((v) => v.data === dia && v.id !== ignoreId);
  if (outras.some((v) => ocupaHorario(v, hora, cfg.durPadrao, durJanela))) {
    return vazio({ motivo: "Esse horário já está reservado." });
  }
  if (transporte !== "Ônibus do Sesc") {
    const fim = toHH(H + durEfetiva);
    return vazio({ ok: true, fim, duracao: durEfetiva });
  }
  const n = Number(alunos);
  if (Number.isFinite(n) && n > cfg.lotacao) {
    return vazio({ motivo: `O ônibus do Sesc leva até ${cfg.lotacao} pessoas. Para um grupo maior, use transporte próprio.` });
  }
  if (op.estendida && op.saidaSesc && !horaOk(op.voltaLimite || "")) return vazio({ motivo: "Informe o limite de chegada à origem." });
  if (!enderecos.length) return vazio({ pendente: true, motivo: "Informe o endereço de embarque." });
  if (!cfg.enderecoSesc) {
    return vazio({ pendente: true, motivo: "A supervisão ainda vai confirmar o horário de embarque." });
  }
  if (key.length < 20) {
    return vazio({ pendente: true, motivo: "A supervisão confirma o horário de embarque." });
  }

  const sesc = await geocode(key, cfg.enderecoSesc);
  if (!sesc) return vazio({ pendente: true, motivo: "A supervisão confirma o horário de embarque." });
  const cidade = cidadeDe(cfg.enderecoSesc);
  const stops: Ponto[] = [];
  for (const end of enderecos) {
    const p = await geocodePerto(key, end, sesc, cidade);
    if (!p) return vazio({ pendente: true, motivo: `Não localizei o endereço “${end}”. A solicitação pode seguir e a supervisão confirma o embarque.` });
    stops.push(p);
  }

  const fonte: Fonte = { nome: "matrix", osrmOff: false };
  const idaR = await somar(key, [...stops, sesc], cfg.margem, fonte);
  const ida = idaR.total;
  let estimativa = idaR.estimado;

  let t = H - ida;
  const embarques: Embarque[] = [];
  for (let i = 0; i < stops.length; i++) {
    if (i > 0) {
      const trecho = await minutos(key, stops[i - 1], stops[i], fonte);
      if (trecho.estimado) estimativa = true;
      t += trecho.min + cfg.margem;
    }
    const marca = toHH(i === 0 ? H - ida : t);
    if (!marca) return vazio({ motivo: "O embarque ficaria antes do começo do dia.", estimativa });
    embarques.push({ endereco: stops[i].endereco, hora: marca });
    if (i === 0) t = H - ida;
  }
  const primeiro = toMin(embarques[0].hora);
  if (primeiro == null) return vazio({ motivo: "O embarque ficaria antes do começo do dia.", estimativa });

  const doDia = outras.filter(onibus).sort((a, b) => a.hora.localeCompare(b.hora));
  const prev = [...doDia].reverse().find((v) => v.hora < hora) || null;
  if (prev) {
    const livreMin = toMin(prev.busLivreHora) ?? toMin(prev.embSesc) ?? toMin(prev.fim) ?? toMin(prev.hora);
    const livreEnd = prev.busLivreEndereco || cfg.enderecoSesc;
    const livreP = livreEnd ? await geocode(key, livreEnd, sesc) : null;
    if (livreMin != null && livreP) {
      const ate = await minutos(key, livreP, stops[0], fonte);
      if (ate.estimado) estimativa = true;
      if (primeiro < livreMin + ate.min + cfg.margem) {
        return vazio({
          motivo: "O ônibus não chega a tempo neste horário. Ele ainda está na visita anterior.",
          embarques,
          embOrigem: embarques[0].hora,
          estimativa,
        });
      }
    }
  }

  const voltaPontos = [sesc, ...[...stops].reverse()];
  const voltaR = await somar(key, voltaPontos, cfg.margem, fonte);
  const volta = voltaR.total;
  if (voltaR.estimado) estimativa = true;

  const estendida = op.estendida === true;
  const voltaLimite = horaOk(op.voltaLimite || "") ? String(op.voltaLimite) : "";
  const saidaPedida = horaOk(op.saidaSesc || "") ? String(op.saidaSesc) : "";

  // Verdade se a folga entre duas janelas não cobre o tempo de rua + margem.
  async function faltaRua(de: string, para: string, folga: number): Promise<boolean> {
    if (de === para || !de || !para) return folga < cfg.margem;
    const pa = await geocode(key, de, sesc);
    const pb = await geocode(key, para, sesc);
    if (!pa || !pb) return folga < cfg.margem;
    const t = await minutos(key, pa, pb, fonte);
    if (t.estimado) estimativa = true;
    return folga < t.min + cfg.margem;
  }
  // Verdade se duas janelas do ônibus se cruzam (sem tempo de rua entre elas).
  async function cruza(a: Janela, b: Janela): Promise<boolean> {
    if (a.fim <= b.ini) return await faltaRua(a.para, b.de, b.ini - a.fim);
    if (b.fim <= a.ini) return await faltaRua(b.para, a.de, a.ini - b.fim);
    return true;
  }

  const cheio = H + durEfetiva;
  let retorno = cheio;
  let encurtada = false;
  if (!estendida) {
    const next = doDia.find((v) => v.hora > hora) || null;
    if (next) {
      const destHora = next.embarques[0]?.hora || (horaOk(next.embOrigem) ? next.embOrigem : next.hora);
      const destMin = toMin(destHora);
      const destEnd = next.embarques[0]?.endereco || next.enderecos[0] || (destHora === next.hora ? cfg.enderecoSesc : "");
      const dest = destEnd ? await geocode(key, destEnd, sesc) : sesc;
      const extra = await minutos(key, stops[0], dest || sesc, fonte);
      if (extra.estimado) estimativa = true;
      if (destMin != null) {
        const limite = destMin - volta - extra.min - cfg.margem;
        if (limite < cheio) {
          retorno = limite;
          encurtada = true;
        }
      }
    }
  }

  // Na visita estendida a mediação não encurta: o grupo fica no Sesc para
  // outras atividades e a volta sai na hora que a supervisão definir
  // (saidaSesc). Sem saída definida, calcula com a saída logo após a mediação
  // e marca a extensão como pendente de confirmação.
  const fimMed = estendida ? cheio : retorno;
  let saida = retorno;
  let extensaoPendente = false;
  let extensaoMotivo = "";
  let extensaoMax = "";
  if (estendida) {
    saida = saidaPedida ? (toMin(saidaPedida) as number) : fimMed;
    if (saida < fimMed) {
      return vazio({
        motivo: "A saída do Sesc para a volta precisa ser a partir do fim da mediação (" + toHH(fimMed) + ").",
        embarques,
        embOrigem: embarques[0].hora,
        estimativa,
      });
    }
    extensaoPendente = !saidaPedida;
    extensaoMotivo = saidaPedida ? "" : "A supervisão define a saída do Sesc para a volta.";
    if (voltaLimite) {
      const lim = toMin(voltaLimite);
      if (lim != null) {
        extensaoMax = toHH(lim - volta);
        if (saida + volta > lim) {
          return vazio({
            motivo: "Saindo do Sesc às " + toHH(saida) + ", o ônibus chega à origem por volta das " + toHH(saida + volta) + ", depois do limite das " + voltaLimite + ".",
            embarques,
            embOrigem: embarques[0].hora,
            estimativa,
            extensaoMax,
          });
        }
        if (extensaoMax && (toMin(extensaoMax) as number) < fimMed) {
          extensaoPendente = true;
          extensaoMotivo = "Com o limite das " + voltaLimite + ", a volta não cabe depois da mediação completa. A supervisão avalia o caso.";
        }
      }
    }
  }

  const duracao = fimMed - H;
  const embSesc = toHH(saida);
  const fimVisita = estendida ? toHH(fimMed) : embSesc;

  // Confere as janelas do ônibus (ida e volta desta visita) contra as de todas
  // as outras visitas de ônibus do dia, incluindo as voltas tardias de visitas
  // estendidas, já com o tempo de rua entre um compromisso e outro.
  const minhas: Janela[] = [
    { ini: primeiro, fim: H, de: stops[0].endereco, para: cfg.enderecoSesc, rotulo: "ida", vid: ignoreId || "" },
    { ini: saida, fim: saida + volta, de: cfg.enderecoSesc, para: stops[0].endereco, rotulo: "volta", vid: ignoreId || "" },
  ];
  let cruz: { rotulo: string } | null = null;
  for (const v of doDia) {
    for (const j of janelasDe(v, cfg)) {
      for (const m of estendida && !saidaPedida ? minhas.slice(0, 1) : minhas) {
        if (await cruza(m, j)) cruz = { rotulo: j.rotulo };
        if (cruz) break;
      }
      if (cruz) break;
    }
    if (cruz) break;
  }
  if (cruz) {
    const msg = "Nesse intervalo o ônibus está na " + cruz.rotulo + " de outra visita.";
    return vazio({ motivo: msg, embarques, embOrigem: embarques[0].hora, estimativa });
  }

  const busLivreHora = estendida ? toHH(H) : toHH(saida + volta);
  const busLivreEndereco = estendida ? cfg.enderecoSesc : stops[0].endereco;
  const base = {
    embarques,
    embOrigem: embarques[0].hora,
    embSesc: estendida && extensaoPendente ? "" : embSesc,
    fim: fimVisita,
    duracao: duracao > 0 ? duracao : 0,
    busLivreHora,
    busLivreEndereco,
    estimativa,
    encurtada,
    voltaMin: volta,
    extensaoPendente,
    extensaoMotivo,
    extensaoMax,
  };
  if (duracao < cfg.durMin || !embSesc || !busLivreHora) {
    const curto = duracao < cfg.durMin
      ? "O ônibus não chega a tempo neste horário. A mediação ficaria com " + Math.max(0, duracao) + " min e o mínimo é " + cfg.durMin + " min" + (encurtada ? ", para ainda buscar a próxima visita." : ".")
      : "O horário de volta não cabe neste dia.";
    return vazio({ motivo: curto, ...base });
  }
  return { ok: true, pendente: false, motivo: "", ...base };
}

/**
 * Cálculo do ônibus em horários fora da lista, só para supervisão/equipe com login.
 * O formulário público nunca usa isto. Para desligar sem mexer no código:
 * defina o secret LOGISTICA_HORARIO_LIVRE=off na função (ou reverta o PR).
 */
// deno-lint-ignore no-explicit-any
async function horarioLivreSupervisao(
  admin: any,
  req: Request,
): Promise<boolean> {
  if ((Deno.env.get("LOGISTICA_HORARIO_LIVRE") || "").toLowerCase() === "off") return false;
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt === (Deno.env.get("SUPABASE_ANON_KEY") || "")) return false;
  const { data: authData, error } = await admin.auth.getUser(jwt);
  const uid = authData?.user?.id || "";
  if (error || !uid) return false;
  const { data: perfil } = await admin.from("profiles").select("role").eq("id", uid).maybeSingle();
  const papel = String(perfil?.role || "");
  return papel === "supervisao" || papel === "equipe";
}

// LOGISTICA_SEM_SERVIDOR=1 desliga o servidor: só para os testes locais
// importarem o cálculo sem abrir porta.
if (Deno.env.get("LOGISTICA_SEM_SERVIDOR") !== "1") Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Envie os dados da visita." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !service) return json({ error: "O agendamento público ainda não está ativo." }, 503);
  const admin = createClient(url, service);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Não foi possível ler o envio." }, 400);
  }
  const acaoPedido = texto(body.acao, 20);
  const versaoPublica2 = acaoPedido === "enviar_v2";
  const abrirPublico = acaoPedido === "abrir_publico";
  const acao = versaoPublica2 ? "enviar" : abrirPublico ? "abrir" : acaoPedido;
  const janelaLegado = Deno.env.get("LOGISTICA_FORMULARIO_LEGADO") === "on";
  const dia = texto(body.data, 10);
  if (dia && !DIA.test(dia)) return json({ error: "Informe a data." }, 400);

  // Consulta da equipe, sem gravação. Não usa os dias/lotação exclusivos do público.
  if (acaoPedido === "dispon_manual") {
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!jwt || jwt === (Deno.env.get("SUPABASE_ANON_KEY") || "")) return json({ error: "Entre para consultar a agenda." }, 401);
    const { data: auth, error: authErr } = await admin.auth.getUser(jwt);
    const uid = auth?.user?.id;
    if (authErr || !uid) return json({ error: "Entre para consultar a agenda." }, 401);
    const { data: perfil, error: perfilErr } = await admin.from("profiles").select("role").eq("id", uid).maybeSingle();
    if (perfilErr) return json({ error: "Não foi possível conferir o acesso." }, 503);
    const papel = perfil?.role;
    if (!["supervisao", "equipe", "agendamentos"].includes(papel)) return json({ error: "Consulta reservada à equipe." }, 403);
    if (!DIA.test(dia)) return json({ error: "Informe a data." }, 400);

    const [{ data: cfgRow, error: cfgErr }, { data: rows, error: agErr }] = await Promise.all([
      admin.from("docs").select("data").eq("path", "config").eq("id", "logistica").maybeSingle(),
      admin.from("docs").select("id,data").eq("path", "agendamentos").eq("data->>data", dia).limit(5000),
    ]);
    if (cfgErr || agErr || !Array.isArray(rows)) return json({ error: "Não foi possível conferir a agenda agora." }, 503);
    const cfg = cfgDe((cfgRow?.data || null) as Record<string, unknown> | null);
    const visitas = rows.map((row) => visitaDe(String(row.id), (row.data || {}) as Record<string, unknown>)).filter((v): v is Visita => !!v);
    const ignoreId = texto(body.ignoreId, 40);
    const hora = normHora(body.hora);
    const horaPedida = body.hora != null && body.hora !== "";
    if (horaPedida && !hora) return json({ error: "Informe o horário da visita." }, 400);
    const onibus = body.transporte === "Ônibus do Sesc";
    const transporte = onibus ? "Ônibus do Sesc" : "Transporte próprio";
    const enderecos = Array.isArray(body.enderecos) ? body.enderecos.map((e) => texto(e, 180)).filter(Boolean).slice(0, 4) : [];
    const alunos = texto(body.alunos, 6);
    const opExt = { estendida: body.estendida === true, voltaLimite: normHora(body.voltaLimite) || "", saidaSesc: normHora(body.saidaSesc) || "" };
    const fim = toMin(normHora(body.fim) || "");
    const inicio = toMin(hora || "");
    const dur = inicio != null && fim != null ? Math.max(JANELA_PUBLICA_MIN, fim - inicio) : JANELA_PUBLICA_MIN;
    // A decisão sobre a visita é independente da rota e usa o mesmo cruzamento do público.
    const reservada = (h: string) => visitas.some((v) => v.id !== ignoreId && ocupaHorario(v, h, cfg.durPadrao, Math.max(dur, durSlot(cfg, dia, h))));
    // Horários fora da grade continuam possíveis para a supervisão; "reservado" é uma exceção diferente.
    const foraGrade = papel === "supervisao" && body.foraGrade === true;
    let chave = "";
    if (onibus && enderecos.length && body.soVisita !== true) {
      const { data: stored } = await admin.rpc("chave_mapa");
      if (typeof stored === "string") chave = stored.trim();
    }
    const calcular = (h: string) => calcularUm(chave, cfg, visitas, dia, h, enderecos, alunos, transporte, ignoreId, foraGrade, opExt, Math.max(dur, durSlot(cfg, dia, h)), durSlot(cfg, dia, h));
    if (hora) {
      if (reservada(hora)) return json({ manualV1: true, estado: "visita_reservada" });
      const mesma = visitas.some((v) => v.id === ignoreId && v.hora === hora);
      if (!foraGrade && !mesma && !horariosDia(cfg, dia).includes(hora)) return json({ manualV1: true, estado: "fora_grade" });
      if (!onibus || body.soVisita === true) return json({ manualV1: true, estado: "livre" });
      const resultado = await calcular(hora);
      return json({ manualV1: true, estado: resultado.pendente ? "onibus_pendente" : resultado.ok ? "livre" : "onibus_indisponivel", resultado });
    }
    const horarios = [];
    for (const h of horariosDia(cfg, dia)) {
      if (reservada(h)) horarios.push({ hora: h, estado: "visita_reservada" });
      else if (!onibus) horarios.push({ hora: h, estado: "livre" });
      else if (!enderecos.length) horarios.push({ hora: h, estado: "onibus_pendente" });
      else {
        const r = await calcular(h);
        horarios.push({ hora: h, estado: r.pendente ? "onibus_pendente" : r.ok ? "livre" : "onibus_indisponivel" });
      }
    }
    return json({ manualV1: true, horarios });
  }

  if (acao === "enviar" || acao === "viaveis") {
    const erro = erroDataPublica(dia, acao === "viaveis" || body.transporte === "Ônibus do Sesc");
    if (erro) return json({ error: erro + " Escolha outra data." }, 400);
    if ((acao === "viaveis" || body.transporte === "Ônibus do Sesc") &&
        (acao === "enviar" || (body.alunos != null && body.alunos !== ""))) {
      const lotacao = erroLotacaoPublica(body.alunos);
      if (lotacao) return json({ error: lotacao }, 400);
    }
    if (acao === "enviar" && body.ciencia !== true && (versaoPublica2 || !janelaLegado || body.ciencia !== undefined)) {
      return json({ error: "Marque a declaração de ciência antes de enviar. Se a caixa não aparecer, recarregue o formulário." }, 400);
    }
  }

  const { data: cfgRow, error: erroConfig } = await admin.from("docs").select("data").eq("path", "config").eq("id", "logistica").maybeSingle();
  const cfg = cfgDe((cfgRow?.data || null) as Record<string, unknown> | null);
  const { data: rows, error: erroAgenda } = await admin.from("docs").select("id,data").eq("path", "agendamentos").limit(5000);
  if ((abrirPublico || acao === "viaveis" || acao === "enviar") && (erroConfig || erroAgenda || !Array.isArray(rows))) {
    return json({ error: "Não foi possível conferir a agenda agora. Tente novamente mais tarde." }, 503);
  }
  const visitas = (rows || []).map((row) => visitaDe(String(row.id), (row.data || {}) as Record<string, unknown>)).filter((v): v is Visita => !!v);

  let key = "";
  const { data: stored } = await admin.rpc("chave_mapa");
  if (typeof stored === "string") key = stored.trim();

  if (acao === "abrir") {
    const slots = dia ? slotsDia(cfg, dia) : cfg.horarios.map((hora) => ({ hora, fim: "", rotulo: "" }));
    const lista = slots.map((x) => x.hora);
    const doDia = dia ? visitas.filter((v) => v.data === dia) : [];
    const durJanela = abrirPublico ? JANELA_PUBLICA_MIN : cfg.durPadrao;
    const janela = (hora: string) => Math.max(durJanela, durSlot(cfg, dia, hora));
    return json({
      permanenciaEstendida: true,
      horarios: slots.map((x) => ({ hora: x.hora, fim: x.fim, rotulo: x.rotulo, ocupado: doDia.some((v) => ocupaHorario(v, x.hora, cfg.durPadrao, janela(x.hora))) })),
      disponiveis: lista.filter((hora) => !doDia.some((v) => ocupaHorario(v, hora, cfg.durPadrao, janela(hora)))),
      durPadrao: cfg.durPadrao,
      durMin: cfg.durMin,
      margem: cfg.margem,
      lotacao: cfg.lotacao,
      formularioPublicoV2: true,
      tituloFormulario: cfg.tituloFormulario,
      textoFormulario: cfg.textoFormulario,
      ...(abrirPublico ? { janelaConflitoPublica: JANELA_PUBLICA_MIN } : {}),
      mapa: key.length >= 20 && !!cfg.enderecoSesc,
    });
  }

  if (acao === "confirmar") {
    const id = texto(body.id, 40);
    if (!id) return json({ error: "Informe a visita." }, 400);
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!jwt || jwt === (Deno.env.get("SUPABASE_ANON_KEY") || "")) {
      return json({ error: "Entre na conta para confirmar a visita." }, 401);
    }
    const { data: authData, error: authErr } = await admin.auth.getUser(jwt);
    const uid = authData?.user?.id || "";
    if (authErr || !uid) return json({ error: "Entre na conta para confirmar a visita." }, 401);
    const { data: perfil } = await admin.from("profiles").select("role").eq("id", uid).maybeSingle();
    const papel = String(perfil?.role || "");
    if (papel !== "supervisao" && papel !== "equipe") {
      return json({ error: "Somente a equipe pode confirmar a visita." }, 403);
    }
    const { data: row } = await admin.from("docs").select("id,data").eq("path", "agendamentos").eq("id", id).maybeSingle();
    if (!row) return json({ error: "Visita não encontrada." }, 404);
    const ficha = { ...((row.data || {}) as Record<string, unknown>) };
    // Ofício automático pausado. O envio completo continua neste arquivo, atrás de OFICIO_ATIVO.
    if (!OFICIO_ATIVO) {
      if (ficha.status !== "Confirmado") {
        const { error: upErr } = await admin.from("docs").update({
          data: { ...ficha, status: "Confirmado" },
        }).eq("path", "agendamentos").eq("id", id);
        if (upErr) return json({ error: "Não foi possível confirmar a visita." }, 500);
      }
      return json({
        ok: true,
        id,
        status: "Confirmado",
        emailEnviado: false,
        oficioPausado: true,
        emailAviso: "Visita confirmada.",
      });
    }
    const emailInst = texto(ficha.email, 120).toLowerCase();
    if (!emailOk(emailInst)) return json({ error: "A visita não tem e-mail da instituição para enviar o ofício." }, 400);
    if (ficha.oficioEnviado === true && body.forcar !== true && body.forcar !== "true") {
      if (ficha.status !== "Confirmado") {
        await admin.from("docs").update({
          data: { ...ficha, status: "Confirmado" },
        }).eq("path", "agendamentos").eq("id", id);
      }
      return json({ ok: true, jaEnviado: true, emailAviso: "O ofício desta visita já tinha sido enviado." });
    }
    const { data: chaveEmail } = await admin.rpc("chave_resend");
    const resend = typeof chaveEmail === "string" ? chaveEmail.trim() : "";
    if (resend.length < 20) return json({ error: "Ative o envio de e-mail (chave do Resend) antes de confirmar." }, 400);
    const { data: aviso } = await admin.rpc("aviso_visita");
    const caixa = aviso && typeof aviso === "object" ? aviso as { email?: string; de?: string } : {};
    const de = texto(caixa.de, 160) || REMETENTE;
    const inbox = texto(caixa.email, 120).toLowerCase();
    const emailDevolucao = emailOk(inbox) ? inbox : "";
    ficha.status = "Confirmado";
    const pdf = oficioPdf(ficha, emailDevolucao);
    const quando = dataBr(texto(ficha.data, 10)) + " às " + texto(ficha.hora, 5);
    const escola = texto(ficha.escola, 160);
    const corpo =
      "<p>A visita de <b>" + html(escola) + "</b> em " + html(quando) + " foi <b>confirmada</b> pela mediação cultural do Sesc Piracicaba.</p>" +
      "<p>Em anexo está o <b>ofício</b> com os dados do agendamento.</p>" +
      "<p><b>O que fazer agora:</b></p>" +
      "<ol>" +
      "<li>Imprima o ofício no <b>papel timbrado</b> da instituição.</li>" +
      "<li>Assine e carimbe o documento.</li>" +
      "<li>Digitalize (foto nítida ou PDF) e envie por e-mail para <b>" + html(emailDevolucao || "o e-mail informado pela supervisão") + "</b>.</li>" +
      "</ol>" +
      (emailDevolucao ? "<p>E-mail para devolução do ofício assinado: <b>" + html(emailDevolucao) + "</b></p>" : "") +
      "<p>Guarde o comprovante de envio até a data da visita.</p>";
    const falha = await enviarEmail(
      resend,
      de,
      emailInst,
      "Visita confirmada — ofício para assinatura · Sesc Piracicaba",
      corpo,
      [{ filename: "oficio-visita-" + texto(ficha.data, 10) + ".pdf", content: bytesB64(pdf), contentType: "application/pdf" }],
    );
    if (falha) return json({ error: "Não foi possível enviar o ofício: " + falha }, 502);
    const agora = new Date().toISOString();
    const { error: upErr } = await admin.from("docs").update({
      data: { ...ficha, status: "Confirmado", oficioEnviado: true, oficioEnviadoEm: agora },
    }).eq("path", "agendamentos").eq("id", id);
    if (upErr) return json({ error: "O e-mail saiu, mas não deu para marcar a visita como confirmada. Atualize o status manualmente." }, 500);
    if (emailOk(inbox) && inbox !== emailInst) {
      await enviarEmail(
        resend,
        de,
        inbox,
        "Ofício enviado — " + escola,
        "<p>O ofício de confirmação foi enviado para <b>" + html(emailInst) + "</b>.</p><p><b>" + html(escola) + "</b><br>" + html(quando) + "</p><p>A instituição deve devolver o documento assinado e carimbado neste e-mail.</p>",
      );
    }
    return json({
      ok: true,
      id,
      status: "Confirmado",
      emailEnviado: true,
      emailAviso: "Enviamos a confirmação com o ofício para " + emailInst + ".",
      emailDevolucao,
    });
  }

  if (acao !== "calcular" && acao !== "enviar" && acao !== "viaveis") return json({ error: "Ação desconhecida." }, 400);

  const hora = texto(body.hora, 5);
  const transporte = body.transporte === "Ônibus do Sesc" ? "Ônibus do Sesc" : "Transporte próprio";
  const enderecos = Array.isArray(body.enderecos) ? body.enderecos.map((x) => texto(x, 180)).filter(Boolean).slice(0, 4) : [];
  const alunos = texto(body.alunos, 6);
  const ignoreId = acao === "calcular" ? texto(body.ignoreId, 40) : "";
  const opExt = {
    estendida: body.estendida === true || body.estendida === "true" || body.estendida === "1" || body.estendida === "sim" || body.estendida === "on",
    voltaLimite: normHora(body.voltaLimite) || texto(body.voltaLimite, 5),
    saidaSesc: acao === "calcular" ? normHora(body.saidaSesc) || "" : "",
  };
  if (!DIA.test(dia)) return json({ error: "Informe a data." }, 400);

  // Lista só os horários livres que o ônibus consegue cumprir saindo do endereço
  // informado (ida, mediação e volta, encadeado com as outras visitas do dia).
  // A geocodificação e os trajetos ficam em cache na execução, então só o
  // primeiro horário paga o cálculo; os demais são conferidos com os tempos já
  // medidos. Se não der para calcular (sem chave, endereço não localizado),
  // devolve todos os livres, como hoje.
  if (acao === "viaveis") {
    const listaV = horariosDia(cfg, dia);
    const doDiaV = visitas.filter((v) => v.data === dia);
    const livresV = listaV.filter((h) => !doDiaV.some((v) => ocupaHorario(v, h, cfg.durPadrao, Math.max(JANELA_PUBLICA_MIN, durSlot(cfg, dia, h)))));
    if (!enderecos.length) return json({ viaveis: livresV, calculado: false });
    const viaveis: string[] = [];
    const inviaveis: Record<string, string> = {};
    let calculado = true;
    for (const h of livresV) {
      const r = await calcularUm(key, cfg, visitas, dia, h, enderecos, alunos, "Ônibus do Sesc", "", false, opExt, Math.max(JANELA_PUBLICA_MIN, durSlot(cfg, dia, h)), durSlot(cfg, dia, h));
      if (r.ok) viaveis.push(h);
      else if (r.pendente) { viaveis.push(h); calculado = false; }
      else inviaveis[h] = r.motivo || "O ônibus não chega a tempo neste horário.";
    }
    return json({ viaveis, inviaveis, calculado });
  }
  if (!horaOk(hora)) return json({ error: "Escolha um horário." }, 400);

  const foraDaLista = acao === "calcular" && body.horarioLivre === true
    ? await horarioLivreSupervisao(admin, req)
    : false;
  const durJanela = Math.max(acao === "enviar" ? JANELA_PUBLICA_MIN : cfg.durPadrao, durSlot(cfg, dia, hora));
  const resultado = await calcularUm(key, cfg, visitas, dia, hora, enderecos, alunos, transporte, ignoreId, foraDaLista, opExt, durJanela, durSlot(cfg, dia, hora));
  const alternativas: string[] = [];
  if (transporte === "Ônibus do Sesc" && !resultado.ok && !resultado.pendente) {
    for (const h of horariosDia(cfg, dia)) {
      if (h === hora) continue;
      const alt = await calcularUm(key, cfg, visitas, dia, h, enderecos, alunos, transporte, ignoreId, false, {}, Math.max(durJanela, durSlot(cfg, dia, h)), durSlot(cfg, dia, h));
      if (alt.ok) alternativas.push(h);
    }
  }

  if (acao === "calcular") {
    return json({ ...resultado, alternativas });
  }

  const escola = texto(body.escola, 160);
  const email = texto(body.email, 120).toLowerCase();
  if (escola.length < 2) return json({ error: "Informe a escola ou o grupo." }, 400);
  if (!emailOk(email)) return json({ error: "Informe um e-mail válido." }, 400);
  if (opExt.estendida && transporte === "Ônibus do Sesc" && !horaOk(opExt.voltaLimite)) return json({ error: "Informe até que horas o grupo precisa chegar de volta à origem." }, 400);
  if (!lgpdOk(body.lgpd)) return json({ error: "Autorize a política de privacidade para enviar a solicitação." }, 400);
  if (transporte === "Ônibus do Sesc" && !enderecos.length) return json({ error: "Informe o endereço de embarque." }, 400);
  if (!resultado.ok && !resultado.pendente) {
    return json({ error: resultado.motivo || "O ônibus não chega a tempo neste horário.", alternativas }, 409);
  }
  const tipo = TIPOS.has(texto(body.tipo, 40)) ? texto(body.tipo, 40) : "";
  const id = "sv" + crypto.randomUUID().replace(/-/g, "").slice(0, 14);
  const ficha = {
    escola,
    data: dia,
    hora,
    fim: resultado.fim || "",
    alunos,
    tipo,
    serie: texto(body.serie, 80),
    resp: texto(body.resp, 120),
    cargo: texto(body.cargo, 120),
    telEscola: texto(body.telEscola, 40),
    interesse: texto(body.interesse, 500),
    contato: texto(body.contato, 40),
    contatoTipo: texto(body.contatoTipo, 40),
    email,
    pcd: texto(body.pcd, 200),
    transporte,
    obs: texto(body.obs, 2000),
    status: "Solicitado",
    origem: "instituicao",
    ts: Date.now(),
    lgpdAceite: new Date().toISOString(),
    enderecos: transporte === "Ônibus do Sesc" ? enderecos : [],
    embarques: resultado.embarques,
    embOrigem: resultado.embOrigem,
    embSesc: resultado.embSesc,
    busLivreHora: resultado.busLivreHora,
    busLivreEndereco: resultado.busLivreEndereco,
    logisticaPendente: resultado.pendente,
    logisticaManual: false,
    logisticaMotivo: resultado.pendente ? resultado.motivo : "",
    estendida: opExt.estendida,
    voltaLimite: opExt.estendida ? opExt.voltaLimite : "",
    voltaMin: resultado.voltaMin,
    extensaoPendente: opExt.estendida && transporte === "Ônibus do Sesc",
    extensaoMotivo: opExt.estendida ? resultado.extensaoMotivo : "",
    extensaoMax: opExt.estendida ? resultado.extensaoMax : "",
  };
  // Um único INSERT grava a ficha e o contato restrito juntos. Nenhum e-mail
  // sai se a gravação falhar. Formulários antigos ainda podem omitir os dois campos.
  const acompNome = texto(body.acompNome, 160);
  const acompFone = texto(body.acompFone, 50);
  if (!!acompNome !== !!acompFone) {
    return json({ error: "Informe o nome e o telefone de quem acompanhará o grupo." }, 400);
  }
  const gravadoEm = new Date().toISOString();
  const registros: { path: string; id: string; updated_at: string; data: Record<string, unknown> }[] = [
    { path: "agendamentos", id, updated_at: gravadoEm, data: ficha },
  ];
  if (acompNome && acompFone) {
    registros.push({ path: "agendsup", id, updated_at: gravadoEm, data: { agendamento: id, visitaAcompNome: acompNome, visitaAcompFone: acompFone } });
  }
  const { error } = await admin.from("docs").insert(registros);
  if (error) return json({ error: "Não foi possível gravar a solicitação." }, 500);

  let emailEnviado = false;
  let emailAviso = "A solicitação foi registrada. O e-mail de confirmação não saiu agora.";
  const { data: chaveEmail } = await admin.rpc("chave_resend");
  const resend = typeof chaveEmail === "string" ? chaveEmail.trim() : "";
  const { data: aviso } = await admin.rpc("aviso_visita");
  const caixa = aviso && typeof aviso === "object" ? aviso as { email?: string; de?: string } : {};
  const de = texto(caixa.de, 160) || REMETENTE;
  const inbox = texto(caixa.email, 120).toLowerCase();
  if (resend.length >= 20) {
    const quando = dataBr(dia) + " às " + hora;
    const trechosBus = transporte === "Ônibus do Sesc" && !resultado.pendente
      ? "<p>Embarque na origem: <b>" + html(resultado.embOrigem || "—") + "</b>" +
        (resultado.embSesc ? "<br>Embarque no destino (volta no Sesc): <b>" + html(resultado.embSesc) + "</b>" : "") +
        (resultado.fim ? "<br>Fim da mediação: <b>" + html(resultado.fim) + "</b>" : "") +
        (resultado.estimativa ? "<br>O tempo de rua é uma estimativa. A supervisão pode ajustar." : "") +
        "</p>"
      : "";
    const falha = await enviarEmail(
      resend,
      de,
      email,
      "Recebemos sua solicitação de agendamento — Sesc Piracicaba",
      "<p>Recebemos a solicitação de agendamento de <b>" + html(escola) + "</b> para " + html(quando) + ".</p>" +
        trechosBus +
        "<p>Sua solicitação <b>reservou o horário</b> e será analisada pela supervisão da mediação cultural. Em breve você recebe informações se a visita está confirmada.</p>",
    );
    emailEnviado = !falha;
    if (falha) console.error("aviso de agendamento não enviado:", falha);
    emailAviso = falha
      ? "A solicitação foi registrada e o horário ficou reservado."
      : "Enviamos o aviso de recebimento para " + email + ". A solicitação será analisada e, em breve, você recebe se está confirmada.";
    // Separado do recibo da escola e do ofício. Sem a migração, ou sem a
    // ativação explícita, conserva o remetente e destinatário anteriores.
    const { data: avisoInterno } = await admin.rpc("aviso_interno_visita");
    const interno = avisoInterno && typeof avisoInterno === "object"
      ? avisoInterno as { ativo?: boolean; de?: string; para?: string; cc?: string }
      : {};
    const deInterno = texto(interno.de, 120).toLowerCase();
    const paraInterno = texto(interno.para, 120).toLowerCase();
    const ccInterno = texto(interno.cc, 120).toLowerCase();
    const ativo = interno.ativo === true && emailOk(deInterno) && emailOk(paraInterno) &&
      emailOk(ccInterno) && ccInterno !== paraInterno;
    const destino = ativo ? paraInterno : inbox;
    if (emailOk(destino)) {
      const falhaInterna = await enviarEmail(
        resend,
        ativo ? deInterno : de,
        destino,
        "Nova solicitação de agendamento — " + escola,
        "<p>Chegou uma solicitação com status <b>Solicitado</b>. O horário já está reservado. Confira os dados e, se estiver tudo certo, mude o status para <b>Agendado</b>.</p><p><b>" + html(escola) + "</b><br>" + html(quando) + "<br>" + html(texto(body.contato, 40)) + "<br>" + html(email) + "<br>" + html(transporte) + "</p><p><a href=\"" + html(linkFicha(req, id)) + "\">Abrir a ficha desta solicitação</a></p>",
        undefined,
        ativo ? ccInterno : undefined,
      );
      if (falhaInterna) console.error("aviso interno de agendamento recusado pelo provedor");
    }
  } else {
    emailAviso = "A solicitação foi registrada e o horário ficou reservado. O envio de e-mail ainda não está ativo.";
  }
  return json({
    id,
    pendente: resultado.pendente,
    motivo: resultado.motivo,
    embarques: resultado.embarques,
    embOrigem: resultado.embOrigem,
    embSesc: resultado.embSesc,
    fim: resultado.fim,
    duracao: resultado.duracao,
    estimativa: resultado.estimativa,
    encurtada: resultado.encurtada,
    voltaMin: resultado.voltaMin,
    extensaoPendente: resultado.extensaoPendente,
    extensaoMotivo: resultado.extensaoMotivo,
    extensaoMax: resultado.extensaoMax,
    emailEnviado,
    emailAviso,
  });
});
