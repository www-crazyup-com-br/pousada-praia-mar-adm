/* =====================================================================
   POUSADA PRAIA MAR — Pagamento online com Mercado Pago (Cloudflare Workers)
   ---------------------------------------------------------------------
   POST /criar    o site manda a reserva; aqui o valor é recalculado com o
                  js/config.js publicado, o pedido é gravado em "pedidos_site"
                  e é criada a cobrança no Mercado Pago (Checkout Pro).
                  Devolve o link do checkout (Pix, cartões, saldo...).
   POST /webhook  o Mercado Pago avisa cada pagamento; o pagamento é
                  consultado na API (fonte da verdade), o pedido vira "pago"
                  e as datas entram em publico/ocupacao. Os administradores
                  recebem um aviso no celular/computador (avisos_push).
   POST /aviso-teste  o painel pede um aviso de teste para o próprio aparelho.
   POST /liberar  o hóspede desistiu na tela de pagamento: o quarto volta a ficar livre na hora.
   a cada minuto  marca como "expirado" o pedido cujo checkout venceu sem pagamento
                  (30 min; gatilho em wrangler.toml) e lê os calendários do Booking e do Expedia.

   Senhas (nunca no código; gravadas com "npx wrangler secret put NOME"):
   MP_ACCESS_TOKEN    Access Token do Mercado Pago (teste ou produção)
   MP_WEBHOOK_SECRET  "Assinatura secreta" dos Webhooks do Mercado Pago
   ROBO_SENHA         senha do usuário robô de pagamentos no Firebase
   VAPID_PRIVADA      chave privada dos avisos (par da VAPID_PUBLICA)
   ===================================================================== */
import * as N from "./nucleo.js";
import { Firestore } from "./firestore.js";
import * as Push from "./push.js";

const apiMP = (env) => env.MP_API || "https://api.mercadopago.com"; // MP_API só nos testes

