import { descriptografar, normalizarLista } from "./cripto.js";
import { blobDoCanvas, montarCupom, nomeArquivoCupom, podeCompartilharArquivo } from "./cupom.js";
import {
  estaNoPrazo,
  formatarDataBR,
  hojeISO,
  interpretarNumero,
  lerCsv,
  montarCsv,
  resumir,
  simplificar,
  dataIsoValida,
} from "./dados.js";

const CHAVE_SESSAO = "raspadinha-louredo-sessao";
const CHAVE_DADOS = "raspadinha-louredo-clientes";
const TIPOS = ["20%", "25%", "30%", "Corte grátis"];

// Cópia dos ganhadores na planilha do Google. Vazio = não envia nada.
// Depois de publicar o script (apps-script.gs), cole aqui o URL "/exec" da implantação.
const URL_PLANILHA = "https://script.google.com/macros/s/AKfycbwni7w7fBrd5vYNgA1ljf8wWdV9f8fzY7Lsv5J3uHtYYtKNCXvW3vcw6FGf1JqRkati/exec";
// Mesmo valor da constante TOKEN em apps-script.gs.
const TOKEN_PLANILHA = "RPBQurrikM1IobBkqWbLAKz7gnBL";
const ESPERA_PLANILHA_MS = 800;
const temporizadoresPlanilha = new Map();

let premios = [];
let porNumero = new Map();
let clientes = {};
let nomesTravados = new Set();
let filtroTexto = "";
let filtroTipo = "todos";
let numeroBuscado = null;
let numeroModal = null;
let enterSegurado = false;
let canvasCupom = null;
let urlCupom = "";
let avisoFalhaPlanilha = false;
let consultaBuscaId = 0;

function el(id) {
  return document.getElementById(id);
}

function nomeGravadoDe(n) {
  return String(clientes[String(n)]?.nome || "").trim();
}

function nomeEstaTravado(n) {
  return nomesTravados.has(String(n));
}

function renovarTravas() {
  nomesTravados = new Set();
  for (const [chave, cliente] of Object.entries(clientes)) {
    if (String(cliente?.nome || "").trim()) nomesTravados.add(String(chave));
  }
}

function travarNome(n) {
  if (nomeGravadoDe(n)) nomesTravados.add(String(n));
}

function aplicarEstadoNomeInput(input, n) {
  const travado = nomeEstaTravado(n);
  input.value = travado ? nomeGravadoDe(n) : input.value;
  input.readOnly = travado;
  input.classList.toggle("nome-travado", travado);
  input.placeholder = travado ? "" : "Escreva o nome";
  if (travado) input.setAttribute("aria-readonly", "true");
  else input.removeAttribute("aria-readonly");
}

function aplicarNomeDaPlanilha(n, nome) {
  const chave = String(n);
  const atual = clientes[chave] || { nome: "", resgatado: false, data: "" };
  const nomeLimpo = String(nome || "").trim().slice(0, 120);
  if (!nomeLimpo) return false;
  clientes[chave] = {
    nome: nomeLimpo,
    resgatado: Boolean(atual.resgatado),
    data: atual.data || "",
  };
  travarNome(n);
  salvarClientes();
  return true;
}

function mostrarAvisoPlanilha(mostrar) {
  const aviso = el("aviso-planilha");
  if (!aviso) return;
  if (mostrar) {
    aviso.textContent = "Não consegui conferir na planilha. Confira antes de gravar.";
    aviso.hidden = false;
  } else {
    aviso.textContent = "";
    aviso.hidden = true;
  }
}

// GET com CORS e redirect. Só devolve um número por vez.
async function consultarNomePlanilha(n) {
  if (!URL_PLANILHA) return { estado: "indisponivel" };
  try {
    const url = new URL(URL_PLANILHA);
    url.searchParams.set("numero", String(n));
    url.searchParams.set("token", TOKEN_PLANILHA);
    const resp = await fetch(url.toString(), { method: "GET", cache: "no-store", redirect: "follow" });
    if (!resp.ok) return { estado: "falha" };
    const dados = await resp.json();
    if (!dados || dados.ok !== true) return { estado: "falha" };
    const nome = typeof dados.nome === "string" ? dados.nome.trim().slice(0, 120) : "";
    return nome ? { estado: "gravado", nome } : { estado: "livre" };
  } catch {
    return { estado: "falha" };
  }
}

async function conferirPlanilha(n) {
  const consulta = await consultarNomePlanilha(n);
  if (consulta.estado === "gravado") {
    aplicarNomeDaPlanilha(n, consulta.nome);
    avisoFalhaPlanilha = false;
    return consulta;
  }
  avisoFalhaPlanilha = consulta.estado === "falha";
  return consulta;
}


function mostrarMensagemCupom(texto, erro = false) {
  const msg = el("cupom-mensagem");
  if (!msg) return;
  msg.textContent = texto;
  msg.classList.toggle("erro", Boolean(erro && texto));
}

