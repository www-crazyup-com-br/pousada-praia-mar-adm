/* =========================================================
   Segurança de acesso
   - Sem senha padrão: no primeiro acesso o administrador cria usuário e senha
   - Senha e código de recuperação guardados apenas como hash PBKDF2-SHA256
     (600.000 iterações + salt aleatório). A senha nunca é gravada em texto.
   - Bloqueio progressivo após tentativas erradas
   - Sessão encerrada ao fechar o navegador ou após 30 min sem uso
   - Recuperação de acesso por código de recuperação (gerado uma única vez)
   ========================================================= */
const ACESSO_KEY = 'pousada_acesso_v1';     // credenciais (hash)
const TENTATIVAS_KEY = 'pousada_tentativas';
const SESSAO_KEY = 'pousada_sessao';
const SESSAO_LEGADA_KEY = 'pousada_auth';   // formato antigo (descontinuado)
const SESSAO_MAX_INATIVO_MIN = 30;
const PBKDF2_ITER = 600000;
const MAX_TENTATIVAS = 5;

const Auth = (() => {
  const enc = new TextEncoder();
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));

  function disponivel() { return !!(window.crypto && crypto.subtle); }

  async function derivar(segredo, salt, iter) {
    const chave = await crypto.subtle.importKey('raw', enc.encode(segredo), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: iter }, chave, 256);
    return b64(bits);
  }
  async function novoHash(segredo) {
    const salt = b64(aleatorio(16));
    return { salt, iter: PBKDF2_ITER, hash: await derivar(segredo, salt, PBKDF2_ITER) };
  }
  async function confere(segredo, h) {
    if (!h) return false;
    const calc = await derivar(segredo, h.salt, h.iter);
    if (calc.length !== h.hash.length) return false;
    let r = 0;
    for (let i = 0; i < calc.length; i++) r |= calc.charCodeAt(i) ^ h.hash.charCodeAt(i);
    return r === 0;
  }

  /* ---------- armazenamento ---------- */
  function ler() { try { return JSON.parse(localStorage.getItem(ACESSO_KEY)) || null; } catch (e) { return null; } }
  function gravar(c) { c.atualizadoEm = new Date().toISOString(); localStorage.setItem(ACESSO_KEY, JSON.stringify(c)); }
  const configurado = () => !!(ler()?.senha?.hash);
  const usuario = () => ler()?.usuario || '';
  const temRecuperacao = () => !!(ler()?.recuperacao?.hash);
  const atualizadoEm = () => ler()?.atualizadoEm || null;

  /* ---------- código de recuperação: XXXX-XXXX-XXXX-XXXX (80 bits) ---------- */
  const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function gerarCodigo() {
    const b = aleatorio(16);
    let s = '';
    for (let i = 0; i < 16; i++) { s += ALFABETO[b[i] % 32]; if (i % 4 === 3 && i < 15) s += '-'; }
    return s;
  }
  const normalizarCodigo = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  /* ---------- validações ---------- */
  function validarUsuario(u) {
    u = String(u || '').trim();
    if (u.length < 3) return 'O usuário deve ter pelo menos 3 caracteres.';
    if (/\s/.test(u)) return 'O usuário não pode conter espaços.';
    return '';
  }
  function validarSenha(s, usuarioAtual = '') {
    s = String(s || '');
    if (s.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
    if (!/[A-Za-zÀ-ÿ]/.test(s) || !/\d/.test(s)) return 'A senha deve conter letras e números.';
    if (usuarioAtual && s.toLowerCase().includes(usuarioAtual.toLowerCase())) return 'A senha não pode conter o nome de usuário.';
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
    return Math.min(4, p); // 0..4
  }

  /* ---------- operações ---------- */
  async function criarAcesso(user, senha) {
    const codigo = gerarCodigo();
    gravar({ v: 1, usuario: user.trim(), senha: await novoHash(senha), recuperacao: await novoHash(normalizarCodigo(codigo)), criadoEm: new Date().toISOString() });
    return codigo;
  }
  async function verificarLogin(user, senha) {
    const c = ler();
    if (!c) return false;
    const senhaOk = await confere(senha, c.senha); // sempre calcula (mesmo tempo de resposta)
    return senhaOk && String(user).trim().toLowerCase() === c.usuario.toLowerCase();
  }
  async function verificarSenha(senha) { return confere(senha, ler()?.senha); }
  async function verificarCodigo(codigo) { return confere(normalizarCodigo(codigo), ler()?.recuperacao); }
  async function alterar({ usuario: novoUser, senha: novaSenha }) {
    const c = ler();
    if (novoUser) c.usuario = novoUser.trim();
    if (novaSenha) c.senha = await novoHash(novaSenha);
    gravar(c);
  }
  async function novoCodigo() {
    const c = ler();
    const codigo = gerarCodigo();
    c.recuperacao = await novoHash(normalizarCodigo(codigo));
    gravar(c);
    return codigo;
  }

  /* ---------- bloqueio por tentativas ---------- */
  function lerTentativas() { try { return JSON.parse(localStorage.getItem(TENTATIVAS_KEY)) || {}; } catch (e) { return {}; } }
  function bloqueadoAte() { const t = lerTentativas(); return t.ate && t.ate > Date.now() ? t.ate : 0; }
  function registrarFalha() {
    const t = lerTentativas();
    t.n = (t.n || 0) + 1;
    if (t.n >= MAX_TENTATIVAS) {
      t.nivel = (t.nivel || 0) + 1;
      t.ate = Date.now() + Math.min(60, 5 * 2 ** (t.nivel - 1)) * 60000; // 5, 10, 20, 40, 60 min
      t.n = 0;
    }
    localStorage.setItem(TENTATIVAS_KEY, JSON.stringify(t));
    return { restantes: MAX_TENTATIVAS - t.n, ate: t.ate && t.ate > Date.now() ? t.ate : 0 };
  }
  function limparTentativas() { localStorage.removeItem(TENTATIVAS_KEY); }

  /* ---------- migração do formato antigo (senha em texto dentro do banco) ---------- */
  async function migrarLegado() {
    localStorage.removeItem(SESSAO_LEGADA_KEY);
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return;
    let db;
    try { db = JSON.parse(raw); } catch (e) { return; }
    const c = db && db.config;
    if (!c || !('senha' in c || 'usuario' in c)) return;
    const padrao = c.usuario === 'admin' && c.senha === 'admin123';
    if (!configurado() && c.usuario && c.senha && !padrao) {
      gravar({ v: 1, usuario: String(c.usuario), senha: await novoHash(String(c.senha)), recuperacao: null, criadoEm: new Date().toISOString() });
    }
    delete c.usuario;
    delete c.senha;
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  /* ---------- arquivo com o código de recuperação ---------- */
  function baixarCodigo(codigo, user, pousada) {
    const txt = [
      `${pousada || 'Pousada'} - Sistema Administrativo`,
      'CÓDIGO DE RECUPERAÇÃO DE ACESSO',
      '',
      `Código:  ${codigo}`,
      `Usuário: ${user}`,
      `Gerado em: ${new Date().toLocaleString('pt-BR')}`,
      '',
      'Use este código na tela de login, em "Esqueci minha senha ou usuário".',
      'Cada código funciona UMA vez. Depois de usado, o sistema gera um novo.',
      'Guarde este arquivo em local seguro (pen drive, cofre, papel impresso)',
      'e NÃO deixe salvo no computador da recepção.',
    ].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + txt], { type: 'text/plain;charset=utf-8' }));
    a.download = 'codigo-recuperacao-pousada.txt';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return {
    disponivel, configurado, usuario, temRecuperacao, atualizadoEm,
    criarAcesso, verificarLogin, verificarSenha, verificarCodigo, alterar, novoCodigo,
    validarUsuario, validarSenha, forcaSenha, normalizarCodigo,
    bloqueadoAte, registrarFalha, limparTentativas, migrarLegado, baixarCodigo,
  };
})();

/* ---------- Sessão ---------- */
function lerSessao() { try { return JSON.parse(sessionStorage.getItem(SESSAO_KEY)) || null; } catch (e) { return null; } }
function isLogged() {
  const s = lerSessao();
  if (!s || !Auth.configurado()) return false;
  if (Date.now() - s.ultimo > SESSAO_MAX_INATIVO_MIN * 60000) { sessionStorage.removeItem(SESSAO_KEY); return false; }
  return true;
}
function setLogged(user) { sessionStorage.setItem(SESSAO_KEY, JSON.stringify({ user, inicio: Date.now(), ultimo: Date.now() })); }
function renovarSessao() { if (!isLogged()) return; const s = lerSessao(); if (s) { s.ultimo = Date.now(); sessionStorage.setItem(SESSAO_KEY, JSON.stringify(s)); } }
function logout() { sessionStorage.removeItem(SESSAO_KEY); localStorage.removeItem(SESSAO_LEGADA_KEY); }
