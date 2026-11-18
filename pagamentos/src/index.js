/* =====================================================================
   POUSADA PRAIA MAR — Pagamento online com Mercado Pago (Cloudflare Workers)
   ---------------------------------------------------------------------
   POST /criar    o site manda a reserva; aqui o valor é recalculado com o
                  js/config.js publicado, o pedido é gravado em "pedidos_site"
                  e é criada a cobrança no Mercado Pago (Checkout Pro).
                  Devolve o link do checkout (Pix, cartões, saldo...).
   POST /webhook  o Mercado Pago avisa cada pagamento; o pagamento é
                  consultado na API (fonte da verdade), o pedido vira "pago"
                  e as datas entram em publico/ocupacao.
   todo dia       marca como "expirado" o pedido que ficou sem pagamento
                  por mais de 24 horas (gatilho em wrangler.toml).

   Senhas (nunca no código; gravadas com "npx wrangler secret put NOME"):
   MP_ACCESS_TOKEN    Access Token do Mercado Pago (teste ou produção)
   MP_WEBHOOK_SECRET  "Assinatura secreta" dos Webhooks do Mercado Pago
   ROBO_SENHA         senha do usuário robô de pagamentos no Firebase
   ===================================================================== */
import * as N from "./nucleo.js";
import { Firestore } from "./firestore.js";

const apiMP = (env) => env.MP_API || "https://api.mercadopago.com"; // MP_API só nos testes

/* ---------------- utilidades ---------------- */
const lista = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
function cors(req, env) {
  const origem = req.headers.get("Origin") || "";
  return lista(env.ORIGENS).includes(origem)
    ? { "Access-Control-Allow-Origin": origem, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" }
    : {};
}
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...extra } });
const texto = (t, status = 200) => new Response(t, { status });
const log = (msg, dados) => console.log(JSON.stringify({ msg, ...dados }));

/* config.js do site, guardado por 1 minuto em cada instância */
let cache = { em: 0, C: null };
async function configSite(env) {
  if (cache.C && Date.now() - cache.em < 60000) return cache.C;
  const r = await fetch(`${env.SITE_URL}js/config.js?t=${Date.now()}`, { signal: AbortSignal.timeout(8000), cf: { cacheTtl: 0 } });
  if (!r.ok) throw N.erro("Não foi possível carregar os preços do site. Tente de novo.", 503);
  cache = { em: Date.now(), C: N.lerConfig(await r.text()) };
  return cache.C;
}

/* datas ocupadas: as publicadas pelo painel + pedidos já pagos (menos "exceto") */
async function datasOcupadas(db, exceto) {
  const [oc, pagos] = await Promise.all([db.ler("publico/ocupacao"), db.onde("pedidos_site", "status", "pago")]);
  const publicadas = (oc?.dados.ocupado || []).filter((o) => o && o.quarto);
  const chave = (o) => `${o.quarto}|${o.inicio}|${o.fim}`;
  const ja = new Set(publicadas.map(chave));
  const extras = pagos.map((d) => d.dados).filter((p) => p.codigo !== exceto)
    .map((p) => ({ quarto: p.quarto, inicio: p.inicio, fim: p.fim })).filter((o) => !ja.has(chave(o)));
  return { oc, publicadas, ocupadas: [...publicadas, ...extras] };
}

/* ======================= POST /criar ======================= */
async function criar(req, env) {
  const h = cors(req, env);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405, h);
  try {
    const corpo = await req.json().catch(() => null);
    const C = await configSite(env);
    const p = N.validarPedido(C, corpo);
    const v = N.calcular(C, p);
    const db = new Firestore(env);

    const { ocupadas } = await datasOcupadas(db, p.codigo);
    if (!N.quartoLivre(C, p, ocupadas)) throw N.erro("Esse quarto acabou de ser reservado nessas datas. Volte e escolha outro.", 409);

    const atual = await db.ler(`pedidos_site/${p.codigo}`);
    if (atual) {
      const a = atual.dados;
      if (!["aguardando-pagamento", "expirado"].includes(a.status)) return json({ erro: "Essa reserva já foi paga.", status: a.status }, 409, h);
      if ((a.hospede?.email || "").toLowerCase() !== p.hospede.email.toLowerCase()) throw N.erro("Código de reserva já usado. Recarregue a página.", 409);
    }

    const pedidoRetorno = String(corpo.retorno || "");
    const retorno = lista(env.RETORNOS).find((u) => pedidoRetorno.startsWith(u)) || env.SITE_URL;
    const notificacao = `${new URL(req.url).origin}/webhook`;
    const pref = N.montarPreferencia(C, p, v, { retorno, notificacao, parcelasMax: C.mercadoPago?.parcelasMax || 12 });
    const r = await fetch(`${apiMP(env)}/checkout/preferences`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, "Content-Type": "application/json", "X-Idempotency-Key": `${p.codigo}-${Date.now()}` },
      body: JSON.stringify(pref),
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.init_point) {
      log("Mercado Pago recusou a cobrança", { status: r.status, resposta: j, codigo: p.codigo });
      throw N.erro("Não foi possível abrir o pagamento agora. Tente de novo em instantes.", 502);
    }

    const pedido = {
      codigo: p.codigo, status: "aguardando-pagamento",
      quarto: p.quarto, quartoNome: v.quarto.nome, inicio: p.inicio, fim: p.fim, noites: v.noites,
      adultos: p.adultos, criancas: p.criancas,
      extras: v.extras.map((e) => ({ nome: e.nome, valor: e.valor })),
      pagamento: p.modo === "integral" ? "mp-integral" : "mp-sinal",
      total: v.total, pagoAgora: v.agora, restante: v.restante, desconto: 0,
      hospede: p.hospede,
      criadaEm: atual?.dados.criadaEm || new Date().toISOString(),
      mpPreferencia: j.id, mpTeste: String(env.MP_ACCESS_TOKEN).startsWith("TEST-"),
      expiraEm: pref.expiration_date_to,
    };
    await db.gravar([{
      caminho: `pedidos_site/${p.codigo}`, dados: pedido,
      campos: Object.keys(pedido), // mantém mp, recebidoEm etc. de uma tentativa anterior
      agora: atual ? [] : ["recebidoEm"],
      condicao: atual ? { updateTime: atual.updateTime } : { exists: false },
    }]);

    return json({ ok: true, codigo: p.codigo, url: j.init_point, total: v.total, agora: v.agora, restante: v.restante }, 200, h);
  } catch (e) {
    if (!e.status) log("Erro ao criar pagamento", { erro: String(e.stack || e) });
    return json({ erro: e.status ? e.message : "Erro inesperado. Tente de novo ou fale com a pousada no WhatsApp." }, e.status || 500, h);
  }
}