function limparCupom() {
  canvasCupom = null;
  if (urlCupom) {
    URL.revokeObjectURL(urlCupom);
    urlCupom = "";
  }
  const previa = el("cupom-previa");
  if (previa) previa.removeAttribute("src");
  const resultado = el("cupom-resultado");
  if (resultado) resultado.hidden = true;
  const compartilhar = el("botao-compartilhar-cupom");
  if (compartilhar) compartilhar.hidden = true;
  mostrarMensagemCupom("");
}

function dadosDoCupom() {
  if (numeroModal == null) return null;
  const premio = porNumero.get(numeroModal);
  const nome = nomeGravadoDe(numeroModal);
  if (!premio || !nome) return null;
  return { numero: numeroModal, nome, premio: premio.d };
}

async function aoGerarCupom() {
  const dados = dadosDoCupom();
  if (!dados) {
    mostrarMensagemCupom("Só dá para gerar o cupom depois de gravar o nome.", true);
    return;
  }
  const botao = el("botao-gerar-cupom");
  if (botao) botao.disabled = true;
  mostrarMensagemCupom("Montando o cupom…");
  const resultado = el("cupom-resultado");
  try {
    const canvas = await montarCupom(dados);
    const blob = await blobDoCanvas(canvas);
    if (urlCupom) URL.revokeObjectURL(urlCupom);
    canvasCupom = canvas;
    urlCupom = URL.createObjectURL(blob);
    const previa = el("cupom-previa");
    previa.src = urlCupom;
    previa.alt = `Cupom de ${dados.nome}, número ${dados.numero}, ${dados.premio}`;
    resultado.hidden = false;
    const arquivo = new File([blob], nomeArquivoCupom(dados.numero), { type: "image/png" });
    el("botao-compartilhar-cupom").hidden = !podeCompartilharArquivo(arquivo);
    mostrarMensagemCupom("");
    previa.scrollIntoView({ block: "nearest" });
  } catch {
    canvasCupom = null;
    resultado.hidden = true;
    mostrarMensagemCupom("Não deu para montar o cupom. Tente de novo.", true);
  } finally {
    if (botao) botao.disabled = false;
  }
}

function aoCopiarCupom() {
  if (!canvasCupom) {
    mostrarMensagemCupom("Gere o cupom antes de copiar.", true);
    return;
  }
  if (!navigator.clipboard || !window.ClipboardItem) {
    mostrarMensagemCupom("Não deu para copiar. Tente Compartilhar ou Baixar imagem.", true);
    return;
  }
  // A Promise do blob precisa nascer dentro do clique, para o Safari do iPhone aceitar.
  const blobPromise = blobDoCanvas(canvasCupom);
  navigator.clipboard
    .write([new ClipboardItem({ "image/png": blobPromise })])
    .then(() => mostrarMensagemCupom("Imagem copiada."))
    .catch(async () => {
      try {
        const blob = await blobPromise;
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        mostrarMensagemCupom("Imagem copiada.");
      } catch {
        mostrarMensagemCupom("Não deu para copiar. Tente Compartilhar ou Baixar imagem.", true);
      }
    });
}

async function aoCompartilharCupom() {
  if (!canvasCupom) {
    mostrarMensagemCupom("Gere o cupom antes de compartilhar.", true);
    return;
  }
  try {
    const blob = await blobDoCanvas(canvasCupom);
    const dados = dadosDoCupom();
    const arquivo = new File([blob], nomeArquivoCupom(dados ? dados.numero : "ganhador"), { type: "image/png" });
    if (!podeCompartilharArquivo(arquivo)) {
      mostrarMensagemCupom("Este aparelho não compartilha a imagem daqui. Use Copiar ou Baixar.", true);
      return;
    }
    await navigator.share({
      files: [arquivo],
      title: "Cupom Raspadinha Louredo",
      text: dados ? `Cupom de ${dados.nome}, número ${dados.numero}, ${dados.premio}.` : "Cupom da Raspadinha Louredo.",
    });
    mostrarMensagemCupom("Pronto para mandar.");
  } catch (erro) {
    if (erro && erro.name === "AbortError") {
      mostrarMensagemCupom("");
      return;
    }
    mostrarMensagemCupom("Não deu para compartilhar. Tente copiar ou baixar a imagem.", true);
  }
}

function aoBaixarCupom() {
  if (!canvasCupom) {
    mostrarMensagemCupom("Gere o cupom antes de baixar.", true);
    return;
  }
  blobDoCanvas(canvasCupom)
    .then((blob) => {
      const dados = dadosDoCupom();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeArquivoCupom(dados ? dados.numero : "ganhador");
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      mostrarMensagemCupom("Se a imagem abriu, pressione o dedo nela para salvar. No computador, olhe os downloads.");
    })
    .catch(() => mostrarMensagemCupom("Não deu para baixar a imagem. Tente de novo.", true));
}