/* ---------------- utilidades ---------------- */
const lista = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
function cors(req, env) {
  const origem = req.headers.get("Origin") || "";
  return lista(env.ORIGENS).includes(origem)
    ? { "Access-Control-Allow-Origin": origem, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400", Vary: "Origin" }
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

/* Datas ocupadas (menos as do pedido "exceto"):
   ocupadas  = publicadas pelo painel + pedidos já pagos
   andamento = pedidos do Mercado Pago com checkout aberto ou pagamento em análise:
               seguram as datas para ninguém pagar o mesmo quarto ao mesmo tempo */
async function datasOcupadas(db, exceto) {
  const [oc, pagos, aguardando, ext] = await Promise.all([
    db.ler("publico/ocupacao"), db.onde("pedidos_site", "status", "pago"), db.onde("pedidos_site", "status", "aguardando-pagamento"),
    db.ler("publico/externo").catch(() => null),
  ]);
  const publicadas = (oc?.dados.ocupado || []).filter((o) => o && o.quarto);
  const externas = (ext?.dados.bloqueios || []).filter((o) => o && o.quarto).map((o) => ({ quarto: o.quarto, inicio: o.inicio, fim: o.fim }));
  const chave = (o) => `${o.quarto}|${o.inicio}|${o.fim}`;
  const ja = new Set(publicadas.map(chave));
  const datas = (p) => ({ quarto: p.quarto, inicio: p.inicio, fim: p.fim });
  const pagas = pagos.map((d) => d.dados).filter((p) => p.codigo !== exceto).map(datas).filter((o) => !ja.has(chave(o)));
  const agora = Date.now();
  const andamento = aguardando.map((d) => d.dados).filter((p) => p.codigo !== exceto && N.seguraDatas(p, agora)).map(datas);
  return { oc, publicadas, ocupadas: [...publicadas, ...pagas, ...externas], andamento };
}

/* Encerra um checkout antigo do Mercado Pago (o hóspede abriu outro para a mesma reserva). */
async function encerrarCheckout(env, prefId) {
  if (!prefId) return;
  try {
    await fetch(`${apiMP(env)}/checkout/preferences/${encodeURIComponent(prefId)}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ expires: true, expiration_date_to: new Date().toISOString().replace("Z", "-00:00") }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) { log("Não consegui encerrar o checkout antigo", { prefId, erro: String(e) }); }
}

/* Devolve um pagamento (usado só para pagamento duplicado da mesma reserva). */
async function devolver(env, pagamentoId) {
  try {
    const r = await fetch(`${apiMP(env)}/v1/payments/${encodeURIComponent(pagamentoId)}/refunds`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, "Content-Type": "application/json", "X-Idempotency-Key": `devolucao-${pagamentoId}` },
      body: "{}", signal: AbortSignal.timeout(15000),
    });
    return r.ok;
  } catch { return false; }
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

    const { ocupadas, andamento } = await datasOcupadas(db, p.codigo);
    if (!N.quartoLivre(C, p, ocupadas)) throw N.erro("Esse quarto acabou de ser reservado nessas datas. Volte e escolha outro.", 409);
    N.conferirMinimo(C, p, ocupadas); // só as reservas certas contam: um pagamento em andamento não cria sobra
    if (!N.quartoLivre(C, p, [...ocupadas, ...andamento])) {
      throw N.erro("Outra pessoa está pagando este quarto nessas datas agora. Tente de novo daqui a pouco ou escolha outro quarto.", 409);
    }

    const atual = await db.ler(`pedidos_site/${p.codigo}`);
    if (atual) {
      const a = atual.dados;
      if (!["aguardando-pagamento", "expirado"].includes(a.status)) return json({ erro: "Essa reserva já foi paga.", status: a.status }, 409, h);
      if ((a.hospede?.email || "").toLowerCase() !== p.hospede.email.toLowerCase()) throw N.erro("Código de reserva já usado. Recarregue a página.", 409);
      if (N.emAnalise(a) && !N.aguardandoPix(a)) return json({ erro: "O pagamento desta reserva está em análise no Mercado Pago. Aguarde a confirmação antes de pagar de novo.", status: a.status }, 409, h);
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
    if (atual?.dados.mpPreferencia) await encerrarCheckout(env, atual.dados.mpPreferencia); // evita pagar duas vezes a mesma reserva
    await db.gravar([{
      caminho: `pedidos_site/${p.codigo}`, dados: pedido,
      campos: Object.keys(pedido), // mantém mp, recebidoEm etc. de uma tentativa anterior
      agora: atual ? [] : ["recebidoEm"],
      condicao: atual ? { updateTime: atual.updateTime } : { exists: false },
    }]);

    return json({ ok: true, codigo: p.codigo, url: j.init_point, preferencia: j.id, total: v.total, agora: v.agora, restante: v.restante }, 200, h);
  } catch (e) {
    if (!e.status) log("Erro ao criar pagamento", { erro: String(e.stack || e) });
    return json({ erro: e.status ? e.message : "Erro inesperado. Tente de novo ou fale com a pousada no WhatsApp." }, e.status || 500, h);
  }
}

/* Aplica um pagamento do Mercado Pago ao pedido (usado pelo aviso e pelo formulário do site):
   pago, duplicado, devolvido, conflito de datas, pedido refeito... Grava com conferência de versão. */
async function processarPagamento(env, pg, id = String(pg.id), ctx = null) {
  const codigo = String(pg.external_reference || "");
  if (!/^PM[A-Z0-9]{6}$/.test(codigo)) return "sem reserva";

  const mp = N.resumoPagamento(pg);
  const C = await configSite(env);
  const db = new Firestore(env);
  // grava com conferência de versão; se outro aviso mexeu no pedido ao mesmo tempo, tenta de novo
  for (let tentativa = 1; ; tentativa++) {
    try {
      let doc = await db.ler(`pedidos_site/${codigo}`);
      const recriar = !doc;
      if (recriar) {
        // pedido excluído antes de o pagamento chegar: refaz com os dados guardados no pagamento
        const refeito = N.pedidoDoPagamento(pg, codigo);
        if (!refeito) { log("Pagamento de reserva que não existe e sem dados para refazer", { codigo, id }); break; }
        doc = { dados: refeito, updateTime: null };
      }
      const pedido = doc.dados;
      const prox = N.proximoStatus(pedido, mp);
      const virouPago = prox.status === "pago" && pedido.status !== "pago";
      const upd = recriar ? { ...pedido } : {}, agora = recriar ? ["recebidoEm"] : [];
      if (prox.gravarMp) { upd.mp = mp; agora.push("mp.atualizadoEm"); }
      if (prox.divergencia) upd.divergencia = true;
      if (prox.alerta) { upd.alerta = prox.alerta; upd.alertaResolvido = false; }
      if (prox.status !== pedido.status) upd.status = prox.status;
      if (prox.duplicado) {
        // segundo pagamento aprovado para a mesma reserva: devolve sozinho e registra
        const lista = pedido.duplicados || [];
        if (!lista.some((x) => x.pagamentoId === mp.pagamentoId)) {
          const devolvido = await devolver(env, mp.pagamentoId);
          upd.duplicados = [...lista, { pagamentoId: mp.pagamentoId, valor: mp.valor, forma: mp.forma, devolvido }];
          if (!devolvido) { upd.alerta = `Pagamento duplicado (${mp.forma}, transação ${mp.pagamentoId}): devolva o valor no Mercado Pago.`; upd.alertaResolvido = false; }
        }
      }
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
      if (Object.keys(upd).length) {
        escritas.unshift({ caminho: `pedidos_site/${codigo}`, dados: upd, campos: Object.keys(upd), agora,
          condicao: doc.updateTime ? { updateTime: doc.updateTime } : { exists: false } });
      }
      if (escritas.length) await db.gravar(escritas);
      log("Pagamento processado", { codigo, id, status: mp.status, pedido: upd.status || pedido.status, recriado: recriar, duplicado: !!prox.duplicado });
      // avisa os administradores (só depois de gravar: cada pagamento vira pago uma única vez)
      const final = { ...pedido, ...upd }, avisos = [];
      if (virouPago) avisos.push(N.avisoDoPedido(final, { conflito: !!upd.conflito, valorPago: mp.valor }));
      if (upd.alerta && (upd.alerta !== pedido.alerta || pedido.alertaResolvido)) avisos.push(N.avisoDoPedido(final, { tipo: "alerta", alerta: upd.alerta }));
      if (avisos.length) { const envio = avisarAdmins(env, db, avisos); if (ctx) ctx.waitUntil(envio); else await envio; }
      break;
    } catch (e) {
      if (e.conflito && tentativa < 4) continue;
      throw e;
    }
  }
  return "ok";
}

/* ======================= POST /webhook ======================= */
async function webhook(req, env, ctx) {
  const url = new URL(req.url);
  const query = Object.fromEntries(url.searchParams);
  const corpo = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const id = N.idDoAviso(query, corpo || {});
  if (!id) return texto("ignorado");

  // A assinatura é conferida e registrada, mas o aviso NÃO é descartado: o pagamento
  // é sempre consultado na API do Mercado Pago com o nosso token, então um aviso
  // falso não muda nada, e um aviso verdadeiro nunca se perde por detalhe de assinatura.
  const assinatura = req.headers.get("x-signature");
  if (env.MP_WEBHOOK_SECRET && assinatura &&
      !(await N.assinaturaValida({ assinatura, requestId: req.headers.get("x-request-id"), dataId: query["data.id"] || id, segredo: env.MP_WEBHOOK_SECRET }))) {
    log("Aviso com assinatura que não confere (o pagamento será conferido na API)", { id });
  }

  try {
    const r = await fetch(`${apiMP(env)}/v1/payments/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}` }, signal: AbortSignal.timeout(15000) });
    if (r.status === 404) return texto("pagamento não encontrado");
    if (!r.ok) throw new Error(`Mercado Pago respondeu ${r.status}`);
    const pg = await r.json();
    const res = await processarPagamento(env, pg, id, ctx);
    return texto(res === "sem reserva" ? "sem reserva" : "ok");
  } catch (e) {
    log("Erro ao processar aviso do Mercado Pago", { id, erro: String(e.stack || e) });
    return texto("erro", 500); // o Mercado Pago tenta de novo depois
  }
}

/* ======================= POST /pagar (formulário do site) =======================
   Recebe o que o formulário de pagamento do Mercado Pago (Payment Brick) gerou no site:
   Pix ou cartão (o cartão chega como "token": o número nunca passa por aqui). O valor é
   SEMPRE o do pedido gravado pelo /criar, nunca o que o navegador mandou. */
const METODOS_CARTAO = /^[a-z_]{2,30}$/;
async function pagar(req, env, ctx) {
  const h = cors(req, env);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405, h);
  try {
    const corpo = await req.json().catch(() => ({}));
    const codigo = String(corpo.codigo || ""), tentativa = String(corpo.tentativa || "").slice(0, 40);
    if (!/^PM[A-Z0-9]{6}$/.test(codigo) || !tentativa) throw N.erro("Pedido inválido.");
    const db = new Firestore(env);
    const doc = await db.ler(`pedidos_site/${codigo}`);
    if (!doc) throw N.erro("Reserva não encontrada. Volte e tente de novo.", 404);
    const p = doc.dados;
    if (["pago", "aprovado"].includes(p.status)) return json({ erro: "Esta reserva já está paga.", situacao: p.status }, 409, h);
    if (p.status !== "aguardando-pagamento" || !String(p.pagamento || "").startsWith("mp-")) throw N.erro("Esta reserva não está mais aguardando pagamento.", 409);
    if (N.emAnalise(p) && !N.aguardandoPix(p)) throw N.erro("O pagamento desta reserva está em análise. Aguarde a confirmação antes de pagar de novo.", 409);
    if (Date.parse(p.expiraEm || 0) < Date.now()) throw N.erro("O tempo para pagar esta reserva acabou. Volte e abra o pagamento de novo.", 409);

    const f = corpo.formData || {};
    const metodo = String(f.payment_method_id || "");
    const pix = metodo === "pix";
    if (!pix && !(METODOS_CARTAO.test(metodo) && f.token)) throw N.erro("Dados do pagamento incompletos. Confira e tente de novo.");
    const ident = f.payer?.identification;
    const [nome, ...resto] = String(p.hospede?.nome || "").split(/\s+/);
    const body = {
      transaction_amount: p.pagoAgora,
      description: N.descricaoDoPedido(p),
      payment_method_id: metodo,
      payer: {
        email: String(f.payer?.email || p.hospede?.email || ""),
        first_name: nome || undefined, last_name: resto.join(" ") || undefined,
        identification: ident?.number ? { type: String(ident.type || "CPF"), number: String(ident.number).replace(/\D/g, "") } : undefined,
      },
      external_reference: codigo,
      notification_url: `${new URL(req.url).origin}/webhook`,
      statement_descriptor: "POUSADA PRAIA MAR",
      metadata: N.metadataDoPedido(p),
      ...(pix
        ? { date_of_expiration: p.expiraEm }
        : { token: String(f.token), installments: Math.max(1, Math.min(12, parseInt(f.installments) || 1)), ...(f.issuer_id ? { issuer_id: String(f.issuer_id) } : {}) }),
    };
    const r = await fetch(`${apiMP(env)}/v1/payments`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, "Content-Type": "application/json", "X-Idempotency-Key": `pag-${codigo}-${tentativa}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
    });
    const pg = await r.json().catch(() => ({}));
    if (!r.ok || !pg.id) {
      log("Mercado Pago recusou o pagamento do formulário", { codigo, status: r.status, resposta: pg });
      throw N.erro(r.status === 400 ? "Algum dado do pagamento foi recusado. Confira e tente de novo." : "Não foi possível processar o pagamento agora. Tente de novo em instantes.", 502);
    }
    await processarPagamento(env, pg, String(pg.id), ctx).catch((e) => log("Pagamento criado, gravação fica para o aviso", { codigo, erro: String(e) }));
    const tx = pg.point_of_interaction?.transaction_data || {};
    return json({
      ok: true, id: pg.id, status: pg.status, detalhe: pg.status_detail,
      mensagem: pg.status === "rejected" ? N.mensagemRecusa(pg.status_detail) : null,
      pix: pix ? { codigo: tx.qr_code || "", imagem: tx.qr_code_base64 || "", link: tx.ticket_url || "", expira: p.expiraEm } : null,
    }, 200, h);
  } catch (e) {
    if (!e.status) log("Erro no pagamento do formulário", { erro: String(e.stack || e) });
    return json({ erro: e.status ? e.message : "Erro inesperado. Tente de novo ou fale com a pousada no WhatsApp." }, e.status || 500, h);
  }
}

