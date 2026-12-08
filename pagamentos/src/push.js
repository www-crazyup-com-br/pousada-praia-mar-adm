/* =====================================================================
   Avisos no celular/computador dos administradores (Web Push)
   ---------------------------------------------------------------------
   Cada aparelho que tocou em "Ativar avisos" no painel fica gravado em
   avisos_push/{id} (endereço do serviço de push do navegador + chaves).
   Aqui a mensagem é cifrada para aquele aparelho (RFC 8291, aes128gcm)
   e assinada com a chave VAPID do servidor (RFC 8292). Só usa WebCrypto.

   VAPID_PUBLICA (wrangler.toml) e VAPID_PRIVADA (secret): o par de chaves
   do servidor. A pública também está no painel (js/app.js).
   ===================================================================== */

const te = new TextEncoder();
export const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const deB64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const juntar = (...partes) => {
  const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) { out.set(p, i); i += p.length; }
  return out;
};
const hkdf = async (salt, ikm, info, bytes) =>
  new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info },
    await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), bytes * 8));

/* Cifra a mensagem para um aparelho. "efemera" e "salt" só nos testes. */
export async function cifrar(texto, p256dh, auth, { efemera, salt } = {}) {
  const uaPub = deB64u(p256dh), segredo = deB64u(auth);
  const par = efemera || await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const chaveUa = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const compartilhado = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: chaveUa }, par.privateKey, 256));
  const ikm = await hkdf(segredo, compartilhado, juntar(te.encode("WebPush: info\0"), uaPub, asPub), 32);
  const sal = salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(sal, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sal, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const chave = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, chave, juntar(te.encode(texto), new Uint8Array([2]))));
  // cabeçalho: salt (16) | tamanho do registro (4) | tamanho da chave (1) | chave pública efêmera (65)
  const cab = new Uint8Array(21);
  cab.set(sal, 0); new DataView(cab.buffer).setUint32(16, 4096); cab[20] = asPub.length;
  return juntar(cab, asPub, cifrado);
}

/* Cabeçalho Authorization (VAPID): JWT ES256 com o endereço do serviço de push */
export async function vapid(endpoint, publica, privada, agora = Date.now()) {
  const pub = deB64u(publica);
  const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: privada, ext: true };
  const chave = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const cab = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const corpo = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(agora / 1000) + 12 * 3600, sub: "https://pousadapraiamarcaraiva.com.br/" })));
  const assinatura = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chave, te.encode(`${cab}.${corpo}`));
  return `vapid t=${cab}.${corpo}.${b64u(assinatura)}, k=${publica}`;
}

/* Envia para um aparelho. Devolve o status HTTP do serviço de push (201 = entregue;
   404/410 = o aparelho desativou os avisos ou foi desinstalado). */
export async function enviar(env, aparelho, mensagem) {
  const corpo = await cifrar(JSON.stringify(mensagem), aparelho.p256dh, aparelho.auth);
  const r = await fetch(aparelho.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapid(aparelho.endpoint, env.VAPID_PUBLICA, env.VAPID_PRIVADA),
      "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
      TTL: "86400", Urgency: "high", ...(mensagem.tag ? { Topic: mensagem.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) } : {}),
    },
    body: corpo, signal: AbortSignal.timeout(10000),
  });
  return r.status;
}
