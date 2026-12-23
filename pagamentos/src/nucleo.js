/* =====================================================================
   Regras do pagamento online (roda no Cloudflare e no Node, para testar)
   ---------------------------------------------------------------------
   - lerConfig: carrega o js/config.js publicado do site (window.PM_CONFIG)
   - calcular: o MESMO cálculo da reserva do site (js/booking.js → quote)
   - validarPedido: confere os dados enviados pelo site
   - montarPreferencia: cobrança do Checkout Pro do Mercado Pago
   - assinaturaValida: confere o x-signature das notificações do Mercado Pago
   - resumoPagamento / proximoStatus: o que gravar no pedido a cada aviso
   O valor cobrado é SEMPRE calculado aqui, nunca o que o navegador mandou.
   ===================================================================== */
import JSON5 from "json5";

/* ---------------- config do site ----------------
   O config.js é um objeto JavaScript simples (window.PM_CONFIG = {...}),
   lido como JSON5: aceita comentários, chaves sem aspas e vírgula no fim. */
export function lerConfig(texto) {
  const ini = texto.indexOf("{", texto.indexOf("PM_CONFIG"));
  const fim = texto.lastIndexOf("}");
  if (ini < 0 || fim < ini) throw new Error("config.js do site sem PM_CONFIG");
  const C = JSON5.parse(texto.slice(ini, fim + 1));
  if (!Array.isArray(C.quartos)) throw new Error("config.js do site sem quartos");
  return C;
}

/* ---------------- datas (sempre "AAAA-MM-DD", sem fuso) ---------------- */
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
export const somarDias = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const noitesEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
// hoje no horário de Brasília
export const hojeBR = (agora = new Date()) => new Date(agora.getTime() - 3 * 3600000).toISOString().slice(0, 10);
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const diaMes = (iso) => `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]}`; // "10 jun": o Mercado Pago apaga as barras do título
const centavos = (v) => Math.round(v * 100) / 100;

/* ---------------- tarifas (espelho do js/booking.js do site) ---------------- */
function temporada(C, iso) {
  const md = iso.slice(5);
  for (const t of C.temporadas || []) {
    if (t.inicio.length > 5) { if (iso >= t.inicio && iso <= t.fim) return t; }
    else if (t.inicio <= t.fim) { if (md >= t.inicio && md <= t.fim) return t; }
    else if (md >= t.inicio || md <= t.fim) return t; // período que vira o ano
  }
  return null;
}
const novaTarifa = (C) => (C.novaTarifa && C.novaTarifa.inicio ? C.novaTarifa : null);
const naNova = (C, iso) => { const N = novaTarifa(C); return !!N && iso >= N.inicio; };
function precoNoite(C, quarto, iso) {
  const s = temporada(C, iso);
  if (s && s.preco) return s.preco;
  const N = novaTarifa(C);
  const base = (naNova(C, iso) && N.precos && N.precos[quarto.id]) || quarto.preco;
  return Math.round(base * ((s && s.multiplicador) || 1));
}
function pagantesNoite(C, iso, adultos) {
  const s = temporada(C, iso);
  const min = s && s.preco ? (s.minPagantes || 1) : (C.minPagantes || 1);
  return Math.max(adultos, min);
}
const temPreco = (C, iso) => !C.tarifaValidaAte || iso <= C.tarifaValidaAte || !!temporada(C, iso) || naNova(C, iso);
function minimoNoites(C, inicio, fim) {
  let min = C.minNoitesPadrao || 1, motivo = null;
  for (let d = inicio; d < fim; d = somarDias(d, 1)) {
    const s = temporada(C, d);
    if (s && s.minNoites > min) { min = s.minNoites; motivo = s.nome; }
  }
  return { min, motivo };
}