/* ======================= GET /situacao?codigo= =======================
   Só a situação do pedido (para a tela do Pix saber quando o pagamento caiu). */
async function situacao(req, env) {
  const h = cors(req, env);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const codigo = new URL(req.url).searchParams.get("codigo") || "";
  if (!/^PM[A-Z0-9]{6}$/.test(codigo)) return json({ erro: "Pedido inválido." }, 400, h);
  const doc = await new Firestore(env).ler(`pedidos_site/${codigo}`).catch(() => null);
  if (!doc) return json({ situacao: "desconhecida" }, 404, h);
  const p = doc.dados;
  const pago = ["pago", "aprovado"].includes(p.status) || p.mp?.status === "approved";
  return json({ situacao: pago ? "pago" : p.status, pagamento: p.mp?.status || null }, 200, { ...h, "Cache-Control": "no-store" });
}

/* ======================= avisos para os administradores =======================
   Manda a mensagem para todos os aparelhos em avisos_push. Nunca lança erro: um aviso
   que falha não pode atrapalhar o pagamento. Aparelho que desativou os avisos (404/410)
   é apagado da lista. */
async function avisarAdmins(env, db, mensagens) {
  try {
    if (!env.VAPID_PUBLICA || !env.VAPID_PRIVADA) return;
    const aparelhos = (await db.listar("avisos_push")).map((d) => ({ ...d.dados, id: d.nome.split("/").pop() }));
    await Promise.all(aparelhos.map(async (a) => {
      for (const m of mensagens) {
        const status = await Push.enviar(env, a, m).catch((e) => (log("Aviso não enviado", { aparelho: a.id, erro: String(e) }), 0));
        if (status === 404 || status === 410) { await db.apagar(`avisos_push/${a.id}`).catch(() => {}); return; }
        if (status && status >= 300) log("Serviço de push recusou o aviso", { aparelho: a.id, status });
      }
    }));
  } catch (e) {
    log("Erro ao avisar os administradores", { erro: String(e.stack || e) });
  }
}