/* ======================= POST /webhook ======================= */
async function webhook(req, env) {
  const url = new URL(req.url);
  const query = Object.fromEntries(url.searchParams);
  const corpo = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const id = N.idDoAviso(query, corpo || {});
  if (!id) return texto("ignorado");

  // Aviso assinado com a "assinatura secreta": confere. O pagamento é sempre
  // consultado na API do Mercado Pago, então um aviso falso não muda nada.
  const assinatura = req.headers.get("x-signature");
  if (env.MP_WEBHOOK_SECRET && assinatura &&
      !(await N.assinaturaValida({ assinatura, requestId: req.headers.get("x-request-id"), dataId: query["data.id"] || id, segredo: env.MP_WEBHOOK_SECRET }))) {
    log("Aviso com assinatura inválida", { id });
    return texto("assinatura inválida", 401);
  }

  try {
    const r = await fetch(`${apiMP(env)}/v1/payments/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}` }, signal: AbortSignal.timeout(15000) });
    if (r.status === 404) return texto("pagamento não encontrado");
    if (!r.ok) throw new Error(`Mercado Pago respondeu ${r.status}`);
    const pg = await r.json();
    const codigo = String(pg.external_reference || "");
    if (!/^PM[A-Z0-9]{6}$/.test(codigo)) return texto("sem reserva");

    const mp = N.resumoPagamento(pg);
    const C = await configSite(env);
    const db = new Firestore(env);
    // grava com conferência de versão; se outro aviso mexeu no pedido ao mesmo tempo, tenta de novo
    for (let tentativa = 1; ; tentativa++) {
      try {
        const doc = await db.ler(`pedidos_site/${codigo}`);
        if (!doc) { log("Pagamento de reserva que não existe", { codigo, id }); break; }
        const pedido = doc.dados;
        const prox = N.proximoStatus(pedido, mp);
        const virouPago = prox.status === "pago" && pedido.status !== "pago";
        const upd = {}, agora = [];
        if (prox.gravarMp) { upd.mp = mp; agora.push("mp.atualizadoEm"); }
        if (prox.divergencia) upd.divergencia = true;
        if (prox.status !== pedido.status) upd.status = prox.status;
        const escritas = [];
        if (virouPago) {
          agora.push("pagoEm");
          const oc = await datasOcupadas(db, codigo);
          if (!N.quartoLivre(C, pedido, oc.ocupadas)) upd.conflito = true; // pagou, mas as datas já estavam tomadas
          escritas.push({
            caminho: "publico/ocupacao",
            dados: { ocupado: [...oc.publicadas, { quarto: pedido.quarto, inicio: pedido.inicio, fim: pedido.fim }] },
            campos: ["ocupado"], agora: ["atualizadoEm"],
            condicao: oc.oc ? { updateTime: oc.oc.updateTime } : { exists: false },
          });
        }
        if (Object.keys(upd).length) escritas.unshift({ caminho: `pedidos_site/${codigo}`, dados: upd, campos: Object.keys(upd), agora, condicao: { updateTime: doc.updateTime } });
        if (escritas.length) await db.gravar(escritas);
        log("Pagamento processado", { codigo, id, status: mp.status, pedido: upd.status || pedido.status });
        break;
      } catch (e) {
        if (e.conflito && tentativa < 4) continue;
        throw e;
      }
    }
    return texto("ok");
  } catch (e) {
    log("Erro ao processar aviso do Mercado Pago", { id, erro: String(e.stack || e) });
    return texto("erro", 500); // o Mercado Pago tenta de novo depois
  }
}

/* ======================= todo dia: expirar pedidos ======================= */
async function expirar(env) {
  const db = new Firestore(env);
  const limite = Date.now() - 24 * 3600000;
  const velhos = (await db.onde("pedidos_site", "status", "aguardando-pagamento"))
    .filter((d) => String(d.dados.pagamento || "").startsWith("mp-") && d.dados.recebidoEm?.ms < limite);
  for (let i = 0; i < velhos.length; i += 400) {
    await db.gravar(velhos.slice(i, i + 400).map((d) => ({
      caminho: d.nome.split("/documents/")[1], dados: { status: "expirado" }, campos: ["status"], condicao: { updateTime: d.updateTime },
    })));
  }
  log("Pedidos expirados", { quantidade: velhos.length });
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === "/criar") return criar(req, env);
    if (pathname === "/webhook") return webhook(req, env);
    if (pathname === "/") return texto("Pagamentos Pousada Praia Mar: ok");
    return texto("não encontrado", 404);
  },
  async scheduled(evento, env, ctx) {
    ctx.waitUntil(expirar(env));
  },
};
