const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname;

// Opcional: se quiser usar a API da Invertexto para cobrir milhares de municípios automaticamente,
// basta criar a variável de ambiente INVERTECO_TOKEN no Render.
const INVERTEXTO_TOKEN = process.env.INVERTEXTO_TOKEN || "";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function normalizeText(str = "") {
  return String(str)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

// Feriados Estaduais fixos (MM-DD)
const FERIADOS_ESTADUAIS = {
  AC: [
    { mmdd: "01-23", name: "Dia do Evangélico" },
    { mmdd: "06-15", name: "Aniversário do Acre" },
    { mmdd: "09-05", name: "Dia da Amazônia" },
    { mmdd: "11-17", name: "Assinatura do Tratado de Petrópolis" }
  ],
  AL: [
    { mmdd: "06-24", name: "São João" },
    { mmdd: "06-29", name: "São Pedro" },
    { mmdd: "09-16", name: "Emancipação Política de Alagoas" }
  ],
  AM: [
    { mmdd: "09-05", name: "Elevação do Amazonas à categoria de província" }
  ],
  AP: [
    { mmdd: "03-19", name: "Dia de São José" },
    { mmdd: "09-13", name: "Criação do Território Federal" }
  ],
  BA: [
    { mmdd: "07-02", name: "Independência da Bahia" }
  ],
  CE: [
    { mmdd: "03-19", name: "Dia de São José" },
    { mmdd: "03-25", name: "Data Magna do Ceará" }
  ],
  DF: [
    { mmdd: "04-21", name: "Fundação de Brasília" },
    { mmdd: "11-30", name: "Dia do Evangélico" }
  ],
  ES: [
    { mmdd: "10-28", name: "Dia do Servidor Público Estadual" }
  ],
  GO: [
    { mmdd: "10-24", name: "Pedra Fundamental de Goiânia" }
  ],
  MA: [
    { mmdd: "07-28", name: "Adesão do Maranhão à Independência do Brasil" }
  ],
  MG: [
    { mmdd: "04-21", name: "Data Magna de Minas Gerais" }
  ],
  MS: [
    { mmdd: "10-11", name: "Criação do Estado de Mato Grosso do Sul" }
  ],
  MT: [
    { mmdd: "11-20", name: "Dia da Consciência Negra" }
  ],
  PA: [
    { mmdd: "08-15", name: "Adesão do Grão-Pará à Independência do Brasil" }
  ],
  PB: [
    { mmdd: "08-05", name: "Fundação do Estado da Paraíba" }
  ],
  PE: [
    { mmdd: "03-06", name: "Revolução Pernambucana de 1817" }
  ],
  PI: [
    { mmdd: "10-19", name: "Dia do Piauí" }
  ],
  PR: [
    { mmdd: "12-19", name: "Emancipação Política do Paraná" }
  ],
  RJ: [
    { mmdd: "04-23", name: "Dia de São Jorge" }
  ],
  RN: [
    { mmdd: "10-03", name: "Mártires de Cunhaú e Uruaçu" }
  ],
  RO: [
    { mmdd: "01-04", name: "Criação do Estado de Rondônia" },
    { mmdd: "06-18", name: "Dia do Evangélico" }
  ],
  RR: [
    { mmdd: "10-05", name: "Criação do Estado de Roraima" }
  ],
  RS: [
    { mmdd: "09-20", name: "Revolução Farroupilha (Dia do Gaúcho)" }
  ],
  SC: [
    { mmdd: "08-11", name: "Criação da Capitania de Santa Catarina" }
  ],
  SE: [
    { mmdd: "07-08", name: "Emancipação Política de Sergipe" }
  ],
  SP: [
    { mmdd: "07-09", name: "Revolução Constitucionalista de 1932" }
  ],
  TO: [
    { mmdd: "10-05", name: "Criação do Estado do Tocantins" }
  ]
};

// Base local de Feriados Municipais (chave: "uf:cidade-normalizada" ou código IBGE)
const FERIADOS_MUNICIPAIS = {
  "sp:elias fausto": [
    { mmdd: "11-30", name: "Aniversário de Elias Fausto / Feriado Municipal" }
  ],
  "3514908": [
    { mmdd: "11-30", name: "Aniversário de Elias Fausto / Feriado Municipal" }
  ],
  "sp:mogi das cruzes": [
    { mmdd: "07-26", name: "Dia de Sant'Ana (Padroeira)" },
    { mmdd: "09-01", name: "Aniversário de Mogi das Cruzes" }
  ],
  "sp:sao paulo": [
    { mmdd: "01-25", name: "Aniversário da Cidade de São Paulo" }
  ]
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(data));
}

