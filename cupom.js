// Monta o cupom do ganhador no canvas, sem biblioteca de fora.

export const LARGURA_CUPOM = 1080;
export const ALTURA_CUPOM = 1400;
export const TEXTO_VALIDADE = "Válido de 01/01/2027 a 31/01/2027";

const COR_PRETO = "#000000";
const COR_CREME = "#eee9d7";
const COR_CREME_ESCURO = "#e0dcc4";
const COR_VERDE = "#183d32";
const COR_DOURADO = "#d1ad7b";
const COR_LISTRA_VERMELHA = "#ae1c28";
const COR_LISTRA_AZUL = "#21468b";
const COR_BRANCO = "#ffffff";

const FONTE_TITULO = 'Georgia, "Times New Roman", serif';
const FONTE_MARCA = 'Algerian, Georgia, "Times New Roman", serif';
const FONTE_TEXTO = "Arial, Helvetica, sans-serif";

const FONTES_PARA_CARREGAR = [
  `600 36px ${FONTE_TITULO}`,
  `400 140px ${FONTE_MARCA}`,
  `400 140px ${FONTE_TITULO}`,
  `400 56px ${FONTE_TITULO}`,
  `700 40px ${FONTE_TEXTO}`,
  `700 40px ${FONTE_TITULO}`,
];

let logoPronto = null;
let logoTentado = false;

function carregarImagem(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

async function carregarLogo() {
  if (logoTentado) return logoPronto;
  logoTentado = true;
  for (const src of ["logo-louredo-oficial.png", "logo-louredo-oficial.svg"]) {
    try {
      logoPronto = await carregarImagem(src);
      return logoPronto;
    } catch {
      // Tenta o outro arquivo.
    }
  }
  logoPronto = null;
  return null;
}

async function esperarFontes() {
  const cargas = [];
  if (document.fonts && document.fonts.load) {
    for (const fonte of FONTES_PARA_CARREGAR) {
      cargas.push(document.fonts.load(fonte).catch(() => []));
    }
  }
  if (document.fonts && document.fonts.ready) cargas.push(document.fonts.ready.catch(() => undefined));
  if (cargas.length) await Promise.all(cargas);
}

function desenharListrasPoste(ctx, y, altura, largura) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y, largura, altura);
  ctx.clip();
  const faixa = 22;
  const cores = [COR_LISTRA_VERMELHA, COR_BRANCO, COR_LISTRA_AZUL, COR_BRANCO];
  ctx.translate(largura / 2, y + altura / 2);
  ctx.rotate((-45 * Math.PI) / 180);
  const diag = Math.sqrt(largura * largura + altura * altura) * 2;
  let x = -diag;
  let i = 0;
  while (x < diag) {
    ctx.fillStyle = cores[i % cores.length];
    ctx.fillRect(x, -diag, faixa, diag * 2);
    x += faixa;
    i += 1;
  }
  ctx.restore();
}

function quebrarLinhas(ctx, texto, maxLargura) {
  const limpo = String(texto || "").trim();
  if (!limpo) return [""];
  const palavras = limpo.split(/\s+/);
  const linhas = [];
  let atual = "";
  const empurrarLonga = (palavra) => {
    let pedaco = "";
    for (const letra of palavra) {
      const tentativa = pedaco + letra;
      if (pedaco && ctx.measureText(tentativa).width > maxLargura) {
        linhas.push(pedaco);
        pedaco = letra;
      } else pedaco = tentativa;
    }
    return pedaco;
  };
  for (const palavra of palavras) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (ctx.measureText(tentativa).width <= maxLargura) {
      atual = tentativa;
      continue;
    }
    if (atual) linhas.push(atual);
    if (ctx.measureText(palavra).width <= maxLargura) atual = palavra;
    else atual = empurrarLonga(palavra);
  }
  if (atual) linhas.push(atual);
  return linhas;
}

function ajustarTexto(ctx, texto, fonteBase, maxLargura, maxFonte, minFonte, maxLinhas) {
  let tamanho = maxFonte;
  let linhas = [texto];
  while (tamanho >= minFonte) {
    ctx.font = `${fonteBase} ${tamanho}px ${FONTE_TITULO}`;
    linhas = quebrarLinhas(ctx, texto, maxLargura);
    const largaDemais = linhas.some((linha) => ctx.measureText(linha).width > maxLargura);
    if (linhas.length <= maxLinhas && !largaDemais) break;
    tamanho -= 4;
  }
  ctx.font = `${fonteBase} ${tamanho}px ${FONTE_TITULO}`;
  return { linhas: quebrarLinhas(ctx, texto, maxLargura).slice(0, maxLinhas), tamanho };
}

