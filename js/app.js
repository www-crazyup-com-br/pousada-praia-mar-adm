/* =========================================================
   Painel administrativo da pousada
   ========================================================= */
(function () {
  'use strict';

  let db = null; // carregado da nuvem em iniciarApp()
  let renderPendente = false;
  let pedidos = [];          // pedidos de reserva feitos pelo site (pedidos_site), em tempo real
  let pedidosErro = null;
  let pedidosProntos = false; // já recebeu a primeira lista (ou erro) da nuvem
  let ocupacaoPublicada = null;
  const $ = sel => document.querySelector(sel);
  const content = $('#content');
  const modalRoot = $('#modal-root');
  const toastRoot = $('#toast-root');

  /* ---------------------------------------------------------
     Constantes e helpers
     --------------------------------------------------------- */
  const ROOM_STATUS = {
    disponivel: { label: 'Disponível', cls: 'green' },
    ocupado: { label: 'Ocupado', cls: 'red' },
    limpeza: { label: 'Limpeza', cls: 'orange' },
    manutencao: { label: 'Manutenção', cls: 'purple' },
  };
  const RES_STATUS = {
    reservada: { label: 'Reservada', cls: 'blue' },
    checkin: { label: 'Hospedado', cls: 'green' },
    checkout: { label: 'Finalizada', cls: 'gray' },
    cancelada: { label: 'Cancelada', cls: 'red' },
  };
  const arredondar = v => Math.round(v * 100) / 100;
  const PED_STATUS = {
    'aguardando-pagamento': { label: 'Aguardando pagamento', cls: 'orange' },
    pago: { label: 'Pago · aprovar', cls: 'blue' },
    aprovado: { label: 'Aprovado', cls: 'green' },
    recusado: { label: 'Recusado', cls: 'red' },
    expirado: { label: 'Expirado (não pago)', cls: 'gray' },
    estornado: { label: 'Estornado', cls: 'red' },
    cancelado: { label: 'Cancelado', cls: 'gray' },
  };
  const PAGTO_SITE = { 'pix-sinal': 'Pix · sinal', 'pix-total': 'Pix · integral', cartao: 'Cartão', 'mp-sinal': 'Mercado Pago · sinal', 'mp-integral': 'Mercado Pago · integral' };
  // situação do pagamento no Mercado Pago (pedido.mp.status)
  const MP_STATUS = { approved: 'Aprovado', pending: 'Pendente', in_process: 'Em análise', authorized: 'Autorizado', rejected: 'Recusado', cancelled: 'Cancelado', refunded: 'Devolvido', charged_back: 'Contestado (chargeback)', in_mediation: 'Em disputa' };
  const FORMAS = ['PIX', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Transferência'];
  const CAT_RECEITA = ['Hospedagem', 'Consumo / Frigobar', 'Serviços extras', 'Outros'];
  const CAT_DESPESA = ['Energia', 'Água', 'Internet', 'Lavanderia', 'Alimentação', 'Limpeza', 'Manutenção', 'Salários', 'Impostos', 'Outros'];

  const ICONS = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    map: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    checkin: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/>',
    checkout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    wallet: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 16v-4M12 16V8M17 16v-7"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    bed: '<path d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/>',
    door: '<path d="M3 21h18M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M14 12h.01"/>',
    broom: '<path d="m19 3-7.5 7.5"/><path d="m9 9 6 6"/><path d="M15 15c-1.5 3-5 5.5-11 6 .5-6 3-9.5 6-11z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    history: '<path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><path d="M12 7v5l4 2"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
    trendUp: '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
    trendDown: '<polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/>',
    coins: '<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  };
  const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24">${ICONS[n] || ''}</svg>`;

  const fmtMoney = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const fmtDate = iso => (iso ? iso.split('-').reverse().join('/') : '—');
  const fmtShort = iso => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : '—');
  const fmtLong = iso => parseISO(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtMonth = ym => { const s = parseISO(ym + "-01").toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); return s.charAt(0).toUpperCase() + s.slice(1); };
  const fmtMonthShort = ym => parseISO(ym + '-01').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? 0 : n; };

  const getQuarto = id => db.quartos.find(q => q.id === id);
  const getHospede = id => db.hospedes.find(h => h.id === id);
  const getReserva = id => db.reservas.find(r => r.id === id);
  const nomeHosp = id => getHospede(id)?.nome || '(hóspede removido)';
  const sigla = q => TIPOS_QUARTO[q?.tipo] || 'STD';
  const noites = r => Math.max(1, diffDays(r.entrada, r.saida));
  const valorReserva = r => (r.status === 'checkout' && r.valorFinal != null ? r.valorFinal : noites(r) * num(r.diaria));
  const ativa = r => r.status === 'reservada' || r.status === 'checkin';
  const badge = (map, key) => `<span class="badge ${map[key]?.cls || 'gray'}">${map[key]?.label || key}</span>`;
  const iniciais = nome => String(nome).split(' ').filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();

  function persist(msg, type) {
    render();
    if (msg) toast(msg, type);
    Nuvem.salvar(db).catch(async err => {
      toast('Não foi possível salvar na nuvem: ' + Nuvem.mensagemErro(err), 'error');
      try { db = await Nuvem.carregarDados(); render(); } catch (e) { /* mantém a tela atual */ }
    });
  }

  /* ---------------------------------------------------------
     Toast / Modal / Confirmação
     --------------------------------------------------------- */
  function toast(msg, type = 'ok') {
    const el = document.createElement('div');
    el.className = 'toast ' + (type === 'ok' ? '' : type);
    el.innerHTML = icon(type === 'error' ? 'alert' : type === 'warn' ? 'alert' : 'check') + `<span>${esc(msg)}</span>`;
    toastRoot.appendChild(el);
    setTimeout(() => { el.style.transition = '.3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 3200);
  }

  function closeModal() {
    modalRoot.innerHTML = '';
    if (renderPendente && db) { renderPendente = false; render(); }
  }

  function openModal({ title, body, submitText = 'Salvar', submitClass = 'primary', onSubmit, onOpen, size = '', fixo = false }) {
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <form class="modal ${size}" novalidate>
          <div class="modal-head"><h3>${title}</h3><button type="button" class="icon-btn" data-close aria-label="Fechar">${icon('x')}</button></div>
          <div class="modal-body"><div class="form-error hidden" data-err></div>${body}</div>
          <div class="modal-foot">
            <button type="button" class="btn ghost" data-close>${onSubmit ? 'Cancelar' : 'Fechar'}</button>
            ${onSubmit ? `<button type="submit" class="btn ${submitClass}">${submitText}</button>` : ''}
          </div>
        </form>
      </div>`;
    const backdrop = modalRoot.firstElementChild;
    const form = backdrop.querySelector('form');
    const errBox = form.querySelector('[data-err]');
    form.showError = msg => { errBox.textContent = msg; errBox.classList.remove('hidden'); errBox.scrollIntoView({ block: 'nearest' }); };
    if (fixo) { form.dataset.fixo = '1'; form.querySelectorAll('[data-close]').forEach(b => b.remove()); }
    else {
      form.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
      backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) closeModal(); });
    }
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!onSubmit) return closeModal();
      errBox.classList.add('hidden');
      const data = Object.fromEntries(new FormData(form));
      const res = onSubmit(data, form);
      if (res !== false) closeModal();
    });
    if (onOpen) onOpen(form);
    const first = form.querySelector('.modal-body input:not([type=hidden]), .modal-body select');
    if (first) setTimeout(() => first.focus(), 50);
    return form;
  }

  function confirmar(msg, onYes, { titulo = 'Confirmar ação', botao = 'Confirmar', classe = 'danger' } = {}) {
    openModal({ title: titulo, size: 'small', body: `<p style="margin:0;line-height:1.6">${msg}</p>`, submitText: botao, submitClass: classe, onSubmit: () => { onYes(); } });
  }

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modalRoot.innerHTML && !modalRoot.querySelector('[data-fixo]')) closeModal(); });

  /* ---------------------------------------------------------
     Regras de negócio
     --------------------------------------------------------- */
  function conflitos(quartoId, entrada, saida, ignorarId) {
    return db.reservas.filter(r =>
      r.id !== ignorarId && r.quartoId === quartoId && r.status !== 'cancelada' &&
      r.entrada < saida && entrada < r.saida);
  }

  // Nome, capacidade e diária por pessoa de cada quarto seguem o site (js/config.js). Devolve true se mudou algo.
  function sincronizarQuartosComSite() {
    let mudou = false;
    db.quartos.forEach(q => {
      const s = Tarifas.quartoSite(q.id);
      if (!s) return;
      if (s.nome && q.numero !== s.nome) { q.numero = s.nome; mudou = true; }
      if (q.capacidade !== s.capacidade) { q.capacidade = s.capacidade; mudou = true; }
      const pp = Tarifas.precoAtual(q);
      if (num(q.diaria) !== pp) { q.diaria = pp; mudou = true; }
    });
    return mudou;
  }

  // Quartos em ordem de número (Quarto 01 · Maion, Suíte 02 · Angorró...): mapa, listas e relatórios
  const numeroDoQuarto = q => { const m = String(q.numero || '').match(/\d+/); return m ? +m[0] : 999; };
  function ordenarQuartos() { if (db?.quartos) db.quartos.sort((a, b) => numeroDoQuarto(a) - numeroDoQuarto(b) || a.id.localeCompare(b.id)); }

  function hospedagemAtual(quartoId) { return db.reservas.find(r => r.quartoId === quartoId && r.status === 'checkin'); }
  function proximaReserva(quartoId) {
    return db.reservas.filter(r => r.quartoId === quartoId && r.status === 'reservada').sort((a, b) => a.entrada.localeCompare(b.entrada))[0];
  }

  function contagemStatus() {
    const c = { disponivel: 0, ocupado: 0, limpeza: 0, manutencao: 0 };
    db.quartos.forEach(q => { c[q.status] = (c[q.status] || 0) + 1; });
    return c;
  }

  function noitesNoPeriodo(r, ini, fim) {
    const a = r.entrada > ini ? r.entrada : ini;
    const b = r.saida < fim ? r.saida : fim;
    return Math.max(0, diffDays(a, b));
  }

  function estatMes(ym) {
    const ini = ym + '-01', fim = addMonths(ym, 1) + '-01';
    const dias = diffDays(ini, fim);
    const capacidade = dias * db.quartos.length;
    let noitesVend = 0, receitaHosp = 0;
    const porQuarto = {};
    db.quartos.forEach(q => (porQuarto[q.id] = 0));
    db.reservas.forEach(r => {
      if (r.status === 'cancelada') return;
      const n = noitesNoPeriodo(r, ini, fim);
      if (!n) return;
      noitesVend += n;
      if (porQuarto[r.quartoId] != null) porQuarto[r.quartoId] += n;
      receitaHosp += (valorReserva(r) / noites(r)) * n;
    });
    const lanc = db.lancamentos.filter(l => l.data >= ini && l.data < fim);
    const receitas = lanc.filter(l => l.tipo === 'receita').reduce((s, l) => s + num(l.valor), 0);
    const despesas = lanc.filter(l => l.tipo === 'despesa').reduce((s, l) => s + num(l.valor), 0);
    return {
      dias, capacidade, noitesVend, porQuarto, receitas, despesas,
      taxa: capacidade ? (noitesVend / capacidade) * 100 : 0,
      adr: noitesVend ? receitaHosp / noitesVend : 0,
      revpar: capacidade ? receitaHosp / capacidade : 0,
    };
  }

  function movimentosHoje() {
    const t = todayISO();
    const chegadas = db.reservas.filter(r => r.status === 'reservada' && r.entrada <= t)
      .map(r => ({ tipo: 'in', hora: r.hora || db.config.horaCheckin, r, atrasado: r.entrada < t }));
    const saidas = db.reservas.filter(r => r.status === 'checkin' && r.saida <= t)
      .map(r => ({ tipo: 'out', hora: db.config.horaCheckout, r, atrasado: r.saida < t }));
    return { chegadas, saidas, todos: [...chegadas, ...saidas].sort((a, b) => a.hora.localeCompare(b.hora)) };
  }

  function fazerCheckin(id) {
    const r = getReserva(id);
    if (!r) return;
    const q = getQuarto(r.quartoId);
    const t = todayISO();
    if (r.entrada > t) return toast(`Check-in disponível a partir de ${fmtDate(r.entrada)}.`, 'warn');
    const atual = hospedagemAtual(r.quartoId);
    if (atual) return toast(`O quarto ${q.numero} ainda está ocupado por ${nomeHosp(atual.hospedeId)}. Faça o check-out primeiro.`, 'error');

    const executar = () => {
      r.status = 'checkin';
      r.checkinEm = new Date().toISOString();
      q.status = 'ocupado';
      persist(`Check-in de ${nomeHosp(r.hospedeId)} realizado no quarto ${q.numero}.`);
    };
    if (q.status !== 'disponivel') {
      confirmar(`O quarto <b>${q.numero}</b> está marcado como <b>${ROOM_STATUS[q.status].label}</b>. Deseja fazer o check-in mesmo assim?`, executar, { botao: 'Fazer check-in', classe: 'success' });
    } else executar();
  }

  function fazerCheckout(id) {
    const r = getReserva(id);
    if (!r) return;
    const q = getQuarto(r.quartoId);
    const t = todayISO();
    const diarias = Math.max(1, diffDays(r.entrada, t));
    const jaPago = db.lancamentos.filter(l => l.reservaId === r.id && l.tipo === 'receita').reduce((s, l) => s + num(l.valor), 0);

    openModal({
      title: `Check-out · ${q.numero}`,
      submitText: 'Confirmar check-out',
      submitClass: 'primary',
      body: `
        <div class="summary">
          <div><small>Hóspede</small><b>${esc(nomeHosp(r.hospedeId))}</b></div>
          <div><small>Quarto</small><b>${q.numero} · ${esc(q.tipo)}</b></div>
          <div><small>Entrada</small>${fmtDate(r.entrada)}</div>
          <div><small>Saída prevista</small>${fmtDate(r.saida)}</div>
        </div>
        ${t !== r.saida ? `<p class="muted" style="font-size:13px">${icon('alert')} A saída prevista era ${fmtDate(r.saida)}. As diárias foram recalculadas até hoje — ajuste se necessário.</p>` : ''}
        <div class="form-grid" style="margin-top:14px">
          <label>Diárias cobradas<input type="number" name="diarias" min="1" value="${diarias}" required></label>
          <label>Valor da diária (R$)<input type="number" step="0.01" min="0" name="diaria" value="${num(r.diaria)}"></label>
          <label>Consumo / extras (R$)<input type="number" step="0.01" min="0" name="extras" value="${num(r.extras)}"></label>
          <label>Desconto (R$)<input type="number" step="0.01" min="0" name="desconto" value="${num(r.desconto)}"></label>
          ${jaPago ? `<label class="span2">Já pago antecipadamente<input type="text" value="${fmtMoney(jaPago)}" disabled></label>` : ''}
          <label class="span2">Forma de pagamento<select name="forma">${FORMAS.map(f => `<option>${f}</option>`).join('')}</select></label>
          <div class="span2 total-box"><span>Total a receber</span><b data-total>—</b></div>
        </div>`,
      onOpen: form => {
        const upd = () => {
          const d = Object.fromEntries(new FormData(form));
          const total = num(d.diarias) * num(d.diaria) + num(d.extras) - num(d.desconto) - jaPago;
          form.querySelector('[data-total]').textContent = fmtMoney(Math.max(0, total));
        };
        form.addEventListener('input', upd); upd();
      },
      onSubmit: d => {
        if (num(d.diarias) < 1) { return closeAndErr('Informe ao menos 1 diária.'); }
        const bruto = num(d.diarias) * num(d.diaria) + num(d.extras) - num(d.desconto);
        const receber = Math.max(0, bruto - jaPago);
        r.status = 'checkout';
        r.checkoutEm = new Date().toISOString();
        r.saida = diffDays(r.entrada, t) >= 1 ? t : addDays(r.entrada, 1);
        r.valorFinal = Math.max(0, bruto);
        if (receber > 0) {
          db.lancamentos.push({ id: uid(), data: t, tipo: 'receita', categoria: 'Hospedagem', descricao: `Hospedagem ${nomeHosp(r.hospedeId)} - ${q.numero}`, valor: Math.round(receber * 100) / 100, forma: d.forma, reservaId: r.id });
        }
        q.status = 'limpeza';
        persist(`Check-out concluído. ${fmtMoney(receber)} lançado no financeiro. ${q.numero} foi para limpeza.`);
      },
    });
    function closeAndErr(m) { modalRoot.querySelector('form').showError(m); return false; }
  }

  /* ---------------------------------------------------------
     Formulários (modais)
     --------------------------------------------------------- */
  function formReserva(id, preset = {}) {
    const r = id ? getReserva(id) : null;
    const quartoId = r?.quartoId || preset.quartoId || db.quartos[0].id;
    const entrada = r?.entrada || preset.entrada || todayISO();
    const saida = r?.saida || addDays(entrada, 1);
    const hospOpts = [...db.hospedes].sort((a, b) => a.nome.localeCompare(b.nome))
      .map(h => `<option value="${h.id}" ${h.id === r?.hospedeId ? 'selected' : ''}>${esc(h.nome)}</option>`).join('');
    const adultos = r ? (r.adultos ?? r.pessoas ?? 2) : 2, criancas = r?.criancas ?? 0;
    // Nova reserva: diária calculada pela tarifa do site. Ao editar, mantém o valor salvo
    // até mudar quarto, datas ou hóspedes.
    const tarifa = { auto: !r, calc: null };

    openModal({
      title: r ? 'Editar reserva' : 'Nova reserva',
      size: 'wide',
      submitText: r ? 'Salvar alterações' : 'Criar reserva',
      body: `
        <div class="form-grid">
          <label class="span2">Hóspede
            <select name="hospedeId" required>
              <option value="">Selecione o hóspede…</option>
              ${hospOpts}
              <option value="__novo">+ Cadastrar novo hóspede</option>
            </select>
          </label>
          <div class="span2 form-grid hidden" data-novo style="grid-column:1/-1">
            <label>Nome completo<input name="novoNome" placeholder="Nome do hóspede"></label>
            <label>Telefone<input name="novoTel" placeholder="(00) 00000-0000"></label>
          </div>
          <label>Quarto
            <select name="quartoId" required>
              ${db.quartos.map(q => `<option value="${q.id}" ${q.id === quartoId ? 'selected' : ''}>${q.numero} · ${esc(q.tipo)} (até ${q.capacidade} pessoas)</option>`).join('')}
            </select>
          </label>
          <label>Adultos (${Tarifas.idadeGratis + 1}+ anos, pagam)<input type="number" name="adultos" min="1" value="${adultos}" required></label>
          <label>Crianças até ${Tarifas.idadeGratis} anos (grátis)<input type="number" name="criancas" min="0" value="${criancas}"></label>
          <label>Data de entrada<input type="date" name="entrada" value="${entrada}" required></label>
          <label>Data de saída<input type="date" name="saida" value="${saida}" required></label>
          <label>Previsão de chegada<input type="time" name="hora" value="${r?.hora || db.config.horaCheckin}"></label>
          <label>Valor da diária do quarto (R$)<input type="number" step="0.01" min="0" name="diaria" value="${r ? Math.round(num(r.diaria) * 100) / 100 : ''}"></label>
          <label class="span2">Observações<textarea name="obs" placeholder="Pedidos especiais, forma de reserva, etc.">${esc(r?.obs || '')}</textarea></label>
          <div class="span2 total-box"><span data-noites>—</span><b data-total>—</b></div>
          <p class="span2 muted hidden" style="font-size:13px;margin:0" data-aviso></p>
          <div class="span2 hidden" data-conflito></div>
        </div>`,
      onOpen: form => {
        const sel = form.elements.hospedeId, novo = form.querySelector('[data-novo]');
        sel.addEventListener('change', () => novo.classList.toggle('hidden', sel.value !== '__novo'));
        form.elements.entrada.addEventListener('change', () => {
          if (form.elements.saida.value <= form.elements.entrada.value) form.elements.saida.value = addDays(form.elements.entrada.value, 1);
        });
        // Mudou quarto, datas ou hóspedes: volta a calcular pela tarifa do site.
        // Digitou a diária: passa a valer o valor informado (botão "Recalcular" volta ao automático).
        ['quartoId', 'entrada', 'saida', 'adultos', 'criancas'].forEach(n => form.elements[n].addEventListener('input', () => (tarifa.auto = true)));
        form.elements.quartoId.addEventListener('change', () => (tarifa.auto = true));
        form.elements.diaria.addEventListener('input', () => (tarifa.auto = false));
        form.addEventListener('click', e => { if (e.target.closest('[data-recalc]')) { e.preventDefault(); tarifa.auto = true; upd(); } });
        const upd = () => {
          const d = Object.fromEntries(new FormData(form));
          const box = form.querySelector('[data-conflito]'), aviso = form.querySelector('[data-aviso]');
          aviso.classList.add('hidden');
          if (d.entrada && d.saida && d.saida > d.entrada) {
            const n = diffDays(d.entrada, d.saida);
            const ad = Math.max(0, parseInt(d.adultos) || 0), cr = Math.max(0, parseInt(d.criancas) || 0);
            const t = tarifa.calc = Tarifas.calcular(getQuarto(d.quartoId), d.entrada, d.saida, ad);
            const avisos = [];
            if (t.semPreco.length) avisos.push(`O site ainda não tem preço para ${t.semPreco.length} noite(s) a partir de ${fmtShort(t.semPreco[0])}: informe a diária combinada.`);
            if (n < t.minNoites) avisos.push(`No site, a estadia mínima${t.motivo ? ` no período ${esc(t.motivo)}` : ''} é de ${t.minNoites} noites.`);
            if (tarifa.auto && !t.semPreco.length) {
              form.elements.diaria.value = Math.round((t.total / n) * 100) / 100;
              form.querySelector('[data-noites]').innerHTML = t.faixas.map(f =>
                `${f.noites} diária${f.noites > 1 ? 's' : ''}${f.nome ? ' ' + esc(f.nome) : ''} × ${f.pagantes > ad ? `mínimo de ${f.pagantes} pessoas` : `${f.pagantes} adulto${f.pagantes > 1 ? 's' : ''}`} (${fmtMoney(f.preco)} por pessoa)`).join('<br>')
                + (cr ? `<br>${cr} criança${cr > 1 ? 's' : ''} até ${Tarifas.idadeGratis} anos: grátis` : '');
              form.querySelector('[data-total]').textContent = fmtMoney(t.total);
            } else {
              if (tarifa.auto) form.elements.diaria.value = '';
              form.querySelector('[data-noites]').innerHTML = `${n} diária${n > 1 ? 's' : ''} × ${fmtMoney(d.diaria)} (valor informado)`
                + (t.semPreco.length ? '' : ` · <a class="link" href="#" data-recalc>Calcular pela tarifa do site</a>`);
              form.querySelector('[data-total]').textContent = fmtMoney(n * num(d.diaria));
            }
            if (avisos.length) { aviso.innerHTML = icon('alert') + ' ' + avisos.join(' '); aviso.classList.remove('hidden'); }
            const c = conflitos(d.quartoId, d.entrada, d.saida, r?.id);
            box.classList.toggle('hidden', !c.length);
            box.className = c.length ? 'span2 form-error' : 'span2 hidden';
            box.innerHTML = c.length ? `${icon('alert')} Quarto indisponível: já reservado para <b>${esc(nomeHosp(c[0].hospedeId))}</b> de ${fmtDate(c[0].entrada)} a ${fmtDate(c[0].saida)}.` : '';
          } else {
            form.querySelector('[data-noites]').textContent = 'Datas inválidas';
            form.querySelector('[data-total]').textContent = '—';
          }
        };
        form.addEventListener('input', upd); form.addEventListener('change', upd); upd();
      },
      onSubmit: (d, form) => {
        let hospedeId = d.hospedeId;
        if (!hospedeId) return form.showError('Selecione o hóspede.'), false;
        if (hospedeId === '__novo' && !d.novoNome.trim()) return form.showError('Informe o nome do novo hóspede.'), false;
        if (!d.entrada || !d.saida || d.saida <= d.entrada) return form.showError('A data de saída deve ser posterior à data de entrada.'), false;
        const q = getQuarto(d.quartoId);
        const adultos = parseInt(d.adultos) || 0, criancas = Math.max(0, parseInt(d.criancas) || 0);
        if (adultos < 1) return form.showError('Informe pelo menos 1 adulto.'), false;
        if (adultos + criancas > q.capacidade) return form.showError(`O quarto ${q.numero} comporta no máximo ${q.capacidade} pessoas.`), false;
        // diária automática guarda o valor exato (total ÷ noites); senão, o valor digitado
        const t = tarifa.calc, n = diffDays(d.entrada, d.saida);
        let diaria;
        if (tarifa.auto && t && !t.semPreco.length) diaria = t.total / n;
        else if (r && !tarifa.auto && Math.abs(num(d.diaria) - Math.round(num(r.diaria) * 100) / 100) < 0.005) diaria = num(r.diaria);
        else diaria = num(d.diaria);
        if (!(diaria > 0)) return form.showError('Informe o valor da diária.'), false;
        const c = conflitos(d.quartoId, d.entrada, d.saida, r?.id);
        if (c.length) return form.showError(`Conflito: o quarto ${q.numero} já está reservado para ${nomeHosp(c[0].hospedeId)} de ${fmtDate(c[0].entrada)} a ${fmtDate(c[0].saida)}.`), false;
        if (r && r.status === 'checkin' && d.quartoId !== r.quartoId && hospedagemAtual(d.quartoId))
          return form.showError('O quarto de destino já está ocupado.'), false;

        if (hospedeId === '__novo') {
          const h = { id: uid(), nome: d.novoNome.trim(), telefone: d.novoTel.trim(), cpf: '', email: '', cidade: '', obs: '', criadoEm: todayISO() };
          db.hospedes.push(h);
          hospedeId = h.id;
        }
        const dados = { hospedeId, quartoId: d.quartoId, entrada: d.entrada, saida: d.saida, hora: d.hora, adultos, criancas, pessoas: adultos + criancas, diaria, obs: d.obs.trim() };
        if (r) {
          // troca de quarto durante a hospedagem
          if (r.status === 'checkin' && d.quartoId !== r.quartoId) {
            getQuarto(r.quartoId).status = 'limpeza';
            q.status = 'ocupado';
          }
          Object.assign(r, dados);
          persist('Reserva atualizada.');
        } else {
          db.reservas.push({ id: uid(), status: 'reservada', criadoEm: todayISO(), ...dados });
          persist(`Reserva criada para o quarto ${q.numero}.`);
        }
      },
    });
  }

  function formHospede(id) {
    const h = id ? getHospede(id) : {};
    openModal({
      title: id ? 'Editar hóspede' : 'Novo hóspede',
      body: `
        <div class="form-grid">
          <label class="span2">Nome completo *<input name="nome" value="${esc(h.nome)}" required></label>
          <label>CPF / Documento<input name="cpf" value="${esc(h.cpf)}" placeholder="000.000.000-00"></label>
          <label>Telefone / WhatsApp<input name="telefone" value="${esc(h.telefone)}" placeholder="(00) 00000-0000"></label>
          <label>E-mail<input type="email" name="email" value="${esc(h.email)}"></label>
          <label>Cidade / UF<input name="cidade" value="${esc(h.cidade)}"></label>
          <label class="span2">Observações<textarea name="obs" placeholder="Preferências, alergias, etc.">${esc(h.obs)}</textarea></label>
        </div>`,
      onSubmit: (d, form) => {
        if (!d.nome.trim()) return form.showError('Informe o nome do hóspede.'), false;
        const dados = { nome: d.nome.trim(), cpf: d.cpf.trim(), telefone: d.telefone.trim(), email: d.email.trim(), cidade: d.cidade.trim(), obs: d.obs.trim() };
        if (id) { Object.assign(h, dados); persist('Hóspede atualizado.'); }
        else { db.hospedes.push({ id: uid(), criadoEm: todayISO(), ...dados }); persist('Hóspede cadastrado.'); }
      },
    });
  }

  function formLancamento(tipo) {
    const cats = tipo === 'receita' ? CAT_RECEITA : CAT_DESPESA;
    openModal({
      title: tipo === 'receita' ? 'Nova receita' : 'Nova despesa',
      submitClass: tipo === 'receita' ? 'success' : 'danger',
      body: `
        <div class="form-grid">
          <label class="span2">Descrição *<input name="descricao" required placeholder="${tipo === 'receita' ? 'Ex.: Consumo frigobar quarto 104' : 'Ex.: Conta de energia'}"></label>
          <label>Categoria<select name="categoria">${cats.map(c => `<option>${c}</option>`).join('')}</select></label>
          <label>Valor (R$) *<input type="number" step="0.01" min="0.01" name="valor" required></label>
          <label>Data<input type="date" name="data" value="${todayISO()}" required></label>
          <label>Forma de pagamento<select name="forma">${FORMAS.map(f => `<option>${f}</option>`).join('')}</select></label>
        </div>`,
      onSubmit: (d, form) => {
        if (!d.descricao.trim()) return form.showError('Informe a descrição.'), false;
        if (num(d.valor) <= 0) return form.showError('Informe um valor maior que zero.'), false;
        db.lancamentos.push({ id: uid(), tipo, descricao: d.descricao.trim(), categoria: d.categoria, valor: num(d.valor), data: d.data || todayISO(), forma: d.forma });
        persist(tipo === 'receita' ? 'Receita lançada.' : 'Despesa lançada.');
      },
    });
  }

  function formStatusQuarto(id) {
    const q = getQuarto(id);
    const atual = hospedagemAtual(id);
    const prox = proximaReserva(id);
    openModal({
      title: `${q.numero} · ${esc(q.tipo)}`,
      submitText: 'Atualizar status',
      body: `
        <div class="summary">
          <div><small>Capacidade</small>${q.capacidade} pessoas</div>
          <div><small>${Tarifas.minPag > 1 ? `Diária (1 ou ${Tarifas.minPag} pessoas)` : 'Diária por pessoa'}</small>${fmtMoney(Tarifas.precoAtual(q) * Tarifas.minPag)}</div>
          ${Tarifas.minPag > 1 && q.capacidade > Tarifas.minPag ? `<div><small>Pessoa adicional (a partir da ${Tarifas.minPag + 1}ª)</small>${fmtMoney(Tarifas.precoAtual(q))}</div>` : ''}
          <div><small>Hospedado</small>${atual ? `${esc(nomeHosp(atual.hospedeId))} (até ${fmtShort(atual.saida)})` : '—'}</div>
          <div><small>Próxima chegada</small>${prox ? `${esc(nomeHosp(prox.hospedeId))} em ${fmtShort(prox.entrada)}` : '—'}</div>
        </div>
        <p style="font-weight:600;margin:16px 0 10px">Status do quarto</p>
        <div class="status-options">
          ${Object.entries(ROOM_STATUS).map(([k, s]) => `<label><input type="radio" name="status" value="${k}" ${q.status === k ? 'checked' : ''}><span class="dot-s ${s.cls}"></span>${s.label}</label>`).join('')}
        </div>
        <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap">
          ${!atual && prox && prox.entrada <= todayISO() ? `<button type="button" class="btn sm success" data-m="checkin">${icon('checkin')} Check-in de ${esc(nomeHosp(prox.hospedeId).split(' ')[0])}</button>` : ''}
          ${atual ? `<button type="button" class="btn sm soft-blue" data-m="checkout">${icon('checkout')} Fazer check-out</button>` : ''}
          <button type="button" class="btn sm ghost" data-m="nova">${icon('plus')} Nova reserva</button>
        </div>`,
      onOpen: form => {
        form.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => {
          closeModal();
          if (b.dataset.m === 'checkin') fazerCheckin(prox.id);
          if (b.dataset.m === 'checkout') fazerCheckout(atual.id);
          if (b.dataset.m === 'nova') formReserva(null, { quartoId: id });
        }));
      },
      onSubmit: d => alterarStatusQuarto(id, d.status),
    });
  }

  function alterarStatusQuarto(id, status) {
    const q = getQuarto(id);
    if (!status || status === q.status) return;
    const atual = hospedagemAtual(id);
    if (atual && status !== 'ocupado') {
      toast(`Há um hóspede no quarto ${q.numero}. Faça o check-out antes de mudar o status.`, 'warn');
      return;
    }
    q.status = status;
    persist(`${q.numero}: ${ROOM_STATUS[status].label}.`);
  }

  function historicoHospede(id) {
    const h = getHospede(id);
    if (!h) return toast("Hóspede não encontrado (pode ter sido excluído).", "warn");
    const lista = db.reservas.filter(r => r.hospedeId === id).sort((a, b) => b.entrada.localeCompare(a.entrada));
    const total = lista.filter(r => r.status === 'checkout').reduce((s, r) => s + valorReserva(r), 0);
    openModal({
      title: `Histórico · ${esc(h.nome)}`,
      size: 'wide',
      body: `
        <div class="summary">
          <div><small>Telefone</small>${esc(h.telefone) || '—'}</div>
          <div><small>E-mail</small>${esc(h.email) || '—'}</div>
          <div><small>Estadias</small>${lista.filter(r => r.status !== 'cancelada').length}</div>
          <div><small>Total gasto</small>${fmtMoney(total)}</div>
        </div>
        ${h.obs ? `<p class="muted">${esc(h.obs)}</p>` : ''}
        <div class="table-wrap" style="margin-top:14px">
          ${lista.length ? `<table><thead><tr><th>Quarto</th><th>Entrada</th><th>Saída</th><th>Valor</th><th>Status</th></tr></thead><tbody>
            ${lista.map(r => `<tr><td>${getQuarto(r.quartoId)?.numero || '—'}</td><td>${fmtDate(r.entrada)}</td><td>${fmtDate(r.saida)}</td><td>${fmtMoney(valorReserva(r))}</td><td>${badge(RES_STATUS, r.status)}</td></tr>`).join('')}
          </tbody></table>` : `<div class="empty">${icon('calendar')}Nenhuma reserva para este hóspede.</div>`}
        </div>`,
    });
  }

  /* ---------------------------------------------------------
     Componentes visuais
     --------------------------------------------------------- */
  const statCard = (cor, ic, valor, rotulo) =>
    `<div class="stat ${cor}"><div class="stat-ic">${icon(ic)}</div><div><b>${valor}</b><span>${rotulo}</span></div></div>`;

  function donut(pct, legenda = 'Taxa de ocupação') {
    const r = 56, c = 2 * Math.PI * r, off = c * (1 - Math.min(100, pct) / 100);
    return `<div class="donut-wrap">
      <svg class="donut" viewBox="0 0 140 140"><circle cx="70" cy="70" r="${r}" class="donut-bg"/>
      <circle cx="70" cy="70" r="${r}" class="donut-fg" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 70 70)"/></svg>
      <div class="donut-center"><b>${Math.round(pct)}%</b><small>${legenda}</small></div></div>`;
  }

  function roomTile(q) {
    const s = ROOM_STATUS[q.status];
    const h = hospedagemAtual(q.id);
    return `<button class="room-tile ${s.cls}" data-action="room-status" data-id="${q.id}" title="${s.label} — clique para gerenciar">
      <strong>${q.numero}</strong><span>${sigla(q)}</span><em>${h ? esc(nomeHosp(h.hospedeId).split(' ')[0]) : s.label}</em></button>`;
  }

  const legendaQuartos = () => `<div class="legend">${Object.values(ROOM_STATUS).map(s => `<span><i class="dot-s ${s.cls}"></i>${s.label}</span>`).join('')}</div>`;
  const vazio = (ic, txt) => `<div class="empty">${icon(ic)}${txt}</div>`;

  function acoesReserva(r) {
    const b = (act, ic, title, cls = '') => `<button class="icon-btn ${cls}" data-action="${act}" data-id="${r.id}" title="${title}">${icon(ic)}</button>`;
    const out = [];
    if (r.status === 'reservada') out.push(b('checkin', 'checkin', 'Fazer check-in', 'ok'));
    if (r.status === 'checkin') out.push(b('checkout', 'checkout', 'Fazer check-out', 'out'));
    if (ativa(r)) out.push(b('res-edit', 'edit', 'Editar'));
    if (r.status === 'reservada') out.push(b('res-cancel', 'ban', 'Cancelar reserva', 'del'));
    // cancelada antes do botão novo (sem devolver nem arquivar): termina o cancelamento
    if (r.status === 'cancelada' && !r.arquivada) out.push(b('res-cancel', 'ban', 'Concluir cancelamento (devolver e arquivar)', 'del'));
    if (!ativa(r)) out.push(b('res-del', 'trash', 'Excluir registro', 'del'));
    return `<div class="row-actions">${out.join('')}</div>`;
  }

  /* ---------------------------------------------------------
     Estado das telas
     --------------------------------------------------------- */
  const ui = {
    resBusca: '', resStatus: 'ativas', tlOffset: 0,
    pedStatus: 'acao',
    hospBusca: '',
    finMes: todayISO().slice(0, 7), finTipo: '',
    relMes: todayISO().slice(0, 7),
  };

  /* ---------------------------------------------------------
     PÁGINAS
     --------------------------------------------------------- */

  /* ===== DASHBOARD ===== */
  function pgDashboard() {
    const t = todayISO();
    const c = contagemStatus();
    const est = estatMes(t.slice(0, 7));
    const mov = movimentosHoje();
    const proximas = db.reservas.filter(r => r.status === 'reservada' && r.entrada > t && r.entrada <= addDays(t, 7))
      .sort((a, b) => a.entrada.localeCompare(b.entrada)).slice(0, 5);

    return `
    <div class="page-head">
      <div><h1>Dashboard</h1><p>Visão geral da sua operação</p></div>
      <div class="date-pill">Hoje, ${fmtLong(t)} ${icon('calendar')}</div>
    </div>

    <div class="stats">
      ${statCard('blue', 'bed', db.quartos.length, 'Quartos')}
      ${statCard('red', 'users', c.ocupado, 'Ocupados')}
      ${statCard('green', 'door', c.disponivel, 'Disponíveis')}
      ${statCard('orange', 'broom', c.limpeza, 'Em limpeza')}
    </div>

    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>Ocupação do Mês</h2><span class="muted">${fmtMonth(t.slice(0, 7))}</span></div>
        <div class="occ">
          ${donut(est.taxa)}
          <div class="legend-list">
            <h4>Quartos agora</h4>
            ${Object.entries(ROOM_STATUS).map(([k, s]) => `<div class="legend-row"><span class="dot-s ${s.cls}"></span>${k === 'ocupado' ? 'Ocupados' : k === 'disponivel' ? 'Disponíveis' : k === 'limpeza' ? 'Em limpeza' : 'Manutenção'}<b>${c[k] || 0}</b></div>`).join('')}
            <div class="legend-row" style="margin-top:6px"><span class="muted">Diárias vendidas no mês</span><b>${est.noitesVend} / ${est.capacidade}</b></div>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h2>Reservas de Hoje</h2><a class="link" href="#checkin">Ver todas</a></div>
        <div class="today-list">
          ${mov.todos.length ? mov.todos.map(m => {
            const q = getQuarto(m.r.quartoId);
            return `<div class="today-item">
              ${icon('calendar')}<span class="time">${m.hora}</span>
              <div class="who"><b>${esc(nomeHosp(m.r.hospedeId))}</b><small>${q.numero} · ${m.tipo === 'in' ? `${noites(m.r)} diária(s)` : `entrou em ${fmtShort(m.r.entrada)}`}${m.atrasado ? ' · <span style="color:var(--red)">atrasado</span>' : ''}</small></div>
              ${m.tipo === 'in'
                ? `<button class="btn sm soft-green" data-action="checkin" data-id="${m.r.id}">Check-in</button>`
                : `<button class="btn sm soft-blue" data-action="checkout" data-id="${m.r.id}">Check-out</button>`}
            </div>`;
          }).join('') : vazio('check', 'Nenhuma entrada ou saída pendente para hoje.')}
        </div>
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h2>Mapa de Quartos</h2>${legendaQuartos()}</div>
      <div class="room-strip">${db.quartos.map(roomTile).join('')}</div>
    </section>

    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>Próximas chegadas (7 dias)</h2><a class="link" href="#reservas">Reservas</a></div>
        <div class="list-plain">
          ${proximas.length ? proximas.map(r => `<div class="li">
            <div class="room-num name">${esc(getQuarto(r.quartoId)?.numero)}</div>
            <div class="grow"><b>${esc(nomeHosp(r.hospedeId))}</b><small>${fmtDate(r.entrada)} → ${fmtDate(r.saida)} · ${r.pessoas} pessoa(s)</small></div>
            <b>${fmtMoney(valorReserva(r))}</b></div>`).join('') : vazio('calendar', 'Nenhuma chegada nos próximos 7 dias.')}
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Financeiro do mês</h2><a class="link" href="#financeiro">Detalhes</a></div>
        <div class="fin-mini">
          <div><span>${icon('trendUp')} Receitas</span><b class="val-in">${fmtMoney(est.receitas)}</b></div>
          <div><span>${icon('trendDown')} Despesas</span><b class="val-out">${fmtMoney(est.despesas)}</b></div>
          <div><span>${icon('coins')} Saldo</span><b style="color:${est.receitas - est.despesas >= 0 ? 'var(--blue)' : 'var(--red)'}">${fmtMoney(est.receitas - est.despesas)}</b></div>
        </div>
      </section>
    </div>`;
  }

  /* ===== RESERVAS ===== */
  function timeline() {
    const t = todayISO();
    const N = 14;
    const ini = addDays(t, ui.tlOffset);
    const fim = addDays(ini, N);
    const dias = Array.from({ length: N }, (_, i) => addDays(ini, i));
    const dow = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

    const head = `<div class="tl-row tl-head"><div class="tl-label"><small>Quarto</small></div><div class="tl-days">
      ${dias.map(d => { const wd = parseISO(d).getDay(); return `<div class="tl-day ${d === t ? 'today' : ''} ${wd === 0 || wd === 6 ? 'wknd' : ''}"><small>${dow[wd]}</small><b>${d.slice(8)}</b></div>`; }).join('')}
    </div></div>`;

    const rows = db.quartos.map(q => {
      const cells = dias.map((d, i) => `<div class="tl-cell ${d === t ? 'today' : ''}" style="grid-column:${i + 1}" data-action="tl-new" data-room="${q.id}" data-date="${d}" title="Nova reserva: quarto ${q.numero} em ${fmtDate(d)}"></div>`).join('');
      const bars = db.reservas.filter(r => r.quartoId === q.id && r.status !== 'cancelada' && r.entrada < fim && r.saida > ini).map(r => {
        const s = Math.max(0, diffDays(ini, r.entrada)), e = Math.min(N, diffDays(ini, r.saida));
        if (e <= s) return '';
        const nome = nomeHosp(r.hospedeId);
        return `<div class="tl-bar ${RES_STATUS[r.status].cls}" style="grid-column:${s + 1}/${e + 1}" data-action="res-view" data-id="${r.id}" title="${esc(nome)} · ${fmtDate(r.entrada)} a ${fmtDate(r.saida)} · ${RES_STATUS[r.status].label}">${esc(nome)}</div>`;
      }).join('');
      return `<div class="tl-row"><div class="tl-label"><b>${q.numero}</b><small>${sigla(q)}</small></div><div class="tl-days">${cells}${bars}</div></div>`;
    }).join('');

    return `<div class="timeline"><div class="tl-inner">${head}${rows}</div></div>`;
  }

  function tabelaReservas() {
    const busca = ui.resBusca.trim().toLowerCase();
    let lista = db.reservas.filter(r => {
      if (ui.resStatus === 'ativas' && !ativa(r)) return false;
      if (ui.resStatus && ui.resStatus !== 'ativas' && r.status !== ui.resStatus) return false;
      if (!ui.resStatus && r.status === 'cancelada') return false; // canceladas ficam só no arquivo
      if (busca) {
        const q = getQuarto(r.quartoId);
        const alvo = (nomeHosp(r.hospedeId) + ' ' + (q?.numero || '')).toLowerCase();
        if (!alvo.includes(busca)) return false;
      }
      return true;
    });
    lista.sort((a, b) => (ui.resStatus === 'ativas' ? a.entrada.localeCompare(b.entrada) : b.entrada.localeCompare(a.entrada)));
    if (!lista.length) return vazio('calendar', 'Nenhuma reserva encontrada.');
    return `<table><thead><tr><th>Hóspede</th><th>Quarto</th><th>Entrada</th><th>Saída</th><th>Diárias</th><th>Valor</th><th>Status</th><th class="t-right">Ações</th></tr></thead><tbody>
      ${lista.map(r => {
        const q = getQuarto(r.quartoId);
        return `<tr>
          <td><b>${esc(nomeHosp(r.hospedeId))}</b>${CANAL[r.origem] ? ` <span class="badge blue">via ${CANAL[r.origem].nome}</span>` : ''}<small>${r.pessoas} pessoa(s)${r.obs ? ' · ' + esc(r.obs.slice(0, 40)) : ''}</small>${conflitoCanal(r) ? `<small style="color:var(--red)">${icon('alert')} Datas em conflito com outra reserva deste quarto: confira no ${CANAL[r.origem].nome}</small>` : ''}</td>
          <td>${q ? `<b>${q.numero}</b><small>${esc(q.tipo)}</small>` : '—'}</td>
          <td>${fmtDate(r.entrada)}<small>${r.hora || ''}</small></td>
          <td>${fmtDate(r.saida)}</td>
          <td>${noites(r)}</td>
          <td><b>${fmtMoney(valorReserva(r))}</b></td>
          <td>${badge(RES_STATUS, r.status)}${r.status === 'cancelada' && !r.arquivada ? '<small style="color:var(--red)">cancelamento incompleto: clique em 🚫 para devolver e arquivar</small>' : ''}${r.cancelamento ? `<small>devolvido ${fmtMoney(r.cancelamento.devolvido)}${r.cancelamento.retido ? ` · retido ${fmtMoney(r.cancelamento.retido)}` : ''}<br>em ${fmtDate(r.cancelamento.em)}</small>` : ''}</td>
          <td>${acoesReserva(r)}</td></tr>`;
      }).join('')}
    </tbody></table>`;
  }

  function pgReservas() {
    const ini = addDays(todayISO(), ui.tlOffset);
    return `
    <div class="page-head">
      <div><h1>Reservas</h1><p>Calendário de ocupação e lista de reservas</p></div>
      <div class="actions"><button class="btn primary" data-action="res-new">${icon('plus')} Nova reserva</button></div>
    </div>

    <section class="card">
      <div class="card-head">
        <h2>Calendário · ${fmtDate(ini)} a ${fmtDate(addDays(ini, 13))}</h2>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <div class="legend"><span><i class="dot-s blue"></i>Reservada</span><span><i class="dot-s green"></i>Hospedado</span><span><i class="dot-s gray"></i>Finalizada</span></div>
          <button class="icon-btn" data-action="tl-prev" title="Semana anterior">${icon('left')}</button>
          <button class="btn sm ghost" data-action="tl-today">Hoje</button>
          <button class="icon-btn" data-action="tl-next" title="Próxima semana">${icon('right')}</button>
        </div>
      </div>
      ${timeline()}
      <p class="muted" style="font-size:12px;margin:10px 0 0">Dica: clique em um dia vazio para criar uma reserva naquele quarto e data.</p>
    </section>

    <section class="card">
      <div class="toolbar">
        <div class="search">${icon('search')}<input class="input" placeholder="Buscar por hóspede ou quarto…" data-filter="resBusca" value="${esc(ui.resBusca)}"></div>
        <select class="input" data-filter="resStatus">
          ${[['ativas', 'Ativas (reservadas + hospedados)'], ['', 'Todas'], ['reservada', 'Reservadas'], ['checkin', 'Hospedados'], ['checkout', 'Finalizadas'], ['cancelada', 'Canceladas (arquivo)']]
            .map(([v, l]) => `<option value="${v}" ${ui.resStatus === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="table-wrap" id="tbl">${tabelaReservas()}</div>
    </section>`;
  }

  /* ===== RESERVAS DO SITE (pedidos_site) ===== */
  // Pedidos que pedem ação no painel: pagos pelo Mercado Pago (aprovar) e os antigos, de Pix/cartão
  // direto, aguardando conferência. Pedido do Mercado Pago ainda sem pagamento não pede ação.
  const ehMP = p => String(p.pagamento || '').startsWith('mp-');
  const pagoMP = p => p.mp && p.mp.status === 'approved';
  const alertaAberto = p => p.alerta && !p.alertaResolvido;
  // Motivo que impede o pedido pago de virar reserva sozinho (null = pode aprovar)
  function bloqueioAuto(p) {
    const qid = QUARTO_DO_SITE[p.quarto], q = getQuarto(qid);
    if (!q) return 'O quarto do site não existe no painel.';
    if (p.adultos + p.criancas > q.capacidade) return `O quarto ${q.numero} comporta no máximo ${q.capacidade} pessoas.`;
    const c = conflitos(qid, p.inicio, p.fim);
    if (c.length) return `Datas já reservadas no painel para ${nomeHosp(c[0].hospedeId)} (${fmtDate(c[0].entrada)} a ${fmtDate(c[0].saida)}).`;
    if (p.conflito) return 'Pago com as datas já ocupadas.';
    if (p.divergencia) return 'Valor pago menor que o da reserva.';
    if (alertaAberto(p)) return p.alerta;
    if (!pagoMP(p)) return 'Pagamento não confirmado pelo Mercado Pago.';
    return null;
  }
  const aprovavelAuto = p => p.status === 'pago' && !p.reservaId && !reservaDoPedido(p) && !bloqueioAuto(p);
  // Pedidos que pedem ação: pagos que não puderam virar reserva sozinhos, os antigos de Pix/cartão
  // direto aguardando conferência e os alertas (devolução, contestação, pagamento duplicado...)
  const pedidosPendentes = () => pedidos.filter(p =>
    (p.status === 'pago' && !reservaDoPedido(p) && !aprovavelAuto(p)) ||
    (p.status === 'aguardando-pagamento' && !ehMP(p)) ||
    (p.status === 'aguardando-pagamento' && p.divergencia) ||
    alertaAberto(p));
  // Pedidos que ocupam datas no calendário do site enquanto não viram reserva
  const pedidosQueOcupam = () => pedidos.filter(p => !reservaDoPedido(p) &&
    (p.status === 'pago' || (p.status === 'aguardando-pagamento' && !ehMP(p))));
  const formaMP = p => ({ pix: 'PIX', bank_transfer: 'PIX', credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito', prepaid_card: 'Cartão de débito' }[p.mp?.tipo] || 'Transferência');
  const avisosPedido = p => {
    const motivo = p.status === 'pago' && !reservaDoPedido(p) ? bloqueioAuto(p) : null;
    return [
      motivo && `<small style="color:var(--red)">${icon('alert')} ${esc(motivo)}</small>`,
      !motivo && alertaAberto(p) && `<small style="color:var(--red)">${icon('alert')} ${esc(p.alerta)}</small>`,
      (p.duplicados || []).length && `<small class="muted">${p.duplicados.length} pagamento(s) duplicado(s) ${p.duplicados.every(d => d.devolvido) ? 'devolvido(s) automaticamente' : 'para devolver'}</small>`,
      p.aprovadoAuto && '<small class="muted">confirmado automaticamente</small>',
      p.recriado && '<small class="muted">refeito a partir do pagamento</small>',
      p.mpTeste && '<small class="muted">pagamento de teste</small>',
    ].filter(Boolean).join('');
  };
  const getPedido = codigo => pedidos.find(p => p.codigo === codigo);
  const dataHora = ts => { const d = ts?.toDate?.(); return d ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—'; };
  const soDigitos = s => String(s || '').replace(/\D/g, '');
  const linkWhats = tel => { const d = soDigitos(tel); return d ? `https://wa.me/${d.length <= 11 ? '55' + d : d}` : ''; };
  const extrasPedido = p => (p.extras || []).reduce((s, e) => s + num(e.valor), 0);
  const reservaDoPedido = p => db.reservas.find(r => r.pedidoSite === p.codigo);

  /* Publica para o calendário do site as datas ocupadas de cada quarto: reservas ativas
     e pedidos do site pagos (ou aguardando conferência) que ainda não viraram reserva. Só quarto e datas, sem dados do hóspede.
     Grava apenas quando algo mudou. */
  const SITE_DO_QUARTO = Object.fromEntries(Object.entries(QUARTO_DO_SITE).map(([site, painel]) => [painel, site]));
  /* ===== BOOKING E EXPEDIA (calendários sincronizados) =====
     O servidor lê o calendário de cada quarto no Booking e no Expedia a cada minuto e grava
     em publico/externo. Aqui cada período de um canal vira uma reserva "via Booking" ou
     "via Expedia" (id fixo, então nunca duplica), muda de data se mudar lá e é cancelada se
     sumir de lá. Os "ecos" (datas que nós mesmos mandamos e o canal devolveu) não viram reserva. */
  const CANAL = {
    booking: { nome: 'Booking', prefixo: 'bk-', hospede: { id: 'hosp-booking', nome: 'Hóspede Booking (completar)', obs: 'Reservas que vêm do Booking: edite a reserva para trocar pelo hóspede certo.' } },
    expedia: { nome: 'Expedia', prefixo: 'ex-', hospede: { id: 'hosp-expedia', nome: 'Hóspede Expedia (completar)', obs: 'Reservas que vêm do Expedia: edite a reserva para trocar pelo hóspede certo.' } },
  };
  let externo = null, sincronizandoCanais = false, repetirCanais = false;
  const idDoCanal = (canal, uid) => CANAL[canal].prefixo + String(uid).replace(/[^a-zA-Z0-9]/g, '').slice(-60);
  const conflitoCanal = r => !!CANAL[r.origem] && ativa(r) && conflitos(r.quartoId, r.entrada, r.saida, r.id).length > 0;
  // leitura daquele quarto naquele canal deu certo? (aceita o formato antigo, só do Booking)
  const leituraOk = (canal, quarto) => {
    const s = (externo && externo.salas) || {};
    return s[canal] && typeof s[canal] === 'object' && !('ok' in s[canal]) ? !!s[canal][quarto]?.ok : canal === 'booking' && !!s[quarto]?.ok;
  };
  async function sincronizarCanais() {
    if (!db || !externo) return;
    if (sincronizandoCanais) { repetirCanais = true; return; }
    sincronizandoCanais = true;
    try {
      const t = todayISO();
      for (const canal of Object.keys(CANAL)) {
        const C = CANAL[canal], nome = C.nome;
        const todos = (externo.bloqueios || []).filter(b => b.origem === canal && b.fim > t && QUARTO_DO_SITE[b.quarto]);
        const vivos = new Set(todos.map(b => idDoCanal(canal, b.uid)));
        for (const b of todos) {
          const id = idDoCanal(canal, b.uid), quartoId = QUARTO_DO_SITE[b.quarto], r = getReserva(id);
          // "eco": o canal devolvendo uma data que saiu daqui (marcado pelo servidor, o nosso
          // próprio código no evento, ou mesmo quarto e mesmas datas de uma reserva ativa do site/painel)
          // → não duplica. Reserva de outro canal com as mesmas datas não conta: aí é conflito de verdade.
          const eco = b.eco || /@pousadapraiamar/i.test(b.uid) ||
            db.reservas.some(x => !CANAL[x.origem] && ativa(x) && x.quartoId === quartoId && x.entrada === b.inicio && x.saida === b.fim);
          if (!r && eco) continue;
          if (!r) {
            const reserva = { id, status: 'reservada', origem: canal, uidCanal: b.uid, ...(canal === 'booking' ? { bookingUid: b.uid } : {}), criadoEm: todayISO(), hospedeId: C.hospede.id, quartoId,
              entrada: b.inicio, saida: b.fim, hora: db.config.horaCheckin, adultos: 1, criancas: 0, pessoas: 1, diaria: 0, extras: 0, desconto: 0,
              obs: `Reserva do ${nome}${b.resumo ? ' (' + b.resumo + ')' : ''}: complete hóspede e valores` };
            const hospede = { cpf: '', telefone: '', email: '', cidade: '', ...C.hospede, criadoEm: todayISO() };
            const ok = await Nuvem.gravarReservaExterna({ reserva, hospede, criar: true }).catch(e => (console.warn(nome, e), false));
            if (ok) toast(`Nova reserva do ${nome}: ${getQuarto(quartoId)?.numero}, ${fmtDate(b.inicio)} a ${fmtDate(b.fim)}`, conflitos(quartoId, b.inicio, b.fim, id).length ? 'warn' : 'ok');
          } else if (r.status === 'reservada' && (r.entrada !== b.inicio || r.saida !== b.fim || r.quartoId !== quartoId)) {
            await Nuvem.gravarReservaExterna({ reserva: { ...r, entrada: b.inicio, saida: b.fim, quartoId } }).catch(e => console.warn(nome, e));
            toast(`Reserva do ${nome} alterada: ${getQuarto(quartoId)?.numero}, ${fmtDate(b.inicio)} a ${fmtDate(b.fim)}`);
          }
        }
        // sumiu do canal (cancelada lá): cancela aqui, só se a leitura daquele quarto deu certo
        for (const r of db.reservas.filter(x => x.origem === canal && x.status === 'reservada' && x.saida > t && !vivos.has(x.id))) {
          if (!leituraOk(canal, SITE_DO_QUARTO[r.quartoId])) continue;
          await Nuvem.gravarReservaExterna({ reserva: { ...r, status: 'cancelada', arquivada: true,
            cancelamento: { em: todayISO(), devolvido: 0, retido: 0, viaMP: false, regra: `cancelada no ${nome}`, lancamentos: [] } } }).catch(e => console.warn(nome, e));
          toast(`Reserva do ${nome} cancelada lá: ${getQuarto(r.quartoId)?.numero}, ${fmtDate(r.entrada)} a ${fmtDate(r.saida)}`, 'warn');
        }
      }
    } finally {
      sincronizandoCanais = false;
      if (repetirCanais) { repetirCanais = false; setTimeout(sincronizarCanais, 0); }
    }
  }

  function publicarOcupacao() {
    if (!db || !pedidosProntos) return;
    const t = todayISO();
    const ocupado = [
      ...db.reservas.filter(r => ativa(r) && r.saida > t).map(r => ({ quarto: SITE_DO_QUARTO[r.quartoId], inicio: r.entrada, fim: r.saida, ...(r.origem ? { origem: r.origem } : {}) })),
      ...pedidosQueOcupam().filter(p => p.fim > t).map(p => ({ quarto: p.quarto, inicio: p.inicio, fim: p.fim })),
    ].filter(o => o.quarto).sort((a, b) => (a.quarto + a.inicio).localeCompare(b.quarto + b.inicio));
    const json = JSON.stringify(ocupado);
    if (json === ocupacaoPublicada) return;
    ocupacaoPublicada = json;
    Nuvem.publicarOcupacao(ocupado).catch(err => { ocupacaoPublicada = null; console.warn('Não foi possível publicar as datas ocupadas:', err); });
  }

  // Hóspedes já cadastrados com o mesmo e-mail, CPF ou telefone do pedido
  function hospedesParecidos(h) {
    const email = String(h.email || '').trim().toLowerCase(), cpf = soDigitos(h.cpf), tel = soDigitos(h.telefone).slice(-8);
    return db.hospedes.filter(x =>
      (email && String(x.email || '').trim().toLowerCase() === email) ||
      (cpf.length === 11 && soDigitos(x.cpf) === cpf) ||
      (tel.length === 8 && soDigitos(x.telefone).slice(-8) === tel));
  }

  function tabelaPedidos() {
    if (pedidosErro) return vazio('alert', 'Não foi possível ler os pedidos do site: ' + esc(Nuvem.mensagemErro(pedidosErro)));
    const pend = new Set(pedidosPendentes().map(p => p.codigo));
    const lista = pedidos.filter(p => (!ui.pedStatus ? p.status !== 'cancelado' : ui.pedStatus === 'acao' ? pend.has(p.codigo) : p.status === ui.pedStatus))
      .sort((a, b) => (b.recebidoEm?.toMillis?.() || 0) - (a.recebidoEm?.toMillis?.() || 0));
    if (!lista.length) return vazio('globe', ui.pedStatus === 'acao' ? 'Nada precisa da sua atenção. As reservas pagas pelo site viram reserva sozinhas.' : 'Nenhum pedido encontrado.');
    return `<table><thead><tr><th>Recebido</th><th>Hóspede</th><th>Quarto</th><th>Estadia</th><th>Valores</th><th>Status</th><th class="t-right">Ações</th></tr></thead><tbody>
      ${lista.map(p => {
        const h = p.hospede || {}, q = getQuarto(QUARTO_DO_SITE[p.quarto]), wa = linkWhats(h.telefone);
        const b = (act, ic, title, cls = '') => `<button class="icon-btn ${cls}" data-action="${act}" data-id="${esc(p.codigo)}" title="${title}">${icon(ic)}</button>`;
        const acoes = ['aguardando-pagamento', 'pago'].includes(p.status) && !reservaDoPedido(p)
          ? b('ped-aprovar', 'check', 'Ver e aprovar', 'ok') + b('ped-recusar', 'ban', 'Recusar pedido', 'del')
          : b('ped-ver', 'search', 'Ver pedido') + (alertaAberto(p) ? b('ped-resolver', 'check', 'Marcar alerta como resolvido', 'ok') : '') + b('ped-del', 'trash', 'Excluir pedido', 'del');
        return `<tr>
          <td>${dataHora(p.recebidoEm)}<small>${esc(p.codigo)}</small></td>
          <td><b>${esc(h.nome)}</b><small>${wa ? `<a class="link" href="${wa}" target="_blank" rel="noopener">${esc(h.telefone)}</a>` : esc(h.telefone)}</small></td>
          <td>${q ? `<b>${esc(q.numero)}</b>` : esc(p.quartoNome)}<small>${p.adultos} adulto(s)${p.criancas ? ` + ${p.criancas} criança(s)` : ''}</small></td>
          <td>${fmtDate(p.inicio)} → ${fmtDate(p.fim)}<small>${p.noites} noite(s)</small></td>
          <td><b>${fmtMoney(p.total)}</b><small>${PAGTO_SITE[p.pagamento] || esc(p.pagamento)} · agora ${fmtMoney(p.pagoAgora)}</small>${p.mp ? `<small>${esc(p.mp.forma)}${p.mp.parcelas > 1 ? ` em ${p.mp.parcelas}x` : ''} · ${MP_STATUS[p.mp.status] || esc(p.mp.status)}</small>` : ''}</td>
          <td>${badge(PED_STATUS, p.status)}${avisosPedido(p)}</td>
          <td><div class="row-actions">${acoes}</div></td></tr>`;
      }).join('')}
    </tbody></table>`;
  }

  function pgPedidos() {
    return `
    <div class="page-head">
      <div><h1>Reservas do site</h1><p>Pedidos feitos no site. Os pagos pelo Mercado Pago viram reserva sozinhos; aqui ficam só os que precisam da sua atenção.</p></div>
    </div>
    <section class="card">
      <div class="toolbar">
        <select class="input" data-filter="pedStatus">
          ${[['acao', `Precisa de atenção (${pedidosPendentes().length})`], ['aguardando-pagamento', 'Aguardando pagamento'], ['aprovado', 'Aprovados'], ['recusado', 'Recusados'], ['expirado', 'Expirados'], ['estornado', 'Estornados'], ['cancelado', 'Cancelados (arquivo)'], ['', 'Todos']]
            .map(([v, l]) => `<option value="${v}" ${ui.pedStatus === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="table-wrap" id="tbl">${tabelaPedidos()}</div>
    </section>`;
  }

  // Resumo do pedido (usado na aprovação e na consulta)
  function resumoPedido(p) {
    const h = p.hospede || {};
    const linhas = [
      ['Código', esc(p.codigo)], ['Recebido em', dataHora(p.recebidoEm)],
      ['Hóspede', esc(h.nome)], ['WhatsApp', esc(h.telefone)], ['E-mail', esc(h.email)],
      h.cpf && ['CPF', esc(h.cpf)], h.cidade && ['Cidade', esc(h.cidade)],
      ['Quarto pedido', esc(p.quartoNome)], ['Estadia', `${fmtDate(p.inicio)} → ${fmtDate(p.fim)} · ${p.noites} noite(s)`],
      ['Pessoas', `${p.adultos} adulto(s)${p.criancas ? ` + ${p.criancas} criança(s)` : ''}`],
      ['Pagamento', `${PAGTO_SITE[p.pagamento] || esc(p.pagamento)} · agora ${fmtMoney(p.pagoAgora)}${p.restante > 0 ? ` · no check-in ${fmtMoney(p.restante)}` : ''}`],
      ['Total', `<b>${fmtMoney(p.total)}</b>${p.desconto ? ` (desconto ${fmtMoney(p.desconto)})` : ''}`],
      p.mp && ['Mercado Pago', `<b>${MP_STATUS[p.mp.status] || esc(p.mp.status)}</b> · ${esc(p.mp.forma)}${p.mp.parcelas > 1 ? ` em ${p.mp.parcelas}x` : ''} · ${fmtMoney(p.mp.valor)}${p.mp.liquido ? ` (líquido ${fmtMoney(p.mp.liquido)})` : ''}<br><small>Transação nº ${esc(p.mp.pagamentoId)}${p.mp.teste ? ' · TESTE' : ''}</small>`],
      !p.mp && ehMP(p) && ['Mercado Pago', p.status === 'expirado' ? 'O hóspede não concluiu o pagamento.' : 'O hóspede ainda não concluiu o pagamento.'],
      p.conflito && ['Atenção', 'Pago, mas as datas já estavam ocupadas: realoque o hóspede ou devolva o valor pelo Mercado Pago.'],
      p.divergencia && ['Atenção', 'O valor pago no Mercado Pago é menor que o valor da reserva.'],
      alertaAberto(p) && ['Alerta', `<b style="color:var(--red)">${esc(p.alerta)}</b>`],
      (p.duplicados || []).length && ['Pagamentos duplicados', p.duplicados.map(d => `${esc(d.forma)} ${fmtMoney(d.valor)} (transação ${esc(d.pagamentoId)}): ${d.devolvido ? 'devolvido automaticamente' : '<b style="color:var(--red)">devolver no Mercado Pago</b>'}`).join('<br>')],
      p.aprovadoAuto && ['Reserva', 'Criada automaticamente quando o pagamento foi confirmado.'],
      p.recriado && ['Observação', 'Pedido refeito a partir dos dados do pagamento (tinha sido excluído antes de o pagamento chegar).'],
      (p.extras || []).length && ['Extras', p.extras.map(e => `${esc(e.nome)} (${fmtMoney(e.valor)})`).join(', ')],
      h.chegada && ['Chegada', esc(h.chegada)], h.ocasiao && h.ocasiao !== 'Nenhuma' && ['Ocasião', esc(h.ocasiao)],
      h.obs && ['Observações', esc(h.obs)],
    ].filter(Boolean);
    return `<div class="summary">${linhas.map(([k, v]) => `<div><small>${k}</small>${v}</div>`).join('')}</div>`;
  }

  function verPedido(codigo) {
    const p = getPedido(codigo);
    if (!p) return;
    const r = reservaDoPedido(p);
    openModal({
      title: `Pedido do site · ${esc(p.codigo)}`,
      size: 'wide',
      body: `<p style="margin:0 0 12px">${badge(PED_STATUS, p.status)} ${p.tratadoEm ? `<span class="muted" style="font-size:13px">em ${dataHora(p.tratadoEm)}</span>` : ''}
        ${r ? ` · Reserva no quarto <b>${esc(getQuarto(r.quartoId)?.numero)}</b> (${RES_STATUS[r.status].label.toLowerCase()})` : ''}</p>${resumoPedido(p)}`,
    });
  }

  // Diária da hospedagem = total do site sem os extras e sem desconto, dividido pelas noites
  const diariaDoPedido = p => Math.round(((num(p.total) + num(p.desconto) - extrasPedido(p)) / Math.max(1, p.noites)) * 100) / 100;
  // Cadastro que corresponde ao hóspede do pedido: mesmo e-mail, senão CPF, senão telefone
  function hospedeDoPedido(h, extras = []) {
    const lista = [...db.hospedes, ...extras];
    const email = String(h.email || '').trim().toLowerCase(), cpf = soDigitos(h.cpf), tel = soDigitos(h.telefone).slice(-8);
    return (email && lista.find(x => String(x.email || '').trim().toLowerCase() === email))
      || (cpf.length === 11 && lista.find(x => soDigitos(x.cpf) === cpf))
      || (tel.length === 8 && lista.find(x => soDigitos(x.telefone).slice(-8) === tel)) || null;
  }
  // Reserva (e, se preciso, hóspede novo e lançamento no financeiro) de um pedido do site
  function montarReservaDoPedido(p, { quartoId, hospedeId, diaria, recebido, forma }) {
    const h = p.hospede || {}, q = getQuarto(quartoId);
    let hospede = null;
    if (!hospedeId || hospedeId === '__novo') {
      hospede = { id: uid(), nome: h.nome, cpf: h.cpf || '', telefone: h.telefone || '', email: h.email || '', cidade: h.cidade || '', obs: '', criadoEm: todayISO() };
      hospedeId = hospede.id;
    }
    const obs = [`Reserva do site ${p.codigo}`, h.chegada && `Chegada: ${h.chegada}`, h.ocasiao && h.ocasiao !== 'Nenhuma' && `Ocasião: ${h.ocasiao}`,
      (p.extras || []).length && `Extras: ${p.extras.map(e => e.nome).join(', ')}`, h.obs && `Obs.: ${h.obs}`].filter(Boolean).join(' · ');
    const reserva = {
      id: uid(), status: 'reservada', criadoEm: todayISO(), hospedeId, quartoId, entrada: p.inicio, saida: p.fim,
      hora: db.config.horaCheckin, adultos: p.adultos, criancas: p.criancas, pessoas: p.adultos + p.criancas, diaria: num(diaria), obs,
      extras: extrasPedido(p), desconto: num(p.desconto), pedidoSite: p.codigo,
    };
    const lancamento = num(recebido) > 0 ? {
      id: uid(), data: todayISO(), tipo: 'receita', categoria: 'Hospedagem',
      descricao: `${num(p.restante) > 0 ? 'Sinal' : 'Pagamento'} reserva site ${p.codigo} - ${h.nome} - ${q.numero}`,
      valor: Math.round(num(recebido) * 100) / 100, forma, reservaId: reserva.id,
    } : null;
    return { reserva, hospede, lancamento };
  }

  /* Aprovação automática: cada pedido pago pelo Mercado Pago, sem conflito, vira reserva
     sozinho assim que o painel recebe o pagamento (em qualquer aparelho aberto). O passo é
     único na nuvem, então dois aparelhos abertos nunca criam a mesma reserva duas vezes.
     Pedido com problema (datas tomadas, valor diferente, alerta) fica em "Precisa de atenção". */
  let aprovandoAuto = false, repetirAuto = false;
  const falhouAuto = new Set();
  // hóspedes criados aqui que ainda podem não ter chegado em db.hospedes (evita cadastro duplicado)
  const novosHospedes = [];
  async function aprovarAutomaticos() {
    if (!db || !pedidosProntos || pedidosErro) return;
    if (aprovandoAuto) { repetirAuto = true; return; } // chegou outro pedido durante o lote: roda de novo no fim
    const lista = pedidos.filter(p => aprovavelAuto(p) && !falhouAuto.has(p.codigo));
    if (!lista.length) return;
    aprovandoAuto = true;
    try {
      for (const p of lista) {
        if (!aprovavelAuto(p)) continue; // pode ter mudado durante o lote
        const quartoId = QUARTO_DO_SITE[p.quarto], q = getQuarto(quartoId);
        const existente = hospedeDoPedido(p.hospede || {}, novosHospedes);
        const docs = montarReservaDoPedido(p, { quartoId, hospedeId: existente?.id, diaria: diariaDoPedido(p), recebido: p.mp.valor, forma: formaMP(p) });
        try {
          const ok = await Nuvem.aprovarPedidoNaNuvem(p.codigo, { ...docs, permitidos: ['pago'], campos: { aprovadoAuto: true } });
          if (ok) {
            if (docs.hospede) novosHospedes.push(docs.hospede);
            toast(`Reserva do site confirmada automaticamente: ${p.hospede?.nome || p.codigo} · ${q.numero}`);
          }
        } catch (err) {
          falhouAuto.add(p.codigo); // não insiste em loop; volta a tentar ao recarregar o painel
          console.warn('Aprovação automática falhou', p.codigo, err);
          toast(`Não foi possível confirmar sozinho o pedido ${p.codigo}: ${Nuvem.mensagemErro(err)}. Ele está em "Precisa de atenção".`, 'warn');
        }
      }
    } finally {
      aprovandoAuto = false;
      if (repetirAuto) { repetirAuto = false; setTimeout(aprovarAutomaticos, 0); }
    }
  }

  /* ===== CANCELAMENTO ===== */
  // Prazo de devolução integral (política do site): o geral ou o das datas especiais da estadia
  function regraCancelamento(r, p) {
    const C = window.PM_CONFIG || {};
    let dias = C.cancelamentoDias ?? 7, especial = null;
    for (let d = r.entrada; d < r.saida; d = addDays(d, 1)) {
      const t = Tarifas.temporada(d);
      if (t && t.cancelamentoDias != null && t.cancelamentoDias < dias) { dias = t.cancelamentoDias; especial = t.nome; }
    }
    const pagoEm = String(p?.mp?.aprovadoEm || '').slice(0, 10) || r.criadoEm || todayISO();
    const passados = Math.max(0, diffDays(pagoEm, todayISO()));
    const noPrazo = passados <= dias;
    return { dias, especial, passados, noPrazo, retencao: noPrazo ? 0 : (C.cancelamentoRetencao ?? 0.5) };
  }
  async function devolverNoMercadoPago(codigo, valor, chave) {
    const url = String(window.PM_CONFIG?.mercadoPago?.funcaoUrl || '').replace(/\/criar$/, '/estornar');
    if (!url) throw new Error('O servidor de pagamento não está configurado no site.');
    const token = await Nuvem.tokenAdmin();
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ codigo, valor, chave }), signal: AbortSignal.timeout(40000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não foi possível devolver pelo Mercado Pago.');
    return j;
  }
  /* Cancelar reserva num clique: devolve pelo Mercado Pago (se foi paga por ele), arquiva a
     reserva, libera as datas no site, ajusta o financeiro e tira o pedido das listas. */
  function cancelarReserva(id) {
    const r = getReserva(id);
    if (!r) return;
    const q = getQuarto(r.quartoId), hosp = nomeHosp(r.hospedeId);
    const p = r.pedidoSite ? getPedido(r.pedidoSite) : null;
    const lancs = db.lancamentos.filter(l => l.reservaId === r.id && l.tipo === 'receita');
    const recebido = arredondar(lancs.reduce((s, l) => s + num(l.valor), 0));
    const jaDevolvidoMP = p?.mp ? (p.mp.status === 'refunded' ? num(p.mp.valor) : num(p.mp.devolvido)) : 0;
    const disponivelMP = p?.mp?.status === 'approved' ? arredondar(num(p.mp.valor) - jaDevolvidoMP) : 0;
    const viaMP = disponivelMP > 0;
    const base = viaMP ? disponivelMP : recebido;
    const regra = regraCancelamento(r, p);
    const devolvidoFora = !viaMP && jaDevolvidoMP > 0; // devolução feita direto no app do Mercado Pago
    const sugerido = devolvidoFora ? Math.min(recebido, jaDevolvidoMP) : arredondar(base * (1 - regra.retencao));
    const chave = uid();
    const textoRegra = `Pago há ${regra.passados} dia(s). Devolução integral em até ${regra.dias} dias${regra.especial ? ` (${esc(regra.especial)})` : ''}: `
      + (regra.noPrazo ? '<b>dentro do prazo, devolução integral</b>.' : `<b>fora do prazo, a pousada retém ${Math.round(regra.retencao * 100)}%</b>.`);
    openModal({
      title: r.status === 'cancelada' ? 'Concluir cancelamento' : 'Cancelar reserva',
      submitText: viaMP ? 'Cancelar e devolver' : 'Cancelar reserva',
      submitClass: 'danger',
      body: `
        <div class="summary">
          <div><small>Hóspede</small>${esc(hosp)}</div><div><small>Quarto</small>${esc(q?.numero || '—')}</div>
          <div><small>Estadia</small>${fmtDate(r.entrada)} → ${fmtDate(r.saida)}</div>
          <div><small>${viaMP ? 'Pago pelo Mercado Pago' : 'Recebido (financeiro)'}</small>${fmtMoney(base)}${viaMP && p.mp.forma ? ` · ${esc(p.mp.forma)}` : ''}</div>
          ${jaDevolvidoMP ? `<div><small>Já devolvido no Mercado Pago</small>${fmtMoney(jaDevolvidoMP)}</div>` : ''}
        </div>
        <p style="font-size:14px;line-height:1.6;margin:14px 0">${textoRegra}</p>
        <div class="form-grid">
          <label>Valor a devolver (R$)<input type="number" step="0.01" min="0" max="${base}" name="devolver" value="${sugerido}" required></label>
          <div style="align-self:end;font-size:13px" class="muted" data-retido></div>
        </div>
        <p class="muted" style="font-size:13px;line-height:1.6;margin:12px 0 0">${icon('alert')} ${viaMP
          ? '<b>O valor é devolvido agora pelo Mercado Pago para quem pagou. A devolução não pode ser desfeita.</b>'
          : devolvidoFora ? `O pagamento já foi devolvido no Mercado Pago (${fmtMoney(jaDevolvidoMP)}). O sistema só registra o cancelamento.`
          : 'Esta reserva não foi paga pelo Mercado Pago: faça a devolução por fora (Pix ou dinheiro). O sistema só registra.'}
          A reserva sai das listas, as datas ficam livres no site e o financeiro é ajustado. Ela fica guardada em Reservas → Canceladas (arquivo).</p>`,
      onOpen: form => {
        const upd = () => { const v = num(form.elements.devolver.value); form.querySelector('[data-retido]').textContent = `Fica com a pousada: ${fmtMoney(Math.max(0, arredondar(base - v)))}`; };
        form.elements.devolver.addEventListener('input', upd); upd();
      },
      onSubmit: (d, form) => {
        const devolver = arredondar(num(d.devolver));
        if (devolver < 0 || devolver > base + 0.009) return form.showError(`O valor a devolver vai de R$ 0 a ${fmtMoney(base)}.`), false;
        const botao = form.querySelector('button[type=submit]');
        botao.disabled = true; botao.textContent = viaMP && devolver > 0 ? 'Devolvendo…' : 'Cancelando…';
        (async () => {
          try {
            if (viaMP && devolver > 0) await devolverNoMercadoPago(p.codigo, devolver, chave);
            // financeiro: sai o que entrou desta reserva; fica só a parte retida (se houver)
            const retido = arredondar(Math.max(0, recebido - (viaMP ? devolver + jaDevolvidoMP : devolver)));
            const novo = retido > 0 ? { id: uid(), data: todayISO(), tipo: 'receita', categoria: 'Hospedagem',
              descricao: `Retenção por cancelamento - ${hosp} - ${q?.numero || ''}`, valor: retido, forma: lancs[0]?.forma || 'PIX', reservaId: r.id } : null;
            const reserva = { ...r, status: 'cancelada', arquivada: true,
              cancelamento: { em: todayISO(), devolvido: devolver, retido, viaMP: viaMP && devolver > 0, regra: regra.noPrazo ? 'no prazo' : 'fora do prazo',
                lancamentos: lancs.map(l => ({ data: l.data, descricao: l.descricao, valor: l.valor, forma: l.forma })) } };
            await Nuvem.cancelarReservaNaNuvem({ reserva, apagar: lancs.map(l => l.id), novo,
              pedido: p ? { codigo: p.codigo, campos: { status: 'cancelado', alertaResolvido: true } } : null });
            closeModal();
            toast(`Reserva de ${hosp} cancelada${viaMP && devolver > 0 ? ` e ${fmtMoney(devolver)} devolvidos pelo Mercado Pago` : ''}. Datas liberadas no site.`);
          } catch (err) {
            botao.disabled = false; botao.textContent = viaMP ? 'Cancelar e devolver' : 'Cancelar reserva';
            form.showError(err && err.code ? Nuvem.mensagemErro(err) : (err && err.message) || 'Não foi possível cancelar.');
          }
        })();
        return false; // a janela fecha sozinha quando terminar
      },
    });
  }

  function aprovarPedido(codigo) {
    const p = getPedido(codigo);
    if (!p) return;
    if (reservaDoPedido(p)) return toast(`O pedido ${p.codigo} já virou reserva.`, 'warn');
    const h = p.hospede || {};
    const parecidos = hospedesParecidos(h);
    const quartoId = getQuarto(QUARTO_DO_SITE[p.quarto]) ? QUARTO_DO_SITE[p.quarto] : db.quartos[0].id;
    // valor da hospedagem = total pago pelo site sem os extras e sem o desconto do Pix
    const diaria = diariaDoPedido(p);

    openModal({
      title: `Aprovar pedido ${esc(p.codigo)}`,
      size: 'wide',
      submitText: 'Aprovar e criar reserva',
      submitClass: 'success',
      body: `
        ${resumoPedido(p)}
        <div class="form-grid" style="margin-top:14px">
          <label class="span2">Hóspede
            <select name="hospedeId">
              ${parecidos.map(x => `<option value="${x.id}">Usar cadastro existente: ${esc(x.nome)}${x.telefone ? ' · ' + esc(x.telefone) : ''}</option>`).join('')}
              <option value="__novo" ${parecidos.length ? '' : 'selected'}>Cadastrar novo hóspede: ${esc(h.nome)}</option>
            </select>
          </label>
          <label>Quarto
            <select name="quartoId">
              ${db.quartos.map(q => `<option value="${q.id}" ${q.id === quartoId ? 'selected' : ''}>${esc(q.numero)} · ${esc(q.tipo)} (até ${q.capacidade} pessoas)</option>`).join('')}
            </select>
          </label>
          <label>Valor da diária (R$)<input type="number" step="0.01" min="0" name="diaria" value="${diaria}"></label>
          <label>Valor já recebido (R$)<input type="number" step="0.01" min="0" name="recebido" value="${pagoMP(p) ? num(p.mp.valor) : ehMP(p) ? 0 : num(p.pagoAgora)}"></label>
          <label>Forma de pagamento<select name="forma">${FORMAS.map(f => `<option ${f === (pagoMP(p) ? formaMP(p) : p.pagamento === 'cartao' ? 'Cartão de crédito' : 'PIX') ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
          <p class="span2 muted" style="font-size:13px;margin:0">${icon('alert')} ${pagoMP(p)
            ? `Pagamento confirmado pelo Mercado Pago (transação nº ${esc(p.mp.pagamentoId)}).`
            : 'Confira se o pagamento caiu na conta antes de aprovar.'} O valor recebido entra no financeiro agora e é descontado no check-out. Se ainda não recebeu nada, deixe 0.</p>
          <div class="span2 hidden" data-conflito></div>
        </div>`,
      onOpen: form => {
        const upd = () => {
          const qid = form.elements.quartoId.value, q = getQuarto(qid);
          const c = conflitos(qid, p.inicio, p.fim);
          const lotado = p.adultos + p.criancas > q.capacidade;
          const box = form.querySelector('[data-conflito]');
          box.className = c.length || lotado ? 'span2 form-error' : 'span2 hidden';
          box.innerHTML = c.length ? `${icon('alert')} Quarto indisponível: já reservado para <b>${esc(nomeHosp(c[0].hospedeId))}</b> de ${fmtDate(c[0].entrada)} a ${fmtDate(c[0].saida)}. Escolha outro quarto.`
            : lotado ? `${icon('alert')} O quarto ${esc(q.numero)} comporta no máximo ${q.capacidade} pessoas.` : '';
        };
        form.elements.quartoId.addEventListener('change', upd); upd();
      },
      onSubmit: (d, form) => {
        if (reservaDoPedido(p)) return form.showError('Este pedido já virou reserva.'), false;
        const q = getQuarto(d.quartoId);
        if (p.adultos + p.criancas > q.capacidade) return form.showError(`O quarto ${q.numero} comporta no máximo ${q.capacidade} pessoas.`), false;
        const c = conflitos(d.quartoId, p.inicio, p.fim);
        if (c.length) return form.showError(`Conflito: o quarto ${q.numero} já está reservado para ${nomeHosp(c[0].hospedeId)} de ${fmtDate(c[0].entrada)} a ${fmtDate(c[0].saida)}.`), false;

        const docs = montarReservaDoPedido(p, { quartoId: d.quartoId, hospedeId: d.hospedeId, diaria: d.diaria, recebido: d.recebido, forma: d.forma });
        Nuvem.aprovarPedidoNaNuvem(p.codigo, { ...docs, permitidos: ['pago', 'aguardando-pagamento'], campos: alertaAberto(p) ? { alertaResolvido: true } : {} })
          .then(ok => ok ? toast(`Pedido ${p.codigo} aprovado: reserva criada no quarto ${q.numero}.`)
            : toast(`O pedido ${p.codigo} já tinha sido aprovado (em outro aparelho ou automaticamente).`, 'warn'))
          .catch(err => toast('Não foi possível aprovar: ' + Nuvem.mensagemErro(err), 'error'));
      },
    });
  }

  /* ===== MAPA DE QUARTOS ===== */
  function pgMapa() {
    const t = todayISO();
    return `
    <div class="page-head">
      <div><h1>Mapa de Quartos</h1><p>Situação de cada um dos ${db.quartos.length} quartos em tempo real</p></div>
      <div class="actions">${legendaQuartos()}</div>
    </div>
    <div class="room-cards">
      ${db.quartos.map(q => {
        const s = ROOM_STATUS[q.status];
        const atual = hospedagemAtual(q.id);
        const prox = proximaReserva(q.id);
        return `<div class="room-card">
          <div class="rc-top ${s.cls}"><div><b>${q.numero}</b><small>${esc(q.tipo)}</small></div><span class="rc-status">${s.label}</span></div>
          <div class="rc-body">
            <div class="rc-info">
              <div><small>Capacidade</small><b>${q.capacidade}</b></div>
              <div><small>${Tarifas.minPag > 1 ? `1 ou ${Tarifas.minPag} pessoas` : 'Por pessoa'}</small><b>${fmtMoney(Tarifas.precoAtual(q) * Tarifas.minPag).replace(',00', '')}</b></div>
              <div><small>Tipo</small><b>${sigla(q)}</b></div>
            </div>
            <div class="rc-guest"><small>Hóspede atual</small>${atual ? `<b>${esc(nomeHosp(atual.hospedeId))}</b><br><span class="muted">Saída ${atual.saida === t ? '<b style="color:var(--red)">hoje</b>' : 'em ' + fmtDate(atual.saida)}</span>` : '<span class="muted">Nenhum</span>'}</div>
            <div class="rc-guest"><small>Próxima chegada</small>${prox ? `<b>${esc(nomeHosp(prox.hospedeId))}</b><br><span class="muted">${prox.entrada === t ? '<b style="color:var(--green)">Hoje</b>' : fmtDate(prox.entrada)} → ${fmtDate(prox.saida)}</span>` : '<span class="muted">Sem reservas futuras</span>'}</div>
          </div>
          <div class="rc-actions">
            <div class="seg">
              ${['disponivel', 'limpeza', 'manutencao'].map(k => `<button class="${q.status === k ? 'on ' + ROOM_STATUS[k].cls : ''}" data-action="room-set" data-id="${q.id}" data-status="${k}">${ROOM_STATUS[k].label}</button>`).join('')}
            </div>
            ${atual ? `<button class="btn sm soft-blue" data-action="checkout" data-id="${atual.id}">${icon('checkout')} Check-out</button>` : ''}
            ${!atual && prox && prox.entrada <= t ? `<button class="btn sm soft-green" data-action="checkin" data-id="${prox.id}">${icon('checkin')} Check-in</button>` : ''}
            <button class="btn sm ghost" data-action="res-new-room" data-id="${q.id}">${icon('plus')} Reservar</button>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  /* ===== HÓSPEDES ===== */
  function tabelaHospedes() {
    const b = ui.hospBusca.trim().toLowerCase();
    const lista = db.hospedes.filter(h => !b || [h.nome, h.cpf, h.telefone, h.email, h.cidade].join(' ').toLowerCase().includes(b))
      .sort((a, c) => a.nome.localeCompare(c.nome));
    if (!lista.length) return vazio('users', 'Nenhum hóspede encontrado.');
    return `<table><thead><tr><th>Hóspede</th><th>Documento</th><th>Contato</th><th>Cidade</th><th>Estadias</th><th>Situação</th><th class="t-right">Ações</th></tr></thead><tbody>
      ${lista.map(h => {
        const res = db.reservas.filter(r => r.hospedeId === h.id && r.status !== 'cancelada');
        const hosp = res.find(r => r.status === 'checkin');
        const futura = res.find(r => r.status === 'reservada');
        return `<tr>
          <td><div style="display:flex;align-items:center;gap:10px"><div class="avatar" style="width:34px;height:34px;font-size:12px">${iniciais(h.nome)}</div><b>${esc(h.nome)}</b></div></td>
          <td>${esc(h.cpf) || '—'}</td>
          <td>${esc(h.telefone) || '—'}<small>${esc(h.email)}</small></td>
          <td>${esc(h.cidade) || '—'}</td>
          <td>${res.length}</td>
          <td>${hosp ? `<span class="badge green">No quarto ${getQuarto(hosp.quartoId)?.numero}</span>` : futura ? `<span class="badge blue">Chega ${fmtShort(futura.entrada)}</span>` : '<span class="badge gray">—</span>'}</td>
          <td><div class="row-actions">
            <button class="icon-btn" data-action="hosp-hist" data-id="${h.id}" title="Histórico">${icon('history')}</button>
            <button class="icon-btn" data-action="hosp-edit" data-id="${h.id}" title="Editar">${icon('edit')}</button>
            <button class="icon-btn del" data-action="hosp-del" data-id="${h.id}" title="Excluir">${icon('trash')}</button>
          </div></td></tr>`;
      }).join('')}
    </tbody></table>`;
  }

  function pgHospedes() {
    return `
    <div class="page-head">
      <div><h1>Hóspedes</h1><p>${db.hospedes.length} hóspedes cadastrados</p></div>
      <div class="actions"><button class="btn primary" data-action="hosp-new">${icon('plus')} Novo hóspede</button></div>
    </div>
    <section class="card">
      <div class="toolbar"><div class="search">${icon('search')}<input class="input" placeholder="Buscar por nome, documento, telefone…" data-filter="hospBusca" value="${esc(ui.hospBusca)}"></div></div>
      <div class="table-wrap" id="tbl">${tabelaHospedes()}</div>
    </section>`;
  }

  /* ===== CHECK-IN / CHECK-OUT ===== */
  function pgCheckin() {
    const mov = movimentosHoje();
    const hospedados = db.reservas.filter(r => r.status === 'checkin').sort((a, b) => a.saida.localeCompare(b.saida));
    const item = (r, acao) => {
      const q = getQuarto(r.quartoId);
      return `<div class="li">
        <div class="room-num name">${esc(q?.numero)}</div>
        <div class="grow"><b>${esc(nomeHosp(r.hospedeId))}</b>
          <small>${fmtDate(r.entrada)} → ${fmtDate(r.saida)} · ${noites(r)} diária(s) · ${r.pessoas} pessoa(s)</small>
          ${acao === 'in' && q.status !== 'disponivel' ? `<small style="color:var(--orange)">${icon('alert')} Quarto em ${ROOM_STATUS[q.status].label.toLowerCase()}</small>` : ''}
        </div>
        ${acao === 'in' ? `<button class="btn sm success" data-action="checkin" data-id="${r.id}">${icon('checkin')} Check-in</button>` : ''}
        ${acao === 'out' ? `<button class="btn sm primary" data-action="checkout" data-id="${r.id}">${icon('checkout')} Check-out</button>` : ''}
      </div>`;
    };
    return `
    <div class="page-head">
      <div><h1>Check-in / Check-out</h1><p>Movimentações de hoje · check-in a partir das ${db.config.horaCheckin}, check-out até ${db.config.horaCheckout}</p></div>
      <div class="actions"><button class="btn primary" data-action="res-new">${icon('plus')} Reserva / walk-in</button></div>
    </div>
    <div class="stats three">
      ${statCard('green', 'checkin', mov.chegadas.length, 'Chegadas pendentes')}
      ${statCard('blue', 'checkout', mov.saidas.length, 'Saídas pendentes')}
      ${statCard('navy', 'users', hospedados.reduce((s, r) => s + num(r.pessoas), 0), 'Pessoas hospedadas')}
    </div>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>${icon('checkin')} Chegadas</h2></div>
        <div class="list-plain">${mov.chegadas.length ? mov.chegadas.sort((a, b) => a.hora.localeCompare(b.hora)).map(m => item(m.r, 'in')).join('') : vazio('check', 'Nenhuma chegada pendente.')}</div>
      </section>
      <section class="card">
        <div class="card-head"><h2>${icon('checkout')} Saídas</h2></div>
        <div class="list-plain">${mov.saidas.length ? mov.saidas.map(m => item(m.r, 'out')).join('') : vazio('check', 'Nenhuma saída pendente.')}</div>
      </section>
    </div>
    <section class="card">
      <div class="card-head"><h2>Hospedados agora (${hospedados.length})</h2></div>
      <div class="list-plain">${hospedados.length ? hospedados.map(r => item(r, 'out')).join('') : vazio('bed', 'Nenhum hóspede na pousada no momento.')}</div>
    </section>`;
  }

  /* ===== FINANCEIRO ===== */
  function pgFinanceiro() {
    const ym = ui.finMes;
    const ini = ym + '-01', fim = addMonths(ym, 1) + '-01';
    const doMes = db.lancamentos.filter(l => l.data >= ini && l.data < fim);
    const rec = doMes.filter(l => l.tipo === 'receita').reduce((s, l) => s + num(l.valor), 0);
    const des = doMes.filter(l => l.tipo === 'despesa').reduce((s, l) => s + num(l.valor), 0);
    const lista = doMes.filter(l => !ui.finTipo || l.tipo === ui.finTipo).sort((a, b) => b.data.localeCompare(a.data));
    const t = todayISO();
    const aReceber = db.reservas.filter(ativa).reduce((s, r) => s + valorReserva(r), 0);

    // despesas por categoria
    const porCat = {};
    doMes.filter(l => l.tipo === 'despesa').forEach(l => (porCat[l.categoria] = (porCat[l.categoria] || 0) + num(l.valor)));
    const cats = Object.entries(porCat).sort((a, b) => b[1] - a[1]);
    const maxCat = cats[0]?.[1] || 1;

    return `
    <div class="page-head">
      <div><h1>Financeiro</h1><p>Receitas e despesas de <span>${fmtMonth(ym)}</span></p></div>
      <div class="actions">
        <input type="month" class="input" style="width:auto" data-filter="finMes" value="${ym}" max="${t.slice(0, 7)}">
        <button class="btn success" data-action="lanc-new" data-tipo="receita">${icon('plus')} Receita</button>
        <button class="btn danger" data-action="lanc-new" data-tipo="despesa">${icon('plus')} Despesa</button>
      </div>
    </div>
    <div class="kpis">
      <div class="kpi green"><small>Receitas</small><b class="val-in">${fmtMoney(rec)}</b></div>
      <div class="kpi red"><small>Despesas</small><b class="val-out">${fmtMoney(des)}</b></div>
      <div class="kpi"><small>Saldo do mês</small><b style="color:${rec - des >= 0 ? 'var(--blue)' : 'var(--red)'}">${fmtMoney(rec - des)}</b></div>
      <div class="kpi orange"><small>Previsto (reservas ativas)</small><b>${fmtMoney(aReceber)}</b></div>
    </div>
    <div class="grid-2 wide-left">
      <section class="card">
        <div class="toolbar">
          <h2 style="font-size:16px;flex:1">Lançamentos</h2>
          <select class="input" data-filter="finTipo">
            ${[['', 'Todos'], ['receita', 'Receitas'], ['despesa', 'Despesas']].map(([v, l]) => `<option value="${v}" ${ui.finTipo === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div class="table-wrap">
          ${lista.length ? `<table><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Pagamento</th><th class="t-right">Valor</th><th></th></tr></thead><tbody>
            ${lista.map(l => `<tr>
              <td>${fmtDate(l.data)}</td><td><b>${esc(l.descricao)}</b></td><td>${esc(l.categoria)}</td><td>${esc(l.forma || '—')}</td>
              <td class="t-right ${l.tipo === 'receita' ? 'val-in' : 'val-out'}">${l.tipo === 'receita' ? '+' : '−'} ${fmtMoney(l.valor)}</td>
              <td><div class="row-actions"><button class="icon-btn del" data-action="lanc-del" data-id="${l.id}" title="Excluir">${icon('trash')}</button></div></td></tr>`).join('')}
          </tbody></table>` : vazio('wallet', 'Nenhum lançamento neste mês.')}
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Despesas por categoria</h2></div>
        ${cats.length ? cats.map(([c, v]) => `<div class="hbar" style="grid-template-columns:100px 1fr"><span>${esc(c)}</span><div><div class="hbar-track"><div class="hbar-fill" style="width:${(v / maxCat) * 100}%;background:linear-gradient(90deg,#f87171,#ef4444)"></div></div><small class="muted">${fmtMoney(v)}</small></div></div>`).join('') : vazio('wallet', 'Sem despesas.')}
      </section>
    </div>`;
  }

  /* ===== RELATÓRIOS ===== */
  function pgRelatorios() {
    const ym = ui.relMes;
    const e = estatMes(ym);
    const meses = Array.from({ length: 6 }, (_, i) => addMonths(ym, i - 5));
    const series = meses.map(m => ({ m, ...estatMes(m) }));
    const maxFin = Math.max(1, ...series.map(s => Math.max(s.receitas, s.despesas)));
    const maxNoites = Math.max(1, ...Object.values(e.porQuarto));

    // ranking de hóspedes
    const gasto = {};
    db.reservas.filter(r => r.status === 'checkout').forEach(r => (gasto[r.hospedeId] = (gasto[r.hospedeId] || 0) + valorReserva(r)));
    const top = Object.entries(gasto).sort((a, b) => b[1] - a[1]).slice(0, 5);

    return `
    <div class="page-head">
      <div><h1>Relatórios</h1><p>Indicadores de desempenho de <span>${fmtMonth(ym)}</span></p></div>
      <div class="actions">
        <input type="month" class="input" style="width:auto" data-filter="relMes" value="${ym}">
        <button class="btn ghost" data-action="export-csv">${icon('download')} Exportar reservas (CSV)</button>
        <button class="btn ghost" data-action="print">${icon('printer')} Imprimir</button>
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><small>Taxa de ocupação</small><b>${e.taxa.toFixed(1)}%</b></div>
      <div class="kpi purple"><small>Diárias vendidas</small><b>${e.noitesVend} <span class="muted" style="font-size:13px">/ ${e.capacidade}</span></b></div>
      <div class="kpi orange"><small>Diária média (ADR)</small><b>${fmtMoney(e.adr)}</b></div>
      <div class="kpi"><small>RevPAR</small><b>${fmtMoney(e.revpar)}</b></div>
      <div class="kpi green"><small>Receitas</small><b class="val-in">${fmtMoney(e.receitas)}</b></div>
      <div class="kpi red"><small>Despesas</small><b class="val-out">${fmtMoney(e.despesas)}</b></div>
    </div>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>Receitas x Despesas (6 meses)</h2><div class="legend"><span><i class="dot-s green"></i>Receitas</span><span><i class="dot-s red"></i>Despesas</span></div></div>
        <div class="bars">${series.map(s => `<div class="bar-group"><div class="bar-pair">
          <div class="bar in" style="height:${(s.receitas / maxFin) * 100}%" data-tip="${fmtMoney(s.receitas)}"></div>
          <div class="bar out" style="height:${(s.despesas / maxFin) * 100}%" data-tip="${fmtMoney(s.despesas)}"></div></div></div>`).join('')}</div>
        <div class="bar-labels">${series.map(s => `<span>${fmtMonthShort(s.m)}</span>`).join('')}</div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Taxa de ocupação (6 meses)</h2></div>
        <div class="bars">${series.map(s => `<div class="bar-group"><div class="bar-pair"><div class="bar occ" style="height:${s.taxa}%" data-tip="${s.taxa.toFixed(1)}%"></div></div></div>`).join('')}</div>
        <div class="bar-labels">${series.map(s => `<span>${fmtMonthShort(s.m)}</span>`).join('')}</div>
      </section>
    </div>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>Ocupação por quarto no mês</h2><span class="muted">${e.dias} dias</span></div>
        ${db.quartos.map(q => { const n = e.porQuarto[q.id] || 0; return `<div class="hbar"><span><b>${q.numero}</b> <small class="muted">${sigla(q)}</small></span><div class="hbar-track"><div class="hbar-fill" style="width:${(n / e.dias) * 100}%"></div></div><b>${Math.round((n / e.dias) * 100)}%</b></div>`; }).join('')}
        <p class="muted" style="font-size:12px;margin:8px 0 0">Quarto mais vendido: <b>${(() => { const best = db.quartos.reduce((a, q) => ((e.porQuarto[q.id] || 0) > (e.porQuarto[a.id] || 0) ? q : a), db.quartos[0]); return maxNoites > 0 && e.porQuarto[best.id] ? best.numero + ' (' + e.porQuarto[best.id] + ' diárias)' : '—'; })()}</b></p>
      </section>
      <section class="card">
        <div class="card-head"><h2>Melhores hóspedes</h2><span class="muted">por valor total</span></div>
        <div class="list-plain">${top.length ? top.map(([id, v], i) => `<div class="li"><div class="room-num" style="background:${['#f59e0b', '#94a3b8', '#b45309', '#1b3a6b', '#1b3a6b'][i]}">${i + 1}º</div><div class="grow"><b>${esc(nomeHosp(id))}</b><small>${db.reservas.filter(r => r.hospedeId === id && r.status === 'checkout').length} estadia(s)</small></div><b>${fmtMoney(v)}</b></div>`).join('') : vazio('users', 'Sem dados.')}</div>
      </section>
    </div>`;
  }

  /* ===== AVISOS NO CELULAR / COMPUTADOR (notificações) =====
     Cada administrador ativa uma vez em cada aparelho: o navegador dá um endereço de avisos,
     gravado em avisos_push. O servidor de pagamento manda um aviso a cada reserva paga pelo
     site (e quando um pagamento precisa de atenção), mesmo com o painel fechado.
     A chave pública abaixo é a mesma VAPID_PUBLICA do pagamentos/wrangler.toml. */
  const VAPID_PUBLICA = 'BJoGWmNsL5KptlGr0ZXLE4XPCgw9uddphIaUSMMBSfymKK1je6DVVE-trZUK0ztatJU-9-I2EQ3Bsxl2z0YVBgk';
  const Avisos = (() => {
    const suporta = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    let estado = 'carregando', reg = null, ocupado = false;
    const bytes = b64 => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)), c => c.charCodeAt(0));
    const idDe = async endpoint => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))]
      .map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
    const mesmaChave = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    function nomeAparelho() {
      const u = navigator.userAgent;
      const so = /Android/.test(u) ? 'Android' : /iPad/.test(u) ? 'iPad' : ios ? 'iPhone' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'Aparelho';
      const nav = /Edg\//.test(u) ? 'Edge' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'navegador';
      return so + ' · ' + nav;
    }
    const mudar = novo => { estado = novo; const el = document.getElementById('card-avisos'); if (el) el.innerHTML = cartao(); };

    async function verificar() {
      if (!suporta) return mudar(ios && !instalado ? 'ios-instalar' : 'sem-suporte');
      try {
        reg = await navigator.serviceWorker.register('sw.js');
        const sub = await reg.pushManager.getSubscription();
        if (Notification.permission === 'denied') return mudar('bloqueado');
        if (sub && Notification.permission === 'granted' && await Nuvem.aparelhoAvisoExiste(await idDe(sub.endpoint)).catch(() => true)) return mudar('ligado');
        mudar('desligado');
      } catch (e) { console.warn('Avisos', e); mudar('sem-suporte'); }
    }

    async function ativar() {
      if (ocupado) return;
      ocupado = true;
      try {
        const permissao = await Notification.requestPermission(); // primeiro passo: o navegador exige o toque do usuário
        if (permissao !== 'granted') { mudar(permissao === 'denied' ? 'bloqueado' : 'desligado'); return toast('Os avisos não foram permitidos neste aparelho.', 'warn'); }
        reg = reg || await navigator.serviceWorker.register('sw.js');
        await navigator.serviceWorker.ready;
        const chave = bytes(VAPID_PUBLICA);
        let sub = await reg.pushManager.getSubscription();
        const atual = sub?.options?.applicationServerKey;
        if (sub && atual && !mesmaChave(new Uint8Array(atual), chave)) { await sub.unsubscribe(); sub = null; } // chave do servidor mudou
        sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
        const j = sub.toJSON(), id = await idDe(j.endpoint);
        await Nuvem.salvarAparelhoAviso(id, { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, aparelho: nomeAparelho() });
        mudar('ligado');
        await testar(id);
      } catch (e) {
        console.warn('Avisos', e);
        toast('Não foi possível ativar os avisos: ' + (e.code ? Nuvem.mensagemErro(e) : e.message || e), 'error');
        verificar();
      } finally { ocupado = false; }
    }

    async function testar(id) {
      try {
        if (!id) { const sub = await reg?.pushManager.getSubscription(); if (!sub) return mudar('desligado'); id = await idDe(sub.endpoint); }
        const url = String(window.PM_CONFIG?.mercadoPago?.funcaoUrl || '').replace(/\/criar$/, '/aviso-teste');
        if (!url) throw new Error('o servidor de pagamento não está configurado no site.');
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await Nuvem.tokenAdmin() },
          body: JSON.stringify({ id }), signal: AbortSignal.timeout(20000) });
        const j = await r.json().catch(() => ({}));
        if (r.status === 404 || r.status === 410) mudar('desligado');
        if (!r.ok) throw new Error(j.erro || 'o servidor não respondeu.');
        toast('Aviso de teste enviado. Ele aparece em alguns segundos.');
      } catch (e) {
        toast('Aviso de teste: ' + (e.name === 'TimeoutError' ? 'o servidor demorou para responder.' : e.message), 'warn');
      }
    }

    async function desativar() {
      try {
        const sub = await reg?.pushManager.getSubscription();
        if (sub) { await Nuvem.apagarAparelhoAviso(await idDe(sub.endpoint)); await sub.unsubscribe(); }
        mudar('desligado');
        toast('Avisos desativados neste aparelho.');
      } catch (e) { toast('Não foi possível desativar: ' + Nuvem.mensagemErro(e), 'error'); }
    }

    function cartao() {
      const corpo = {
        carregando: '<p class="muted" style="margin:0">Verificando este aparelho…</p>',
        ligado: `<p style="margin:0 0 12px"><span class="badge green">${icon('check')} Ativados neste aparelho</span></p>
          <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ghost" data-action="avisos-testar">${icon('bell')} Enviar aviso de teste</button>
          <button class="btn soft-red" data-action="avisos-desativar">${icon('ban')} Desativar neste aparelho</button></div>`,
        desligado: `<button class="btn primary" data-action="avisos-ativar">${icon('bell')} Ativar avisos neste aparelho</button>`,
        bloqueado: `<p style="margin:0 0 8px"><span class="badge red">${icon('ban')} Bloqueados neste navegador</span></p>
          <p class="muted" style="margin:0">Para liberar: toque no cadeado ao lado do endereço do painel → <b>Permissões</b> ou <b>Notificações</b> → <b>Permitir</b>. Depois recarregue a página e toque em Ativar.</p>`,
        'ios-instalar': `<p style="margin:0 0 8px"><span class="badge orange">${icon('alert')} Falta instalar o painel</span></p>
          <p class="muted" style="margin:0">No iPhone e no iPad os avisos só funcionam com o painel na tela de início: no <b>Safari</b>, toque em <b>Compartilhar</b> → <b>Adicionar à Tela de Início</b>. Depois abra o painel pelo ícone novo, entre e ative aqui.</p>`,
        'sem-suporte': '<p class="muted" style="margin:0">Este navegador não recebe avisos. Use o Chrome, Edge, Firefox ou Safari atualizado.</p>',
      }[estado];
      return `<div class="card-head"><h2>${icon('bell')} Avisos de reserva</h2><span class="muted" style="font-size:12px">Vale só para este aparelho</span></div>
        <p class="muted" style="margin-top:0">Receba um aviso no celular ou no computador a cada <b>reserva paga pelo site</b>, mesmo com o painel fechado. Cada administrador ativa uma vez em cada aparelho que usa.</p>
        ${corpo}`;
    }
    return { verificar, ativar, testar, desativar, cartao };
  })();

  /* ===== CONFIGURAÇÕES ===== */
  function pgConfig() {
    const c = db.config;
    const acessoAtual = Nuvem.dadosUsuario() || { usuario: '', email: '' };
    return `
    <div class="page-head"><div><h1>Configurações</h1><p>Dados da pousada, quartos, acesso e backup</p></div></div>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>${icon('home')} Dados da pousada</h2></div>
        <form data-form="pousada" class="form-grid">
          <label class="span2">Nome da pousada<input name="nome" value="${esc(c.nome)}" required></label>
          <label class="span2">Nome do responsável<input name="responsavel" value="${esc(c.responsavel)}"></label>
          <label>Horário de check-in<input type="time" name="horaCheckin" value="${c.horaCheckin}"></label>
          <label>Horário de check-out<input type="time" name="horaCheckout" value="${c.horaCheckout}"></label>
          <div class="span2"><button class="btn primary">Salvar dados</button></div>
        </form>
      </section>
      <section class="card">
        <div class="card-head"><h2>${icon('lock')} Acesso ao sistema</h2><span class="muted" style="font-size:12px">Vale no computador e no celular</span></div>
        <form data-form="acesso" class="form-grid" autocomplete="off">
          <label>Usuário<input name="usuario" value="${esc(acessoAtual.usuario)}" required autocomplete="username" autocapitalize="off" spellcheck="false"></label>
          <label>E-mail de recuperação<input type="email" name="email" value="${esc(acessoAtual.email)}" required autocomplete="email"></label>
          <label>Nova senha<input type="password" name="nova" autocomplete="new-password" placeholder="Em branco = manter atual"></label>
          <label>Confirmar nova senha<input type="password" name="conf" autocomplete="new-password"></label>
          <label class="span2">Senha atual (obrigatória para confirmar) *<input type="password" name="atual" required autocomplete="current-password"></label>
          <p class="span2 hint" style="margin:0">A senha deve ter no mínimo 8 caracteres, com letras e números. O link de "Esqueci minha senha" é enviado para o e-mail de recuperação.</p>
          <div class="span2"><button type="submit" class="btn primary">Salvar alterações</button></div>
        </form>
      </section>
    </div>

    <section class="card" id="card-avisos">${Avisos.cartao()}</section>

    <section class="card">
      <div class="card-head"><h2>${icon('bed')} Quartos</h2><span class="muted">${Tarifas.doSite ? 'Edite o tipo. Nome, capacidade e diária por pessoa vêm do site' : 'Edite nome, tipo, capacidade e diária por pessoa'}</span></div>
      <form data-form="quartos">
        <div class="table-wrap"><table><thead><tr><th>Nome do quarto</th><th>Tipo</th><th>Capacidade</th><th>Diária por pessoa (R$)</th><th>Status atual</th></tr></thead><tbody>
          ${db.quartos.map(q => { const doSite = !!Tarifas.quartoSite(q.id), ro = doSite ? 'readonly title="Definido no site (js/config.js)"' : ''; return `<tr>
            <td><input class="input" style="width:190px" name="${q.id}|numero" value="${esc(q.numero)}" required ${ro}></td>
            <td><select class="input" name="${q.id}|tipo">${Object.keys(TIPOS_QUARTO).map(t => `<option ${q.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
            <td><input class="input" style="width:90px" type="number" min="1" max="12" name="${q.id}|capacidade" value="${q.capacidade}" ${ro}></td>
            <td><input class="input" style="width:130px" type="number" min="0" step="0.01" name="${q.id}|diaria" value="${q.diaria}" ${ro}></td>
            <td>${badge(ROOM_STATUS, q.status)}</td></tr>`; }).join('')}
        </tbody></table></div>
        ${Tarifas.doSite ? `<p class="muted" style="font-size:13px;margin:10px 0 0">${icon('alert')} Preços (diária por pessoa, cobrada no mínimo por ${Tarifas.minPag} pessoa${Tarifas.minPag > 1 ? 's' : ''}), nova tarifa, temporadas (Réveillon, janeiro, Carnaval…), crianças grátis e capacidade seguem o site. Para mudar, edite o arquivo <b>js/config.js</b> do site: o painel acompanha sozinho.</p>` : ''}
        <div style="margin-top:14px"><button class="btn primary">Salvar quartos</button></div>
      </form>
    </section>

    <section class="card">
      <div class="card-head"><h2>${icon('download')} Backup dos dados</h2></div>
      <p class="muted" style="margin-top:0">Os dados ficam salvos neste navegador. Faça backups periódicos para não perdê-los (ex.: ao limpar o histórico do navegador ou trocar de computador).<br>
      O backup é uma <b>planilha do Excel</b> com abas de Quartos, Hóspedes, Reservas e Financeiro. Você pode abrir e consultar normalmente. Para recuperar os dados no sistema, use <b>Restaurar backup</b> com o mesmo arquivo.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn primary" data-action="backup">${icon('download')} Baixar backup (planilha Excel)</button>
        <label class="btn ghost" style="cursor:pointer">${icon('upload')} Restaurar backup<input type="file" accept=".xlsx,.json" data-import hidden></label>
        <button class="btn soft-red" data-action="reset">${icon('trash')} Restaurar dados de demonstração</button>
        <button class="btn soft-red" data-action="zerar">${icon('ban')} Começar do zero</button>
      </div>
    </section>`;
  }

  /* ---------------------------------------------------------
     Roteamento / layout
     --------------------------------------------------------- */
  const PAGES = {
    dashboard: { title: 'Dashboard', icon: 'dashboard', render: pgDashboard },
    reservas: { title: 'Reservas', icon: 'calendar', render: pgReservas },
    pedidos: { title: 'Reservas do site', icon: 'globe', render: pgPedidos },
    mapa: { title: 'Mapa de Quartos', icon: 'map', render: pgMapa },
    hospedes: { title: 'Hóspedes', icon: 'user', render: pgHospedes },
    checkin: { title: 'Check-in / Check-out', icon: 'checkin', render: pgCheckin },
    financeiro: { title: 'Financeiro', icon: 'wallet', render: pgFinanceiro },
    relatorios: { title: 'Relatórios', icon: 'chart', render: pgRelatorios },
    config: { title: 'Configurações', icon: 'settings', render: pgConfig },
  };
  const paginaAtual = () => { const h = location.hash.slice(1); return PAGES[h] ? h : 'dashboard'; };

  function renderNav() {
    const pend = movimentosHoje().todos.length;
    const pendSite = pedidosPendentes().length;
    const cont = { checkin: pend, pedidos: pendSite };
    $('#nav').innerHTML = Object.entries(PAGES).map(([k, p]) =>
      `<a href="#${k}" data-page="${k}" class="${paginaAtual() === k ? 'active' : ''}">${icon(p.icon)}${p.title}${cont[k] ? `<span class="nav-badge">${cont[k]}</span>` : ''}</a>`).join('');
    const dot = $('#bell-dot');
    dot.textContent = pend;
    dot.classList.toggle('hidden', !pend);
    ['#side-nome', '#top-nome'].forEach(s => ($(s).textContent = db.config.nome));
    const quem = db.config.responsavel || Nuvem.dadosUsuario()?.usuario || 'Admin';
    $('#user-nome').textContent = quem;
    $('#avatar').textContent = iniciais(quem);
  }

  function render() {
    if (!db) return;
    const p = paginaAtual();
    renderNav();
    content.innerHTML = PAGES[p].render();
    document.title = `${PAGES[p].title} · ${db.config.nome}`;
    publicarOcupacao(); // toda mudança de dados passa por aqui; só grava se as datas mudaram
  }

  window.addEventListener('hashchange', () => { render(); content.scrollTop = 0; fecharMenu(); });

  // menu mobile
  const sidebar = $('#sidebar'), overlay = $('#overlay');
  const fecharMenu = () => { sidebar.classList.remove('open'); overlay.classList.remove('show'); };
  $('#menu-toggle').addEventListener('click', () => { sidebar.classList.add('open'); overlay.classList.add('show'); });
  overlay.addEventListener('click', fecharMenu);

  /* ---------------------------------------------------------
     Ações (delegação de eventos)
     --------------------------------------------------------- */
  const ACTIONS = {
    'logout': () => confirmar('Deseja sair do sistema?', () => sairPara('saiu'), { titulo: 'Sair', botao: 'Sair' }),
    'go-checkin': () => (location.hash = 'checkin'),
    'avisos-ativar': () => Avisos.ativar(),
    'avisos-testar': () => Avisos.testar(),
    'avisos-desativar': () => Avisos.desativar(),
    'room-status': d => formStatusQuarto(d.id),
    'room-set': d => alterarStatusQuarto(d.id, d.status),
    'checkin': d => fazerCheckin(d.id),
    'checkout': d => fazerCheckout(d.id),
    'res-new': () => formReserva(),
    'res-new-room': d => formReserva(null, { quartoId: d.id }),
    'res-edit': d => formReserva(d.id),
    'res-view': d => {
      const r = getReserva(d.id);
      if (ativa(r)) formReserva(d.id);
      else historicoHospede(r.hospedeId);
    },
    'res-cancel': d => cancelarReserva(d.id),
    'res-del': d => confirmar('Excluir este registro de reserva permanentemente? Os lançamentos financeiros já registrados serão mantidos.', () => {
      db.reservas = db.reservas.filter(r => r.id !== d.id); persist('Registro excluído.');
    }, { botao: 'Excluir' }),
    'ped-aprovar': d => aprovarPedido(d.id),
    'ped-ver': d => verPedido(d.id),
    'ped-recusar': d => {
      const p = getPedido(d.id);
      confirmar(`Recusar o pedido <b>${esc(p.codigo)}</b> de <b>${esc(p.hospede?.nome)}</b> (${fmtDate(p.inicio)} a ${fmtDate(p.fim)})? Avise o hóspede pelo WhatsApp.${pagoMP(p) ? ` <b>Este pedido já foi pago (${fmtMoney(p.mp.valor)}): faça a devolução no Mercado Pago.</b>` : ''}`, () => {
        Nuvem.marcarPedido(p.codigo, { status: 'recusado' })
          .then(() => toast(`Pedido ${p.codigo} recusado.`))
          .catch(err => toast('Não foi possível recusar: ' + Nuvem.mensagemErro(err), 'error'));
      }, { botao: 'Recusar pedido' });
    },
    'ped-resolver': d => {
      const p = getPedido(d.id);
      confirmar(`Marcar como resolvido o alerta do pedido <b>${esc(d.id)}</b>?<br><small>${esc(p?.alerta || '')}</small>`, () => {
        Nuvem.marcarPedido(d.id, { alertaResolvido: true })
          .then(() => toast('Alerta marcado como resolvido.'))
          .catch(err => toast('Não foi possível marcar: ' + Nuvem.mensagemErro(err), 'error'));
      }, { botao: 'Marcar como resolvido' });
    },
    'ped-del': d => confirmar(`Excluir o pedido <b>${esc(d.id)}</b> permanentemente? A reserva criada a partir dele (se houver) continua no sistema.`, () => {
      Nuvem.apagarPedido(d.id)
        .then(() => toast('Pedido excluído.'))
        .catch(err => toast('Não foi possível excluir: ' + Nuvem.mensagemErro(err), 'error'));
    }, { botao: 'Excluir' }),
    'tl-prev': () => { ui.tlOffset -= 7; render(); },
    'tl-next': () => { ui.tlOffset += 7; render(); },
    'tl-today': () => { ui.tlOffset = 0; render(); },
    'tl-new': d => {
      if (d.date < todayISO()) return toast('Não é possível criar reservas em datas passadas.', 'warn');
      formReserva(null, { quartoId: d.room, entrada: d.date });
    },
    'hosp-new': () => formHospede(),
    'hosp-edit': d => formHospede(d.id),
    'hosp-hist': d => historicoHospede(d.id),
    'hosp-del': d => {
      const h = getHospede(d.id);
      if (db.reservas.some(r => r.hospedeId === d.id && ativa(r)))
        return toast(`${h.nome} possui reserva ativa. Cancele ou finalize antes de excluir.`, 'error');
      confirmar(`Excluir o hóspede <b>${esc(h.nome)}</b>?`, () => { db.hospedes = db.hospedes.filter(x => x.id !== d.id); persist('Hóspede excluído.'); }, { botao: 'Excluir' });
    },
    'lanc-new': d => formLancamento(d.tipo),
    'lanc-del': d => confirmar('Excluir este lançamento?', () => { db.lancamentos = db.lancamentos.filter(l => l.id !== d.id); persist('Lançamento excluído.'); }, { botao: 'Excluir' }),
    'export-csv': () => exportarCSV(),
    'print': () => window.print(),
    'backup': () => {
      const slug = db.config.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pousada';
      baixar(`backup-${slug}-${todayISO()}.xlsx`, gerarBackupXlsx());
      toast('Backup baixado em planilha do Excel.');
    },
    'reset': () => confirmar('Substituir todos os dados atuais pelos dados de demonstração? <b>Esta ação não pode ser desfeita.</b>', () => {
      const cfg = db.config; db = seedDB(); db.config = cfg; persist('Dados de demonstração restaurados.');
    }, { botao: 'Restaurar' }),
    'zerar': () => confirmar('Apagar <b>todas</b> as reservas, hóspedes e lançamentos e começar do zero? Os quartos e seu acesso serão mantidos. <b>Esta ação não pode ser desfeita.</b>', () => {
      db.reservas = []; db.hospedes = []; db.lancamentos = [];
      db.quartos.forEach(q => (q.status = 'disponivel'));
      persist('Sistema zerado. Pronto para uso!');
    }, { botao: 'Apagar tudo' }),
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el || modalRoot.contains(el)) return;
    const fn = ACTIONS[el.dataset.action];
    if (fn) { e.preventDefault(); fn(el.dataset, el); }
  });

  // Filtros (sem perder o foco do campo de busca)
  const FILTERS = {
    resBusca: v => { ui.resBusca = v; $('#tbl').innerHTML = tabelaReservas(); },
    resStatus: v => { ui.resStatus = v; $('#tbl').innerHTML = tabelaReservas(); },
    pedStatus: v => { ui.pedStatus = v; $('#tbl').innerHTML = tabelaPedidos(); },
    hospBusca: v => { ui.hospBusca = v; $('#tbl').innerHTML = tabelaHospedes(); },
    finMes: v => { if (v) { ui.finMes = v; render(); } },
    finTipo: v => { ui.finTipo = v; render(); },
    relMes: v => { if (v) { ui.relMes = v; render(); } },
  };
  content.addEventListener('input', e => {
    const el = e.target.closest('[data-filter]');
    if (el && e.target.tagName === 'INPUT' && e.target.type === 'text') FILTERS[el.dataset.filter](el.value);
  });
  content.addEventListener('change', e => {
    const el = e.target.closest('[data-filter]');
    if (el && !(e.target.tagName === 'INPUT' && e.target.type === 'text')) FILTERS[el.dataset.filter](el.value);
    if (e.target.matches('[data-import]')) importarBackup(e.target);
  });

  // Formulários da página de configurações
  const FORMS = {
    pousada: d => {
      if (!d.nome.trim()) return toast('Informe o nome da pousada.', 'error');
      Object.assign(db.config, { nome: d.nome.trim(), responsavel: d.responsavel.trim(), horaCheckin: d.horaCheckin, horaCheckout: d.horaCheckout });
      persist('Dados da pousada salvos.');
    },
    acesso: async (d, form) => {
      const atual = Nuvem.dadosUsuario();
      if (!atual) return sairPara();
      const novoUser = Nuvem.normUsuario(d.usuario), novoEmail = d.email.trim();
      const mudouUser = novoUser !== Nuvem.normUsuario(atual.usuario);
      const mudouEmail = novoEmail.toLowerCase() !== String(atual.email).toLowerCase();
      const mudouSenha = !!(d.nova || d.conf);
      const erroU = Nuvem.validarUsuario(novoUser);
      if (erroU) return toast(erroU, 'error');
      if (!Nuvem.pareceEmail(novoEmail)) return toast('Informe um e-mail de recuperação válido.', 'error');
      if (!mudouUser && !mudouSenha && !mudouEmail) return toast('Nenhuma alteração para salvar.', 'warn');
      if (mudouSenha) {
        const erroS = Nuvem.validarSenha(d.nova, novoUser);
        if (erroS) return toast(erroS, 'error');
        if (d.nova !== d.conf) return toast('A confirmação não confere com a nova senha.', 'error');
      }
      if (!d.atual) return toast('Digite sua senha atual para confirmar a alteração.', 'error');
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Salvando…';
      try {
        const feito = await Nuvem.alterarAcesso({ senhaAtual: d.atual, usuario: mudouUser ? novoUser : null, senha: mudouSenha ? d.nova : null, email: mudouEmail ? novoEmail : null });
        render();
        openModal({
          title: 'Acesso atualizado',
          size: 'small',
          body: `<div class="success-icon">${icon('check')}</div>
            <p style="text-align:center;margin:0 0 12px;font-size:15px"><b>Alteração salva com sucesso!</b></p>
            <ul class="code-tips" style="margin-bottom:12px">
              ${feito.usuario ? `<li>Novo usuário: <b>${esc(feito.usuario)}</b></li>` : ''}
              ${feito.senha ? '<li>A nova senha já está valendo em todos os aparelhos. A senha anterior deixou de funcionar.</li>' : ''}
              ${feito.email ? `<li>Enviamos um link de confirmação para <b>${esc(feito.email)}</b>. O novo e-mail só passa a valer depois que você clicar no link. Em seguida, entre uma vez digitando o novo e-mail.</li>` : ''}
            </ul>
            <p class="muted" style="font-size:13px;line-height:1.6;margin:0">As alterações ficam gravadas no servidor e valem no computador e no celular.</p>`,
        });
      } catch (err) {
        toast(/invalid-credential|wrong-password/.test(err.code || '') ? 'Senha atual incorreta.' : Nuvem.mensagemErro(err), 'error');
      } finally {
        if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = 'Salvar alterações'; }
      }
    },
    quartos: d => {
      const novos = {};
      Object.entries(d).forEach(([k, v]) => { const [id, campo] = k.split('|'); (novos[id] = novos[id] || {})[campo] = v; });
      const numeros = Object.values(novos).map(q => q.numero.trim());
      if (numeros.some(n => !n)) return toast('Todos os quartos precisam de um nome.', 'error');
      if (new Set(numeros).size !== numeros.length) return toast('Há nomes de quarto repetidos.', 'error');
      db.quartos.forEach(q => {
        const n = novos[q.id]; if (!n) return;
        q.numero = n.numero.trim(); q.tipo = n.tipo; q.capacidade = Math.max(1, parseInt(n.capacidade) || 1); q.diaria = num(n.diaria);
      });
      sincronizarQuartosComSite(); // o que vem do site não muda por aqui
      persist('Quartos atualizados.');
    },
  };
  content.addEventListener('submit', e => {
    const fn = FORMS[e.target.dataset.form];
    if (fn) { e.preventDefault(); fn(Object.fromEntries(new FormData(e.target)), e.target); }
  });

  /* ---------------------------------------------------------
     Exportação / importação
     --------------------------------------------------------- */
  function baixar(nome, conteudo, tipo) {
    const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function exportarCSV() {
    const cel = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const linhas = [['Hóspede', 'Telefone', 'Quarto', 'Tipo', 'Entrada', 'Saída', 'Diárias', 'Pessoas', 'Diária', 'Valor', 'Status']];
    [...db.reservas].sort((a, b) => b.entrada.localeCompare(a.entrada)).forEach(r => {
      const q = getQuarto(r.quartoId), h = getHospede(r.hospedeId);
      linhas.push([h?.nome, h?.telefone, q?.numero, q?.tipo, fmtDate(r.entrada), fmtDate(r.saida), noites(r), r.pessoas,
        num(r.diaria).toFixed(2).replace('.', ','), valorReserva(r).toFixed(2).replace('.', ','), RES_STATUS[r.status].label]);
    });
    baixar(`reservas-${todayISO()}.csv`, '﻿' + linhas.map(l => l.map(cel).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
    toast('Planilha de reservas exportada.');
  }

  /* ---------- Backup em planilha Excel ----------
     As abas visíveis (Resumo, Quartos, Hóspedes, Reservas, Financeiro) são para leitura.
     A aba oculta "_sistema" guarda uma cópia exata dos dados, usada na restauração.
     Usuário e senha NÃO entram no backup. */
  const ABA_SISTEMA = '_sistema';
  const MARCA_BACKUP = 'POUSADA_BACKUP_V1';

  function gerarBackupXlsx() {
    const agora = new Date();
    const moeda = v => ({ v: Math.round(num(v) * 100) / 100, moeda: true });
    const soma = tipo => db.lancamentos.filter(l => l.tipo === tipo).reduce((s, l) => s + num(l.valor), 0);
    const porData = (a, b) => b.localeCompare(a);

    // cópia dos dados sem as credenciais, dividida em pedaços (limite de texto por célula no Excel)
    const copia = JSON.parse(JSON.stringify(db));
    delete copia.config.usuario;
    delete copia.config.senha;
    const json = JSON.stringify(copia);
    const pedacos = [];
    for (let i = 0; i < json.length;) {
      let fim = Math.min(i + 30000, json.length);
      const cc = json.charCodeAt(fim - 1);
      if (fim < json.length && cc >= 0xD800 && cc <= 0xDBFF) fim--; // não separar emojis ao meio
      pedacos.push([json.slice(i, fim)]);
      i = fim;
    }

    return Xlsx.gerarXlsx([
      {
        nome: 'Resumo', cabecalho: false, larguras: [28, 70],
        linhas: [
          [{ v: `Backup · ${db.config.nome}`, titulo: true }],
          [],
          ['Data do backup', `${fmtDate(toISO(agora))} às ${pad(agora.getHours())}:${pad(agora.getMinutes())}`],
          ['Quartos', db.quartos.length],
          ['Hóspedes cadastrados', db.hospedes.length],
          ['Reservas ativas', db.reservas.filter(ativa).length],
          ['Reservas no total', db.reservas.length],
          ['Total de receitas', moeda(soma('receita'))],
          ['Total de despesas', moeda(soma('despesa'))],
          ['Saldo', moeda(soma('receita') - soma('despesa'))],
          [],
          ['Como restaurar', 'No sistema, vá em Configurações → Restaurar backup e escolha este arquivo.'],
          ['Atenção', 'Alterações feitas nesta planilha NÃO são levadas para o sistema ao restaurar.'],
        ],
      },
      {
        nome: 'Quartos', larguras: [18, 14, 12, 14, 16],
        linhas: [['Quarto', 'Tipo', 'Capacidade', 'Diária', 'Status atual'],
          ...db.quartos.map(q => [q.numero, q.tipo, q.capacidade, moeda(q.diaria), ROOM_STATUS[q.status]?.label || q.status])],
      },
      {
        nome: 'Hóspedes', larguras: [28, 18, 18, 30, 22, 10, 40],
        linhas: [['Nome', 'CPF / Documento', 'Telefone', 'E-mail', 'Cidade', 'Estadias', 'Observações'],
          ...[...db.hospedes].sort((a, b) => a.nome.localeCompare(b.nome)).map(h => [h.nome, h.cpf, h.telefone, h.email, h.cidade,
            db.reservas.filter(r => r.hospedeId === h.id && r.status !== 'cancelada').length, h.obs])],
      },
      {
        nome: 'Reservas', larguras: [26, 18, 14, 12, 12, 9, 9, 13, 14, 13, 40],
        linhas: [['Hóspede', 'Telefone', 'Quarto', 'Entrada', 'Saída', 'Diárias', 'Pessoas', 'Diária', 'Valor total', 'Status', 'Observações'],
          ...[...db.reservas].sort((a, b) => porData(a.entrada, b.entrada)).map(r => {
            const q = getQuarto(r.quartoId), h = getHospede(r.hospedeId);
            return [h?.nome || '(removido)', h?.telefone, q?.numero, fmtDate(r.entrada), fmtDate(r.saida), noites(r), num(r.pessoas),
              moeda(r.diaria), moeda(valorReserva(r)), RES_STATUS[r.status]?.label || r.status, r.obs];
          })],
      },
      {
        nome: 'Financeiro', larguras: [12, 10, 42, 20, 18, 14],
        linhas: [['Data', 'Tipo', 'Descrição', 'Categoria', 'Pagamento', 'Valor'],
          ...[...db.lancamentos].sort((a, b) => porData(a.data, b.data)).map(l =>
            [fmtDate(l.data), l.tipo === 'receita' ? 'Receita' : 'Despesa', l.descricao, l.categoria, l.forma, moeda(l.valor)])],
      },
      { nome: ABA_SISTEMA, oculta: true, cabecalho: false, linhas: [[MARCA_BACKUP], ...pedacos] },
    ]);
  }

  async function lerArquivoBackup(file) {
    if (/\.json$/i.test(file.name)) return JSON.parse(await file.text()); // backups antigos
    const valores = await Xlsx.lerAbaXlsx(await file.arrayBuffer(), ABA_SISTEMA);
    if (!valores || valores[0] !== MARCA_BACKUP) throw new Error('Esta planilha não é um backup gerado pelo sistema.');
    return JSON.parse(valores.slice(1).join(''));
  }

  async function importarBackup(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    let data;
    try {
      data = await lerArquivoBackup(file);
      if (!data || !Array.isArray(data.quartos) || !Array.isArray(data.reservas) || !data.config) throw new Error('formato');
    } catch (err) {
      return toast(/^Esta planilha/.test(err.message) ? err.message : 'Arquivo de backup inválido ou corrompido.', 'error');
    }
    confirmar(`Restaurar o backup <b>${esc(file.name)}</b>? Os dados atuais serão substituídos. Seu usuário e senha atuais serão mantidos.`, () => {
      const novo = migrarDB({ hospedes: [], lancamentos: [], ...data });
      delete novo.config.usuario; // backups antigos (.json) traziam a senha em texto
      delete novo.config.senha;
      db = novo;
      persist('Backup restaurado com sucesso.');
    }, { botao: 'Restaurar', classe: 'primary' });
  }

  /* ---------------------------------------------------------
     Nuvem: sessão, inatividade, sincronização e inicialização
     --------------------------------------------------------- */
  function sairPara(motivo) {
    Nuvem.sair().finally(() => location.replace('index.html' + (motivo ? '?motivo=' + motivo : '')));
  }

  // Encerra a sessão após 30 minutos sem uso
  let ultimoToque = 0;
  ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(ev => document.addEventListener(ev, () => {
    const agora = Date.now();
    if (agora - ultimoToque > 15000 && !Nuvem.sessaoExpirada()) { ultimoToque = agora; Nuvem.marcarAtividade(); }
  }, { passive: true, capture: true }));
  setInterval(() => { if (db && Nuvem.sessaoExpirada()) sairPara('inatividade'); }, 15000);

  // Indicador de sincronização
  let salvando = 0;
  function statusSync(n = salvando) {
    salvando = n;
    const el = $('#sync');
    const off = !navigator.onLine;
    el.className = 'sync ' + (off ? 'off' : n ? 'busy' : 'ok');
    el.querySelector('span').textContent = off ? 'Sem internet' : n ? 'Salvando…' : 'Salvo na nuvem';
    el.title = off ? 'Sem conexão. As alterações serão enviadas quando a internet voltar — não feche o sistema.' : 'Situação da sincronização com a nuvem';
  }
  window.addEventListener('online', () => statusSync());
  window.addEventListener('offline', () => statusSync());
  window.addEventListener('beforeunload', e => { if (salvando) { e.preventDefault(); e.returnValue = ''; } });

  // Nuvem vazia (primeira vez): enviar os dados deste computador ou começar do zero
  function prepararNuvemVazia() {
    let local = null;
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) { const l = JSON.parse(raw); if (l && Array.isArray(l.quartos)) local = migrarDB(l); }
    } catch (e) { local = null; }
    const zero = () => {
      const b = seedDB();
      b.hospedes = []; b.reservas = []; b.lancamentos = [];
      b.quartos.forEach(q => (q.status = 'disponivel'));
      return b;
    };
    return new Promise(resolve => {
      openModal({
        title: 'Bem-vindo ao sistema online!',
        fixo: true,
        submitText: local ? 'Enviar dados deste computador' : 'Começar a usar',
        body: local
          ? `<p style="margin:0 0 12px;line-height:1.6">Encontramos dados salvos <b>neste computador</b>:</p>
             <div class="summary"><div><small>Hóspedes</small><b>${local.hospedes.length}</b></div><div><small>Reservas</small><b>${local.reservas.length}</b></div>
             <div><small>Lançamentos</small><b>${local.lancamentos.length}</b></div><div><small>Quartos</small><b>${local.quartos.map(q => esc(q.numero)).join(', ')}</b></div></div>
             <p style="line-height:1.6">Quer enviar esses dados para a nuvem? Assim eles aparecem também no celular.</p>
             <p class="muted" style="font-size:13px;line-height:1.6;margin:0">Se forem só os dados de exemplo, escolha <b>Começar do zero</b>: o sistema começa vazio, só com os 6 quartos.</p>`
          : `<p style="margin:0;line-height:1.6">O sistema vai começar vazio, só com os 6 quartos da pousada. Tudo o que você cadastrar fica salvo na nuvem e aparece em todos os aparelhos.</p>`,
        onOpen: form => {
          if (!local) return;
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'btn ghost'; b.textContent = 'Começar do zero';
          b.addEventListener('click', () => { closeModal(); resolve({ dados: zero(), enviouLocal: false }); });
          form.querySelector('.modal-foot').prepend(b);
        },
        onSubmit: () => { resolve(local ? { dados: local, enviouLocal: true } : { dados: zero(), enviouLocal: false }); },
      });
    });
  }

  async function iniciarApp() {
    const texto = $('#carregando-texto');
    if (!Nuvem.iniciar()) return location.replace('index.html');
    try {
      const u = await Nuvem.usuarioAtual();
      if (!u) return location.replace('index.html');
      if (Nuvem.sessaoExpirada()) return sairPara('inatividade');
      if (!(await Nuvem.ehDono(u.uid))) return sairPara();
      Nuvem.marcarAtividade();
      let dados = await Nuvem.carregarDados();
      // remove credenciais antigas que ficavam guardadas no navegador
      ['pousada_acesso_v1', 'pousada_tentativas', 'pousada_auth'].forEach(k => localStorage.removeItem(k));
      document.body.classList.remove('carregando');

      if (!dados.config) {
        const escolha = await prepararNuvemVazia();
        dados = escolha.dados;
        delete dados.config.usuario; delete dados.config.senha;
        dados.config.nome = dados.config.nome || NOME_POUSADA;
        db = dados;
        texto.textContent = 'Enviando dados para a nuvem…';
        document.body.classList.add('carregando');
        await Nuvem.salvar(db);
        if (escolha.enviouLocal) localStorage.removeItem(DB_KEY);
        document.body.classList.remove('carregando');
        toast(escolha.enviouLocal ? 'Dados enviados para a nuvem com sucesso!' : 'Tudo pronto! Bom trabalho.');
      } else {
        ['quartos', 'hospedes', 'reservas', 'lancamentos'].forEach(k => (dados[k] = dados[k] || []));
        const renomeou = corrigirNomesQuartos(dados);
        db = migrarDB(dados);
        if (renomeou) persist('Nomes dos quartos atualizados: Maion e Angorró.');
      }
      if (sincronizarQuartosComSite()) persist('Quartos atualizados conforme o site (nome, capacidade e diária).');
      ordenarQuartos();

      render();
      Avisos.verificar();
      Nuvem.aoMudarStatus(statusSync);
      Nuvem.ouvir((colecao, valor) => {
        if (colecao === 'config') db.config = valor; else db[colecao] = valor;
        if (colecao === 'quartos') ordenarQuartos();
        if (modalRoot.innerHTML) renderPendente = true; else render();
        if (colecao === 'reservas' || colecao === 'hospedes') { aprovarAutomaticos(); sincronizarCanais(); }
      });
      // Pedidos do site em tempo real; avisa quando chega um novo
      let vistos = null;
      Nuvem.ouvirExterno(dados => { externo = dados; sincronizarCanais(); });
      Nuvem.ouvirPedidos(lista => {
        pedidos = lista; pedidosErro = null; pedidosProntos = true;
        const chave = p => p.codigo + '|' + p.status + '|' + (alertaAberto(p) ? p.alerta : '');
        const novos = pedidosPendentes().filter(p => vistos && !vistos.has(chave(p)));
        vistos = new Set(lista.map(chave));
        novos.forEach(p => toast(alertaAberto(p) ? `Atenção no pedido ${p.codigo}: ${p.alerta}` : p.status === 'pago' ? `Pagamento do site com pendência: ${p.hospede?.nome || p.codigo}` : `Nova reserva pelo site: ${p.hospede?.nome || p.codigo}`, alertaAberto(p) ? 'warn' : 'ok'));
        if (modalRoot.innerHTML) renderPendente = true; else render();
        aprovarAutomaticos();
      }, err => { pedidosErro = err; pedidosProntos = true; render(); });
    } catch (err) {
      document.body.classList.add('carregando');
      texto.innerHTML = 'Não foi possível carregar os dados.<br><small>' + esc(Nuvem.mensagemErro(err)) + '</small><br><button class="btn primary" style="margin-top:14px" onclick="location.reload()">Tentar novamente</button>';
    }
  }

  iniciarApp();
})();
