import fs from 'node:fs';
import path from 'node:path';
import { gerarTudo } from './gerar_site.mjs';

const ROOT = process.cwd();
const TIMELINE_PATH = path.join(ROOT, 'dados', 'timeline.json');

const STOPWORDS_PT = new Set([
  'a','o','as','os','de','da','do','das','dos','e','em','no','na','nos','nas','um','uma','uns','umas',
  'para','por','com','sem','sob','sobre','entre','que','se','ao','aos','a','ou','mas','como','mais',
  'menos','ja','foi','sao','ser','esta','estao','ter','tem','sua','seu','suas','seus','pelo','pela',
  'pelos','pelas','apos','ate','contra','caso','noticia','noticias','diz','afirma','segundo'
]);

export function normalizarTexto(str = '') {
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizarUrl(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    const keepParams = new URLSearchParams();
    for (const [k, v] of u.searchParams.entries()) {
      const kl = k.toLowerCase();
      if (kl.startsWith('utm_') || kl === 'fbclid' || kl === 'gclid' || kl === 'ref' || kl === 'oc' || kl === 'amp') {
        continue;
      }
      keepParams.append(k, v);
    }
    const qs = keepParams.toString();
    const pathname = u.pathname.replace(/\/amp\/?$/i, '').replace(/\/+$/, '') || '/';
    return `${u.protocol}//${u.hostname.replace(/^www\./i, '').toLowerCase()}${pathname}${qs ? '?' + qs : ''}`;
  } catch {
    return s.replace(/\/+$/, '').toLowerCase();
  }
}

export function extrairTokensSignificativos(texto = '') {
  return new Set(
    normalizarTexto(texto)
      .split(' ')
      .filter(w => w.length >= 3 && !STOPWORDS_PT.has(w))
  );
}

export function similaridadeJaccard(textoA = '', textoB = '') {
  const setA = extrairTokensSignificativos(textoA);
  const setB = extrairTokensSignificativos(textoB);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersecao = 0;
  for (const t of setA) {
    if (setB.has(t)) intersecao++;
  }
  const uniao = setA.size + setB.size - intersecao;
  return uniao > 0 ? intersecao / uniao : 0;
}

export function diferencaDiasISO(dataA = '', dataB = '') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataA) || !/^\d{4}-\d{2}-\d{2}$/.test(dataB)) return 9999;
  const tA = Date.parse(dataA + 'T00:00:00Z');
  const tB = Date.parse(dataB + 'T00:00:00Z');
  return Math.abs(Math.round((tA - tB) / 86400000));
}