function criptoDisponivel() {
  return Boolean(globalThis.crypto && globalThis.crypto.subtle);
}

function carregarClientes() {
  try {
    const bruto = localStorage.getItem(CHAVE_DADOS);
    if (!bruto) return {};
    const obj = JSON.parse(bruto);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
    const saida = {};
    for (const [chave, valor] of Object.entries(obj)) {
      const n = Number(chave);
      if (!Number.isInteger(n) || n < 1 || n > 500) continue;
      if (!valor || typeof valor !== "object") continue;
      const nome = typeof valor.nome === "string" ? valor.nome.slice(0, 120) : "";
      const resgatado = Boolean(valor.resgatado);
      const data = typeof valor.data === "string" && dataIsoValida(valor.data) ? valor.data : "";
      if (!nome && !resgatado) continue;
      saida[String(n)] = { nome, resgatado, data: resgatado ? data : "" };
    }
    return saida;
  } catch {
    return {};
  }
}

function salvarClientes() {
  try {
    localStorage.setItem(CHAVE_DADOS, JSON.stringify(clientes));
  } catch {
    mostrarMensagemLista(
      "Não foi possível salvar neste navegador. Os dados podem se perder ao fechar a página."
    );
  }
}

// Manda só número, nome, desconto, resgatado, data e token. Se falhar, a página segue igual.
function enviarPlanilha(n) {
  if (!URL_PLANILHA) return;
  try {
    const numero = Number(n);
    const premio = porNumero.get(numero);
    if (!premio) return;
    const cliente = clientes[String(numero)] || { nome: "", resgatado: false, data: "" };
    const corpo = JSON.stringify({
      numero,
      nome: String(cliente.nome || "").trim().slice(0, 120),
      desconto: premio.d,
      resgatado: Boolean(cliente.resgatado),
      dataResgate: cliente.resgatado ? cliente.data || "" : "",
      token: TOKEN_PLANILHA,
    });
    fetch(URL_PLANILHA, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain" },
      body: corpo,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // A planilha é só uma cópia: erro aqui não pode atrapalhar o registro local.
  }
}

// Na lista o nome é salvo a cada letra; espera parar de digitar para mandar uma vez só.
function enviarPlanilhaDepois(n) {
  if (!URL_PLANILHA) return;
  const chave = String(n);
  clearTimeout(temporizadoresPlanilha.get(chave));
  temporizadoresPlanilha.set(
    chave,
    setTimeout(() => {
      temporizadoresPlanilha.delete(chave);
      enviarPlanilha(chave);
    }, ESPERA_PLANILHA_MS)
  );
}

function salvarSessao(lista) {
  try {
    sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(lista));
  } catch {
    // A lista continua aberta nesta visita, sem gravar a sessão.
  }
}

function lerSessao() {
  try {
    const bruto = sessionStorage.getItem(CHAVE_SESSAO);
    if (!bruto) return null;
    return normalizarLista(JSON.parse(bruto));
  } catch {
    sessionStorage.removeItem(CHAVE_SESSAO);
    return null;
  }
}

function mostrarMensagemLista(texto) {
  el("mensagem-lista").textContent = texto;
}

function mostrarMensagemBusca(texto, erro = false) {
  const ajuda = el("resultado-ajuda");
  ajuda.hidden = false;
  ajuda.textContent = texto;
  ajuda.classList.toggle("erro", erro);
  el("resultado-numero").hidden = true;
  el("resultado-desconto").hidden = true;
  el("resultado-extra").hidden = true;
}

function destacar(n) {
  document.querySelectorAll("#corpo tr.linha-ativa").forEach((tr) => {
    tr.classList.remove("linha-ativa");
  });
  if (!n) return;
  const tr = document.querySelector(`#corpo tr[data-n="${n}"]`);
  if (tr) tr.classList.add("linha-ativa");
}

function mostrarResultado(n) {
  const premio = porNumero.get(n);
  if (!premio) {
    mostrarMensagemBusca("Este número não está na lista.");
    destacar(null);
    return;
  }
  const cliente = clientes[String(n)];
  const nome = cliente?.nome?.trim() || "";
  const ajuda = el("resultado-ajuda");
  ajuda.hidden = true;
  ajuda.classList.remove("erro");
  const numero = el("resultado-numero");
  numero.hidden = false;
  numero.textContent = `Número ${n}`;
  const desconto = el("resultado-desconto");
  desconto.hidden = false;
  desconto.textContent = premio.d;
  const extra = el("resultado-extra");
  extra.hidden = false;
  const partes = [nome ? `Cliente: ${nome}.` : "Sem nome ainda."];
  if (cliente?.resgatado) {
    partes.push(cliente.data ? `Resgatado em ${formatarDataBR(cliente.data)}.` : "Resgatado.");
  } else {
    partes.push("Ainda não resgatado.");
  }
  extra.textContent = partes.join(" ");
  destacar(n);
}