/* login do painel (Firebase) conferido no Google: tem que ser o dono gravado em sistema/acesso */
async function exigirDono(req, env, db) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw N.erro("Acesso negado.", 401);
  const r = await fetch(`${env.IDENTITY_URL || "https://identitytoolkit.googleapis.com/v1"}/accounts:lookup?key=${env.FIREBASE_API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token }), signal: AbortSignal.timeout(10000),
  });
  const quem = await r.json().catch(() => ({}));
  const uid = quem.users?.[0]?.localId;
  if (!r.ok || !uid) throw N.erro("Sua sessão expirou. Entre de novo no painel.", 401);
  const acesso = await db.ler("sistema/acesso");
  if (!acesso || acesso.dados.dono !== uid) throw N.erro("Acesso negado.", 403);
}

/* POST /aviso-teste { id }: o painel pede um aviso de teste para o aparelho que acabou de ativar */
async function avisoTeste(req, env) {
  const h = cors(req, env);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405, h);
  try {
    const db = new Firestore(env);
    await exigirDono(req, env, db);
    if (!env.VAPID_PUBLICA || !env.VAPID_PRIVADA) throw N.erro("Os avisos ainda não foram configurados no servidor.", 503);
    const id = String((await req.json().catch(() => ({}))).id || "");
    if (!/^[a-f0-9]{40}$/.test(id)) throw N.erro("Aparelho inválido.");
    const doc = await db.ler(`avisos_push/${id}`);
    if (!doc) throw N.erro("Este aparelho não está na lista de avisos. Ative de novo.", 404);
    const status = await Push.enviar(env, doc.dados, { titulo: "Avisos ativados", corpo: "Este aparelho vai receber um aviso a cada reserva paga pelo site.", tag: "teste", url: "painel.html#pedidos" });
    if (status === 404 || status === 410) { await db.apagar(`avisos_push/${id}`); throw N.erro("O navegador cancelou os avisos deste aparelho. Ative de novo.", 410); }
    if (status >= 300) throw N.erro(`O serviço de avisos do navegador recusou (código ${status}).`, 502);
    return json({ ok: true }, 200, h);
  } catch (e) {
    if (!e.status) log("Erro no aviso de teste", { erro: String(e.stack || e) });
    return json({ erro: e.status ? e.message : "Erro inesperado ao enviar o aviso de teste." }, e.status || 500, h);
  }
}

/* ======================= POST /liberar (site) =======================
   { codigo, email }: o hóspede voltou ou fechou a tela de pagamento sem pagar. O pedido vira
   "expirado" e o checkout do Mercado Pago é encerrado, então o quarto fica livre na hora para
   outra pessoa. Não mexe em pedido pago ou em análise. Pix gerado: só com desistirPix (o Pix é
   cancelado no Mercado Pago); sem isso ele vence sozinho em 30 min. Aceita texto puro
   (navigator.sendBeacon, usado quando a página fecha). */
async function liberar(req, env) {
  const h = cors(req, env);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405, h);
  try {
    const corpo = JSON.parse((await req.text()) || "{}");
    const codigo = String(corpo.codigo || "");
    if (!/^PM[A-Z0-9]{6}$/.test(codigo)) return json({ ok: false }, 200, h);
    const db = new Firestore(env);
    const doc = await db.ler(`pedidos_site/${codigo}`);
    const desistirPix = corpo.desistirPix === true;
    if (!doc || !N.podeLiberar(doc.dados, corpo.email, { desistirPix })) return json({ ok: false }, 200, h);
    if (N.aguardandoPix(doc.dados)) {
      // cancela o Pix no Mercado Pago; se ele já foi pago nesse meio-tempo, o cancelamento é recusado e nada muda
      const r = await fetch(`${apiMP(env)}/v1/payments/${encodeURIComponent(doc.dados.mp.pagamentoId)}`, {
        method: "PUT", headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled" }), signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) { log("Pix não cancelado ao liberar", { codigo, status: r.status }); return json({ ok: false }, 200, h); }
    }
    await db.gravar([{ caminho: `pedidos_site/${codigo}`, dados: { status: "expirado", liberado: true }, campos: ["status", "liberado"],
      agora: ["liberadoEm"], condicao: { updateTime: doc.updateTime } }]);
    if (doc.dados.mpPreferencia) await encerrarCheckout(env, doc.dados.mpPreferencia).catch(() => {});
    log("Quarto liberado: hóspede desistiu do pagamento", { codigo });
    return json({ ok: true }, 200, h);
  } catch (e) {
    if (!e.conflito) log("Erro ao liberar", { erro: String(e.stack || e) });
    return json({ ok: false }, 200, h);
  }
}

/* ======================= POST /estornar (painel ADM) =======================
   Cancela a reserva devolvendo o valor (total ou parcial) pelo Mercado Pago.
   Só aceita a conta do administrador: o login do painel (Firebase) é conferido
   no Google e o usuário tem que ser o dono gravado em sistema/acesso.
   "chave" (uma por cancelamento) evita devolver duas vezes num clique repetido. */
async function estornar(req, env) {
  const h = cors(req, env);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405, h);
  try {
    const db = new Firestore(env);
    await exigirDono(req, env, db);

    const corpo = await req.json().catch(() => ({}));
    const codigo = String(corpo.codigo || ""), chave = String(corpo.chave || "").slice(0, 64);
    const valor = Math.round(Number(corpo.valor) * 100) / 100;
    if (!/^PM[A-Z0-9]{6}$/.test(codigo) || !chave) throw N.erro("Pedido inválido.");
    if (!(valor > 0)) throw N.erro("Informe o valor a devolver.");
    const doc = await db.ler(`pedidos_site/${codigo}`);
    if (!doc) throw N.erro("Pedido não encontrado.", 404);
    const p = doc.dados;
    if (p.cancelamento?.chave === chave) return json({ ok: true, devolvido: p.cancelamento.devolvido, repetido: true }, 200, h); // clique repetido
    if (!p.mp?.pagamentoId) throw N.erro("Este pedido não foi pago pelo Mercado Pago.", 409);

    // situação atual do pagamento no Mercado Pago (quanto ainda dá para devolver)
    const auth = { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}` };
    const rp = await fetch(`${apiMP(env)}/v1/payments/${encodeURIComponent(p.mp.pagamentoId)}`, { headers: auth, signal: AbortSignal.timeout(15000) });
    if (!rp.ok) throw N.erro("Não foi possível consultar o pagamento no Mercado Pago. Tente de novo.", 502);
    const pg = await rp.json();
    if (pg.status !== "approved") throw N.erro(`Este pagamento está "${pg.status}" no Mercado Pago e não pode ser devolvido por aqui.`, 409);
    const disponivel = Math.round(((Number(pg.transaction_amount) || 0) - (Number(pg.transaction_amount_refunded) || 0)) * 100) / 100;
    if (valor > disponivel + 0.009) throw N.erro(`O máximo que ainda dá para devolver é ${disponivel.toFixed(2).replace(".", ",")}.`, 409);

    const parcial = valor < disponivel - 0.009;
    const rr = await fetch(`${apiMP(env)}/v1/payments/${encodeURIComponent(p.mp.pagamentoId)}/refunds`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json", "X-Idempotency-Key": `estorno-${codigo}-${chave}` },
      body: JSON.stringify(parcial ? { amount: valor } : {}), signal: AbortSignal.timeout(20000),
    });
    const dev = await rr.json().catch(() => ({}));
    if (!rr.ok) {
      log("Mercado Pago recusou a devolução", { codigo, status: rr.status, resposta: dev });
      throw N.erro(`O Mercado Pago não aceitou a devolução${dev.message ? `: ${dev.message}` : "."}`, 502);
    }

    const cancelamento = { devolvido: valor, devolucaoId: String(dev.id || ""), chave, em: new Date().toISOString(), viaMP: true };
    for (let tentativa = 1; ; tentativa++) {
      try {
        const atual = tentativa === 1 ? doc : await db.ler(`pedidos_site/${codigo}`);
        const mp = { ...atual.dados.mp, devolvido: Math.round(((Number(pg.transaction_amount_refunded) || 0) + valor) * 100) / 100, status: parcial ? "approved" : "refunded" };
        await db.gravar([{ caminho: `pedidos_site/${codigo}`, dados: { status: "cancelado", cancelamento, mp, alertaResolvido: true },
          campos: ["status", "cancelamento", "mp", "alertaResolvido"], condicao: { updateTime: atual.updateTime } }]);
        break;
      } catch (e) { if (e.conflito && tentativa < 4) continue; throw e; }
    }
    log("Devolução feita pelo painel", { codigo, valor, parcial });
    return json({ ok: true, devolvido: valor }, 200, h);
  } catch (e) {
    if (!e.status) log("Erro ao devolver", { erro: String(e.stack || e) });
    return json({ erro: e.status ? e.message : "Erro inesperado ao devolver. Confira no Mercado Pago antes de tentar de novo." }, e.status || 500, h);
  }
}