export function dormir(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchGeminiComRetry(endpoint, body, tentativas = 4) {
  let ultimoErro = null;
  for (let i = 0; i < tentativas; i++) {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (resp.ok) {
      return await resp.json();
    }
    const errText = await resp.text();
    ultimoErro = new Error(`Erro na API Gemini (${resp.status}): ${errText.slice(0, 300)}`);
    if (resp.status === 429 || resp.status === 503 || resp.status === 500) {
      const espera = 5000 * Math.pow(2, i);
      console.warn(`Gemini retornou ${resp.status}. Aguardando ${Math.round(espera / 1000)}s antes de tentar novamente (${i + 1}/${tentativas})...`);
      await dormir(espera);
      continue;
    }
    throw ultimoErro;
  }
  throw ultimoErro || new Error('Falha ao consultar API Gemini após retentativas.');
}

export const SYSTEM_CURADORIA = `Você é o editor jurídico-documental do portal "Dossiê Caso OnilX".
Sua missão é analisar notícias captadas automaticamente de portais relevantes (tanto no radar diário quanto na busca retroativa) ou apurações enviadas pelo editor e decidir UMA das 4 ações:

1. "ignorar" — se for irrelevante ao caso OnilX/Onil Group/Activosx/Flexchange/Fábio Lino/Rental Coins, boato sem fonte aferida, opinião sem fato novo, ou mera republicação sem valor adicional.
2. "vincular_fonte" — USE ESTA AÇÃO quando a reportagem for de um portal relevante sobre um fato/etapa QUE JÁ ESTÁ REGISTRADO na base atual (mesmo acontecimento já documentado na linha do tempo), sem trazer um desdobramento inédito. Assim o portal indexa a matéria no Radar de Imprensa e vincula o link como fonte comprobatória no marco existente, SEM REPETIR nem duplicar a etapa na linha do tempo!
3. "atualizar_fato" — se trouxer um desdobramento NOVO (data, decisão, valor, número de ações, nova manifestação ou diligência ainda NÃO registrada em etapas_existentes) vinculado a um fato JÁ existente em timeline.json. Preserve o histórico anterior, adicione a nova etapa datada e atualize o resumo/status do fato e da frente correspondente (criminal, regulatorio ou civel) SOMENTE se a notícia for mais recente do que o status atual da frente.
4. "criar_fato" — se for um marco inédito relevante que inaugura um acontecimento novo não coberto por nenhum marco existente.

ATENÇÃO ESPECIAL PARA BUSCA RETROATIVA (ANTI-REPETIÇÃO):
- Compare sempre a data e o fato principal da notícia contra TODAS as etapas já listadas em "etapas_existentes" da base atual.
- Se a notícia for antiga e o evento já constar em "etapas_existentes", NUNCA use "atualizar_fato" nem "criar_fato" — use "vincular_fonte" apontando o "fato_id_alvo" correspondente.
- Em notícias retroativas que adicionem uma etapa intermediária passada a um fato existente, NÃO regrida o "novo_status_fato" nem a "frente_atualizada" para um estado antigo se já houver etapas mais novas naquele fato.

REGRAS INEGOCIÁVEIS DE BLINDAGEM JURÍDICA:
- Presunção constitucional de inocência: NUNCA afirme culpa, crime consumado, golpe comprovado ou fraude definitiva sem trânsito em julgado. Use termos estritamente técnicos ("apura", "investiga", "alega", "questiona nos autos", "determina em caráter liminar", "reporta").
- Separação fato vs. hipótese: diferencie claramente ato oficial/decisão judicial de tese investigativa ou relato de cliente.
- Contraponto obrigatório: todo fato novo ou atualizado deve incluir/manter o campo direito_defesa registrando a presunção de inocência e a posição pública do grupo Onil/OnilX (ou nota de que a defesa consta nos autos).
- Proteção a terceiros: NUNCA inclua CPF, endereços residenciais, telefones ou nomes de assessores, funcionários ou terceiros não citados nominalmente em atos oficiais ou na imprensa aferida.
- Português impecável, linguagem jornalística objetiva, sem adjetivos sensacionalistas e sem marcadores de citação.

RESPONDA EXCLUSIVAMENTE EM JSON VÁLIDO seguindo exatamente este esquema:
{
  "acao": "ignorar" | "vincular_fonte" | "atualizar_fato" | "criar_fato",
  "motivo_editorial": "breve justificativa",
  "fato_id_alvo": "id existente (obrigatório se acao=atualizar_fato ou vincular_fonte, senão null)",
  "novo_status_fato": "status atualizado curto do fato (opcional; null se notícia retroativa mais antiga que a última etapa)",
  "novo_resumo_fato": "resumo atualizado integrando o novo fato sem apagar o contexto anterior (opcional; null se notícia retroativa não mudar o panorama atual)",
  "frente_atualizada": {
    "id": "criminal" | "regulatorio" | "civel" | null,
    "status": "novo status curto da frente",
    "resumo": "novo resumo curto e atualizado da frente",
    "ultima_atualizacao": "YYYY-MM-DD"
  },
  "nova_etapa": {
    "data": "YYYY-MM-DD",
    "titulo_etapa": "título objetivo da etapa ou resumo curto da reportagem",
    "descricao": "descrição factual em 1 a 3 frases com dados verificáveis (datas, valores, varas, órgãos)",
    "fonte": "nome do portal relevante ou órgão oficial",
    "url": "url direta da matéria ou string vazia"
  },
  "novo_fato": {
    "id": "slug-unico-em-minusculas",
    "codigo": "MARCO XX",
    "categoria": "criminal" | "regulatorio" | "civel" | "dossie",
    "data_inicial": "YYYY-MM-DD",
    "status_atual": "status curto",
    "titulo": "título objetivo para SEO/GEO",
    "resumo": "resumo factual completo em 2 a 3 frases",
    "fatos_verificados": ["ponto 1", "ponto 2"],
    "direito_defesa": "cláusula obrigatória de direito de defesa e presunção de inocência",
    "fontes": [{"nome": "Nome do portal ou órgão", "url": ""}]
  }
}`;

function extrairJsonSeguro(raw = '') {
  const cleaned = String(raw || '').replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Não foi possível interpretar JSON retornado pelo Gemini.');
  }
}


