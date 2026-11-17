/* =========================================================
   Tarifas: a mesma regra de preço do site
   - Diária POR PESSOA por noite, com café da manhã, cobrada no mínimo por
     "minPagantes" pessoas (2: o quarto custa o mesmo para 1 ou 2 pessoas;
     a partir da 3ª soma o valor por pessoa)
   - Crianças até "criancaGratisAte" anos não pagam (mas ocupam lugar no quarto)
   - Temporadas com preço próprio por pessoa (ou multiplicador do preço do quarto),
     com mínimo de pessoas próprio (minPagantes da temporada; sem ele, por pessoa)
   - Até "tarifaValidaAte" vale o preço de cada quarto; a partir de
     novaTarifa.inicio vale o preço de novaTarifa.precos (sem data de fim)
   - Noites sem nenhuma dessas tarifas ficam sem preço
   Preços, temporadas e capacidades vêm do js/config.js do site (window.PM_CONFIG),
   carregado no painel.html. Sem ele (ex.: sem internet), usa o preço por pessoa
   cadastrado em cada quarto do painel, sem temporadas.
   ========================================================= */
const Tarifas = (() => {
  const C = window.PM_CONFIG || null;
  const temporadas = (C && C.temporadas) || [];
  const limite = (C && C.tarifaValidaAte) || null;
  const nova = C && C.novaTarifa && C.novaTarifa.inicio ? C.novaTarifa : null;
  const minPag = (C && C.minPagantes) || 1;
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
  // preço por pessoa da tarifa dos quartos na noite "iso" (sem temporada)
  function precoQuarto(q, iso) {
    const s = quartoSite(q.id);
    if (!s) return Number(q.diaria) || 0;
    if (nova && iso >= nova.inicio && nova.precos && nova.precos[s.id]) return nova.precos[s.id];
    return s.preco;
  }
  const precoBase = q => { const s = quartoSite(q.id); return s ? s.preco : Number(q.diaria) || 0; };
  // preço por pessoa em vigor hoje (passada a tarifaValidaAte, a nova tarifa)
  const precoAtual = q => {
    const h = todayISO();
    return precoQuarto(q, limite && h > limite && nova && h < nova.inicio ? nova.inicio : h);
  };

  function precoNoite(q, iso) {
    const t = temporada(iso);
    if (t && t.preco) return t.preco;
    return Math.round(precoQuarto(q, iso) * ((t && t.multiplicador) || 1));
  }
  // quantas pessoas pagam a noite (mínimo da tarifa ou da temporada)
  function pagantes(iso, adultos) {
    const t = temporada(iso);
    const min = t && t.preco ? (t.minPagantes || 1) : minPag;
    return Math.max(adultos, min);
  }
  const temPreco = iso => !limite || iso <= limite || !!temporada(iso) || (!!nova && iso >= nova.inicio);

  /* Hospedagem de "entrada" a "saida" para "adultos" pagantes.
     faixas: noites agrupadas pelo preço e pelas pessoas cobradas (como no resumo do site)
     semPreco: noites que o site ainda não vende (valor a combinar)
     minNoites/motivo: estadia mínima exigida pelo site nesse período */
  function calcular(q, entrada, saida, adultos) {
    const r = { total: 0, faixas: [], semPreco: [], minNoites: minPadrao, motivo: null, noites: diffDays(entrada, saida) };
    for (let d = entrada; d < saida; d = addDays(d, 1)) {
      const t = temporada(d);
      if (t && t.minNoites > r.minNoites) { r.minNoites = t.minNoites; r.motivo = t.nome; }
      if (!temPreco(d)) { r.semPreco.push(d); continue; }
      const preco = precoNoite(q, d), nome = (t && t.nome) || '', p = pagantes(d, adultos);
      r.total += preco * p;
      const f = r.faixas.find(x => x.preco === preco && x.nome === nome && x.pagantes === p);
      if (f) f.noites++; else r.faixas.push({ preco, noites: 1, nome, pagantes: p });
    }
    return r;
  }

  return { doSite: !!C, idadeGratis, minPag, temporada, quartoSite, precoBase, precoAtual, calcular };
})();