/* ======================= Booking e Expedia: calendários (iCal) =======================
   GET /ical/<canal>/<quarto>.ics?chave=...   (canal = booking ou expedia)
   GET /ical/<quarto>.ics?chave=...&canal=... (o mesmo; sem canal vale "booking")
       calendário do quarto para o canal importar: datas do site, do painel, do config.js
       e do outro canal (as que vieram do próprio canal ficam de fora; regras em nucleo.js).
   a cada minuto: lê o calendário de cada quarto em cada canal (env.CANAIS_ICAL, um JSON
       { "booking": { "maion": "https://...ics", ... }, "expedia": { ... } }; o antigo
       BOOKING_ICAL, só com o Booking, ainda vale) e grava em publico/externo. O site bloqueia
       essas datas e o painel cria/atualiza/cancela a reserva "via Booking" ou "via Expedia". */
function canaisIcal(env) {
  let m = {};
  try { m = JSON.parse(env.CANAIS_ICAL || "{}"); } catch { log("CANAIS_ICAL inválido"); }
  if (!m.booking && env.BOOKING_ICAL) { try { m.booking = JSON.parse(env.BOOKING_ICAL); } catch { log("BOOKING_ICAL inválido"); } }
  const out = {};
  for (const canal of N.CANAIS) {
    const quartos = Object.entries(m[canal] || {}).filter(([q, url]) => /^[a-z]+$/.test(q) && /^https:\/\//.test(String(url)));
    if (quartos.length) out[canal] = Object.fromEntries(quartos);
  }
  return out;
}

async function icalDoQuarto(req, env, quarto, canalDoCaminho) {
  const u = new URL(req.url);
  if (!env.ICAL_CHAVE || u.searchParams.get("chave") !== env.ICAL_CHAVE) return texto("não autorizado", 403);
  const canal = canalDoCaminho || u.searchParams.get("canal") || "booking";
  if (!N.CANAIS.includes(canal)) return texto("canal desconhecido", 404);
  const C = await configSite(env);
  const q = C.quartos.find((x) => x.id === quarto);
  if (!q) return texto("quarto não encontrado", 404);
  const db = new Firestore(env);
  const [oc, pagos, ext] = await Promise.all([
    db.ler("publico/ocupacao"), db.onde("pedidos_site", "status", "pago"), db.ler("publico/externo").catch(() => null),
  ]);
  const periodos = N.periodosParaCanal({
    quarto, canal, hoje: N.hojeBR(),
    ocupado: oc?.dados.ocupado || [],
    pagos: pagos.map((d) => ({ quarto: d.dados.quarto, inicio: d.dados.inicio, fim: d.dados.fim })),
    bloqueiosSite: C.bloqueios || [],
    externos: ext?.dados.bloqueios || [],
  });
  return new Response(N.gerarIcal(quarto, q.nome, periodos), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store" } });
}

async function lerCalendario(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { "User-Agent": "PraiaMarPousada-Calendario/1.0" }, cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const txt = await r.text();
  if (!/BEGIN:VCALENDAR/.test(txt)) throw new Error("resposta não é um calendário");
  return N.lerIcal(txt);
}

async function importarCanais(env) {
  const mapa = canaisIcal(env);
  const canais = Object.keys(mapa);
  if (!canais.length) return;
  const db = new Firestore(env);
  const [atual, oc, C] = await Promise.all([
    db.ler("publico/externo").catch(() => null), db.ler("publico/ocupacao").catch(() => null), configSite(env).catch(() => null),
  ]);
  const anteriores = atual?.dados.bloqueios || [];
  const salasAntes = atual?.dados.salas || {};
  const salas = {};
  for (const c of N.CANAIS) if (salasAntes[c] && typeof salasAntes[c] === "object" && !("ok" in salasAntes[c])) salas[c] = { ...salasAntes[c] };
  const hoje = N.hojeBR(), agora = new Date().toISOString();
  const ocupado = oc?.dados.ocupado || [], bloqueiosSite = C?.bloqueios || [];

  // todos os calendários ao mesmo tempo
  const leituras = await Promise.all(canais.flatMap((canal) => Object.entries(mapa[canal]).map(async ([quarto, url]) => {
    try { return { canal, quarto, ok: true, evs: (await lerCalendario(url)).filter((e) => e.fim > hoje && N.eventoDoCanalConta(canal, e, hoje)) }; }
    catch (e) { return { canal, quarto, ok: false, erro: String(e.message || e).slice(0, 120) }; }
  })));

  // canais/quartos que não estão mais no mapa ficam como estavam
  const lidosAgora = new Set(leituras.map((l) => `${l.canal}|${l.quarto}`));
  let bloqueios = anteriores.filter((b) => !lidosAgora.has(`${b.origem}|${b.quarto}`));
  for (const canal of canais) {
    const lidos = [];
    for (const l of leituras.filter((x) => x.canal === canal)) {
      salas[canal] = salas[canal] || {};
      if (l.ok) {
        lidos.push(...l.evs.map((e) => ({ quarto: l.quarto, inicio: e.inicio, fim: e.fim, uid: `${l.quarto}:${e.uid}`, resumo: e.resumo || "", origem: canal })));
        salas[canal][l.quarto] = { ok: true, eventos: l.evs.length, em: agora };
      } else {
        // falhou a leitura: mantém o que já sabíamos daquele quarto (não libera datas por erro de rede)
        bloqueios.push(...anteriores.filter((b) => b.origem === canal && b.quarto === l.quarto));
        salas[canal][l.quarto] = { ok: false, erro: l.erro, em: agora };
      }
    }
    bloqueios.push(...N.marcarEcos({ canal, lidos, anteriores, ocupado, bloqueiosSite, hoje }));
  }
  bloqueios.sort((a, b) => (a.quarto + a.inicio + a.origem).localeCompare(b.quarto + b.inicio + b.origem));

  // compara sem a hora da leitura: só grava quando muda alguma data, um eco ou o estado (ok/erro) de algum quarto.
  // A hora da última leitura que deu certo é regravada a cada 30 min, para o painel mostrar que está vivo.
  const assinaturaB = (l) => l.map((b) => [b.quarto, b.inicio, b.fim, b.uid, b.resumo || "", b.origem, b.eco ? 1 : 0].join("|")).join("\n");
  const assinaturaS = (s) => N.CANAIS.flatMap((c) => Object.keys(s[c] || {}).sort().map((q) => [c, q, !!s[c][q].ok, s[c][q].erro || "", s[c][q].eventos ?? ""].join("|"))).join("\n");
  const ultima = Date.parse(atual?.dados.lidoEm || 0) || 0;
  const igual = assinaturaB(anteriores) === assinaturaB(bloqueios) && assinaturaS(salasAntes) === assinaturaS(salas);
  if (igual && Date.now() - ultima < 30 * 60000) return;
  await db.gravar([{ caminho: "publico/externo", dados: { bloqueios, salas, lidoEm: agora }, campos: ["bloqueios", "salas", "lidoEm"], agora: ["atualizadoEm"] }]);
  if (!igual) log("Calendários lidos", { bloqueios: bloqueios.length, salas });
}

/* ======================= todo dia: expirar pedidos ======================= */
async function expirar(env) {
  const db = new Firestore(env);
  const agora = Date.now();
  const velhos = (await db.onde("pedidos_site", "status", "aguardando-pagamento")).filter((d) => N.podeExpirar(d.dados, agora));
  if (!velhos.length) return;
  for (let i = 0; i < velhos.length; i += 400) {
    await db.gravar(velhos.slice(i, i + 400).map((d) => ({
      caminho: d.nome.split("/documents/")[1], dados: { status: "expirado" }, campos: ["status"], condicao: { updateTime: d.updateTime },
    })));
  }
  log("Pedidos expirados", { quantidade: velhos.length });
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (pathname === "/criar") return criar(req, env);
    if (pathname === "/webhook") return webhook(req, env, ctx);
    if (pathname === "/estornar") return estornar(req, env);
    if (pathname === "/aviso-teste") return avisoTeste(req, env);
    if (pathname === "/liberar") return liberar(req, env);
    if (pathname === "/pagar") return pagar(req, env, ctx);
    if (pathname === "/situacao") return situacao(req, env);
    const ical = pathname.match(/^\/ical\/(?:(booking|expedia)\/)?([a-z]+)\.ics$/);
    if (ical) return icalDoQuarto(req, env, ical[2], ical[1]);
    if (pathname === "/") return texto("Pagamentos Pousada Praia Mar: ok");
    return texto("não encontrado", 404);
  },
  async scheduled(evento, env, ctx) {
    // a cada minuto: pedidos vencidos e calendários do Booking e do Expedia
    ctx.waitUntil(expirar(env).catch((e) => log("Erro ao expirar pedidos", { erro: String(e.stack || e) })));
    ctx.waitUntil(importarCanais(env).catch((e) => log("Erro ao ler os calendários", { erro: String(e.stack || e) })));
  },
};