export async function descobrirNoticiasViaGoogleSearch({ dataInicio, dataFim, ehRetroativo = false }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return [];

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = `Use a Busca do Google para localizar REPORTAGENS REAIS E VERIFICÁVEIS publicadas em portais jornalísticos brasileiros ou órgãos oficiais entre ${dataInicio} e ${dataFim} sobre:
- OnilX / Onil X / Onil Group / Onil Exchange / Onil Business / Activosx / Flexchange
- Fábio Lino de Almeida (caso OnilX)
- Atos da CVM, inquérito da Polícia Federal em Curitiba (9ª Vara Federal), MPF, ações cíveis ou pedido de falência Rental Coins / TJPR ligados à OnilX.

PRIORIZE AS NOTÍCIAS MAIS RECENTES (especialmente novembro e dezembro de 2026 até ${dataFim}).
Retorne APENAS notícias reais encontradas na busca, sem inventar URLs nem datas.
Responda EXCLUSIVAMENTE em JSON válido neste formato:
{
  "noticias": [
    {
      "titulo": "título real da matéria",
      "portal": "nome do portal ou órgão oficial",
      "dominio": "dominio.com.br",
      "data": "YYYY-MM-DD",
      "url": "URL real encontrada na busca",
      "resumo": "resumo objetivo em 2 a 3 frases com os fatos concretos da matéria"
    }
  ]
}`;

  try {
    const json = await fetchGeminiComRetry(endpoint, {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.1 }
    });

    const raw = json?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('\n') || '';
    const dados = extrairJsonSeguro(raw);
    const lista = Array.isArray(dados?.noticias) ? dados.noticias : [];

    // Mapeia groundingChunks para enriquecer URLs reais se o modelo devolveu URL vazia ou de redirect
    const chunks = json?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    return lista
      .filter(n => n && n.titulo)
      .map(n => {
        let url = String(n.url || '').trim();
        const dom = String(n.dominio || '').replace(/^www\./i, '').toLowerCase().trim();
        if ((!url || url.includes('vertexaisearch')) && chunks.length > 0) {
          const match = chunks.find(c => {
            const uri = (c?.web?.uri || '').toLowerCase();
            const title = (c?.web?.title || '').toLowerCase();
            return uri && !uri.includes('vertexaisearch') && (dom ? (uri.includes(dom) || title.includes(dom)) : false);
          });
          if (match?.web?.uri) url = match.web.uri;
        }
        const dataISO = /^\d{4}-\d{2}-\d{2}$/.test(n.data || '') ? n.data : dataFim;
        return {
          titulo: String(n.titulo).trim(),
          link: url,
          pubDate: dataISO,
          data_rss: dataISO,
          fonte: String(n.portal || dom || 'Imprensa').trim(),
          fonte_dominio: dom,
          descricao: String(n.resumo || n.titulo).trim(),
          grupo_consulta: ehRetroativo ? 'Busca Google (Retroativo)' : 'Busca Google (Recente)',
          origem_descoberta: 'google_search'
        };
      })
      .filter(n => n.link && !n.link.includes('vertexaisearch'));
  } catch (err) {
    console.warn(`Aviso na descoberta direta via Google Search: ${err.message}`);
    return [];
  }
}

