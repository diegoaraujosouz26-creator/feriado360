// Feriado360: agregador de fontes. Chaves ficam exclusivamente no servidor.
import express from 'express';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(__dirname));
app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'Feriado360' }));

const UF = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
let municipalityCache = { at: 0, data: [] };
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const jsonFetch = async (url, options = {}, timeout = 9000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, headers: { accept: 'application/json', ...(options.headers || {}) } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally { clearTimeout(timer); }
};

async function getMunicipalities() {
  if (municipalityCache.data.length && Date.now() - municipalityCache.at < 24 * 60 * 60 * 1000) return municipalityCache.data;
  // Fonte primária: cadastro oficial de localidades do IBGE.
  try {
    const rows = await jsonFetch('https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome', {}, 15000);
    const data = rows.map(m => {
      const state = m['regiao-imediata']?.['regiao-intermediaria']?.UF || m.microrregiao?.mesorregiao?.UF || m['regiao-intermediaria']?.UF;
      return { id: String(m.id), name: m.nome, uf: state?.sigla || '', state: state?.nome || '' };
    }).filter(m => /^\d{7}$/.test(m.id) && m.name && m.uf);
    if (data.length > 5000) { municipalityCache = { at: Date.now(), data }; return data; }
    throw new Error('Cadastro IBGE incompleto');
  } catch (ibgeError) {
    // Fallback independente: BrasilAPI, consultada por UF. Só substitui a base se vier completa.
    const batches = await Promise.allSettled(UF.map(async uf => {
      const rows = await jsonFetch(`https://brasilapi.com.br/api/ibge/municipios/v1/${uf}?providers=gov,dados-abertos-br`, {}, 12000);
      return rows.map(m => ({ id: String(m.codigo_ibge || m.codigo || m.id), name: m.nome, uf, state: m.estado || '' }));
    }));
    const data = batches.filter(x => x.status === 'fulfilled').flatMap(x => x.value).filter(m => /^\d{7}$/.test(m.id) && m.name);
    const unique = [...new Map(data.map(m => [m.id, m])).values()];
    if (unique.length > 5000) { municipalityCache = { at: Date.now(), data: unique }; return unique; }
    if (municipalityCache.data.length) return municipalityCache.data;
    throw new Error('Fontes de municípios indisponíveis ou incompletas');
  }
}

app.get('/api/municipalities', async (req, res) => {
  try {
    const q = norm(req.query.q || '');
    if (q.length < 2) return res.json({ municipalities: [], source: 'IBGE/BrasilAPI' });
    const all = await getMunicipalities();
    const matches = all.filter(m => norm(m.name).includes(q) || m.id === String(req.query.q).trim()).slice(0, 40);
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ municipalities: matches, total: matches.length, source: 'IBGE (cadastro oficial), com fallback BrasilAPI' });
  } catch (error) { res.status(503).json({ error: 'Não foi possível consultar as bases de municípios. Tente novamente.' }); }
});

function normalizeHoliday(h, source) {
  const rawDate = h.date || h.data || h.data_feriado || '';
  let date = String(rawDate).slice(0, 10);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawDate)) { const [d,m,y] = rawDate.split('/'); date = `${y}-${m}-${d}`; }
  const rawType = String(h.type || h.tipo || h.abrangencia || '').toUpperCase();
  const type = rawType.includes('MUNIC') ? 'MUNICIPAL' : rawType.includes('ESTAD') || rawType === 'STATE' ? 'ESTADUAL' : rawType.includes('OPTION') || rawType.includes('FACULT') ? 'FACULTATIVO' : 'NACIONAL';
  return {
    date, name: h.name || h.nome || h.descricao || 'Feriado sem descrição', type,
    legal: h.base_legal || h.legislacao || h.lei || null,
    url: h.fonte_url || h.source_url || h.url || null,
    verified: h.verificado === true || h.verified === true,
    confidence: Number.isFinite(Number(h.confianca)) ? Number(h.confianca) : null,
    sources: [source]
  };
}