function fecharModal(devolverFoco) {
  const aberto = el("modal-nome") && !el("modal-nome").hidden;
  if (el("modal-nome")) el("modal-nome").hidden = true;
  numeroModal = null;
  const campo = el("nome-ganhador");
  if (campo) {
    campo.value = "";
    campo.readOnly = false;
    campo.classList.remove("nome-travado");
    campo.removeAttribute("aria-readonly");
  }
  const rotulo = el("rotulo-nome-ganhador");
  if (rotulo) rotulo.textContent = "Digite o nome do cliente ganhador";
  const botaoSalvar = el("botao-salvar-nome");
  if (botaoSalvar) {
    botaoSalvar.hidden = false;
    botaoSalvar.disabled = false;
  }
  const botaoFechar = el("botao-cancelar-nome");
  if (botaoFechar) botaoFechar.textContent = "Cancelar";
  const botaoCupom = el("botao-gerar-cupom");
  if (botaoCupom) {
    botaoCupom.hidden = true;
    botaoCupom.disabled = false;
  }
  avisoFalhaPlanilha = false;
  mostrarAvisoPlanilha(false);
  limparCupom();
  document.body.classList.remove("modal-aberto");
  const conteudo = el("conteudo");
  if (conteudo) conteudo.inert = false;
  if (aberto && devolverFoco) el("numero").focus();
}

function abrirModal(n) {
  const premio = porNumero.get(n);
  if (!premio) return;
  numeroModal = n;
  const cliente = clientes[String(n)];
  const nome = cliente?.nome || "";
  el("modal-numero-titulo").textContent = `Número ${n}`;
  el("modal-desconto").textContent = premio.d;
  const jaDado = el("modal-ja-dado");
  const travado = Boolean(nome.trim());
  if (travado) {
    travarNome(n);
    const partes = [`Este número está gravado para o ${nome.trim()}.`];
    if (cliente?.resgatado) {
      partes.push(cliente.data ? `Resgatado em ${formatarDataBR(cliente.data)}.` : "Já foi resgatado.");
    }
    jaDado.textContent = partes.join(" ");
    jaDado.hidden = false;
  } else {
    jaDado.textContent = "";
    jaDado.hidden = true;
  }
  const campo = el("nome-ganhador");
  const rotulo = el("rotulo-nome-ganhador");
  const botaoSalvar = el("botao-salvar-nome");
  const botaoFechar = el("botao-cancelar-nome");
  campo.value = nome.trim();
  campo.readOnly = travado;
  campo.classList.toggle("nome-travado", travado);
  if (travado) campo.setAttribute("aria-readonly", "true");
  else campo.removeAttribute("aria-readonly");
  if (rotulo) rotulo.textContent = travado ? "Nome do ganhador" : "Digite o nome do cliente ganhador";
  if (botaoSalvar) botaoSalvar.hidden = travado;
  if (botaoFechar) botaoFechar.textContent = travado ? "Fechar" : "Cancelar";
  const botaoCupom = el("botao-gerar-cupom");
  if (botaoCupom) {
    botaoCupom.hidden = !travado;
    botaoCupom.disabled = false;
  }
  mostrarAvisoPlanilha(!travado && avisoFalhaPlanilha);
  limparCupom();
  el("modal-nome").hidden = false;
  el("conteudo").inert = true;
  document.body.classList.add("modal-aberto");
  if (travado) {
    if (botaoFechar) botaoFechar.focus();
  } else {
    campo.focus();
  }
}

async function salvarNomeModal(evento) {
  evento.preventDefault();
  if (numeroModal == null) return;
  const n = numeroModal;
  if (nomeEstaTravado(n) || nomeGravadoDe(n)) {
    fecharModal(true);
    return;
  }
  const botaoSalvar = el("botao-salvar-nome");
  if (botaoSalvar) botaoSalvar.disabled = true;
  const consulta = await conferirPlanilha(n);
  if (numeroModal !== n) {
    if (botaoSalvar) botaoSalvar.disabled = false;
    return;
  }
  if (consulta.estado === "gravado") {
    preencherCampos();
    atualizarContadores();
    aplicarFiltro();
    mostrarResultado(n);
    abrirModal(n);
    if (botaoSalvar) botaoSalvar.disabled = false;
    return;
  }
  const nome = el("nome-ganhador").value.trim().slice(0, 120);
  const atual = clientes[String(n)] || { nome: "", resgatado: false, data: "" };
  if (!nome && !atual.resgatado) delete clientes[String(n)];
  else clientes[String(n)] = { nome, resgatado: Boolean(atual.resgatado), data: atual.data || "" };
  if (nome) travarNome(n);
  salvarClientes();
  enviarPlanilha(n);
  preencherCampos();
  atualizarContadores();
  aplicarFiltro();
  mostrarResultado(n);
  if (nome) {
    avisoFalhaPlanilha = false;
    abrirModal(n);
    const botaoCupom = el("botao-gerar-cupom");
    if (botaoCupom && !botaoCupom.hidden) botaoCupom.focus();
  } else {
    fecharModal(true);
  }
  if (botaoSalvar) botaoSalvar.disabled = false;
}

