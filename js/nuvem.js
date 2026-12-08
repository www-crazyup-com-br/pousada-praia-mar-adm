/* =========================================================
   Nuvem (Firebase): login e sincronização dos dados entre aparelhos
   - Login com usuário OU e-mail + senha (Firebase Authentication)
   - Recuperação de senha por e-mail
   - Dados no Cloud Firestore, sincronizados em tempo real
   - Sessão encerrada ao fechar o navegador ou após 30 min sem uso
   ========================================================= */
const SESSAO_MAX_INATIVO_MIN = 30;
const ATIVIDADE_KEY = 'pousada_ultima_atividade';

const Nuvem = (() => {
  const COLECOES = ['quartos', 'hospedes', 'reservas', 'lancamentos'];
  let auth = null, fs = null;
  let cache = null;          // último estado conhecido no servidor (para enviar só o que mudou)
  let pendentes = 0;
  const ouvintesStatus = [];

  /* ---------- ambiente de testes local (simulador do Firebase) ---------- */
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (local && new URLSearchParams(location.search).has('emulador')) sessionStorage.setItem('pousada_emulador', '1');
  const emulador = local && sessionStorage.getItem('pousada_emulador') === '1';

  function configurado() {
    return emulador || !!(typeof FIREBASE_CONFIG === 'object' && FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey);
  }

  function iniciar() {
    if (auth) return true;
    if (!configurado() || typeof firebase === 'undefined') return false;
    const cfg = emulador ? { apiKey: 'demo-key', authDomain: 'demo-pousada.firebaseapp.com', projectId: 'demo-pousada' } : FIREBASE_CONFIG;
    firebase.initializeApp(cfg);
    auth = firebase.auth();
    fs = firebase.firestore();
    auth.languageCode = 'pt';
    if (emulador) {
      auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true });
      fs.useEmulator('127.0.0.1', 8080);
    }
    return true;
  }

  /* ---------- erros com mensagens em português ---------- */
  function erro(code) { const e = new Error(code); e.code = code; return e; }
  function mensagemErro(e) {
    const c = (e && (e.code || e.message)) || '';
    if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'Usuário ou senha inválidos.';
    if (/too-many-requests/.test(c)) return 'Muitas tentativas incorretas. Por segurança, o acesso foi bloqueado por alguns minutos. Tente mais tarde ou use "Esqueci minha senha".';
    if (/network-request-failed|unavailable/.test(c)) return 'Sem conexão com a internet. Verifique a rede e tente novamente.';
    if (/email-already-in-use/.test(c)) return 'Este e-mail já está cadastrado.';
    if (/invalid-email/.test(c)) return 'E-mail inválido.';
    if (/weak-password|password-does-not-meet/.test(c)) return 'Senha fraca. Use pelo menos 8 caracteres, com letras e números.';
    if (/requires-recent-login/.test(c)) return 'Por segurança, saia e entre novamente antes de fazer esta alteração.';
    if (/sem-permissao|permission-denied/.test(c)) return 'Este usuário não tem permissão para acessar o sistema.';
    if (/ja-configurado/.test(c)) return 'O acesso do administrador já foi criado. Faça login.';
    if (/usuario-em-uso/.test(c)) return 'Este nome de usuário já está em uso.';
    if (/operation-not-supported|unauthorized-domain/.test(c)) return 'Este endereço não está autorizado. Abra o sistema pelo link oficial (GitHub Pages).';
    return 'Ocorreu um erro: ' + c;
  }

  /* ---------- validações ---------- */
  const normUsuario = u => String(u || '').trim().toLowerCase();
  const pareceEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());
  function validarUsuario(u) {
    u = normUsuario(u);
    if (u.length < 3) return 'O usuário deve ter pelo menos 3 caracteres.';
    if (u.length > 30) return 'O usuário deve ter no máximo 30 caracteres.';
    if (!/^[a-z0-9._-]+$/.test(u)) return 'Use no usuário apenas letras sem acento, números, ponto, hífen ou sublinhado (sem espaços).';
    return '';
  }
  function validarSenha(s, usuario = '') {
    s = String(s || '');
    if (s.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
    if (!/[A-Za-zÀ-ÿ]/.test(s) || !/\d/.test(s)) return 'A senha deve conter letras e números.';
    if (usuario && s.toLowerCase().includes(normUsuario(usuario))) return 'A senha não pode conter o nome de usuário.';
    if (/^(.)\1+$/.test(s) || /^(12345678|password|senha123|admin123)/i.test(s)) return 'Essa senha é muito fácil de adivinhar.';
    return '';
  }
  function forcaSenha(s) {
    let p = 0;
    if (s.length >= 8) p++;
    if (s.length >= 12) p++;
    if (/[a-z]/.test(s) && /[A-Z]/.test(s)) p++;
    if (/\d/.test(s)) p++;
    if (/[^A-Za-z0-9]/.test(s)) p++;
    return Math.min(4, p);
  }
  function mascararEmail(email) {
    const [n, d] = String(email).split('@');
    if (!d) return email;
    return (n.length <= 2 ? n[0] + '*' : n.slice(0, 2) + '*'.repeat(Math.max(1, n.length - 2))) + '@' + d;
  }

  /* ---------- sessão ---------- */
  function usuarioAtual() {
    return new Promise(res => { const un = auth.onAuthStateChanged(u => { un(); res(u); }); });
  }
  function marcarAtividade() { sessionStorage.setItem(ATIVIDADE_KEY, String(Date.now())); }
  function sessaoExpirada() {
    const t = +sessionStorage.getItem(ATIVIDADE_KEY) || 0;
    return !t || Date.now() - t > SESSAO_MAX_INATIVO_MIN * 60000;
  }
  async function ehDono(uid) {
    const d = await fs.doc('sistema/acesso').get();
    return d.exists && d.data().dono === uid;
  }
  async function sistemaCriado() { return (await fs.doc('sistema/acesso').get()).exists; }

  async function emailDoLogin(login) {
    login = String(login || '').trim();
    if (pareceEmail(login)) return login;
    const nome = normUsuario(login);
    if (validarUsuario(nome)) return null;
    const d = await fs.doc('usuarios/' + nome).get();
    return d.exists ? d.data().email : null;
  }

  async function entrar(login, senha) {
    await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
    const email = await emailDoLogin(login);
    if (!email) throw erro('auth/invalid-credential');
    const cred = await auth.signInWithEmailAndPassword(email, senha);
    if (!(await ehDono(cred.user.uid))) { await auth.signOut(); throw erro('sem-permissao'); }
    // Se o e-mail foi trocado (após confirmação), atualiza o vínculo usuário -> e-mail
    const nome = normUsuario(cred.user.displayName);
    if (nome && !validarUsuario(nome)) {
      const ref = fs.doc('usuarios/' + nome);
      const d = await ref.get();
      if (!d.exists || d.data().email !== cred.user.email) await ref.set({ email: cred.user.email, uid: cred.user.uid });
    }
    marcarAtividade();
    return cred.user;
  }

  async function criarAdministrador(usuario, email, senha) {
    if (await sistemaCriado()) throw erro('ja-configurado');
    const nome = normUsuario(usuario);
    if ((await fs.doc('usuarios/' + nome).get()).exists) throw erro('usuario-em-uso');
    await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
    let cred;
    try { cred = await auth.createUserWithEmailAndPassword(email.trim(), senha); }
    catch (e) {
      // conta criada numa tentativa anterior que não terminou: entra com ela e conclui
      if (/email-already-in-use/.test(e.code)) cred = await auth.signInWithEmailAndPassword(email.trim(), senha);
      else throw e;
    }
    const u = cred.user;
    await fs.doc('sistema/acesso').set({ dono: u.uid, criadoEm: firebase.firestore.FieldValue.serverTimestamp() });
    await fs.doc('usuarios/' + nome).set({ email: u.email, uid: u.uid });
    await u.updateProfile({ displayName: nome });
    marcarAtividade();
    return u;
  }

  async function enviarRecuperacao(login) {
    const email = await emailDoLogin(login);
    if (email) await auth.sendPasswordResetEmail(email);
    return email; // null = usuário não encontrado
  }

  async function sair() {
    sessionStorage.removeItem(ATIVIDADE_KEY);
    cache = null;
    try { await auth.signOut(); } catch (e) { /* ignora */ }
  }

  function dadosUsuario() {
    const u = auth && auth.currentUser;
    return u ? { usuario: u.displayName || '', email: u.email, uid: u.uid } : null;
  }

  async function reautenticar(senhaAtual) {
    const u = auth.currentUser;
    await u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, senhaAtual));
  }

  // Altera usuário, senha e/ou e-mail. Exige a senha atual.
  async function alterarAcesso({ senhaAtual, usuario, senha, email }) {
    const u = auth.currentUser;
    await reautenticar(senhaAtual);
    const feito = {};
    if (usuario && normUsuario(usuario) !== normUsuario(u.displayName)) {
      const novo = normUsuario(usuario), antigo = normUsuario(u.displayName);
      const ref = fs.doc('usuarios/' + novo);
      const d = await ref.get();
      if (d.exists && d.data().uid !== u.uid) throw erro('usuario-em-uso');
      await ref.set({ email: u.email, uid: u.uid });
      if (antigo && antigo !== novo) await fs.doc('usuarios/' + antigo).delete().catch(() => {});
      await u.updateProfile({ displayName: novo });
      feito.usuario = novo;
    }
    if (senha) { await u.updatePassword(senha); feito.senha = true; }
    if (email && email.trim().toLowerCase() !== u.email.toLowerCase()) {
      await u.verifyBeforeUpdateEmail(email.trim());
      feito.email = email.trim();
    }
    return feito;
  }

  /* ---------- dados ---------- */
  const limpar = o => JSON.parse(JSON.stringify(o));
  // JSON com as chaves em ordem alfabética (o Firestore não preserva a ordem dos campos)
  const estavel = o => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, key) => ((a[key] = v[key]), a), {}) : v));
  function lembrar(db) {
    cache = { config: estavel(db.config || null) };
    COLECOES.forEach(c => (cache[c] = new Map((db[c] || []).map(o => [o.id, estavel(o)]))));
  }

  async function carregarDados() {
    const db = { versao: 3, config: null };
    const [cfg, ...snaps] = await Promise.all([fs.doc('config/geral').get(), ...COLECOES.map(c => fs.collection(c).get())]);
    db.config = cfg.exists ? cfg.data() : null;
    COLECOES.forEach((c, i) => (db[c] = snaps[i].docs.map(d => d.data())));
    lembrar(db);
    return db;
  }

  function avisarStatus() { ouvintesStatus.forEach(fn => fn(pendentes)); }
  function aoMudarStatus(fn) { ouvintesStatus.push(fn); fn(pendentes); }

  // Envia apenas o que mudou desde o último estado conhecido
  async function salvar(db) {
    if (!cache) lembrar({ config: null });
    const ops = [];
    COLECOES.forEach(c => {
      const atual = new Map((db[c] || []).map(o => [o.id, o]));
      atual.forEach((o, id) => { if (cache[c].get(id) !== estavel(o)) ops.push({ t: 'set', ref: fs.collection(c).doc(id), dado: limpar(o) }); });
      cache[c].forEach((_, id) => { if (!atual.has(id)) ops.push({ t: 'del', ref: fs.collection(c).doc(id) }); });
    });
    if (estavel(db.config) !== cache.config) ops.push({ t: 'set', ref: fs.doc('config/geral'), dado: limpar(db.config) });
    if (!ops.length) return;
    lembrar(db);
    pendentes++; avisarStatus();
    try {
      for (let i = 0; i < ops.length; i += 450) {
        const lote = fs.batch();
        ops.slice(i, i + 450).forEach(op => (op.t === 'set' ? lote.set(op.ref, op.dado) : lote.delete(op.ref)));
        await lote.commit();
      }
    } finally { pendentes--; avisarStatus(); }
  }

  // Recebe em tempo real as alterações feitas em outros aparelhos
  function ouvir(aoMudar) {
    const cancelar = [];
    COLECOES.forEach(c => cancelar.push(fs.collection(c).onSnapshot(snap => {
      if (snap.metadata.hasPendingWrites || !cache) return;
      const lista = snap.docs.map(d => d.data());
      const novo = new Map(lista.map(o => [o.id, estavel(o)]));
      const antigo = cache[c];
      const igual = novo.size === antigo.size && [...novo].every(([k, v]) => antigo.get(k) === v);
      if (igual) return;
      cache[c] = novo;
      aoMudar(c, lista);
    }, () => {})));
    cancelar.push(fs.doc('config/geral').onSnapshot(d => {
      if (d.metadata.hasPendingWrites || !cache || !d.exists) return;
      const j = estavel(d.data());
      if (j === cache.config) return;
      cache.config = j;
      aoMudar('config', d.data());
    }, () => {}));
    return () => cancelar.forEach(fn => fn());
  }

  /* ---------- pedidos de reserva feitos pelo site (coleção pedidos_site) ---------- */
  function ouvirPedidos(aoMudar, aoErro) {
    return fs.collection('pedidos_site').onSnapshot(
      snap => aoMudar(snap.docs.map(d => ({ ...d.data(), codigo: d.id }))),
      err => aoErro && aoErro(err));
  }
  const marcarPedido = (codigo, campos) =>
    fs.doc('pedidos_site/' + codigo).update({ ...campos, tratadoEm: firebase.firestore.FieldValue.serverTimestamp() });
  const apagarPedido = codigo => fs.doc('pedidos_site/' + codigo).delete();

  /* Aprova um pedido do site num único passo (transação): grava a reserva, o hóspede novo
     (se houver), o lançamento no financeiro e marca o pedido como aprovado. Se o pedido já
     foi aprovado em outro aparelho, ou mudou de situação, não grava nada e devolve false.
     Assim nunca nascem duas reservas do mesmo pedido. */
  function aprovarPedidoNaNuvem(codigo, { reserva, hospede, lancamento, permitidos, campos = {} }) {
    const ref = fs.doc('pedidos_site/' + codigo);
    return fs.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('Este pedido não existe mais.');
      const p = snap.data();
      if (!permitidos.includes(p.status) || p.reservaId) return false;
      if (hospede) tx.set(fs.collection('hospedes').doc(hospede.id), limpar(hospede));
      tx.set(fs.collection('reservas').doc(reserva.id), limpar(reserva));
      if (lancamento) tx.set(fs.collection('lancamentos').doc(lancamento.id), limpar(lancamento));
      tx.update(ref, { ...campos, status: 'aprovado', reservaId: reserva.id, tratadoEm: firebase.firestore.FieldValue.serverTimestamp() });
      return true;
    });
  }

  // Datas ocupadas (só quarto + datas) que o calendário do site lê
  const publicarOcupacao = ocupado =>
    fs.doc('publico/ocupacao').set({ ocupado, atualizadoEm: firebase.firestore.FieldValue.serverTimestamp() });

  /* Cancela uma reserva num único passo: arquiva a reserva, tira os lançamentos dela do
     financeiro (e grava a retenção, se houver) e marca o pedido do site como cancelado. */
  // Gravado como transação (e não em lote): assim todos os aparelhos, inclusive este,
  // recebem a mudança do servidor e a tela, o calendário e as datas do site se atualizam.
  function cancelarReservaNaNuvem({ reserva, apagar = [], novo = null, pedido = null }) {
    return fs.runTransaction(async tx => {
      const refPedido = pedido ? fs.doc('pedidos_site/' + pedido.codigo) : null;
      const snapPedido = refPedido ? await tx.get(refPedido) : null; // leituras antes das gravações
      tx.set(fs.collection('reservas').doc(reserva.id), limpar(reserva));
      apagar.forEach(id => tx.delete(fs.collection('lancamentos').doc(id)));
      if (novo) tx.set(fs.collection('lancamentos').doc(novo.id), limpar(novo));
      if (snapPedido && snapPedido.exists) tx.update(refPedido, { ...pedido.campos, tratadoEm: firebase.firestore.FieldValue.serverTimestamp() });
    });
  }
  // Datas do Booking e do Expedia lidas pelo servidor de pagamento (publico/externo), em tempo real
  const ouvirExterno = (aoMudar) => fs.doc('publico/externo').onSnapshot(d => aoMudar(d.exists ? d.data() : null), () => {});
  /* Grava uma reserva vinda do Booking ou do Expedia. Transação, com id fixo por reserva do canal:
     se outro aparelho já criou, não cria de novo ("criar" só grava se não existir). */
  function gravarReservaExterna({ reserva, hospede = null, criar = false }) {
    const ref = fs.collection('reservas').doc(reserva.id);
    const refH = hospede ? fs.collection('hospedes').doc(hospede.id) : null;
    return fs.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const snapH = refH ? await tx.get(refH) : null;
      if (criar && snap.exists) return false;
      if (refH && !snapH.exists) tx.set(refH, limpar(hospede));
      tx.set(ref, limpar(reserva));
      return true;
    });
  }
  /* ---------- avisos no celular/computador (avisos_push): um documento por aparelho ----------
     Guarda o endereço que o navegador deu para receber avisos; o servidor de pagamento lê
     esta lista quando uma reserva é paga. */
  const salvarAparelhoAviso = (id, dados) =>
    fs.doc('avisos_push/' + id).set({ ...dados, criadoEm: firebase.firestore.FieldValue.serverTimestamp() });
  const apagarAparelhoAviso = id => fs.doc('avisos_push/' + id).delete();
  const aparelhoAvisoExiste = id => fs.doc('avisos_push/' + id).get().then(d => d.exists);

  // Comprovante de login do administrador, para o servidor de pagamento conferir quem pede a devolução
  const tokenAdmin = () => (auth && auth.currentUser ? auth.currentUser.getIdToken() : Promise.reject(new Error('Sua sessão expirou. Entre de novo.')));

  return {
    ouvirPedidos, marcarPedido, apagarPedido, publicarOcupacao, aprovarPedidoNaNuvem, cancelarReservaNaNuvem, tokenAdmin, ouvirExterno, gravarReservaExterna,
    salvarAparelhoAviso, apagarAparelhoAviso, aparelhoAvisoExiste,
    configurado, iniciar, mensagemErro, validarUsuario, validarSenha, forcaSenha, mascararEmail, pareceEmail, normUsuario,
    usuarioAtual, ehDono, sistemaCriado, entrar, criarAdministrador, enviarRecuperacao, sair, dadosUsuario, alterarAcesso,
    marcarAtividade, sessaoExpirada, carregarDados, salvar, ouvir, aoMudarStatus, emulador,
  };
})();