/* Valores da reserva. modo: "sinal" | "integral" */
export function calcular(C, p) {
  const quarto = C.quartos.find((q) => q.id === p.quarto);
  if (!quarto) throw erro("Quarto não encontrado.");
  const noites = noitesEntre(p.inicio, p.fim);
  let diarias = 0;
  for (let d = p.inicio; d < p.fim; d = somarDias(d, 1)) {
    if (!temPreco(C, d)) throw erro(`A noite de ${ddmm(d)} ainda não tem valor no site.`);
    diarias += precoNoite(C, quarto, d) * pagantesNoite(C, d, p.adultos);
  }
  const pessoas = p.adultos + p.criancas;
  const extras = (C.extras || []).filter((e) => p.extras.includes(e.id))
    .map((e) => ({ id: e.id, nome: e.nome, valor: e.tipo === "pessoa" ? e.preco * pessoas : e.preco }));
  const total = centavos(diarias + extras.reduce((s, e) => s + e.valor, 0));
  const agora = p.modo === "integral" ? total : centavos(total * C.sinal);
  return { quarto, noites, diarias, extras, total, agora, restante: centavos(total - agora) };
}

/* ---------------- validação do que o site mandou ---------------- */
export function erro(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }
const txt = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

export function validarPedido(C, b, hoje = hojeBR()) {
  if (!b || typeof b !== "object") throw erro("Pedido inválido.");
  const codigo = String(b.codigo || "");
  if (!/^PM[A-Z0-9]{6}$/.test(codigo)) throw erro("Código da reserva inválido.");
  const p = {
    codigo,
    quarto: String(b.quarto || ""),
    inicio: String(b.inicio || ""), fim: String(b.fim || ""),
    adultos: Number(b.adultos), criancas: Number(b.criancas || 0),
    extras: Array.isArray(b.extras) ? b.extras.map(String).slice(0, 10) : [],
    modo: b.modo === "integral" ? "integral" : "sinal",
    hospede: {
      nome: txt(b.hospede?.nome, 120), email: txt(b.hospede?.email, 120), telefone: txt(b.hospede?.telefone, 30),
      cpf: txt(b.hospede?.cpf, 20), cidade: txt(b.hospede?.cidade, 80), chegada: txt(b.hospede?.chegada, 60),
      ocasiao: txt(b.hospede?.ocasiao, 60), obs: txt(b.hospede?.obs, 1000),
    },
  };
  if (!RE_DATA.test(p.inicio) || !RE_DATA.test(p.fim) || p.fim <= p.inicio) throw erro("Datas inválidas.");
  if (p.inicio < hoje) throw erro("A data de entrada já passou.");
  const n = noitesEntre(p.inicio, p.fim);
  if (n > 30) throw erro("Para estadias com mais de 30 noites, fale com a pousada no WhatsApp.");
  if (!Number.isInteger(p.adultos) || p.adultos < 1 || !Number.isInteger(p.criancas) || p.criancas < 0) throw erro("Número de hóspedes inválido.");
  const quarto = C.quartos.find((q) => q.id === p.quarto);
  if (!quarto) throw erro("Quarto não encontrado.");
  if (p.adultos + p.criancas > quarto.capacidade) throw erro(`${quarto.nome} acomoda até ${quarto.capacidade} pessoas.`);
  const { min, motivo } = minimoNoites(C, p.inicio, p.fim);
  if (n < min && !C.venderSobras) throw erro(`Nesse período${motivo ? ` (${motivo})` : ""} a estadia mínima é de ${min} noites.`);
  const h = p.hospede;
  if (h.nome.length < 3) throw erro("Informe o nome completo.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(h.email)) throw erro("E-mail inválido.");
  if (h.telefone.replace(/\D/g, "").length < 10) throw erro("WhatsApp inválido.");
  return p;
}

/* Quantas unidades do quarto estão ocupadas em cada noite (bloqueios do site,
   datas publicadas pelo painel e pedidos já pagos). */
function noiteLivre(C, idQuarto, ocupadas) {
  const quarto = C.quartos.find((q) => q.id === idQuarto);
  const lista = [...(C.bloqueios || []), ...ocupadas].filter((o) => o && o.quarto === idQuarto);
  return (d) => lista.filter((o) => o.inicio <= d && d < o.fim).length < (quarto.unidades || 1);
}
export function quartoLivre(C, p, ocupadas) {
  const livre = noiteLivre(C, p.quarto, ocupadas);
  for (let d = p.inicio; d < p.fim; d = somarDias(d, 1)) if (!livre(d)) return false;
  return true;
}

/* Estadia mínima daquele quarto naquelas datas. Com C.venderSobras ligado, se o quarto está
   livre por menos noites seguidas do que o mínimo (sobra entre duas reservas), o mínimo passa
   a ser a sobra inteira. O site usa a mesma conta (roomMin, em booking.js). */
export function minimoDoQuarto(C, p, ocupadas, hoje = hojeBR()) {
  const { min, motivo } = minimoNoites(C, p.inicio, p.fim);
  if (!C.venderSobras || noitesEntre(p.inicio, p.fim) >= min) return { min, motivo };
  const livre = noiteLivre(C, p.quarto, ocupadas);
  let a = p.inicio, b = p.fim;
  while (a > hoje && noitesEntre(a, b) < min && livre(somarDias(a, -1))) a = somarDias(a, -1);
  while (noitesEntre(a, b) < min && livre(b)) b = somarDias(b, 1);
  return { min: Math.min(min, noitesEntre(a, b)), motivo };
}
export function conferirMinimo(C, p, ocupadas, hoje = hojeBR()) {
  const { min, motivo } = minimoDoQuarto(C, p, ocupadas, hoje);
  if (noitesEntre(p.inicio, p.fim) < min) throw erro(`Nesse período${motivo ? ` (${motivo})` : ""} a estadia mínima neste quarto é de ${min} noites.`);
}

/* ---------------- Mercado Pago: cobrança (Checkout Pro) ---------------- */
function telefoneMP(tel) {
  let d = String(tel || "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.length >= 10 ? { area_code: d.slice(0, 2), number: d.slice(2) } : undefined;
}

export function montarPreferencia(C, p, v, { retorno, notificacao, agora = new Date(), minutos = 30, parcelasMax = 12 }) {
  const [nome, ...resto] = p.hospede.nome.split(/\s+/);
  const cpf = p.hospede.cpf.replace(/\D/g, "");
  const expira = new Date(agora.getTime() + minutos * 60000).toISOString().replace("Z", "-00:00");
  const volta = (st) => `${retorno}${retorno.includes("?") ? "&" : "?"}retorno=mp&reserva=${p.codigo}&situacao=${st}`;
  const pref = {
    items: [{
      id: p.codigo,
      title: `Reserva ${v.quarto.nome} · ${diaMes(p.inicio)} a ${diaMes(p.fim)}`.slice(0, 250),
      description: `${C.pousada?.nome || "Pousada"} · ${v.noites} noite(s) · ${p.modo === "integral" ? "valor integral" : `sinal de ${Math.round(C.sinal * 100)}%`}`,
      category_id: "travels",
      quantity: 1,
      currency_id: "BRL",
      unit_price: v.agora,
    }],
    payer: {
      name: nome, surname: resto.join(" ") || undefined, email: p.hospede.email,
      phone: telefoneMP(p.hospede.telefone),
      identification: cpf.length === 11 ? { type: "CPF", number: cpf } : undefined,
    },
    external_reference: p.codigo,
    notification_url: notificacao,
    back_urls: { success: volta("aprovado"), pending: volta("pendente"), failure: volta("falhou") },
    payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "atm" }], installments: parcelasMax },
    statement_descriptor: "POUSADA PRAIA MAR",
    expires: true,
    expiration_date_from: agora.toISOString().replace("Z", "-00:00"),
    expiration_date_to: expira,
    date_of_expiration: expira, // validade do Pix
    // o Mercado Pago devolve estes dados no pagamento: se o pedido sumir do banco
    // (ex.: excluído no painel antes de o Pix cair), ele é refeito a partir daqui
    metadata: {
      reserva: p.codigo, modo: p.modo, quarto: p.quarto, quarto_nome: v.quarto.nome, inicio: p.inicio, fim: p.fim,
      noites: v.noites, adultos: p.adultos, criancas: p.criancas, total: v.total, pago_agora: v.agora, restante: v.restante,
      extras: v.extras.map((e) => `${e.nome}|${e.valor}`).join(";"),
      nome: p.hospede.nome, email: p.hospede.email, telefone: p.hospede.telefone,
    },
  };
  if (/^https:/.test(retorno)) pref.auto_return = "approved"; // volta sozinho ao site depois de aprovado
  return pref;
}