async function buscar(evento) {
  if (evento) evento.preventDefault();
  const lido = interpretarNumero(el("numero").value);
  if (lido.tipo === "vazio") {
    numeroBuscado = null;
    destacar(null);
    fecharModal(false);
    mostrarMensagemBusca("Digite um número de 1 a 500.", true);
    return;
  }
  if (lido.tipo === "invalido") {
    numeroBuscado = null;
    destacar(null);
    fecharModal(false);
    mostrarMensagemBusca("Use um número de 1 a 500.", true);
    return;
  }
  if (!porNumero.has(lido.n)) {
    numeroBuscado = null;
    destacar(null);
    fecharModal(false);
    mostrarMensagemBusca("Este número não está na lista.", true);
    return;
  }
  const n = lido.n;
  const id = (consultaBuscaId += 1);
  numeroBuscado = n;
  fecharModal(false);
  mostrarMensagemBusca("Conferindo na planilha…");
  const botaoBuscar = el("botao-buscar");
  if (botaoBuscar) botaoBuscar.disabled = true;
  try {
    await conferirPlanilha(n);
  } finally {
    if (botaoBuscar) botaoBuscar.disabled = false;
  }
  if (id !== consultaBuscaId || numeroBuscado !== n) return;
  mostrarResultado(n);
  abrirModal(n);
}

function atualizarContadores() {
  const resumo = resumir(premios, clientes);
  const ids = {
    "20%": "conta-20",
    "25%": "conta-25",
    "30%": "conta-30",
    "Corte grátis": "conta-gratis",
  };
  for (const [tipo, id] of Object.entries(ids)) {
    el(id).textContent = String(resumo.descontos[tipo] || 0);
  }
  el("conta-nome").textContent = String(resumo.comNome);
  el("conta-resgate").textContent = String(resumo.resgatados);
  el("conta-total").textContent = String(resumo.total);
  const lista = el("contadores");
  lista.querySelectorAll(".conta-extra").forEach((item) => item.remove());
  for (const [nome, qtd] of Object.entries(resumo.descontos)) {
    if (TIPOS.includes(nome)) continue;
    const item = document.createElement("li");
    item.className = "conta-extra";
    const rotulo = document.createElement("span");
    rotulo.textContent = nome;
    const forte = document.createElement("strong");
    forte.textContent = String(qtd);
    item.append(rotulo, forte);
    lista.append(item);
  }
}

function passa(tr) {
  const n = Number(tr.dataset.n);
  const desconto = tr.dataset.d || "";
  const cliente = clientes[String(n)];
  const nome = cliente?.nome || "";
  const temNome = nome.trim() !== "";
  const resgatado = Boolean(cliente?.resgatado);
  if (filtroTipo === "com-nome" && !temNome) return false;
  if (filtroTipo === "sem-nome" && temNome) return false;
  if (filtroTipo === "resgatados" && !resgatado) return false;
  if (!["todos", "com-nome", "sem-nome", "resgatados"].includes(filtroTipo) && desconto !== filtroTipo) {
    return false;
  }
  const busca = simplificar(filtroTexto.trim());
  if (!busca) return true;
  return simplificar(`${n} ${desconto} ${nome}`).includes(busca);
}

function aplicarFiltro() {
  const ativo = document.activeElement;
  let visiveis = 0;
  for (const tr of el("corpo").rows) {
    const editandoNome = Boolean(
      ativo && ativo.dataset && ativo.dataset.campo === "nome" && tr.contains(ativo)
    );
    const ok = editandoNome || passa(tr);
    tr.hidden = !ok;
    if (ok) visiveis += 1;
  }
  el("contagem-filtro").textContent = `Mostrando ${visiveis} de ${premios.length}`;
}

function configurarFiltros() {
  const tipos = TIPOS.filter((tipo) => premios.some((premio) => premio.d === tipo));
  for (const premio of premios) {
    if (!tipos.includes(premio.d)) tipos.push(premio.d);
  }
  const botoes = [
    ["todos", "Todos"],
    ...tipos.map((tipo) => [tipo, tipo]),
    ["com-nome", "Com nome"],
    ["sem-nome", "Sem nome"],
    ["resgatados", "Resgatados"],
  ];
  const cont = el("filtros");
  cont.replaceChildren();
  for (const [id, rotulo] of botoes) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "filtro";
    botao.textContent = rotulo;
    botao.setAttribute("aria-pressed", id === filtroTipo ? "true" : "false");
    botao.addEventListener("click", () => {
      filtroTipo = id;
      for (const outro of cont.querySelectorAll("button")) {
        outro.setAttribute("aria-pressed", outro === botao ? "true" : "false");
      }
      aplicarFiltro();
    });
    cont.append(botao);
  }
}