export async function enriquecerNoticiaComBuscaGoogle(noticia) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { confirmada: true, fallback: true, resumo_factual: noticia.descricao || noticia.titulo, url_direta: noticia.link };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = `Use a Busca do Google para localizar e verificar esta notícia real de portal jornalístico brasileiro sobre o Caso OnilX / Grupo Onil / Fábio Lino / CVM / Polícia Federal / Rental Coins:

Título captado no Google News: ${noticia.titulo}
Portal: ${noticia.fonte} (${noticia.fonte_dominio || 'domínio não informado'})
Data RSS: ${noticia.pubDate || noticia.data_rss || 'não informada'}

Extraia os fatos concretos publicados na matéria (datas, valores, números de processo, decisões judiciais/CVM/PF, envolvidos citados oficialmente e eventual nota de defesa).
Responda APENAS com um objeto JSON válido neste formato (sem texto fora do JSON):
{
  "confirmada": true,
  "pertence_ao_caso_onilx": true,
  "data_publicacao": "YYYY-MM-DD",
  "url_direta": "URL direta da matéria no portal ou string vazia",
  "resumo_factual": "resumo objetivo em 2 a 4 frases com todos os fatos verificáveis da reportagem",
  "fatos_chave": ["dado verificável 1", "dado verificável 2"],
  "nota_defesa": "posição de defesa citada na matéria, se houver"
}`;

  try {
    const json = await fetchGeminiComRetry(endpoint, {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.1 }
    });

    const raw = json?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('\n') || '';
    const dados = extrairJsonSeguro(raw);

    const chunks = json?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    let urlMelhor = dados.url_direta || '';
    if ((!urlMelhor || urlMelhor.includes('vertexaisearch') || urlMelhor.includes('news.google.com')) && chunks.length > 0) {
      const domAlvo = (noticia.fonte_dominio || '').toLowerCase();
      const matchChunk = chunks.find(c => {
        const uri = (c?.web?.uri || '').toLowerCase();
        const title = (c?.web?.title || '').toLowerCase();
        return uri && !uri.includes('vertexaisearch') && (domAlvo ? (uri.includes(domAlvo) || title.includes(domAlvo)) : true);
      });
      if (matchChunk?.web?.uri) urlMelhor = matchChunk.web.uri;
    }

    return {
      confirmada: dados.confirmada !== false,
      pertence_ao_caso_onilx: dados.pertence_ao_caso_onilx !== false,
      data_publicacao: /^\d{4}-\d{2}-\d{2}$/.test(dados.data_publicacao || '') ? dados.data_publicacao : '',
      url_direta: (urlMelhor && !urlMelhor.includes('vertexaisearch')) ? urlMelhor : noticia.link,
      resumo_factual: dados.resumo_factual || noticia.descricao || noticia.titulo,
      fatos_chave: Array.isArray(dados.fatos_chave) ? dados.fatos_chave : [],
      nota_defesa: dados.nota_defesa || ''
    };
  } catch (err) {
    console.warn(`Aviso no enriquecimento Google Search: ${err.message}`);
    return { confirmada: true, fallback: true, resumo_factual: noticia.descricao || noticia.titulo, url_direta: noticia.link };
  }
}

export async function chamarGeminiCuradoria(promptUsuario) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Variável GEMINI_API_KEY não configurada nos Secrets do GitHub.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    system_instruction: { parts: [{ text: SYSTEM_CURADORIA }] },
    contents: [{ role: 'user', parts: [{ text: promptUsuario }] }],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json'
    }
  };

  const json = await fetchGeminiComRetry(endpoint, body);
  const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error('Resposta vazia da API Gemini.');

  return extrairJsonSeguro(raw);
}