/* ---------------- Mercado Pago: notificações ---------------- */
/* x-signature: "ts=...,v1=..." ; manifesto "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" */
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function assinaturaValida({ assinatura, requestId, dataId, segredo }) {
  if (!assinatura || !segredo) return false;
  const partes = Object.fromEntries(String(assinatura).split(",").map((x) => x.trim().split("=").map((s) => s.trim())));
  if (!partes.ts || !partes.v1) return false;
  const id = /^[a-z0-9]+$/i.test(String(dataId || "")) ? String(dataId).toLowerCase() : String(dataId || "");
  let manifesto = "";
  if (id) manifesto += `id:${id};`;
  if (requestId) manifesto += `request-id:${requestId};`;
  manifesto += `ts:${partes.ts};`;
  const te = new TextEncoder();
  const chave = await crypto.subtle.importKey("raw", te.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const esperado = hex(await crypto.subtle.sign("HMAC", chave, te.encode(manifesto)));
  const v1 = String(partes.v1).toLowerCase();
  if (v1.length !== esperado.length) return false;
  let dif = 0;
  for (let i = 0; i < v1.length; i++) dif |= v1.charCodeAt(i) ^ esperado.charCodeAt(i); // comparação em tempo constante
  return dif === 0;
}

/* id do pagamento em qualquer formato de aviso (webhook novo ou IPN antigo) */
export function idDoAviso(query = {}, corpo = {}) {
  const tipo = query.type || query.topic || corpo.type || corpo.topic || "";
  if (tipo !== "payment") return null;
  const id = query["data.id"] || corpo.data?.id || query.id || corpo.id;
  return id ? String(id) : null;
}

const FORMA = { pix: "Pix", credit_card: "Cartão de crédito", debit_card: "Cartão de débito", account_money: "Saldo Mercado Pago", digital_currency: "Linha de Crédito Mercado Pago", prepaid_card: "Cartão pré-pago", bank_transfer: "Pix" };

export function resumoPagamento(pg) {
  const tipo = pg.payment_type_id || "";
  return {
    pagamentoId: String(pg.id),
    status: pg.status || "",
    statusDetalhe: pg.status_detail || "",
    forma: FORMA[pg.payment_method_id] || FORMA[tipo] || tipo || "",
    metodo: pg.payment_method_id || "",
    tipo,
    parcelas: pg.installments || 1,
    valor: Number(pg.transaction_amount) || 0,
    valorPagoHospede: Number(pg.transaction_details?.total_paid_amount) || Number(pg.transaction_amount) || 0,
    devolvido: Number(pg.transaction_amount_refunded) || 0,
    liquido: Number(pg.transaction_details?.net_received_amount) || 0,
    aprovadoEm: pg.date_approved || null,
    teste: pg.live_mode === false,
  };
}

/* Novo status do pedido a partir do pagamento.
   - outro pagamento aprovado para a mesma reserva = duplicado (é devolvido)
   - uma tentativa recusada depois de um aprovado não desfaz o aprovado
   - devolução ou contestação de uma reserva já criada vira alerta no painel */
export function proximoStatus(pedido, mp) {
  const atual = pedido.status;
  const outroAprovado = pedido.mp && pedido.mp.status === "approved" && pedido.mp.pagamentoId !== mp.pagamentoId;
  if (outroAprovado) return { status: atual, gravarMp: false, duplicado: mp.status === "approved" };
  if (atual === "cancelado") return { status: atual, gravarMp: true }; // reserva cancelada pelo painel: só atualiza o pagamento
  if (mp.status === "approved") {
    if (mp.valor + 0.01 < Number(pedido.pagoAgora || 0)) {
      return { status: atual, gravarMp: true, divergencia: true, alerta: "O valor pago no Mercado Pago é menor que o da reserva. Confira antes de confirmar." };
    }
    if (["aguardando-pagamento", "expirado"].includes(atual)) return { status: "pago", gravarMp: true };
    if (["pago", "aprovado"].includes(atual)) return { status: atual, gravarMp: true };
    return { status: atual, gravarMp: true, alerta: "Pagamento aprovado para um pedido recusado: devolva o valor no Mercado Pago ou refaça a reserva." };
  }
  if (["refunded", "charged_back", "cancelled"].includes(mp.status) && pedido.mp?.status === "approved") {
    if (atual === "pago") return { status: "estornado", gravarMp: true };
    if (atual === "aprovado") {
      return { status: atual, gravarMp: true, alerta: mp.status === "charged_back"
        ? "O hóspede contestou o pagamento no cartão (chargeback). Confira a reserva."
        : "O pagamento desta reserva foi devolvido. Se a reserva foi cancelada, cancele também no painel." };
    }
  }
  return { status: atual, gravarMp: true };
}

/* Pedido do Mercado Pago ainda sem pagamento que segura as datas: dentro da
   validade do checkout (30 min, o mínimo que o Mercado Pago aceita para o Pix) ou com
   pagamento de cartão em análise. O Pix gerado e não pago vence junto com o checkout
   (mais 5 min de folga para o aviso de um pagamento feito no último minuto): não fica
   esperando o Mercado Pago avisar que ele venceu, aviso que às vezes demora ou não vem. */
const EM_ANALISE = ["pending", "in_process", "authorized"];
const FOLGA_PIX = 5 * 60000;
export const aguardandoPix = (p) => p.mp?.status === "pending" && p.mp?.statusDetalhe === "pending_waiting_transfer";
export function seguraDatas(p, agora = Date.now()) {
  if (p.status !== "aguardando-pagamento" || !String(p.pagamento || "").startsWith("mp-")) return false;
  const expira = Date.parse(p.expiraEm || 0) || 0;
  if (expira > agora) return true;
  if (aguardandoPix(p)) return expira + FOLGA_PIX > agora;
  return EM_ANALISE.includes(p.mp?.status);
}
export const emAnalise = (p) => EM_ANALISE.includes(p.mp?.status);
/* Pedido parado que já pode virar "expirado" (o quarto volta a ficar livre no painel):
   não segura mais as datas e o checkout venceu (pedidos antigos sem validade: 24 h). */
export function podeExpirar(p, agora = Date.now()) {
  if (p.status !== "aguardando-pagamento" || !String(p.pagamento || "").startsWith("mp-")) return false;
  if (seguraDatas(p, agora)) return false;
  return p.expiraEm ? true : (p.recebidoEm?.ms || 0) < agora - 24 * 3600000;
}
/* O hóspede desistiu na tela de pagamento: libera na hora, se nada foi pago nem está em
   análise. Pix gerado só com "desistirPix" (ele tocou em voltar na tela do Pix): ao só fechar
   a página o Pix segue valendo até vencer, porque ele pode estar pagando pelo app do banco. */
export function podeLiberar(p, email, { desistirPix = false } = {}) {
  if (!p || p.status !== "aguardando-pagamento" || !String(p.pagamento || "").startsWith("mp-")) return false;
  if (String(p.hospede?.email || "").toLowerCase() !== String(email || "").trim().toLowerCase()) return false;
  if (aguardandoPix(p)) return desistirPix;
  return !p.mp?.status || !EM_ANALISE.includes(p.mp.status) && p.mp.status !== "approved";
}

/* Metadados guardados no pagamento feito pelo formulário do site (mesmos da cobrança). */
export function metadataDoPedido(p) {
  return {
    reserva: p.codigo, modo: p.pagamento === "mp-integral" ? "integral" : "sinal", quarto: p.quarto, quarto_nome: p.quartoNome,
    inicio: p.inicio, fim: p.fim, noites: p.noites, adultos: p.adultos, criancas: p.criancas,
    total: p.total, pago_agora: p.pagoAgora, restante: p.restante,
    extras: (p.extras || []).map((e) => `${e.nome}|${e.valor}`).join(";"),
    nome: p.hospede?.nome, email: p.hospede?.email, telefone: p.hospede?.telefone,
  };
}
export const descricaoDoPedido = (p) => `Reserva ${p.quartoNome} · ${diaMes(p.inicio)} a ${diaMes(p.fim)}`.slice(0, 250);

/* Mensagem para o hóspede quando o cartão é recusado (status_detail do Mercado Pago). */
const RECUSAS = {
  cc_rejected_insufficient_amount: "O cartão não tem limite suficiente. Tente outro cartão ou pague com Pix.",
  cc_rejected_bad_filled_security_code: "O código de segurança do cartão está incorreto. Confira e tente de novo.",
  cc_rejected_bad_filled_date: "A data de validade do cartão está incorreta. Confira e tente de novo.",
  cc_rejected_bad_filled_card_number: "O número do cartão está incorreto. Confira e tente de novo.",
  cc_rejected_bad_filled_other: "Algum dado do cartão está incorreto. Confira e tente de novo.",
  cc_rejected_call_for_authorize: "O banco pediu autorização para este pagamento. Ligue para o seu banco ou use outro cartão.",
  cc_rejected_card_disabled: "O cartão está bloqueado para compras online. Fale com o seu banco ou use outro cartão.",
  cc_rejected_duplicated_payment: "Já existe um pagamento igual a este. Confira antes de tentar de novo.",
  cc_rejected_high_risk: "O pagamento não foi aprovado por segurança. Tente com Pix ou com outro cartão.",
  cc_rejected_max_attempts: "Você atingiu o limite de tentativas com este cartão. Use outro cartão ou Pix.",
};
export const mensagemRecusa = (detalhe) => RECUSAS[detalhe] || "O pagamento não foi aprovado. Tente outro cartão ou pague com Pix.";

/* Refaz o pedido a partir dos metadados do pagamento (pedido excluído do banco). */
export function pedidoDoPagamento(pg, codigo) {
  const m = pg.metadata || {};
  if (!m.quarto || !m.inicio || !m.fim) return null;
  const n = (x) => Number(x) || 0;
  return {
    codigo, status: "aguardando-pagamento", recriado: true,
    quarto: String(m.quarto), quartoNome: String(m.quarto_nome || m.quarto), inicio: String(m.inicio), fim: String(m.fim),
    noites: n(m.noites), adultos: n(m.adultos) || 1, criancas: n(m.criancas),
    extras: String(m.extras || "").split(";").filter(Boolean).map((x) => { const [nome, valor] = x.split("|"); return { nome, valor: n(valor) }; }),
    pagamento: m.modo === "integral" ? "mp-integral" : "mp-sinal",
    total: n(m.total), pagoAgora: n(m.pago_agora), restante: n(m.restante), desconto: 0,
    hospede: { nome: String(m.nome || ""), email: String(m.email || ""), telefone: String(m.telefone || ""), cpf: "", cidade: "", chegada: "", ocasiao: "", obs: "" },
    criadaEm: new Date().toISOString(),
  };
}

/* ---------------- avisos no celular dos administradores ----------------
   Texto da notificação quando uma reserva do site é paga ou precisa de atenção. */
const dataCurta = (iso) => { const [, m, d] = String(iso || "").split("-"); return d && m ? `${d}/${m}` : String(iso || ""); };
const reais = (v) => "R$ " + (Number(v) || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export function avisoDoPedido(pedido, { tipo = "pago", conflito = false, alerta = "", valorPago } = {}) {
  const p = pedido || {};
  const partes = String(p.hospede?.nome || "").trim().split(/\s+/).filter(Boolean);
  const nome = (partes.length > 1 ? `${partes[0]} ${partes[partes.length - 1]}` : partes[0]) || p.codigo; // primeiro e último nome
  const noites = Number(p.noites) || 0;
  const estadia = `${p.quartoNome || p.quarto} · ${dataCurta(p.inicio)} a ${dataCurta(p.fim)}${noites ? ` (${noites} noite${noites > 1 ? "s" : ""})` : ""}`;
  const base = { tag: `pedido-${p.codigo}`, url: "painel.html#pedidos" };
  if (tipo === "alerta") return { ...base, tag: `alerta-${p.codigo}`, titulo: `Atenção: reserva ${p.codigo}`, corpo: `${nome} · ${estadia}\n${String(alerta).slice(0, 160)}` };
  const pago = Number(valorPago ?? p.mp?.valor ?? p.pagoAgora) || 0, total = Number(p.total) || 0;
  const valor = total && pago < total - 0.009 ? `${reais(pago)} pagos de ${reais(total)}` : `${reais(pago || total)} pagos`;
  return conflito
    ? { ...base, titulo: "Reserva paga com datas já ocupadas!", corpo: `${nome} · ${estadia}\n${valor}. Confira no painel e fale com o hóspede.` }
    : { ...base, titulo: "Nova reserva paga pelo site", corpo: `${nome} · ${estadia}\n${valor}` };
}


/* ---------------- calendários (iCal) do Booking e de outros canais ----------------
   lerIcal: eventos de um .ics (só datas; o Booking não manda nome de hóspede)
   gerarIcal: calendário de um quarto com as datas ocupadas pelo site/painel */
export function lerIcal(texto) {
  const linhas = String(texto || "").replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n"); // junta linhas dobradas
  const eventos = []; let ev = null;
  const data = (v) => { const m = String(v || "").match(/(\d{4})(\d{2})(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
  for (const l of linhas) {
    if (l === "BEGIN:VEVENT") ev = {};
    else if (l === "END:VEVENT") {
      if (ev && ev.inicio && ev.fim && ev.fim > ev.inicio) eventos.push(ev);
      else if (ev && ev.inicio && !ev.fim) eventos.push({ ...ev, fim: somarDias(ev.inicio, 1) });
      ev = null;
    } else if (ev) {
      const i = l.indexOf(":"); if (i < 0) continue;
      const chave = l.slice(0, i).split(";")[0].toUpperCase(), valor = l.slice(i + 1).trim();
      if (chave === "DTSTART") ev.inicio = data(valor);
      else if (chave === "DTEND") ev.fim = data(valor);
      else if (chave === "UID") ev.uid = valor.slice(0, 200);
      else if (chave === "SUMMARY") ev.resumo = valor.slice(0, 120);
    }
  }
  return eventos.map((e) => ({ ...e, uid: e.uid || `${e.inicio}_${e.fim}` }));
}
export function gerarIcal(quarto, nomeQuarto, periodos, agora = new Date()) {
  const d = (iso) => iso.replace(/-/g, "");
  const stamp = agora.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const linhas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pousada Praia Mar//Calendario//PT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${nomeQuarto} - Praia Mar Pousada`];
  for (const p of periodos) {
    linhas.push("BEGIN:VEVENT", `UID:${quarto}-${d(p.inicio)}-${d(p.fim)}@pousadapraiamar`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d(p.inicio)}`, `DTEND;VALUE=DATE:${d(p.fim)}`, "SUMMARY:Reservado (Praia Mar Pousada)", "END:VEVENT");
  }
  linhas.push("END:VCALENDAR");
  return linhas.join("\r\n") + "\r\n";
}

/* ---------------- canais sincronizados (Booking e Expedia) ----------------
   Cada canal recebe um calendário por quarto com tudo o que ocupa o quarto, menos o que
   veio dele mesmo: reservas do site e do painel, bloqueios do config.js e as reservas do
   outro canal. Assim uma reserva do Booking fecha a data no Expedia e vice-versa.

   "Eco": o canal devolve no calendário dele as datas que enviamos (o Booking, por exemplo,
   exporta como "CLOSED - Not available" tudo o que importou). Um evento é eco quando todas
   as noites dele já estavam no que mandamos para aquele canal. Ecos bloqueiam o site, mas
   não viram reserva no painel nem são repassados ao outro canal; sem isso uma reserva
   cancelada ficaria presa num canal pelo outro. Um evento já conhecido mantém a
   classificação que tinha (eco ou reserva de verdade) enquanto existir, e um evento novo só
   é comparado com o que já se sabia antes desta leitura: assim duas reservas reais feitas
   ao mesmo tempo nos dois canais aparecem as duas (e o painel avisa do conflito). */
export const CANAIS = ["booking", "expedia"];
export const NOME_CANAL = { booking: "Booking", expedia: "Expedia" };

function noitesDe(periodos, max = 800) {
  const s = new Set();
  for (const p of periodos) {
    let n = 0;
    for (let d = p.inicio; d < p.fim && n < max; d = somarDias(d, 1), n++) s.add(d);
  }
  return s;
}
const valido = (o) => o && o.quarto && /^\d{4}-\d{2}-\d{2}$/.test(o.inicio || "") && /^\d{4}-\d{2}-\d{2}$/.test(o.fim || "") && o.fim > o.inicio;

/* Períodos do calendário enviado a um canal, para um quarto. */
export function periodosParaCanal({ quarto, canal, ocupado = [], pagos = [], bloqueiosSite = [], externos = [], hoje }) {
  const vistos = new Set(), out = [];
  const add = (o) => {
    if (!valido(o) || o.quarto !== quarto || o.fim <= hoje || (o.origem || "") === canal || o.eco) return;
    const k = `${o.inicio}|${o.fim}`;
    if (!vistos.has(k)) { vistos.add(k); out.push({ inicio: o.inicio, fim: o.fim }); }
  };
  [...ocupado, ...pagos, ...bloqueiosSite, ...externos].forEach(add);
  return out.sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fim.localeCompare(b.fim));
}

/* Quais eventos lidos de um canal contam como ocupação (reserva).
   Expedia: o calendário dele marca "Reserved on Expedia" (reserva) e "Unavailable on Expedia"
   (data só fechada: o que importou de nós, inventário 0, datas sem tarifa, passado). Data
   fechada não é reserva e não entra. Booking: tudo vem como "CLOSED - Not available", seja
   reserva ou data fechada; blocos de mais de 30 noites, ou que começam a mais de um ano,
   são períodos sem tarifa/fechados (o Booking não aceita reserva assim) e não entram. */
export const MAX_NOITES_CANAL = 30;
export function eventoDoCanalConta(canal, ev, hoje) {
  if (!ev || !ev.inicio || !ev.fim) return false;
  if (canal === "expedia") return !/unavailable|indispon[ií]vel|not available/i.test(ev.resumo || "");
  if (noitesEntre(ev.inicio, ev.fim) > MAX_NOITES_CANAL) return false;
  if (ev.inicio > somarDias(hoje, 365)) return false;
  return true;
}

/* Classifica os eventos lidos de um canal (eco ou não).
   lidos: [{ quarto, inicio, fim, uid, resumo }] de um canal
   anteriores: o que estava gravado em publico/externo antes desta leitura
   ocupado / bloqueiosSite: datas do site e do painel */
export function marcarEcos({ canal, lidos, anteriores = [], ocupado = [], bloqueiosSite = [], hoje }) {
  const antes = new Map(anteriores.filter((b) => b.origem === canal).map((b) => [`${b.quarto}|${b.inicio}|${b.fim}`, !!b.eco]));
  const enviados = {};
  const mandados = (quarto) => enviados[quarto] || (enviados[quarto] = noitesDe(periodosParaCanal({
    quarto, canal, ocupado, bloqueiosSite, externos: anteriores, hoje,
  })));
  return lidos.map((e) => {
    const k = `${e.quarto}|${e.inicio}|${e.fim}`;
    let eco;
    if (antes.has(k)) eco = antes.get(k);
    else if (/@pousadapraiamar/i.test(e.uid || "")) eco = true;
    else {
      const n = mandados(e.quarto);
      eco = true;
      let d = e.inicio;
      for (let i = 0; d < e.fim && i < 800; d = somarDias(d, 1), i++) if (!n.has(d)) { eco = false; break; }
    }
    const { eco: _, ...resto } = e;
    return eco ? { ...resto, eco: true } : resto;
  });
}