function montarTabela() {
  const frag = document.createDocumentFragment();
  for (const premio of premios) {
    const salvo = clientes[String(premio.n)];
    const tr = document.createElement("tr");
    tr.dataset.n = String(premio.n);
    tr.dataset.d = premio.d;

    const tdN = document.createElement("td");
    tdN.dataset.rotulo = "Número";
    tdN.className = "celula-numero";
    tdN.textContent = String(premio.n);

    const tdD = document.createElement("td");
    tdD.dataset.rotulo = "Desconto";
    const selo = document.createElement("span");
    selo.className = premio.d === "Corte grátis" ? "selo selo-gratis" : "selo";
    selo.textContent = premio.d;
    tdD.append(selo);

    const tdNome = document.createElement("td");
    tdNome.dataset.rotulo = "Nome do cliente";
    const input = document.createElement("input");
    input.type = "text";
    input.dataset.campo = "nome";
    input.dataset.n = String(premio.n);
    input.maxLength = 120;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.autocapitalize = "words";
    input.placeholder = "Escreva o nome";
    input.setAttribute("aria-label", `Nome do cliente, número ${premio.n}`);
    input.value = salvo?.nome || "";
    aplicarEstadoNomeInput(input, premio.n);
    tdNome.append(input);

    const tdR = document.createElement("td");
    tdR.dataset.rotulo = "Resgatado";
    const label = document.createElement("label");
    label.className = "resgate";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.dataset.campo = "resgatado";
    box.dataset.n = String(premio.n);
    box.checked = Boolean(salvo?.resgatado);
    box.setAttribute("aria-label", `Resgatado, número ${premio.n}`);
    const texto = document.createElement("span");
    texto.textContent = "Resgatado";
    const data = document.createElement("span");
    data.dataset.campo = "data";
    data.className = "data-resgate";
    data.textContent = salvo?.resgatado && salvo.data ? formatarDataBR(salvo.data) : "";
    label.append(box, texto, data);
    tdR.append(label);

    tr.append(tdN, tdD, tdNome, tdR);
    frag.append(tr);
  }
  el("corpo").replaceChildren(frag);
}

function preencherCampos() {
  for (const tr of el("corpo").rows) {
    const n = tr.dataset.n;
    const cliente = clientes[n] || { nome: "", resgatado: false, data: "" };
    const campoNome = tr.querySelector("[data-campo=nome]");
    campoNome.value = cliente.nome || "";
    aplicarEstadoNomeInput(campoNome, n);
    tr.querySelector("[data-campo=resgatado]").checked = Boolean(cliente.resgatado);
    tr.querySelector("[data-campo=data]").textContent =
      cliente.resgatado && cliente.data ? formatarDataBR(cliente.data) : "";
  }
}

function mostrarAviso(n) {
  const aviso = el("aviso-resgate");
  aviso.dataset.n = String(n);
  aviso.replaceChildren();
  const texto = document.createElement("span");
  texto.textContent = `Atenção: o número ${n} foi marcado como resgatado fora do prazo. O desconto vale somente de 01/01/2027 a 31/01/2027. O resgate foi marcado mesmo assim.`;
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "botao botao-escuro";
  botao.textContent = "Entendi";
  botao.addEventListener("click", () => {
    aviso.hidden = true;
    aviso.replaceChildren();
  });
  aviso.append(texto, botao);
  aviso.hidden = false;
}

function aoDigitarNome(input) {
  const n = input.dataset.n;
  if (nomeEstaTravado(n)) {
    input.value = nomeGravadoDe(n);
    aplicarEstadoNomeInput(input, n);
    return;
  }
  const atual = clientes[n] || { nome: "", resgatado: false, data: "" };
  const nome = input.value;
  if (!nome && !atual.resgatado) delete clientes[n];
  else clientes[n] = { nome, resgatado: Boolean(atual.resgatado), data: atual.data || "" };
  salvarClientes();
  enviarPlanilhaDepois(n);
  atualizarContadores();
  if (Number(numeroBuscado) === Number(n)) mostrarResultado(Number(n));
  aplicarFiltro();
}

function aoSairNome(input) {
  const n = input.dataset.n;
  if (!nomeGravadoDe(n)) return;
  travarNome(n);
  aplicarEstadoNomeInput(input, n);
}

