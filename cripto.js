// Abre premios.enc.json no navegador.
// PBKDF2-SHA256 cria a chave. AES-GCM-256 abre o texto.
// A senha não é gravada.

export class ErroFormato extends Error {
  constructor() {
    super("formato");
    this.name = "ErroFormato";
  }
}

function base64ParaBytes(texto) {
  if (typeof texto !== "string") throw new ErroFormato();
  const limpo = texto.replace(/\s+/g, "");
  if (limpo.length === 0 || limpo.length % 4 === 1) throw new ErroFormato();
  let binario;
  try {
    binario = atob(limpo);
  } catch {
    throw new ErroFormato();
  }
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

export async function descriptografar(senha, pacote) {
  if (!pacote || pacote.kdf !== "PBKDF2-SHA256" || pacote.cipher !== "AES-GCM-256") {
    throw new ErroFormato();
  }
  const iteracoes = pacote.iterations;
  if (!Number.isInteger(iteracoes) || iteracoes < 1 || iteracoes > 1_000_000) {
    throw new ErroFormato();
  }
  const salt = base64ParaBytes(pacote.salt);
  const iv = base64ParaBytes(pacote.iv);
  const cifrado = base64ParaBytes(pacote.ciphertext);
  if (salt.length < 8 || iv.length !== 12 || cifrado.length < 17) throw new ErroFormato();

  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(senha),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  const chave = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: iteracoes, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
  let aberto;
  try {
    aberto = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, tagLength: 128 },
      chave,
      cifrado
    );
  } catch (erro) {
    if (erro && erro.name === "OperationError") throw erro;
    throw new ErroFormato();
  }
  let texto;
  try {
    texto = new TextDecoder().decode(aberto);
    return JSON.parse(texto);
  } catch {
    throw new ErroFormato();
  }
}

export function normalizarLista(lista) {
  if (!Array.isArray(lista) || lista.length === 0) throw new ErroFormato();
  const mapa = new Map();
  for (const item of lista) {
    if (!item || typeof item !== "object") throw new ErroFormato();
    const n = item.n;
    const d = item.d;
    if (!Number.isInteger(n) || n < 1 || n > 500) throw new ErroFormato();
    if (typeof d !== "string") throw new ErroFormato();
    const desconto = d.trim();
    if (!desconto || desconto.length > 40) throw new ErroFormato();
    mapa.set(n, { n, d: desconto });
  }
  return [...mapa.values()].sort((a, b) => a.n - b.n);
}