function vincularFonteAoFato(fato, fonteNome, fonteUrl, dataEtapa) {
  let mudou = false;
  const urlNorm = normalizarUrl(fonteUrl);
  const nomeLimpo = String(fonteNome || '').trim();

  fato.fontes = Array.isArray(fato.fontes) ? fato.fontes : [];
  const jaTemUrl = urlNorm && fato.fontes.some(s => normalizarUrl(s.url) === urlNorm);
  const jaTemNomeSemUrl = nomeLimpo && fato.fontes.find(s => normalizarTexto(s.nome) === normalizarTexto(nomeLimpo) && !s.url);

  if (jaTemNomeSemUrl && fonteUrl) {
    jaTemNomeSemUrl.url = fonteUrl;
    mudou = true;
  } else if (!jaTemUrl && nomeLimpo) {
    const jaTemNomeIgual = fato.fontes.some(s => normalizarTexto(s.nome) === normalizarTexto(nomeLimpo) && (!fonteUrl || normalizarUrl(s.url) === urlNorm));
    if (!jaTemNomeIgual) {
      fato.fontes.push({ nome: nomeLimpo, url: fonteUrl || '' });
      mudou = true;
    }
  }

  // Se houver etapa existente na mesma data (+/- 3 dias) sem URL, preenche a URL como fonte direta
  if (fonteUrl && Array.isArray(fato.historico_atualizacoes)) {
    const etapaCompativel = fato.historico_atualizacoes.find(e =>
      !e.url && dataEtapa && diferencaDiasISO(e.data, dataEtapa) <= 3
    );
    if (etapaCompativel) {
      etapaCompativel.url = fonteUrl;
      mudou = true;
    }
  }
  return mudou;
}

