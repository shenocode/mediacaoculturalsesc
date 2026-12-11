// Testes do encaixe do ônibus com permanência estendida.
// Rodar na raiz do repositório:
//   LOGISTICA_SEM_SERVIDOR=1 deno test --allow-env --allow-net=none supabase/functions/logistica-visita/encaixe.test.ts
// O fetch é substituído por respostas fixas: todo endereço geocodifica e todo
// trecho de rua leva 30 minutos (a margem de 10 min é somada pelo próprio cálculo).

Deno.env.set("LOGISTICA_SEM_SERVIDOR", "1");

const { calcularUm, cfgDe, janelasDe, ocupaHorario } = await import("./index.ts");
import type { Cfg, Visita } from "./index.ts";

const SESC = "Av. Sesc, 100, Piracicaba, SP";
const ORIGEM_A = "Escola A, Rua A, 10, Piracicaba, SP";
const ORIGEM_B = "Escola B, Rua B, 20, Piracicaba, SP";

// Geocodificação fixa por endereço: cada lugar vira um ponto distinto.
const PONTOS: Record<string, { lat: number; lng: number }> = {};
function pontoDe(endereco: string) {
  if (!PONTOS[endereco]) {
    const n = Object.keys(PONTOS).length;
    PONTOS[endereco] = { lat: -23 + n * 0.01, lng: -47.6 - n * 0.01 };
  }
  return PONTOS[endereco];
}

const fetchOriginal = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
  const u = new URL(String(input));
  if (u.pathname.includes("/geocode/")) {
    const end = u.searchParams.get("address") || "";
    const loc = pontoDe(end);
    return new Response(JSON.stringify({ results: [{ geometry: { location: loc } }] }), { status: 200 });
  }
  if (u.pathname.includes("/distancematrix/")) {
    return new Response(
      JSON.stringify({ status: "OK", rows: [{ elements: [{ status: "OK", duration: { value: 30 * 60 } }] }] }),
      { status: 200 },
    );
  }
  return new Response(JSON.stringify({}), { status: 500 });
}) as typeof fetch;

function cfg(): Cfg {
  return cfgDe({ enderecoSesc: SESC, durPadrao: 60, durMin: 40, margem: 10 });
}

function visita(parcial: Partial<Visita>): Visita {
  return {
    id: "v1",
    escola: "Grupo teste",
    data: "2027-03-10",
    hora: "10:00",
    fim: "11:00",
    status: "Agendado",
    transporte: "Ônibus do Sesc",
    enderecos: [ORIGEM_A],
    embarques: [{ endereco: ORIGEM_A, hora: "09:20" }],
    embOrigem: "09:20",
    embSesc: "11:00",
    busLivreHora: "11:40",
    busLivreEndereco: ORIGEM_A,
    logisticaPendente: false,
    estendida: false,
    voltaLimite: "",
    voltaMin: 40,
    ...parcial,
  };
}

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error("FALHOU: " + msg);
}

// Visita A já gravada: 10h, estendida, mediação 10h–11h, volta saindo do Sesc 13h.
function visitaA(): Visita {
  return visita({
    id: "A",
    escola: "Escola A",
    estendida: true,
    voltaLimite: "15:00",
    embSesc: "13:00",
    busLivreHora: "10:00",
    busLivreEndereco: SESC,
    voltaMin: 40,
  });
}

Deno.test("janelas de uma visita estendida separam ida e volta", () => {
  const j = janelasDe(visitaA(), cfg());
  assert(j.length === 2, "esperava 2 janelas, veio " + j.length);
  assert(j[0].rotulo === "ida" && j[0].ini === 9 * 60 + 20 && j[0].fim === 10 * 60, "ida 09:20–10:00");
  assert(j[1].rotulo === "volta" && j[1].ini === 13 * 60 && j[1].fim === 13 * 60 + 40, "volta 13:00–13:40");
});

Deno.test("visita estendida: saída definida e encaixe que cabe é aceita", async () => {
  const r = await calcularUm("k".repeat(30), cfg(), [], "2027-03-10", "10:00", [ORIGEM_A], "30", "Ônibus do Sesc", "", true, {
    estendida: true,
    voltaLimite: "15:00",
    saidaSesc: "13:00",
  });
  assert(r.ok, "esperava ok, veio: " + r.motivo);
  assert(r.fim === "11:00", "mediação 10h–11h, veio fim " + r.fim);
  assert(r.embSesc === "13:00", "saída do Sesc 13h, veio " + r.embSesc);
  assert(r.voltaMin === 40, "volta de 40 min, veio " + r.voltaMin);
  assert(r.extensaoMax === "14:20", "saída máxima 14:20, veio " + r.extensaoMax);
  assert(r.busLivreHora === "10:00" && r.busLivreEndereco === SESC, "ônibus livre no Sesc ao fim da ida");
  assert(!r.extensaoPendente, "extensão confirmada, não pendente");
});

Deno.test("visita estendida: saída que perde o limite de chegada é recusada", async () => {
  const r = await calcularUm("k".repeat(30), cfg(), [], "2027-03-10", "10:00", [ORIGEM_A], "30", "Ônibus do Sesc", "", true, {
    estendida: true,
    voltaLimite: "13:30",
    saidaSesc: "13:00",
  });
  assert(!r.ok, "13:00 + 40 min passa das 13:30; devia recusar");
  assert(r.motivo.includes("13:30"), "motivo cita o limite: " + r.motivo);
});