function aoMudarResgate(box) {
  const n = box.dataset.n;
  const atual = clientes[n] || { nome: "", resgatado: false, data: "" };
  if (box.checked) {
    clientes[n] = { nome: atual.nome || "", resgatado: true, data: atual.data || hojeISO() };
    if (!estaNoPrazo(new Date())) mostrarAviso(Number(n));
  } else {
    const aviso = el("aviso-resgate");
    if (!aviso.hidden && aviso.dataset.n === String(n)) {
      aviso.hidden = true;
      aviso.replaceChildren();
    }
    if (atual.nome && atual.nome.trim()) clientes[n] = { nome: atual.nome, resgatado: false, data: "" };
    else delete clientes[n];
  }
  const cliente = clientes[n];
  box.closest("tr").querySelector("[data-campo=data]").textContent =
    cliente?.resgatado && cliente.data ? formatarDataBR(cliente.data) : "";
  salvarClientes();
  enviarPlanilha(n);
  atualizarContadores();
  if (Number(numeroBuscado) === Number(n)) mostrarResultado(Number(n));
  aplicarFiltro();
}

async function aoFocarNome(input) {
  const n = input.dataset.n;
  if (nomeEstaTravado(n)) return;
  const consulta = await conferirPlanilha(n);
  if (consulta.estado !== "gravado") return;
  preencherCampos();
  atualizarContadores();
  aplicarFiltro();
  if (Number(numeroBuscado) === Number(n)) mostrarResultado(Number(n));
}

function ligarTabela() {
  const corpo = el("corpo");
  corpo.addEventListener("focusin", (evento) => {
    const campo = evento.target;
    if (campo instanceof HTMLInputElement && campo.dataset.campo === "nome") aoFocarNome(campo);
  });
  corpo.addEventListener("input", (evento) => {
    const campo = evento.target;
    if (campo instanceof HTMLInputElement && campo.dataset.campo === "nome") aoDigitarNome(campo);
  });
  corpo.addEventListener("change", (evento) => {
    const campo = evento.target;
    if (campo instanceof HTMLInputElement && campo.dataset.campo === "resgatado") aoMudarResgate(campo);
  });
  corpo.addEventListener("focusout", (evento) => {
    const campo = evento.target;
    if (campo instanceof HTMLInputElement && campo.dataset.campo === "nome") aoSairNome(campo);
    const destino = evento.relatedTarget;
    if (destino && corpo.contains(destino)) return;
    aplicarFiltro();
  });
}

function limparBusca() {
  el("numero").value = "";
  numeroBuscado = null;
  fecharModal(false);
  mostrarMensagemBusca("Digite o número e aperte Buscar.");
  destacar(null);
}

function abrir(lista) {
  premios = lista;
  porNumero = new Map(lista.map((premio) => [premio.n, premio]));
  clientes = carregarClientes();
  renovarTravas();
  el("tela-senha").hidden = true;
  el("tela-lista").hidden = false;
  el("lembrete-janeiro").hidden = !estaNoPrazo(new Date());
  montarTabela();
  configurarFiltros();
  atualizarContadores();
  aplicarFiltro();
  limparBusca();
  mostrarMensagemLista("");
  el("numero").focus();
}

function mostrarSenha() {
  el("tela-lista").hidden = true;
  el("tela-senha").hidden = false;
  el("senha").focus();
}

function sair() {
  sessionStorage.removeItem(CHAVE_SESSAO);
  el("senha").value = "";
  el("mostrar-senha").checked = false;
  el("senha").type = "password";
  el("erro-senha").textContent = "";
  el("status-senha").textContent = "";
  el("senha").removeAttribute("aria-invalid");
  mostrarSenha();
}

function definirErroSenha(texto) {
  el("erro-senha").textContent = texto;
  el("senha").setAttribute("aria-invalid", texto ? "true" : "false");
}

async function entrar(evento) {
  evento.preventDefault();
  const senha = el("senha").value;
  if (!senha) {
    definirErroSenha("Digite a senha.");
    el("senha").focus();
    return;
  }
  if (!criptoDisponivel()) {
    definirErroSenha("Abra esta página pelo link do site (https).");
    return;
  }
  const botao = el("botao-entrar");
  botao.disabled = true;
  definirErroSenha("");
  el("status-senha").textContent = "Abrindo a lista…";
  await new Promise((resolver) => setTimeout(resolver, 50));
  try {
    const resposta = await fetch("premios.enc.json", { cache: "no-store" });
    if (!resposta.ok) throw new Error("rede");
    const pacote = await resposta.json();
    const lista = normalizarLista(await descriptografar(senha, pacote));
    el("senha").value = "";
    el("mostrar-senha").checked = false;
    el("senha").type = "password";
    salvarSessao(lista);
    abrir(lista);
  } catch (erro) {
    if (erro && erro.name === "OperationError") definirErroSenha("Senha incorreta");
    else if (erro && erro.name === "ErroFormato") {
      definirErroSenha("A lista aberta não está no formato esperado.");
    } else definirErroSenha("Não foi possível carregar a lista. Tente de novo.");
    el("senha").focus();
  } finally {
    botao.disabled = false;
    el("status-senha").textContent = "";
  }
}

