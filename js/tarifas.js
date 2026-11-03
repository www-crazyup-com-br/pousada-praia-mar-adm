/* =========================================================
   Tarifas: a mesma regra de preço do site
   - Diária POR PESSOA por noite, com café da manhã
   - Crianças até "criancaGratisAte" anos não pagam (mas ocupam lugar no quarto)
   - Temporadas com preço próprio por pessoa (ou multiplicador do preço do quarto)
   - Noites depois de "tarifaValidaAte" e fora de temporada ficam sem preço
   Preços, temporadas e capacidades vêm do js/config.js do site (window.PM_CONFIG),
   carregado no painel.html. Sem ele (ex.: sem internet), usa o preço por pessoa
   cadastrado em cada quarto do painel, sem temporadas.
   ========================================================= */
const Tarifas = (() => {
  const C = window.PM_CONFIG || null;
  const temporadas = (C && C.temporadas) || [];
  const limite = (C && C.tarifaValidaAte) || null;
  const idadeGratis = C && C.criancaGratisAte != null ? C.criancaGratisAte : 10;
  const minPadrao = (C && C.minNoitesPadrao) || 1;

  // Temporada da noite (datas "AAAA-MM-DD" ou "MM-DD"; a primeira que bater vale)
  function temporada(iso) {
    const md = iso.slice(5);
    for (const t of temporadas) {
      if (t.inicio.length > 5) { if (iso >= t.inicio && iso <= t.fim) return t; }
      else if (t.inicio <= t.fim) { if (md >= t.inicio && md <= t.fim) return t; }
      else if (md >= t.inicio || md <= t.fim) return t; // período que vira o ano
    }
    return null;
  }

  // Quarto do site que corresponde ao quarto do painel (ver QUARTO_DO_SITE)
  function quartoSite(quartoId) {
    if (!C || !C.quartos) return null;
    const idSite = Object.keys(QUARTO_DO_SITE).find(k => QUARTO_DO_SITE[k] === quartoId);
    return C.quartos.find(q => q.id === idSite) || null;
  }
  const precoBase = q => { const s = quartoSite(q.id); return s ? s.preco : Number(q.diaria) || 0; };

  function precoNoite(q, iso) {
    const t = temporada(iso);
    if (t && t.preco) return t.preco;
    return Math.round(precoBase(q) * ((t && t.multiplicador) || 1));
  }
  const temPreco = iso => !limite || iso <= limite || !!temporada(iso);

  /* Hospedagem de "entrada" a "saida" para "adultos" pagantes.
     faixas: noites agrupadas pelo preço (como no resumo do site)
     semPreco: noites que o site ainda não vende (valor a combinar)
     minNoites/motivo: estadia mínima exigida pelo site nesse período */
  function calcular(q, entrada, saida, adultos) {
    const r = { total: 0, faixas: [], semPreco: [], minNoites: minPadrao, motivo: null, noites: diffDays(entrada, saida) };
    for (let d = entrada; d < saida; d = addDays(d, 1)) {
      const t = temporada(d);
      if (t && t.minNoites > r.minNoites) { r.minNoites = t.minNoites; r.motivo = t.nome; }
      if (!temPreco(d)) { r.semPreco.push(d); continue; }
      const preco = precoNoite(q, d), nome = (t && t.nome) || '';
      r.total += preco * adultos;
      const f = r.faixas.find(x => x.preco === preco && x.nome === nome);
      if (f) f.noites++; else r.faixas.push({ preco, noites: 1, nome });
    }
    return r;
  }

  return { doSite: !!C, idadeGratis, temporada, quartoSite, precoBase, calcular };
})();