app.get('/api/holidays', async (req, res) => {
  const { ibge, year } = req.query;
  if (!/^\d{7}$/.test(String(ibge || '')) || !/^20\d{2}$/.test(String(year || ''))) return res.status(400).json({ error: 'Informe código IBGE de 7 dígitos e ano válido.' });
  const sources = [];
  const tasks = [];
  if (process.env.MUHBIANCO_API_KEY) tasks.push((async () => {
    const [data, coverage] = await Promise.all([
      jsonFetch(`https://api.muhbianco.com.br/api/latest/feriados?ano=${year}&ibge=${ibge}`, { headers: { 'X-API-Key': process.env.MUHBIANCO_API_KEY } }),
      jsonFetch(`https://api.muhbianco.com.br/api/latest/feriados/cobertura?ibge=${ibge}`, { headers: { 'X-API-Key': process.env.MUHBIANCO_API_KEY } }).catch(() => null)
    ]);
    return { id: 'MuhBianco', holidays: (data.feriados || []).map(h => normalizeHoliday(h, 'MuhBianco')), coverage: coverage?.niveis || null };
  })());
  if (process.env.FERIADOS_API_TOKEN) tasks.push((async () => {
    // A documentação oficial informa paginação (máx. 100 itens por página).
    const pages = [];
    let page = 1, totalPages = 1;
    do {
      const data = await jsonFetch(`https://feriadosapi.com/api/v1/feriados/cidade/${ibge}?ano=${year}&page=${page}&limit=100`, { headers: { Authorization: `Bearer ${process.env.FERIADOS_API_TOKEN}` } });
      pages.push(...(Array.isArray(data.feriados) ? data.feriados : []));
      totalPages = Number(data.meta?.total_pages || 1);
      page += 1;
    } while (page <= totalPages && page <= 20);
    return { id: 'FeriadosAPI', holidays: pages.map(h => normalizeHoliday(h, 'FeriadosAPI')), coverage: null };
  })());
  // BrasilAPI é uma fonte pública complementar para feriados nacionais e estaduais.
  tasks.push((async () => {
    const all = await jsonFetch(`https://brasilapi.com.br/api/feriados/v1/${year}`, {}, 10000);
    const uf = String(ibge).slice(0, 2);
    const ufInfo = await jsonFetch('https://servicodados.ibge.gov.br/api/v1/localidades/estados', {}, 10000).catch(() => []);
    const state = ufInfo.find(x => String(x.id) === uf);
    const stateData = state ? await jsonFetch(`https://brasilapi.com.br/api/feriados/v1/${year}?uf=${state.sigla}`, {}, 10000).catch(() => []) : [];
    const rows = [...(Array.isArray(all) ? all : []), ...(Array.isArray(stateData) ? stateData : [])];
    return { id: 'BrasilAPI', holidays: rows.map(h => normalizeHoliday(h, 'BrasilAPI')) .filter(h => h.type !== 'MUNICIPAL'), coverage: null };
  })());

  const settled = await Promise.allSettled(tasks);
  settled.forEach(x => { if (x.status === 'fulfilled') sources.push(x.value); });
  if (!sources.length) return res.status(503).json({ error: 'Nenhuma fonte de feriados respondeu. Configure pelo menos uma chave de API (MuhBianco ou FeriadosAPI); a BrasilAPI é consultada como complemento.' });

  // Consolidação auditável: só une registros com a mesma data e nome normalizado.
  // Confirmação automática exige 2 fontes independentes ou revisão manual declarada pela fonte.
  const merged = new Map();
  for (const source of sources) for (const h of source.holidays) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date) || !h.name || !Number.isFinite(Date.parse(`${h.date}T00:00:00Z`))) continue;
    const key = `${h.date}|${norm(h.name)}|${h.type}`;
    if (!merged.has(key)) merged.set(key, { ...h, sources: [...h.sources] });
    else {
      const old = merged.get(key);
      old.sources = [...new Set([...old.sources, ...h.sources])];
      old.verified = old.verified || h.verified;
      old.legal ||= h.legal; old.url ||= h.url;
      if (old.confidence == null) old.confidence = h.confidence;
    }
  }
  const holidays = [...merged.values()];

  // Detecta o mesmo feriado (nome/tipo) em datas diferentes entre provedores.
  const byIdentity = new Map();
  for (const h of holidays) {
    const key = `${norm(h.name)}|${h.type}`;
    if (!byIdentity.has(key)) byIdentity.set(key, []);
    byIdentity.get(key).push(h);
  }
  for (const variants of byIdentity.values()) {
    const dates = [...new Set(variants.map(h => h.date))];
    if (dates.length > 1) variants.forEach(h => {
      h.verification = 'DIVERGENTE';
      h.verificationLabel = 'Fontes indicam datas diferentes';
      h.conflictDates = dates;
    });
  }

  for (const h of holidays) {
    if (!h.verification) {
      if (h.verified) {
        h.verification = 'CONFIRMADO';
        h.verificationLabel = 'Revisado pela fonte';
      } else if (h.sources.length >= 2) {
        h.verification = 'CONFIRMADO';
        h.verificationLabel = 'Confirmado por múltiplas fontes';
      } else {
        h.verification = 'REVISAR';
        h.verificationLabel = 'Informação de uma fonte';
      }
    }
  }
  holidays.sort((a,b) => a.date.localeCompare(b.date));
  const municipalCoverage = sources.find(s => s.coverage)?.coverage || null;
  const verificationSummary = {
    confirmed: holidays.filter(h => h.verification === 'CONFIRMADO').length,
    review: holidays.filter(h => h.verification === 'REVISAR').length,
    divergent: holidays.filter(h => h.verification === 'DIVERGENTE').length
  };
  res.set('Cache-Control', 'public, max-age=1800');
  res.json({ ibge, year: Number(year), holidays, sources: sources.map(s => s.id), sourceFailures: tasks.length - sources.length, coverage: municipalCoverage, verificationSummary,
    note: 'Fontes independentes são consolidadas quando data e nome coincidem. Divergências permanecem visíveis; ausência de registro não comprova inexistência de feriado municipal.' });
});

const port = process.env.PORT || 3000;
app.listen(port, '0.0.0.0', () => console.log(`Feriado360 disponível na porta ${port}`));
