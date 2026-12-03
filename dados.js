export function simplificar(texto) {
  return String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

export function estaNoPrazo(data) {
  return data.getFullYear() === 2027 && data.getMonth() === 0;
}

export function hojeISO(data = new Date()) {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

export function dataIsoValida(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return false;
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const data = new Date(ano, mes - 1, dia);
  return data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia;
}

export function formatarDataBR(iso) {
  if (!dataIsoValida(iso)) return "";
  const [ano, mes, dia] = iso.split("-");
  return `${dia}/${mes}/${ano}`;
}

export function parsearData(texto) {
  const bruto = String(texto ?? "").trim();
  if (!bruto) return "";
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bruto);
  if (match) {
    const iso = `${match[1]}-${match[2]}-${match[3]}`;
    return dataIsoValida(iso) ? iso : "";
  }
  match = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(bruto);
  if (!match) return "";
  const iso = `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  return dataIsoValida(iso) ? iso : "";
}

export function interpretarNumero(texto) {
  const limpo = String(texto ?? "").trim();
  if (!limpo) return { tipo: "vazio" };
  if (!/^\d+$/.test(limpo)) return { tipo: "invalido" };
  const n = Number(limpo);
  if (!Number.isInteger(n) || n < 1 || n > 500) return { tipo: "invalido" };
  return { tipo: "ok", n };
}

export function resumir(lista, clientes) {
  const descontos = {};
  let comNome = 0;
  let resgatados = 0;
  for (const premio of lista) {
    descontos[premio.d] = (descontos[premio.d] || 0) + 1;
    const cliente = clientes[String(premio.n)];
    if (cliente?.nome && cliente.nome.trim()) comNome += 1;
    if (cliente?.resgatado) resgatados += 1;
  }
  return { descontos, comNome, resgatados, total: lista.length };
}

function csvCampo(valor) {
  const texto = String(valor ?? "");
  if (/[;"\r\n,]/.test(texto)) return `"${texto.replace(/"/g, '""')}"`;
  return texto;
}

export function montarCsv(premios, clientes) {
  const linhas = ["Número;Desconto;Nome do cliente;Resgatado;Data"];
  const ordenados = [...premios].sort((a, b) => a.n - b.n);
  for (const premio of ordenados) {
    const cliente = clientes[String(premio.n)] || {};
    const nome = String(cliente.nome || "").trim();
    const resgatado = Boolean(cliente.resgatado);
    const data = resgatado ? formatarDataBR(cliente.data) : "";
    linhas.push(
      [
        premio.n,
        csvCampo(premio.d),
        csvCampo(nome),
        resgatado ? "sim" : "não",
        csvCampo(data),
      ].join(";")
    );
  }
  return `\uFEFF${linhas.join("\r\n")}\r\n`;
}

function detectarSeparador(linha) {
  let ponto = 0;
  let virgula = 0;
  let aspas = false;
  for (let i = 0; i < linha.length; i += 1) {
    const c = linha[i];
    if (c === '"') {
      if (aspas && linha[i + 1] === '"') i += 1;
      else aspas = !aspas;
    } else if (!aspas && c === ";") ponto += 1;
    else if (!aspas && c === ",") virgula += 1;
  }
  return ponto >= virgula ? ";" : ",";
}

function parsearLinhaCsv(linha, sep) {
  const campos = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i += 1) {
    const c = linha[i];
    if (aspas) {
      if (c === '"') {
        if (linha[i + 1] === '"') {
          atual += '"';
          i += 1;
        } else aspas = false;
      } else atual += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) {
      campos.push(atual);
      atual = "";
    } else atual += c;
  }
  campos.push(atual);
  return campos;
}

function parsearSim(texto) {
  const t = simplificar(texto).trim();
  return ["sim", "s", "yes", "true", "1", "x", "resgatado"].includes(t);
}

function ehCabecalho(campos) {
  const primeiro = simplificar(campos[0] || "").trim();
  return primeiro === "numero" || primeiro === "n" || primeiro.startsWith("numero");
}

function mapearCabecalho(campos) {
  const norm = campos.map((c) => simplificar(c).trim());
  const achar = (...nomes) => norm.findIndex((c) => nomes.includes(c));
  const n = achar("numero", "n");
  const nome = achar("nome", "nome do cliente", "cliente");
  const resgatado = achar("resgatado", "usado");
  const data = achar("data", "data do resgate");
  return {
    n: n === -1 ? 0 : n,
    nome: nome === -1 ? 2 : nome,
    resgatado: resgatado === -1 ? 3 : resgatado,
    data: data === -1 ? 4 : data,
  };
}

export function lerCsv(texto) {
  const limpo = String(texto ?? "").replace(/^\uFEFF/, "");
  const linhas = limpo
    .split(/\r\n|\n|\r/)
    .filter((linha) => linha.trim() !== "" && !/^sep=/i.test(linha.trim()));
  if (linhas.length === 0) return [];
  const sep = detectarSeparador(linhas[0]);
  const primeira = parsearLinhaCsv(linhas[0], sep);
  let inicio = 0;
  let colunas = { n: 0, nome: 2, resgatado: 3, data: 4 };
  if (ehCabecalho(primeira)) {
    colunas = mapearCabecalho(primeira);
    inicio = 1;
  }
  const mapa = new Map();
  for (let i = inicio; i < linhas.length; i += 1) {
    const campos = parsearLinhaCsv(linhas[i], sep);
    const bruto = String(campos[colunas.n] ?? "").trim();
    if (!/^\d+$/.test(bruto)) continue;
    const n = Number(bruto);
    if (!Number.isInteger(n) || n < 1 || n > 500) continue;
    const nome = String(campos[colunas.nome] ?? "").trim().slice(0, 120);
    const resgatado = parsearSim(campos[colunas.resgatado] ?? "");
    const data = resgatado ? parsearData(campos[colunas.data] ?? "") : "";
    mapa.set(n, { n, nome, resgatado, data });
  }
  return [...mapa.values()];
}