function exportar() {
  const csv = montarCsv(premios, clientes);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "raspadinha-louredo.csv";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function importarArquivo(arquivo) {
  if (!arquivo) return;
  if (arquivo.size > 2_000_000) {
    mostrarMensagemLista("O arquivo é grande demais.");
    return;
  }
  let registros;
  try {
    registros = lerCsv(await arquivo.text());
  } catch {
    mostrarMensagemLista("Não foi possível ler o arquivo. Use um CSV exportado por esta página.");
    return;
  }
  const validos = registros.filter((registro) => porNumero.has(registro.n));
  if (validos.length === 0) {
    mostrarMensagemLista("O arquivo não tem números válidos.");
    return;
  }
  const confirma = window.confirm(
    "Os nomes já gravados neste navegador não mudam. Nomes novos e os resgates do arquivo entram na lista. Continuar?"
  );
  if (!confirma) return;
  for (const registro of validos) {
    const chave = String(registro.n);
    const atual = clientes[chave] || { nome: "", resgatado: false, data: "" };
    const nomeAtual = String(atual.nome || "").trim();
    const nome = nomeAtual ? atual.nome : registro.nome;
    const resgatado = Boolean(registro.resgatado);
    if (!nome && !resgatado) {
      if (!nomeAtual) delete clientes[chave];
      continue;
    }
    clientes[chave] = {
      nome,
      resgatado,
      data: resgatado ? registro.data || atual.data || "" : "",
    };
    if (String(nome || "").trim()) nomesTravados.add(chave);
  }
  salvarClientes();
  preencherCampos();
  atualizarContadores();
  aplicarFiltro();
  if (numeroBuscado) mostrarResultado(numeroBuscado);
  const comNome = Object.values(clientes).filter((cliente) => cliente.nome && cliente.nome.trim()).length;
  mostrarMensagemLista(
    comNome === 1 ? "Lista importada. 1 cliente com nome." : `Lista importada. ${comNome} clientes com nome.`
  );
}

function ligar() {
  el("form-senha").addEventListener("submit", entrar);
  el("mostrar-senha").addEventListener("change", () => {
    el("senha").type = el("mostrar-senha").checked ? "text" : "password";
  });
  el("form-busca").addEventListener("submit", buscar);
  el("numero").addEventListener("input", () => {
    if (numeroBuscado === null && el("modal-nome").hidden && el("resultado-desconto").hidden) return;
    numeroBuscado = null;
    destacar(null);
    fecharModal(false);
    mostrarMensagemBusca("Toque em Buscar para ver o desconto.");
  });
  el("form-nome").addEventListener("submit", salvarNomeModal);
  el("botao-cancelar-nome").addEventListener("click", () => fecharModal(true));
  el("botao-gerar-cupom").addEventListener("click", aoGerarCupom);
  el("botao-copiar-cupom").addEventListener("click", aoCopiarCupom);
  el("botao-compartilhar-cupom").addEventListener("click", aoCompartilharCupom);
  el("botao-baixar-cupom").addEventListener("click", aoBaixarCupom);
  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter" && evento.target === el("numero")) enterSegurado = true;
    if (evento.key === "Enter" && evento.target === el("nome-ganhador") && enterSegurado) {
      evento.preventDefault();
      enterSegurado = false;
    }
    if (evento.key === "Escape" && !el("modal-nome").hidden) {
      evento.preventDefault();
      fecharModal(true);
    }
  });
  document.addEventListener("keyup", (evento) => {
    if (evento.key === "Enter") enterSegurado = false;
  });
  el("filtro-texto").addEventListener("input", () => {
    filtroTexto = el("filtro-texto").value;
    aplicarFiltro();
  });
  el("botao-exportar").addEventListener("click", exportar);
  el("botao-importar").addEventListener("click", () => el("arquivo").click());
  el("arquivo").addEventListener("change", async () => {
    const arquivo = el("arquivo").files && el("arquivo").files[0];
    el("arquivo").value = "";
    await importarArquivo(arquivo);
  });
  el("botao-sair").addEventListener("click", sair);
  ligarTabela();
}

function iniciar() {
  ligar();
  el("lembrete-janeiro").hidden = !estaNoPrazo(new Date());
  const sessao = lerSessao();
  if (sessao) {
    abrir(sessao);
    return;
  }
  if (!criptoDisponivel()) {
    definirErroSenha("Abra esta página pelo link do site (https).");
    el("botao-entrar").disabled = true;
  }
  mostrarSenha();
}

try {
  iniciar();
} catch {
  const alvo = document.getElementById("erro-senha");
  if (alvo) alvo.textContent = "Não foi possível abrir a página. Atualize e tente de novo.";
}