function centro(ctx, texto, y) {
  ctx.fillText(texto, LARGURA_CUPOM / 2, y);
}

export function nomeArquivoCupom(numero) {
  return `cupom-raspadinha-${numero}.png`;
}

export function blobDoCanvas(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("cupom"));
    }, "image/png");
  });
}

export function podeCompartilharArquivo(arquivo) {
  try {
    return Boolean(navigator.canShare && navigator.share && navigator.canShare({ files: [arquivo] }));
  } catch {
    return false;
  }
}

export async function montarCupom({ numero, nome, premio }) {
  await esperarFontes();
  const logo = await carregarLogo();
  const canvas = document.createElement("canvas");
  canvas.width = LARGURA_CUPOM;
  canvas.height = ALTURA_CUPOM;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("cupom");

  const nomeLimpo = String(nome || "").trim();
  const premioLimpo = String(premio || "").trim();
  const numeroLimpo = String(numero ?? "").trim();

  ctx.fillStyle = COR_PRETO;
  ctx.fillRect(0, 0, LARGURA_CUPOM, ALTURA_CUPOM);

  const topo = 760;
  const listra = 36;
  ctx.fillStyle = COR_CREME;
  ctx.fillRect(0, topo + listra, LARGURA_CUPOM, ALTURA_CUPOM - topo - listra);
  desenharListrasPoste(ctx, topo, listra, LARGURA_CUPOM);

  if (logo) {
    const lado = 430;
    ctx.drawImage(logo, (LARGURA_CUPOM - lado) / 2, 8, lado, lado);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = COR_DOURADO;
  ctx.font = `600 34px ${FONTE_TITULO}`;
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "0.22em";
  centro(ctx, "BARBEARIA", 470);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "0px";

  ctx.fillStyle = COR_CREME;
  ctx.font = `400 120px ${FONTE_MARCA}`;
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "-0.02em";
  centro(ctx, "LOUREDO", 600);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "0px";

  ctx.font = `400 46px ${FONTE_TITULO}`;
  ctx.fillStyle = COR_CREME;
  centro(ctx, "Raspadinha de Dezembro", 670);

  const margem = 80;
  const larguraTexto = LARGURA_CUPOM - margem * 2;
  let y = topo + listra + 86;

  ctx.fillStyle = COR_VERDE;
  ctx.font = `700 36px ${FONTE_TEXTO}`;
  centro(ctx, `Número ${numeroLimpo}`, y);
  y += 78;

  const nomeAjuste = ajustarTexto(ctx, nomeLimpo, "400", larguraTexto, 72, 36, 3);
  ctx.font = `400 ${nomeAjuste.tamanho}px ${FONTE_TITULO}`;
  const alturaNome = nomeAjuste.tamanho * 1.15;
  for (const linha of nomeAjuste.linhas) {
    centro(ctx, linha, y);
    y += alturaNome;
  }

  y += 36;
  const caixaLargura = larguraTexto;
  const caixaAltura = 220;
  const caixaX = margem;
  const caixaY = y;
  ctx.fillStyle = COR_VERDE;
  ctx.beginPath();
  const raio = 8;
  ctx.moveTo(caixaX + raio, caixaY);
  ctx.arcTo(caixaX + caixaLargura, caixaY, caixaX + caixaLargura, caixaY + caixaAltura, raio);
  ctx.arcTo(caixaX + caixaLargura, caixaY + caixaAltura, caixaX, caixaY + caixaAltura, raio);
  ctx.arcTo(caixaX, caixaY + caixaAltura, caixaX, caixaY, raio);
  ctx.arcTo(caixaX, caixaY, caixaX + caixaLargura, caixaY, raio);
  ctx.closePath();
  ctx.fill();

  const premioAjuste = ajustarTexto(ctx, premioLimpo, "400", caixaLargura - 48, 150, 56, 2);
  ctx.fillStyle = COR_CREME;
  ctx.font = `400 ${premioAjuste.tamanho}px ${FONTE_TITULO}`;
  const alturaPremio = premioAjuste.tamanho * 1.1;
  const blocoPremio = alturaPremio * premioAjuste.linhas.length;
  let yPremio = caixaY + (caixaAltura - blocoPremio) / 2 + premioAjuste.tamanho * 0.82;
  for (const linha of premioAjuste.linhas) {
    centro(ctx, linha, yPremio);
    yPremio += alturaPremio;
  }

  ctx.fillStyle = COR_VERDE;
  ctx.font = `700 34px ${FONTE_TEXTO}`;
  centro(ctx, TEXTO_VALIDADE, ALTURA_CUPOM - 58);

  ctx.strokeStyle = COR_CREME_ESCURO;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, LARGURA_CUPOM - 8, ALTURA_CUPOM - 8);

  return canvas;
}
