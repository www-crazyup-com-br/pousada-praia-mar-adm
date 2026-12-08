/* =====================================================================
   Acesso ao Firestore pela API REST, entrando com o usuário "robô" de
   pagamentos (Firebase Authentication, e-mail e senha). As regras do
   banco (firestore.rules) só deixam esse usuário mexer em pedidos_site
   e publico/ocupacao — nada de hóspedes, reservas ou financeiro.
   ===================================================================== */

/* valor JS → formato da API REST */
export const enc = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
};

/* formato da API REST → valor JS (timestamps viram { ms }) */
export const dec = (v) =>
  "stringValue" in v ? v.stringValue :
  "integerValue" in v ? Number(v.integerValue) :
  "doubleValue" in v ? v.doubleValue :
  "booleanValue" in v ? v.booleanValue :
  "timestampValue" in v ? { ms: Date.parse(v.timestampValue) } :
  "arrayValue" in v ? (v.arrayValue.values || []).map(dec) :
  "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)])) :
  null;

// login do robô guardado entre execuções (o token vale 1 h; renova com 10 min de folga)
let loginGuardado = { token: null, ate: 0, chave: "" };

const docJS = (d) => ({ dados: dec({ mapValue: { fields: d.fields || {} } }), updateTime: d.updateTime, nome: d.name });

export class Firestore {
  constructor(env) {
    this.env = env;
    this.raiz = `projects/${env.FIREBASE_PROJETO}/databases/(default)/documents`;
    this.url = `${env.FIRESTORE_URL || "https://firestore.googleapis.com/v1"}/${this.raiz}`; // FIRESTORE_URL só nos testes
    this.token = null;
  }

  async entrar() {
    if (this.token) return this.token;
    const chave = `${this.env.ROBO_EMAIL}|${this.env.IDENTITY_URL || ""}`;
    if (loginGuardado.token && loginGuardado.chave === chave && loginGuardado.ate > Date.now()) return (this.token = loginGuardado.token);
    const r = await fetch(`${this.env.IDENTITY_URL || "https://identitytoolkit.googleapis.com/v1"}/accounts:signInWithPassword?key=${this.env.FIREBASE_API_KEY}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: this.env.ROBO_EMAIL, password: this.env.ROBO_SENHA, returnSecureToken: true }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`Login do robô falhou: ${j.error?.message || r.status}`);
    this.token = j.idToken;
    loginGuardado = { token: j.idToken, ate: Date.now() + (Number(j.expiresIn) || 3600) * 1000 - 600000, chave };
    return this.token;
  }

  async api(caminho, opcoes = {}) {
    const r = await fetch(caminho.startsWith("https:") ? caminho : `${this.url}${caminho}`, {
      ...opcoes,
      headers: { Authorization: `Bearer ${await this.entrar()}`, "Content-Type": "application/json", ...(opcoes.headers || {}) },
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, j };
  }

  /* um documento: { dados, updateTime } ou null */
  async ler(caminho) {
    const { ok, status, j } = await this.api(`/${caminho}`);
    if (status === 404) return null;
    if (!ok) throw new Error(`Firestore (ler ${caminho}): ${j.error?.message || status}`);
    return docJS(j);
  }

  /* documentos da coleção onde campo == valor */
  async onde(colecao, campo, valor) {
    const { ok, status, j } = await this.api(":runQuery", {
      method: "POST",
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: colecao }], where: { fieldFilter: { field: { fieldPath: campo }, op: "EQUAL", value: enc(valor) } } } }),
    });
    if (!ok) throw new Error(`Firestore (consulta ${colecao}): ${j[0]?.error?.message || j.error?.message || status}`);
    return (Array.isArray(j) ? j : []).filter((x) => x.document).map((x) => docJS(x.document));
  }

  /* todos os documentos de uma coleção pequena (até 300) */
  async listar(colecao) {
    const { ok, status, j } = await this.api(`/${colecao}?pageSize=300`);
    if (!ok) throw new Error(`Firestore (listar ${colecao}): ${j.error?.message || status}`);
    return (j.documents || []).map(docJS);
  }

  async apagar(caminho) {
    const { ok, status, j } = await this.api(`/${caminho}`, { method: "DELETE" });
    if (!ok && status !== 404) throw new Error(`Firestore (apagar ${caminho}): ${j.error?.message || status}`);
  }

  /* grava. Cada item: { caminho, dados, campos?, agora?, condicao? }
     campos  = só esses campos (update parcial); sem ele, substitui o documento
     agora   = campos que recebem a hora do servidor
     condicao = { updateTime } | { exists: bool } (falha se o documento mudou) */
  async gravar(itens) {
    const writes = itens.map((it) => ({
      update: { name: `${this.raiz}/${it.caminho}`, fields: enc(it.dados).mapValue.fields },
      ...(it.campos ? { updateMask: { fieldPaths: it.campos.map((c) => c.split(".").map((p) => (/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(p) ? p : `\`${p}\``)).join(".")) } } : {}),
      ...(it.agora?.length ? { updateTransforms: it.agora.map((c) => ({ fieldPath: c, setToServerValue: "REQUEST_TIME" })) } : {}),
      ...(it.condicao ? { currentDocument: it.condicao } : {}),
    }));
    const { ok, status, j } = await this.api(":commit", { method: "POST", body: JSON.stringify({ writes }) });
    if (!ok) {
      const e = new Error(`Firestore (gravar): ${j.error?.message || status}`);
      e.conflito = j.error?.status === "FAILED_PRECONDITION" || j.error?.status === "ABORTED";
      throw e;
    }
    return j;
  }
}
