/* =========================================================
   Camada de dados (localStorage) + utilitários compartilhados
   ========================================================= */
const DB_KEY = 'pousada_db_v1';

/* ---------- Datas (sempre no formato ISO local: AAAA-MM-DD) ---------- */
function pad(n) { return String(n).padStart(2, '0'); }
function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseISO(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function todayISO() { return toISO(new Date()); }
function addDays(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
function addMonths(ym, n) { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
function diffDays(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

/* ---------- Identidade da pousada ---------- */
const NOME_POUSADA = 'Pousada Praia Mar';
// Nomes numerados, iguais aos do site (o painel também copia o nome do js/config.js do site)
const NOMES_QUARTOS = { q1: 'Suíte 03 · Baixú', q2: 'Suíte 04 · Auê', q3: 'Quarto 01 · Maion', q4: 'Suíte 05 · Hayô', q5: 'Suíte 06 · Hahâu', q6: 'Suíte 02 · Angorró' };
// Grafias usadas antes de alinhar os nomes com o site
const NOMES_ANTIGOS = { q3: 'Maian', q6: 'Angorô' };
// id do quarto no site (js/config.js do site) -> id do quarto no painel
const QUARTO_DO_SITE = { baixu: 'q1', aue: 'q2', maion: 'q3', hayo: 'q4', hahau: 'q5', angoro: 'q6' };

/* ---------- Tipos de quarto ---------- */
const TIPOS_QUARTO = { 'Standard': 'STD', 'Luxo': 'LUX', 'Suíte': 'SUI', 'Família': 'FAM' };

/* Sessão e credenciais: ver js/auth.js */

/* ---------- Persistência ---------- */
function loadDB() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const db = JSON.parse(raw);
      if (db && Array.isArray(db.quartos)) return migrarDB(db);
    }
  } catch (e) { console.warn('Banco corrompido, recriando.', e); }
  const db = seedDB();
  saveDB(db);
  return db;
}
/* Atualiza bancos salvos por versões anteriores do sistema */
function migrarDB(db) {
  if ((db.versao || 1) < 2) {
    // v2: quartos passam a ter nomes em vez de números + nome da pousada
    const antigos = { q1: '101', q2: '102', q3: '103', q4: '104', q5: '105', q6: '106' };
    db.quartos.forEach(q => {
      const novo = NOMES_QUARTOS[q.id];
      if (!novo || q.numero !== antigos[q.id]) return;
      (db.lancamentos || []).forEach(l => { if (l.descricao) l.descricao = l.descricao.replace('Quarto ' + q.numero, 'Quarto ' + novo); });
      q.numero = novo;
    });
    if (db.config && db.config.nome === 'Pousada Boa Vista') db.config.nome = NOME_POUSADA;
    db.versao = 2;
    saveDB(db);
  }
  corrigirNomesQuartos(db);
  return db;
}
/* Troca a grafia antiga dos quartos (Maian, Angorô) pela do site (Maion, Angorró).
   Devolve true se algo mudou, para o chamador salvar. */
function corrigirNomesQuartos(db) {
  let mudou = false;
  (db.quartos || []).forEach(q => {
    const novo = NOMES_QUARTOS[q.id];
    if (!NOMES_ANTIGOS[q.id] || q.numero !== NOMES_ANTIGOS[q.id]) return;
    (db.lancamentos || []).forEach(l => { if (l.descricao) l.descricao = l.descricao.replace('Quarto ' + q.numero, 'Quarto ' + novo); });
    q.numero = novo;
    mudou = true;
  });
  return mudou;
}
function saveDB(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }

/* ---------- Dados de demonstração ---------- */
function seedDB() {
  const t = todayISO();
  const d = n => addDays(t, n);

  const quartos = [
    // obs.: o campo "numero" guarda o NOME do quarto (identificação exibida no sistema)
    { id: 'q1', numero: NOMES_QUARTOS.q1, tipo: 'Standard', capacidade: 2, diaria: 180, status: 'ocupado' },
    { id: 'q2', numero: NOMES_QUARTOS.q2, tipo: 'Standard', capacidade: 2, diaria: 180, status: 'disponivel' },
    { id: 'q3', numero: NOMES_QUARTOS.q3, tipo: 'Standard', capacidade: 3, diaria: 210, status: 'limpeza' },
    { id: 'q4', numero: NOMES_QUARTOS.q4, tipo: 'Luxo', capacidade: 3, diaria: 280, status: 'ocupado' },
    { id: 'q5', numero: NOMES_QUARTOS.q5, tipo: 'Luxo', capacidade: 4, diaria: 320, status: 'disponivel' },
    { id: 'q6', numero: NOMES_QUARTOS.q6, tipo: 'Suíte', capacidade: 4, diaria: 420, status: 'ocupado' },
  ];

  const nomes = [
    ['h1', 'João Silva', 'São Paulo/SP'], ['h2', 'Ana Pereira', 'Belo Horizonte/MG'], ['h3', 'Carlos Lima', 'Curitiba/PR'],
    ['h4', 'Mariana Costa', 'Rio de Janeiro/RJ'], ['h5', 'Pedro Almeida', 'Campinas/SP'], ['h6', 'Juliana Rocha', 'Goiânia/GO'],
    ['h7', 'Roberto Santos', 'Salvador/BA'], ['h8', 'Fernanda Oliveira', 'Brasília/DF'], ['h9', 'Lucas Martins', 'Florianópolis/SC'],
    ['h10', 'Patrícia Souza', 'Vitória/ES'],
  ];
  const hospedes = nomes.map(([id, nome, cidade], i) => ({
    id, nome, cidade,
    cpf: `${pad(i + 1)}${i + 3}.${400 + i * 37}.${210 + i * 53}-${pad((i * 17) % 100)}`,
    telefone: `(11) 9${8000 + i * 113}-${pad(10 + i * 7)}${pad(30 + i)}`,
    email: nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(' ', '.') + '@email.com',
    obs: '',
    criadoEm: d(-200 + i * 10),
  }));

  const R = (id, hospedeId, quartoId, entrada, saida, status, hora, pessoas, extra = {}) => {
    const q = quartos.find(x => x.id === quartoId);
    return { id, hospedeId, quartoId, entrada, saida, status, hora, pessoas, diaria: q.diaria, obs: '', criadoEm: addDays(entrada, -10), ...extra };
  };

  const reservas = [
    R('r1', 'h5', 'q1', d(-2), d(1), 'checkin', '15:00', 2),
    R('r2', 'h4', 'q4', d(-2), d(0), 'checkin', '14:00', 2),
    R('r3', 'h1', 'q2', d(0), d(3), 'reservada', '14:00', 2),
    R('r4', 'h2', 'q5', d(0), d(2), 'reservada', '16:00', 3),
    R('r5', 'h3', 'q3', d(0), d(4), 'reservada', '18:00', 2),
    R('r6', 'h6', 'q6', d(-3), d(2), 'checkin', '13:00', 4),
    R('r7', 'h7', 'q3', d(-4), d(0), 'checkout', '14:00', 2),
    R('r8', 'h8', 'q2', d(5), d(8), 'reservada', '14:00', 2),
    R('r9', 'h9', 'q4', d(3), d(6), 'reservada', '17:00', 2),
    R('r10', 'h10', 'q6', d(6), d(10), 'reservada', '15:00', 3),
  ];

  const lancamentos = [];
  const pagto = ['PIX', 'Cartão de crédito', 'Dinheiro', 'Cartão de débito'];

  // Check-out de hoje já pago
  const r7 = reservas.find(r => r.id === 'r7');
  r7.valorFinal = 4 * r7.diaria;
  lancamentos.push({ id: uid(), data: t, tipo: 'receita', categoria: 'Hospedagem', descricao: `Hospedagem Roberto Santos - Quarto ${NOMES_QUARTOS.q3}`, valor: r7.valorFinal, forma: 'PIX', reservaId: 'r7' });

  // Histórico dos últimos 5 meses (gerado de forma determinística)
  let seed = 7;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  let n = 100;
  for (let m = 1; m <= 5; m++) {
    const base = addDays(t, -30 * m - 8);
    quartos.forEach((q, qi) => {
      let cursor = addDays(base, Math.floor(rnd() * 3));
      const qtd = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < qtd; k++) {
        const nts = 2 + Math.floor(rnd() * 4);
        const entrada = cursor, saida = addDays(cursor, nts);
        if (diffDays(saida, d(-6)) < 0) break;
        const h = hospedes[Math.floor(rnd() * hospedes.length)];
        const r = R('r' + (n++), h.id, q.id, entrada, saida, 'checkout', '14:00', 2);
        r.valorFinal = nts * q.diaria;
        reservas.push(r);
        lancamentos.push({ id: uid(), data: saida, tipo: 'receita', categoria: 'Hospedagem', descricao: `Hospedagem ${h.nome} - Quarto ${q.numero}`, valor: r.valorFinal, forma: pagto[(qi + k) % 4], reservaId: r.id });
        cursor = addDays(saida, 1 + Math.floor(rnd() * 3));
      }
    });
  }

  // Despesas fixas mensais
  const despesas = [
    ['Energia elétrica', 'Energia', 480], ['Água', 'Água', 190], ['Internet', 'Internet', 129.9],
    ['Lavanderia - enxoval', 'Lavanderia', 340], ['Compras café da manhã', 'Alimentação', 860], ['Produtos de limpeza', 'Limpeza', 160],
  ];
  const ymNow = t.slice(0, 7);
  for (let m = 0; m <= 5; m++) {
    const ym = addMonths(ymNow, -m);
    despesas.forEach(([desc, cat, v], i) => {
      const data = `${ym}-${pad(Math.min(5 + i * 3, 28))}`;
      if (data > t) return;
      lancamentos.push({ id: uid(), data, tipo: 'despesa', categoria: cat, descricao: desc, valor: Math.round(v * (0.9 + rnd() * 0.25) * 100) / 100, forma: i % 2 ? 'PIX' : 'Transferência' });
    });
  }

  return {
    versao: 2,
    config: { nome: NOME_POUSADA, responsavel: 'Administrador', horaCheckin: '14:00', horaCheckout: '12:00' },
    quartos, hospedes, reservas, lancamentos,
  };
}
