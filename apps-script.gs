/**
 * Raspadinha Louredo - recebe os ganhadores da página e guarda na planilha.
 * Cole este código em: planilha > Extensões > Apps Script.
 * Colunas: A Data e hora | B Número | C Nome | D Desconto | E Resgatado | F Data do resgate
 *
 * doGet consulta um número por vez: ?numero=N&token=T
 * Não existe jeito de listar a planilha inteira por aqui.
 */

// Mesmo valor que está no app.js (TOKEN_PLANILHA). Se trocar aqui, troque lá.
const TOKEN = "RPBQurrikM1IobBkqWbLAKz7gnBL";
const NOME_ABA = "Ganhadores";
const DESCONTOS = ["20%", "25%", "30%", "Corte grátis"];
const FUSO = "America/Sao_Paulo";

function doGet(e) {
  try {
    const parametros = e && e.parameter ? e.parameter : {};
    const consulta = interpretarConsulta_(parametros, TOKEN);
    if (!consulta.ok) return resposta_({ ok: false });
    return resposta_({ ok: true, nome: nomeDoNumero_(consulta.numero) });
  } catch (erro) {
    return resposta_({ ok: false });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let travou = false;
  try {
    lock.waitLock(20000);
    travou = true;
    const dados = lerEntrada_(e);
    if (dados.token !== TOKEN) return resposta_({ ok: false, erro: "token" });
    const reg = validar_(dados);
    if (!reg) return resposta_({ ok: false, erro: "dados" });
    const resultado = gravar_(reg);
    if (resultado && resultado.ok === false) return resposta_(resultado);
    return resposta_({ ok: true });
  } catch (erro) {
    return resposta_({ ok: false, erro: "falha" });
  } finally {
    if (travou) lock.releaseLock();
  }
}

function interpretarConsulta_(parametros, tokenEsperado) {
  const token = String(parametros && parametros.token != null ? parametros.token : "");
  if (token !== tokenEsperado) return { ok: false };
  const numero = Number(parametros && parametros.numero != null ? parametros.numero : "");
  if (!Number.isInteger(numero) || numero < 1 || numero > 500) return { ok: false };
  return { ok: true, numero: numero };
}

function lerEntrada_(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  if (e.postData.contents.length > 5000) return {};
  try {
    const obj = JSON.parse(e.postData.contents);
    return obj && typeof obj === "object" ? obj : {};
  } catch (erro) {
    return {};
  }
}

function validar_(d) {
  const numero = Number(d.numero);
  if (!Number.isInteger(numero) || numero < 1 || numero > 500) return null;
  if (typeof d.nome !== "string" && d.nome != null) return null;
  const nome = String(d.nome == null ? "" : d.nome).trim();
  if (nome.length > 120) return null;
  const resgatado = d.resgatado === true;
  const desconto = String(d.desconto == null ? "" : d.desconto);
  if (desconto !== "" && DESCONTOS.indexOf(desconto) === -1) return null;
  const dataResgate = String(d.dataResgate == null ? "" : d.dataResgate);
  if (dataResgate !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(dataResgate)) return null;
  return { numero: numero, nome: nome, desconto: desconto, resgatado: resgatado, dataResgate: dataResgate };
}

function nomeCelula_(valor) {
  let nome = String(valor == null ? "" : valor).trim();
  if (nome.charAt(0) === "'") nome = nome.slice(1).trim();
  if (nome.length > 120) nome = nome.slice(0, 120);
  return nome;
}

// Decide o que fazer com a linha, sem mexer na planilha.
// Recusa trocar um nome já gravado por outro nome. Nome vazio sem resgate limpa a linha.
function decidirGravacao_(nomeAtual, reg) {
  const atual = nomeCelula_(nomeAtual);
  if (!reg.nome && !reg.resgatado) return { acao: "limpar" };
  if (atual && reg.nome && atual !== reg.nome) {
    return { acao: "recusar", nome: atual };
  }
  return {
    acao: "gravar",
    nome: reg.nome || atual,
    desconto: reg.desconto,
    resgatado: Boolean(reg.resgatado),
    dataResgate: reg.resgatado ? reg.dataResgate || "" : ""
  };
}

// Texto que começa com = + - @ viraria fórmula na planilha. O apóstrofo segura como texto.
function seguro_(texto) {
  return /^[=+\-@]/.test(texto) ? "'" + texto : texto;
}

function dataBR_(iso) {
  if (!iso) return "";
  const p = iso.split("-");
  return p[2] + "/" + p[1] + "/" + p[0];
}

function aba_() {
  const planilha = SpreadsheetApp.getActiveSpreadsheet();
  return planilha.getSheetByName(NOME_ABA) || planilha.getSheets()[0];
}

function acharLinha_(aba, numero) {
  const ultima = aba.getLastRow();
  let linha = 0;
  let primeiraVazia = 0;
  let nomeAtual = "";
  if (ultima >= 2) {
    const bloco = aba.getRange(2, 2, ultima - 1, 2).getValues();
    for (let i = 0; i < bloco.length; i++) {
      const valor = bloco[i][0];
      if (valor === "" || valor === null) {
        if (!primeiraVazia) primeiraVazia = i + 2;
      } else if (Number(valor) === numero) {
        linha = i + 2;
        nomeAtual = nomeCelula_(bloco[i][1]);
        break;
      }
    }
  }
  return { linha: linha, primeiraVazia: primeiraVazia, ultima: ultima, nomeAtual: nomeAtual };
}

function nomeDoNumero_(numero) {
  const encontrado = acharLinha_(aba_(), numero);
  return encontrado.nomeAtual || "";
}

function gravar_(reg) {
  const aba = aba_();
  const encontrado = acharLinha_(aba, reg.numero);
  const decisao = decidirGravacao_(encontrado.nomeAtual, reg);
  if (decisao.acao === "recusar") {
    return { ok: false, motivo: "gravado", nome: decisao.nome };
  }
  if (decisao.acao === "limpar") {
    if (encontrado.linha) aba.getRange(encontrado.linha, 1, 1, 6).clearContent();
    return { ok: true };
  }
  let linha = encontrado.linha;
  if (!linha) linha = encontrado.primeiraVazia || encontrado.ultima + 1;
  const agora = Utilities.formatDate(new Date(), FUSO, "dd/MM/yyyy HH:mm:ss");
  aba.getRange(linha, 1, 1, 6).setValues([[
    agora,
    reg.numero,
    seguro_(decisao.nome),
    decisao.desconto,
    decisao.resgatado ? "Sim" : "Não",
    decisao.resgatado ? dataBR_(decisao.dataResgate) : ""
  ]]);
  return { ok: true };
}

function resposta_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
