/* Testes das regras do pagamento (node teste.mjs). Usa o js/config.js do site
   ao lado (pasta "site pousada praia mar") ou o publicado, se não achar. */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import assert from "assert";
import { fileURLToPath } from "url";
import * as N from "./src/nucleo.js";
import * as Push from "./src/push.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));

(async () => {
  const local = path.join(__dirname, "..", "..", "site pousada praia mar", "js", "config.js");
  const texto = fs.existsSync(local) ? fs.readFileSync(local, "utf8")
    : await (await fetch("https://pousadapraiamarcaraiva.com.br/js/config.js")).text();
  const C = N.lerConfig(texto);
  let ok = 0;
  const t = async (nome, fn) => { await fn(); ok++; console.log("✓", nome); };
  const hosp = { nome: "Maria da Silva", email: "maria@example.com", telefone: "(73) 99999-0000", cpf: "", cidade: "", chegada: "", ocasiao: "", obs: "" };
  const ped = (o) => N.validarPedido(C, { codigo: "PMABC234", quarto: "maion", adultos: 2, criancas: 0, extras: [], modo: "sinal", hospede: hosp, ...o }, "2026-11-17");

  await t("tarifa dos quartos: mínimo de 2 pessoas", () => {
    assert.strictEqual(N.calcular(C, ped({ inicio: "2026-12-10", fim: "2026-12-12", adultos: 1 })).total, 500);
    assert.strictEqual(N.calcular(C, ped({ inicio: "2026-12-10", fim: "2026-12-12", adultos: 3 })).total, 750);
  });
  await t("Réveillon por pessoa, com noites normais antes", () => {
    assert.strictEqual(N.calcular(C, ped({ quarto: "aue", inicio: "2026-12-25", fim: "2026-12-28", adultos: 1 })).total, 1900);
  });
  await t("Janeiro até 03/02, Carnaval e nova tarifa depois dele", () => {
    assert.strictEqual(N.calcular(C, ped({ inicio: "2027-01-09", fim: "2027-01-11", adultos: 1 })).total, 800);
    assert.strictEqual(N.calcular(C, ped({ quarto: "aue", inicio: "2027-02-02", fim: "2027-02-04", adultos: 4 })).total, 1600);
    assert.strictEqual(N.calcular(C, ped({ inicio: "2027-02-10", fim: "2027-02-12", adultos: 1 })).total, 600);
    assert.strictEqual(N.calcular(C, ped({ quarto: "aue", inicio: "2027-02-10", fim: "2027-02-12", adultos: 4 })).total, 1600);
    assert.strictEqual(N.calcular(C, ped({ quarto: "aue", inicio: "2027-02-04", fim: "2027-02-07", adultos: 1 })).total, 3000);
  });
  await t("sinal de 50% e integral, extras", () => {
    const s = N.calcular(C, ped({ inicio: "2026-12-10", fim: "2026-12-12", extras: ["transfer"] }));
    assert.deepStrictEqual([s.total, s.agora, s.restante], [1600, 800, 800]);
    const i = N.calcular(C, ped({ inicio: "2026-12-10", fim: "2026-12-12", modo: "integral" }));
    assert.deepStrictEqual([i.total, i.agora, i.restante], [500, 500, 0]);
  });
  await t("validações", () => {
    assert.throws(() => N.validarPedido({ ...C, venderSobras: false }, { codigo: "PMABC234", quarto: "maion", adultos: 2, extras: [], hospede: hosp, inicio: "2027-02-05", fim: "2027-02-07" }, "2026-11-17"), /mínima é de 3/);
    assert.throws(() => ped({ inicio: "2026-11-10", fim: "2026-11-12" }), /já passou/);
    assert.throws(() => ped({ quarto: "hahau", inicio: "2026-12-10", fim: "2026-12-12", adultos: 3 }), /acomoda até 2/);
    assert.throws(() => ped({ inicio: "2026-12-10", fim: "2026-12-12", hospede: { ...hosp, email: "x" } }), /E-mail/);
    assert.throws(() => ped({ codigo: "XX1", inicio: "2026-12-10", fim: "2026-12-12" }), /Código/);
  });
  await t("quarto ocupado", () => {
    const p = ped({ inicio: "2026-12-10", fim: "2026-12-12" });
    const L = { ...C, bloqueios: [] }; // sem os bloqueios reais do site (reforma etc.), que mudam com o tempo
    assert.strictEqual(N.quartoLivre(L, p, []), true);
    assert.strictEqual(N.quartoLivre(L, p, [{ quarto: "maion", inicio: "2026-12-11", fim: "2026-12-13" }]), false);
    assert.strictEqual(N.quartoLivre({ ...C, bloqueios: [{ quarto: "maion", inicio: "2026-12-08", fim: "2029-01-01" }] }, p, []), false); // fechado no config.js
    assert.strictEqual(N.quartoLivre(L, p, [{ quarto: "maion", inicio: "2026-12-12", fim: "2026-12-14" }]), true); // sai no dia em que o outro entra
  });
  await t("noites que sobram entre duas reservas", () => {
    const L = { ...C, bloqueios: [], venderSobras: true }, hoje = "2026-12-22";
    const oc = [{ quarto: "hahau", inicio: "2026-12-27", fim: "2026-12-31" }, { quarto: "hahau", inicio: "2027-01-02", fim: "2027-01-07" }];
    const min = (inicio, fim, cfg = L, ocup = oc, h = hoje) => N.minimoDoQuarto(cfg, { quarto: "hahau", inicio, fim }, ocup, h).min;
    assert.strictEqual(min("2026-12-31", "2027-01-02"), 2);                       // a sobra inteira pode
    assert.strictEqual(min("2026-12-31", "2027-01-01"), 2);                       // metade dela não
    assert.strictEqual(min("2027-01-01", "2027-01-02", L, oc, "2027-01-01"), 1);  // a noite de ontem já passou
    assert.strictEqual(min("2026-12-31", "2027-01-02", L, oc.slice(0, 1)), 3);    // livre depois: vale o mínimo
    assert.strictEqual(min("2026-12-31", "2027-01-02", { ...L, venderSobras: false }), 3);
    N.conferirMinimo(L, { quarto: "hahau", inicio: "2026-12-31", fim: "2027-01-02" }, oc, hoje);
    assert.throws(() => N.conferirMinimo(L, { quarto: "hahau", inicio: "2026-12-31", fim: "2027-01-01" }, oc, hoje), /neste quarto é de 2/);
    assert.throws(() => N.conferirMinimo(L, { quarto: "hahau", inicio: "2027-02-05", fim: "2027-02-07" }, oc, hoje), /neste quarto é de 3/);
  });
  await t("cobrança do Mercado Pago", () => {
    const p = ped({ inicio: "2026-12-10", fim: "2026-12-12" });
    const v = N.calcular(C, p);
    const pref = N.montarPreferencia(C, p, v, { retorno: "https://site/", notificacao: "https://fn/webhook", agora: new Date("2026-11-17T12:00:00Z") });
    assert.strictEqual(pref.items[0].unit_price, 250);
    assert.strictEqual(pref.external_reference, "PMABC234");
    assert.deepStrictEqual(pref.payment_methods.excluded_payment_types, [{ id: "ticket" }, { id: "atm" }]);
    assert.strictEqual(pref.payment_methods.installments, 12);
    assert.strictEqual(pref.auto_return, "approved");
    assert.strictEqual(pref.back_urls.success, "https://site/?retorno=mp&reserva=PMABC234&situacao=aprovado");
    assert.deepStrictEqual(pref.payer.phone, { area_code: "73", number: "999990000" });
    assert.strictEqual(pref.expiration_date_to, "2026-11-17T12:30:00.000-00:00"); // 30 min
  });
  await t("assinatura do aviso (x-signature)", async () => {
    const segredo = "abc123", ts = "1742505638683", requestId = "req-1", dataId = "123456";
    const v1 = crypto.createHmac("sha256", segredo).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest("hex");
    assert.strictEqual(await N.assinaturaValida({ assinatura: `ts=${ts},v1=${v1}`, requestId, dataId, segredo }), true);
    assert.strictEqual(await N.assinaturaValida({ assinatura: `ts=${ts},v1=${v1}`, requestId, dataId: "999", segredo }), false);
    assert.strictEqual(await N.assinaturaValida({ assinatura: `ts=${ts},v1=00`, requestId, dataId, segredo }), false);
  });
  await t("formato dos avisos", () => {
    assert.strictEqual(N.idDoAviso({ type: "payment", "data.id": "77" }, {}), "77");
    assert.strictEqual(N.idDoAviso({ topic: "payment", id: "78" }, {}), "78");
    assert.strictEqual(N.idDoAviso({}, { type: "payment", data: { id: 79 } }), "79");
    assert.strictEqual(N.idDoAviso({ topic: "merchant_order", id: "1" }, {}), null);
  });
  await t("status do pedido a cada pagamento", () => {
    const pg = (status, id = 1, valor = 250) => N.resumoPagamento({ id, status, transaction_amount: valor, payment_method_id: "pix", payment_type_id: "bank_transfer", installments: 1 });
    const base = { status: "aguardando-pagamento", pagoAgora: 250 };
    assert.strictEqual(N.proximoStatus(base, pg("pending")).status, "aguardando-pagamento");
    assert.strictEqual(N.proximoStatus(base, pg("approved")).status, "pago");
    assert.strictEqual(N.proximoStatus({ ...base, status: "expirado" }, pg("approved")).status, "pago");
    assert.strictEqual(N.proximoStatus(base, pg("approved", 1, 100)).divergencia, true);
    const pago = { status: "pago", pagoAgora: 250, mp: pg("approved", 1) };
    assert.strictEqual(N.proximoStatus(pago, pg("rejected", 2)).gravarMp, false); // nova tentativa recusada não desfaz
    assert.strictEqual(N.proximoStatus(pago, pg("refunded", 1)).status, "estornado");
    assert.strictEqual(N.proximoStatus({ ...pago, status: "aprovado" }, pg("refunded", 1)).status, "aprovado");
    assert.strictEqual(pg("approved").forma, "Pix");
  });
  await t("casos de erro: duplicado, devolução, contestação, pagamento após recusa", () => {
    const pg = (status, id = 1, valor = 250) => N.resumoPagamento({ id, status, transaction_amount: valor, payment_method_id: "pix", payment_type_id: "bank_transfer", installments: 1 });
    const pago = { status: "pago", pagoAgora: 250, mp: pg("approved", 1) };
    const aprovado = { ...pago, status: "aprovado" };
    assert.strictEqual(N.proximoStatus(pago, pg("approved", 2)).duplicado, true); // segundo pagamento da mesma reserva
    assert.strictEqual(N.proximoStatus(pago, pg("approved", 1)).duplicado, undefined); // mesmo pagamento avisado duas vezes
    assert.match(N.proximoStatus(aprovado, pg("refunded", 1)).alerta, /devolvido/);
    assert.match(N.proximoStatus(aprovado, pg("charged_back", 1)).alerta, /contestou/);
    assert.match(N.proximoStatus({ status: "recusado", pagoAgora: 250 }, pg("approved", 3)).alerta, /recusado/);
    assert.match(N.proximoStatus({ status: "aguardando-pagamento", pagoAgora: 250 }, pg("approved", 4, 100)).alerta, /menor/);
  });
  await t("datas seguradas durante o pagamento", () => {
    const agora = Date.parse("2026-11-26T12:00:00Z");
    const base = { status: "aguardando-pagamento", pagamento: "mp-sinal" };
    assert.strictEqual(N.seguraDatas({ ...base, expiraEm: "2026-11-26T12:30:00.000-00:00" }, agora), true); // checkout aberto
    assert.strictEqual(N.seguraDatas({ ...base, expiraEm: "2026-11-26T11:00:00.000-00:00" }, agora), false); // checkout vencido
    assert.strictEqual(N.seguraDatas({ ...base, expiraEm: "2026-11-26T11:00:00.000-00:00", mp: { status: "in_process" } }, agora), true); // cartão em análise
    assert.strictEqual(N.seguraDatas({ ...base, pagamento: "pix-sinal", expiraEm: "2026-11-26T12:30:00.000-00:00" }, agora), false); // pedido antigo, fora do Mercado Pago
    assert.strictEqual(N.seguraDatas({ ...base, status: "pago", expiraEm: "2026-11-26T12:30:00.000-00:00" }, agora), false);
  });
  await t("quarto liberado rápido: Pix vencido, expiração e desistência", () => {
    const agora = Date.parse("2026-11-26T12:00:00Z");
    const pix = { status: "aguardando-pagamento", pagamento: "mp-sinal", hospede: { email: "Maria@Example.com" }, mp: { status: "pending", statusDetalhe: "pending_waiting_transfer", pagamentoId: "9" } };
    assert.strictEqual(N.seguraDatas({ ...pix, expiraEm: "2026-11-26T11:57:00.000-00:00" }, agora), true); // venceu há 3 min: folga para um pagamento de último minuto
    assert.strictEqual(N.seguraDatas({ ...pix, expiraEm: "2026-11-26T11:50:00.000-00:00" }, agora), false); // venceu há 10 min: libera sem esperar o Mercado Pago
    assert.strictEqual(N.seguraDatas({ ...pix, mp: { status: "in_process" }, expiraEm: "2026-11-26T11:00:00.000-00:00" }, agora), true); // cartão em análise segura
    assert.strictEqual(N.podeExpirar({ ...pix, expiraEm: "2026-11-26T11:50:00.000-00:00" }, agora), true);
    assert.strictEqual(N.podeExpirar({ ...pix, expiraEm: "2026-11-26T12:10:00.000-00:00" }, agora), false);
    assert.strictEqual(N.podeExpirar({ status: "aguardando-pagamento", pagamento: "mp-sinal", recebidoEm: { ms: agora - 3600000 } }, agora), false); // antigo sem validade: 24 h
    assert.strictEqual(N.podeExpirar({ status: "pago", pagamento: "mp-sinal", expiraEm: "2026-11-26T11:00:00.000-00:00" }, agora), false);
    const aberto = { status: "aguardando-pagamento", pagamento: "mp-sinal", hospede: { email: "maria@example.com" } };
    assert.strictEqual(N.podeLiberar(aberto, " MARIA@example.com"), true);
    assert.strictEqual(N.podeLiberar(aberto, "outra@example.com"), false);
    assert.strictEqual(N.podeLiberar({ ...aberto, mp: { status: "rejected" } }, "maria@example.com"), true); // cartão recusado: pode liberar
    assert.strictEqual(N.podeLiberar({ ...aberto, mp: { status: "in_process" } }, "maria@example.com"), false);
    assert.strictEqual(N.podeLiberar({ ...aberto, status: "pago" }, "maria@example.com"), false);
    assert.strictEqual(N.podeLiberar(pix, "maria@example.com"), false); // só fechou a página: o Pix segue valendo
    assert.strictEqual(N.podeLiberar(pix, "maria@example.com", { desistirPix: true }), true); // tocou em voltar no Pix
  });
  await t("pedido refeito a partir do pagamento", () => {
    const p = ped({ inicio: "2026-12-10", fim: "2026-12-12", extras: ["transfer"] });
    const v = N.calcular(C, p);
    const pref = N.montarPreferencia(C, p, v, { retorno: "https://site/", notificacao: "https://fn/webhook" });
    const r = N.pedidoDoPagamento({ metadata: pref.metadata }, p.codigo);
    assert.deepStrictEqual([r.quarto, r.inicio, r.fim, r.total, r.pagoAgora, r.adultos, r.hospede.email], ["maion", "2026-12-10", "2026-12-12", 1600, 800, 2, "maria@example.com"]);
    assert.deepStrictEqual(r.extras, [{ nome: v.extras[0].nome, valor: 1100 }]);
    assert.strictEqual(N.pedidoDoPagamento({ metadata: {} }, "PMABC234"), null);
  });
  await t("calendários do Booking (iCal)", () => {
    const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270220\r\nDTEND;VALUE=DATE:20270223\r\nUID:abc@booking.com\r\nSUMMARY:CLOSED - Not available\r\nEND:VEVENT\r\n"
      + "BEGIN:VEVENT\r\nDTSTART:20270301T140000Z\r\nDTEND:20270302T110000Z\r\nUID:uid-dobrado\r\n -continua\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270310\r\nUID:sem-fim\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    const evs = N.lerIcal(ics);
    assert.deepStrictEqual(evs.map((e) => [e.inicio, e.fim, e.uid]), [["2027-02-20", "2027-02-23", "abc@booking.com"], ["2027-03-01", "2027-03-02", "uid-dobrado-continua"], ["2027-03-10", "2027-03-11", "sem-fim"]]);
    assert.deepStrictEqual(N.lerIcal("lixo"), []);
    const g = N.gerarIcal("maion", "Quarto 01 · Maion", [{ inicio: "2027-02-20", fim: "2027-02-23" }]);
    assert.match(g, /DTSTART;VALUE=DATE:20270220\r\nDTEND;VALUE=DATE:20270223/);
    assert.deepStrictEqual(N.lerIcal(g).map((e) => [e.inicio, e.fim]), [["2027-02-20", "2027-02-23"]]);
  });
  await t("calendário do canal: só reserva conta (Expedia 'Unavailable' e blocos longos do Booking não)", () => {
    const hoje = "2026-12-11";
    const ev = (inicio, fim, resumo) => ({ inicio, fim, resumo, uid: inicio });
    assert.ok(N.eventoDoCanalConta("expedia", ev("2027-01-01", "2027-01-06", "Reserved on Expedia"), hoje));
    assert.ok(!N.eventoDoCanalConta("expedia", ev("2027-01-11", "2027-01-12", "Unavailable on Expedia"), hoje));
    assert.ok(N.eventoDoCanalConta("booking", ev("2027-02-17", "2027-02-22", "CLOSED - Not available"), hoje));
    assert.ok(!N.eventoDoCanalConta("booking", ev("2027-12-01", "2028-02-12", "CLOSED - Not available"), hoje));
    assert.ok(!N.eventoDoCanalConta("booking", ev("2028-04-01", "2028-04-03", "CLOSED - Not available"), hoje));
    assert.ok(N.eventoDoCanalConta("booking", ev("2027-11-20", "2027-12-20", "CLOSED - Not available"), hoje)); // 30 noites ainda conta
  });
  await t("Booking e Expedia sincronizados: cada canal recebe o do outro, sem eco", () => {
    const hoje = "2027-01-10";
    const ocupado = [{ quarto: "maion", inicio: "2027-02-01", fim: "2027-02-03" }, { quarto: "maion", inicio: "2027-02-10", fim: "2027-02-12", origem: "booking" }];
    const ext = [
      { quarto: "maion", inicio: "2027-03-01", fim: "2027-03-04", origem: "booking", uid: "maion:b1" },
      { quarto: "maion", inicio: "2027-04-01", fim: "2027-04-02", origem: "expedia", uid: "maion:e1" },
      { quarto: "maion", inicio: "2027-02-01", fim: "2027-02-03", origem: "expedia", uid: "maion:e2", eco: true },
      { quarto: "aue", inicio: "2027-03-01", fim: "2027-03-04", origem: "booking", uid: "aue:b1" },
    ];
    const p = (canal) => N.periodosParaCanal({ quarto: "maion", canal, ocupado, externos: ext, bloqueiosSite: [{ quarto: "maion", inicio: "2027-01-01", fim: "2027-01-05" }], hoje })
      .map((x) => `${x.inicio}>${x.fim}`);
    // Booking recebe: site/painel, o Expedia (não o eco) e não recebe o que veio dele
    assert.deepStrictEqual(p("booking"), ["2027-02-01>2027-02-03", "2027-04-01>2027-04-02"]);
    // Expedia recebe: site/painel, as reservas do Booking (do painel e lidas agora)
    assert.deepStrictEqual(p("expedia"), ["2027-02-01>2027-02-03", "2027-02-10>2027-02-12", "2027-03-01>2027-03-04"]);

    // ecos: o Booking devolve o que mandamos (inteiro, juntado ou com o nosso UID); reserva nova de verdade não é eco
    const lidos = [
      { quarto: "maion", inicio: "2027-02-01", fim: "2027-02-03", uid: "maion:x1" },          // eco do site
      { quarto: "maion", inicio: "2027-04-01", fim: "2027-04-02", uid: "maion:x2" },          // eco do Expedia
      { quarto: "maion", inicio: "2027-05-01", fim: "2027-05-03", uid: "maion:x3" },          // reserva nova
      { quarto: "maion", inicio: "2027-02-02", fim: "2027-02-04", uid: "maion:x4" },          // cobre 1 noite livre: não é eco
      { quarto: "maion", inicio: "2027-06-01", fim: "2027-06-02", uid: "maion:maion-20270601-20270602@pousadapraiamar" },
    ];
    const m = N.marcarEcos({ canal: "booking", lidos, anteriores: ext, ocupado, hoje });
    assert.deepStrictEqual(m.map((e) => !!e.eco), [true, true, false, false, true]);
    // classificação fica: o eco continua eco mesmo depois que a reserva de origem foi cancelada aqui
    const m2 = N.marcarEcos({ canal: "booking", lidos: [lidos[0], lidos[2]], anteriores: m.map((e) => ({ ...e, origem: "booking" })), ocupado: [], hoje });
    assert.deepStrictEqual(m2.map((e) => !!e.eco), [true, false]);
    // reservas reais feitas ao mesmo tempo nos dois canais: nenhuma vira eco da outra (o painel mostra o conflito)
    const novaB = { quarto: "hayo", inicio: "2027-07-01", fim: "2027-07-03", uid: "hayo:nb" }, novaE = { ...novaB, uid: "hayo:ne" };
    assert.ok(!N.marcarEcos({ canal: "booking", lidos: [novaB], anteriores: [], hoje })[0].eco);
    assert.ok(!N.marcarEcos({ canal: "expedia", lidos: [novaE], anteriores: [], hoje })[0].eco);
  });
  await t("Booking e Expedia: ciclo completo de uma reserva e do cancelamento", () => {
    // simula os dois canais: cada um bloqueia o que importa de nós e exporta reservas + o que bloqueou
    const hoje = "2027-01-10";
    let externo = [];
    const canal = { booking: { reservas: [], importado: [] }, expedia: { reservas: [], importado: [] } };
    const exporta = (c) => [...canal[c].reservas, ...canal[c].importado].map((x, i) => ({ quarto: "maion", ...x, uid: `maion:${c}-${x.inicio}-${i}` }));
    const leitura = () => {
      const novo = [];
      for (const c of N.CANAIS) novo.push(...N.marcarEcos({ canal: c, lidos: exporta(c), anteriores: externo, ocupado: [], hoje }).map((e) => ({ ...e, origem: c })));
      externo = novo;
    };
    const canaisImportam = () => { for (const c of N.CANAIS) canal[c].importado = N.periodosParaCanal({ quarto: "maion", canal: c, externos: externo, hoje }); };
    const reais = () => externo.filter((e) => !e.eco).map((e) => `${e.origem}:${e.inicio}`);
    canal.booking.reservas.push({ inicio: "2027-03-01", fim: "2027-03-04" });
    leitura(); canaisImportam(); leitura(); canaisImportam(); leitura();
    assert.deepStrictEqual(canal.expedia.importado.map((x) => x.inicio), ["2027-03-01"]); // Expedia fechou a data
    assert.deepStrictEqual(reais(), ["booking:2027-03-01"]);                              // o eco do Expedia não vira reserva
    canal.booking.reservas = [];                                                           // cancelada no Booking
    for (let i = 0; i < 3; i++) { leitura(); canaisImportam(); }
    assert.deepStrictEqual(canal.expedia.importado, []);                                   // Expedia liberou a data
    assert.deepStrictEqual(externo, []);
  });
  await t("texto do aviso de reserva paga", () => {
    const p = { codigo: "PMABC234", quartoNome: "Quarto 01 · Maion", inicio: "2027-01-12", fim: "2027-01-15", noites: 3, total: 2400, pagoAgora: 1200, hospede: { nome: "Maria da Silva Souza" } };
    const a = N.avisoDoPedido(p, { valorPago: 1200 });
    assert.strictEqual(a.titulo, "Nova reserva paga pelo site");
    assert.strictEqual(a.corpo, "Maria Souza · Quarto 01 · Maion · 12/01 a 15/01 (3 noites)\nR$ 1.200,00 pagos de R$ 2.400,00");
    assert.deepStrictEqual([a.tag, a.url], ["pedido-PMABC234", "painel.html#pedidos"]);
    assert.match(N.avisoDoPedido(p, { valorPago: 2400 }).corpo, /\nR\$ 2\.400,00 pagos$/);
    assert.match(N.avisoDoPedido(p, { conflito: true }).titulo, /já ocupadas/);
    const al = N.avisoDoPedido(p, { tipo: "alerta", alerta: "Pagamento duplicado: devolva o valor." });
    assert.deepStrictEqual([al.titulo, al.tag], ["Atenção: reserva PMABC234", "alerta-PMABC234"]);
  });
  await t("aviso cifrado (Web Push) e assinatura VAPID", async () => {
    // aparelho de mentira: decifra como o navegador faria (RFC 8291)
    const ua = crypto.createECDH("prime256v1"); ua.generateKeys();
    const auth = crypto.randomBytes(16);
    const msg = JSON.stringify({ titulo: "Nova reserva paga pelo site", corpo: "Maria · Maion ✓" });
    const corpo = Buffer.from(await Push.cifrar(msg, ua.getPublicKey().toString("base64url"), auth.toString("base64url")));
    const salt = corpo.subarray(0, 16), rs = corpo.readUInt32BE(16), idlen = corpo[20], asPub = corpo.subarray(21, 21 + idlen), cif = corpo.subarray(21 + idlen);
    assert.deepStrictEqual([rs, idlen], [4096, 65]);
    const hk = (s, k, info, n) => Buffer.from(crypto.hkdfSync("sha256", k, s, info, n));
    const ikm = hk(auth, ua.computeSecret(asPub), Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPub]), 32);
    const cek = hk(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16), nonce = hk(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
    const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce); d.setAuthTag(cif.subarray(-16));
    const claro = Buffer.concat([d.update(cif.subarray(0, -16)), d.final()]);
    assert.strictEqual(claro[claro.length - 1], 2);
    assert.strictEqual(claro.subarray(0, -1).toString(), msg);
    // VAPID: o JWT confere com a chave pública e aponta para o serviço de push certo
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jp = publicKey.export({ format: "jwk" });
    const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jp.x, "base64url"), Buffer.from(jp.y, "base64url")]).toString("base64url");
    const h = await Push.vapid("https://fcm.googleapis.com/fcm/send/abc", pub, privateKey.export({ format: "jwk" }).d, Date.parse("2026-12-07T12:00:00Z"));
    const [, jwt, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
    assert.strictEqual(k, pub);
    const [c, b, s] = jwt.split(".");
    assert.strictEqual(crypto.verify("sha256", Buffer.from(`${c}.${b}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")), true);
    const claims = JSON.parse(Buffer.from(b, "base64url"));
    assert.deepStrictEqual([claims.aud, claims.exp], ["https://fcm.googleapis.com", Date.parse("2026-12-07T12:00:00Z") / 1000 + 43200]);
  });
  console.log(`\n${ok} grupos de testes passaram.`);
})().catch((e) => { console.error("✗", e.message); process.exit(1); });