// Busca feriados nacionais na BrasilAPI
async function fetchNationalHolidays(year) {
  const response = await fetch(`https://brasilapi.com.br/api/feriados/v1/${year}`);
  if (!response.ok) {
    throw new Error(`BrasilAPI retornou status ${response.status}`);
  }
  const list = await response.json();
  return list.map((item) => ({
    date: item.date,
    name: item.name,
    type: item.type || "national",
    scope: "nacional"
  }));
}

// Busca opcional na API Invertexto (se INVERTEXTO_TOKEN estiver configurado)
async function fetchInvertextoHolidays(year, state, ibge) {
  if (!INVERTEXTO_TOKEN) return [];

  const params = new URLSearchParams({ token: INVERTEXTO_TOKEN });
  if (state) params.set("state", state.toUpperCase());
  if (ibge) params.set("ibge", String(ibge));

  const response = await fetch(
    `https://api.invertexto.com/v1/holidays/${year}?${params.toString()}`
  );
  if (!response.ok) return [];

  const list = await response.json();
  return list.map((item) => ({
    date: item.date,
    name: item.name,
    type: item.type || "municipal",
    scope: item.level || "municipal"
  }));
}

function getStateHolidays(year, uf) {
  if (!uf) return [];
  const entries = FERIADOS_ESTADUAIS[String(uf).toUpperCase()] || [];
  return entries.map((item) => ({
    date: `${year}-${item.mmdd}`,
    name: item.name,
    type: "state",
    scope: "estadual"
  }));
}

function getMunicipalHolidays(year, uf, cidade, ibge) {
  const keysToTry = [];
  if (ibge) keysToTry.push(String(ibge).trim());
  if (uf && cidade) {
    keysToTry.push(`${normalizeText(uf)}:${normalizeText(cidade)}`);
  }

  const found = [];
  for (const key of keysToTry) {
    if (FERIADOS_MUNICIPAIS[key]) {
      found.push(...FERIADOS_MUNICIPAIS[key]);
      break;
    }
  }

  return found.map((item) => ({
    date: `${year}-${item.mmdd}`,
    name: item.name,
    type: "municipal",
    scope: "municipal"
  }));
}

async function getAllHolidays({ year, uf, cidade, ibge }) {
  const [nacionais, externos] = await Promise.all([
    fetchNationalHolidays(year),
    fetchInvertextoHolidays(year, uf, ibge).catch(() => [])
  ]);

  const estaduais = getStateHolidays(year, uf);
  const municipais = getMunicipalHolidays(year, uf, cidade, ibge);

  // Mescla e remove duplicados pela combinação data + nome normalizado
  const merged = [...nacionais, ...estaduais, ...municipais, ...externos];
  const seen = new Set();
  const unique = [];

  for (const item of merged) {
    const key = `${item.date}|${normalizeText(item.name)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
    }
  }

  unique.sort((a, b) => a.date.localeCompare(b.date));
  return unique;
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  // Verificação de saúde do servidor
  if (url.pathname === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      app: "Feriado360",
      status: "online"
    });
  }

  // Consulta de feriados:
  // Suporta /api/feriados/2026?uf=SP&cidade=Elias%20Fausto&ibge=3514908
  // E também /api/feriados/2026/SP/Elias%20Fausto
  const holidayMatch = url.pathname.match(
    /^\/api\/feriados\/(\d{4})(?:\/([a-zA-Z]{2})\/([^/]+))?$/
  );

  if (holidayMatch) {
    const year = Number(holidayMatch[1]);
    const uf = holidayMatch[2] || url.searchParams.get("uf") || "";
    const cidade = holidayMatch[3]
      ? decodeURIComponent(holidayMatch[3])
      : url.searchParams.get("cidade") || url.searchParams.get("city") || "";
    const ibge = url.searchParams.get("ibge") || "";

    if (year < 1900 || year > 2100) {
      return sendJson(res, 400, { error: "Ano inválido." });
    }

    try {
      const holidays = await getAllHolidays({ year, uf, cidade, ibge });
      return sendJson(res, 200, holidays);
    } catch (error) {
      console.error("Erro ao consultar feriados:", error);
      return sendJson(res, 502, {
        error: "Serviço de feriados temporariamente indisponível."
      });
    }
  }

  // Arquivos do site
  let requestedPath = decodeURIComponent(url.pathname);

  if (requestedPath === "/") {
    requestedPath = "/index.html";
  }

  const filePath = path.resolve(PUBLIC_DIR, "." + requestedPath);

  if (
    !filePath.startsWith(PUBLIC_DIR + path.sep) &&
    filePath !== path.join(PUBLIC_DIR, "index.html")
  ) {
    return sendJson(res, 403, { error: "Acesso negado." });
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      return sendJson(res, 404, { error: "Arquivo não encontrado." });
    }

    const contentType =
      MIME_TYPES[path.extname(filePath).toLowerCase()] ||
      "application/octet-stream";

    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    console.error(error);
    sendJson(res, 500, { error: "Erro interno do servidor." });
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Feriado360 iniciado na porta ${PORT}`);
});