export function aplicarDecisaoNoTimeline(decisao, origem = 'radar_diario', imagensAnexas = []) {
  if (!decisao || decisao.acao === 'ignorar') {
    return { alterado: false, indexar_radar: false, acao: 'ignorar', motivo: decisao?.motivo_editorial || 'Ignorado pela curadoria.' };
  }

  const timeline = JSON.parse(fs.readFileSync(TIMELINE_PATH, 'utf-8'));
  const hoje = new Date().toISOString().slice(0, 10);
  const imgsLimpa = Array.isArray(imagensAnexas)
    ? imagensAnexas.filter(im => im && im.arquivo).map(im => ({
        arquivo: String(im.arquivo).replace(/^\.?\//, ''),
        alt: String(im.alt || '').trim(),
        legenda: String(im.legenda || '').trim()
      }))
    : [];

  let fatoAlvoId = null;
  let fatoAlvoCodigo = null;
  let fatoAlvoStatus = null;
  let etapaData = decisao.nova_etapa?.data || hoje;
  let timelineAlterado = false;

  if (decisao.acao === 'vincular_fonte') {
    const fato = timeline.fatos.find(f => f.id === decisao.fato_id_alvo);
    if (!fato) {
      return { alterado: false, indexar_radar: false, acao: 'ignorar', motivo: `Fato alvo não encontrado para vincular fonte: ${decisao.fato_id_alvo}` };
    }
    const fonteNome = decisao.nova_etapa?.fonte || 'Portal aferido';
    const fonteUrl = decisao.nova_etapa?.url || '';
    timelineAlterado = vincularFonteAoFato(fato, fonteNome, fonteUrl, etapaData);

    if (timelineAlterado) {
      timeline.site.ultima_atualizacao = hoje;
      fs.writeFileSync(TIMELINE_PATH, JSON.stringify(timeline, null, 2), 'utf-8');
      gerarTudo();
    }
    return {
      alterado: timelineAlterado,
      indexar_radar: true,
      acao: 'vincular_fonte',
      motivo: decisao.motivo_editorial || 'Reportagem vinculada como fonte ao marco existente sem duplicar etapa.',
      fato_id: fato.id,
      fato_codigo: fato.codigo,
      status_atual: fato.status_atual,
      etapa_data: etapaData
    };
  }

  if (decisao.acao === 'atualizar_fato') {
    const fato = timeline.fatos.find(f => f.id === decisao.fato_id_alvo);
    if (!fato) {
      throw new Error(`fato_id_alvo não encontrado: ${decisao.fato_id_alvo}`);
    }
    const etapa = {
      data: decisao.nova_etapa?.data || hoje,
      titulo_etapa: decisao.nova_etapa?.titulo_etapa || 'Nova atualização aferida',
      descricao: decisao.nova_etapa?.descricao || '',
      fonte: decisao.nova_etapa?.fonte || 'Fonte aferida',
      url: decisao.nova_etapa?.url || '',
      origem
    };
    fato.historico_atualizacoes = fato.historico_atualizacoes || [];

    // Proteção anti-repetição em 3 níveis (URL normalizada, título/descrição semelhante próxima à mesma data)
    const etapaUrlNorm = normalizarUrl(etapa.url);
    const jaExisteEtapa = fato.historico_atualizacoes.some(e => {
      if (etapaUrlNorm && normalizarUrl(e.url) === etapaUrlNorm) return true;
      const proxDias = diferencaDiasISO(e.data, etapa.data);
      const simTitulo = similaridadeJaccard(e.titulo_etapa, etapa.titulo_etapa);
      const simDesc = similaridadeJaccard(`${e.titulo_etapa} ${e.descricao}`, `${etapa.titulo_etapa} ${etapa.descricao}`);
      if (proxDias <= 4 && (simTitulo >= 0.55 || simDesc >= 0.50)) return true;
      if (simTitulo >= 0.80) return true;
      return false;
    });

    if (jaExisteEtapa) {
      // Converte automaticamente em vincular_fonte para não perder o link e nunca duplicar!
      const vinculou = vincularFonteAoFato(fato, etapa.fonte, etapa.url, etapa.data);
      if (vinculou) {
        timeline.site.ultima_atualizacao = hoje;
        fs.writeFileSync(TIMELINE_PATH, JSON.stringify(timeline, null, 2), 'utf-8');
        gerarTudo();
      }
      return {
        alterado: vinculou,
        indexar_radar: true,
        acao: 'vincular_fonte',
        motivo: 'Etapa equivalente já constava na linha do tempo; fonte vinculada sem duplicação.',
        fato_id: fato.id,
        fato_codigo: fato.codigo,
        status_atual: fato.status_atual,
        etapa_data: etapa.data
      };
    }

    const ehMaisRecenteOuIgual = !fato.ultima_atualizacao || etapa.data >= fato.ultima_atualizacao;
    fato.historico_atualizacoes.push(etapa);
    if (ehMaisRecenteOuIgual) {
      fato.ultima_atualizacao = etapa.data;
      if (decisao.novo_status_fato) fato.status_atual = decisao.novo_status_fato;
      if (decisao.novo_resumo_fato) fato.resumo = decisao.novo_resumo_fato;
    }
    if (fato.data_inicial && etapa.data < fato.data_inicial) {
      fato.data_inicial = etapa.data;
    }

    vincularFonteAoFato(fato, etapa.fonte, etapa.url, etapa.data);

    if (imgsLimpa.length > 0) {
      fato.imagens = fato.imagens || [];
      for (const im of imgsLimpa) {
        if (!fato.imagens.some(x => x.arquivo === im.arquivo)) {
          fato.imagens.push(im);
        }
      }
    }
    fatoAlvoId = fato.id;
    fatoAlvoCodigo = fato.codigo;
    fatoAlvoStatus = fato.status_atual;
    etapaData = etapa.data;
    timelineAlterado = true;
  } else if (decisao.acao === 'criar_fato' && decisao.novo_fato) {
    const nf = decisao.novo_fato;
    const dataInicial = nf.data_inicial || decisao.nova_etapa?.data || hoje;

    // Checa se já existe um marco muito semelhante para impedir criação duplicada
    const marcoSemelhante = timeline.fatos.find(f =>
      similaridadeJaccard(f.titulo, nf.titulo) >= 0.62 &&
      diferencaDiasISO(f.data_inicial, dataInicial) <= 15
    );
    if (marcoSemelhante) {
      const fonteNome = decisao.nova_etapa?.fonte || nf.fontes?.[0]?.nome || 'Portal aferido';
      const fonteUrl = decisao.nova_etapa?.url || nf.fontes?.[0]?.url || '';
      const vinculou = vincularFonteAoFato(marcoSemelhante, fonteNome, fonteUrl, dataInicial);
      if (vinculou) {
        timeline.site.ultima_atualizacao = hoje;
        fs.writeFileSync(TIMELINE_PATH, JSON.stringify(timeline, null, 2), 'utf-8');
        gerarTudo();
      }
      return {
        alterado: vinculou,
        indexar_radar: true,
        acao: 'vincular_fonte',
        motivo: `Marco semelhante já existente (${marcoSemelhante.codigo}); reportagem vinculada sem duplicar.`,
        fato_id: marcoSemelhante.id,
        fato_codigo: marcoSemelhante.codigo,
        status_atual: marcoSemelhante.status_atual,
        etapa_data: dataInicial
      };
    }

    let slug = nf.id || `marco-${Date.now()}`;
    if (timeline.fatos.some(f => f.id === slug)) {
      slug = `${slug}-${Date.now().toString().slice(-4)}`;
    }
    const novoRegistro = {
      id: slug,
      codigo: nf.codigo || `MARCO ${String(timeline.fatos.length + 1).padStart(2, '0')}`,
      categoria: ['criminal', 'regulatorio', 'civel', 'dossie'].includes(nf.categoria) ? nf.categoria : 'civel',
      data_inicial: dataInicial,
      ultima_atualizacao: dataInicial,
      status_atual: nf.status_atual || 'Em acompanhamento',
      titulo: nf.titulo,
      resumo: nf.resumo,
      fatos_verificados: Array.isArray(nf.fatos_verificados) ? nf.fatos_verificados : [],
      direito_defesa: nf.direito_defesa || 'Os fatos relatados encontram-se em apuração ou tramitação, sem condenação definitiva. Todos os citados gozam da presunção constitucional de inocência.',
      fontes: Array.isArray(nf.fontes) ? nf.fontes : [{ nome: decisao.nova_etapa?.fonte || 'Portal aferido', url: decisao.nova_etapa?.url || '' }],
      imagens: imgsLimpa,
      historico_atualizacoes: [
        {
          data: dataInicial,
          titulo_etapa: decisao.nova_etapa?.titulo_etapa || nf.titulo,
          descricao: decisao.nova_etapa?.descricao || nf.resumo,
          fonte: decisao.nova_etapa?.fonte || (nf.fontes?.[0]?.nome ?? 'Portal aferido'),
          url: decisao.nova_etapa?.url || (nf.fontes?.[0]?.url ?? ''),
          origem
        }
      ]
    };
    timeline.fatos.push(novoRegistro);
    fatoAlvoId = novoRegistro.id;
    fatoAlvoCodigo = novoRegistro.codigo;
    fatoAlvoStatus = novoRegistro.status_atual;
    etapaData = dataInicial;
    timelineAlterado = true;
  }

  // Só atualiza o card das 3 Frentes se a notícia for igual ou mais recente do que a última atualização daquela frente
  if (timelineAlterado && decisao.frente_atualizada && decisao.frente_atualizada.id) {
    const frente = timeline.frentes.find(f => f.id === decisao.frente_atualizada.id);
    const dataFrenteNova = decisao.frente_atualizada.ultima_atualizacao || etapaData || hoje;
    if (frente && (!frente.ultima_atualizacao || dataFrenteNova >= frente.ultima_atualizacao)) {
      if (decisao.frente_atualizada.status) frente.status = decisao.frente_atualizada.status;
      if (decisao.frente_atualizada.resumo) frente.resumo = decisao.frente_atualizada.resumo;
      frente.ultima_atualizacao = dataFrenteNova;
    }
  }

  if (timelineAlterado) {
    timeline.site.ultima_atualizacao = hoje;
    fs.writeFileSync(TIMELINE_PATH, JSON.stringify(timeline, null, 2), 'utf-8');
    gerarTudo();
  }

  return {
    alterado: timelineAlterado,
    indexar_radar: timelineAlterado,
    acao: decisao.acao,
    motivo: decisao.motivo_editorial,
    fato_id: fatoAlvoId,
    fato_codigo: fatoAlvoCodigo,
    status_atual: fatoAlvoStatus,
    etapa_data: etapaData
  };
}