Deno.test("encaixe: visita comum cruza a volta tardia da estendida e é recusada", async () => {
  const r = await calcularUm("k".repeat(30), cfg(), [visitaA()], "2027-03-10", "11:30", [ORIGEM_B], "30", "Ônibus do Sesc", "", true);
  assert(!r.ok, "volta 12:30–13:10 cruza a volta de A (13:00–13:40); devia recusar");
  assert(r.motivo.includes("outra visita"), "motivo não identifica outro grupo: " + r.motivo);
});

Deno.test("encaixe: com estendida e saída depois, o mesmo horário cabe", async () => {
  const r = await calcularUm("k".repeat(30), cfg(), [visitaA()], "2027-03-10", "11:30", [ORIGEM_B], "30", "Ônibus do Sesc", "", true, {
    estendida: true,
    voltaLimite: "15:30",
    saidaSesc: "14:30",
  });
  assert(r.ok, "volta 14:30–15:10 cabe depois da volta de A; veio: " + r.motivo);
  assert(r.fim === "12:30" && r.embSesc === "14:30", "mediação 11:30–12:30 e saída 14:30");
});

Deno.test("encaixe: saída 14:00 falta tempo de rua entre as voltas", async () => {
  const r = await calcularUm("k".repeat(30), cfg(), [visitaA()], "2027-03-10", "11:30", [ORIGEM_B], "30", "Ônibus do Sesc", "", true, {
    estendida: true,
    voltaLimite: "15:30",
    saidaSesc: "14:00",
  });
  assert(!r.ok, "volta de A termina 13:40 na origem A; buscar B às 14:00 não cobre 30 min + margem");
  assert(r.motivo.includes("outra visita"), "motivo não identifica outro grupo: " + r.motivo);
});

Deno.test("pedido público sem saída definida: reserva a mediação e marca extensão pendente", async () => {
  const r = await calcularUm("k".repeat(30), cfg(), [visitaA()], "2027-03-10", "11:30", [ORIGEM_B], "30", "Ônibus do Sesc", "", false, {
    estendida: true,
    voltaLimite: "15:30",
  });
  assert(r.ok, "o horário da mediação é aceito mesmo com a volta a definir; veio: " + r.motivo);
  assert(r.extensaoPendente, "extensão fica pendente para a supervisão");
  assert(r.extensaoMotivo.length > 5, "motivo explica o pendente");
  assert(r.fim === "12:30", "mediação 11:30–12:30 reservada, veio " + r.fim);
});

Deno.test("regressão: visita comum segue bloqueada enquanto o ônibus está na anterior", async () => {
  const a = visita({ id: "N", escola: "Normal", estendida: false });
  const r = await calcularUm("k".repeat(30), cfg(), [a], "2027-03-10", "11:30", [ORIGEM_B], "30", "Ônibus do Sesc", "", true);
  assert(!r.ok, "ônibus só livre 11:40 na origem A; embarque 10:50 impossível");
  assert(r.motivo.includes("visita anterior"), "mantém a mensagem de hoje: " + r.motivo);
});

Deno.test("regressão: visita comum encosta quando o ônibus já está livre", async () => {
  const a = visita({ id: "N", escola: "Normal", estendida: false });
  const r = await calcularUm("k".repeat(30), cfg(), [a], "2027-03-10", "13:00", [ORIGEM_B], "30", "Ônibus do Sesc", "", true);
  assert(r.ok, "embarque 12:20, ônibus livre 11:40 + 30 min + margem; veio: " + r.motivo);
});

// fetchOriginal fica guardado caso outro arquivo de teste precise restaurar.
void fetchOriginal;

Deno.test("grade vigente: 90 min, encostar pode, sobrepor não; a volta não bloqueia mediação", () => {
  const v = visitaA();
  assert(ocupaHorario(v, "08:45", 90), "08:45–10:15 cruza a visita");
  assert(!ocupaHorario(v, "08:30", 90), "08:30–10:00 encosta");
  assert(!ocupaHorario(v, "11:00", 90), "11:00–12:30 encosta e a volta tardia não bloqueia a grade");
  assert(ocupaHorario({ ...v, fim: "" }, "11:15", 90), "fim ausente usa 90 min configurados");
});
Deno.test("pedido de extensão sem saída definida reserva a ida, não inventa a volta", () => {
  assert(janelasDe({ ...visitaA(), extensaoPendente: true, embSesc: "" }, cfg()).length === 1, "há somente a janela da ida");
});

Deno.test("evento da equipe sem bloqueio não reserva o horário de grupos", () => {
  const v = {data:"2026-12-15", hora:"10:00", fim:"11:00", status:"Agendado"} as Visita;
  if (!ocupaHorario(v,"10:00",90)) throw new Error("O registro antigo precisa continuar bloqueando");
  if (ocupaHorario({...v,categoriaEvento:"equipe",bloqueiaGrupos:false},"10:00",90)) throw new Error("O evento sem bloqueio não deveria ocupar o horário");
  if (!ocupaHorario({...v,categoriaEvento:"equipe",bloqueiaGrupos:true},"10:00",90)) throw new Error("O evento com bloqueio precisa ocupar o horário");
  if (!ocupaHorario({...v,categoriaEvento:"equipe"},"10:00",90)) throw new Error("Sem escolha válida, preservar o bloqueio");
  if (!ocupaHorario({...v,categoriaEvento:"grupo",bloqueiaGrupos:false},"10:00",90)) throw new Error("Visita de grupo não pode ignorar o bloqueio");
  if (ocupaHorario({...v,categoriaEvento:"equipe",bloqueiaGrupos:true,status:"Cancelado"},"10:00",90)) throw new Error("Evento cancelado não bloqueia");
});
