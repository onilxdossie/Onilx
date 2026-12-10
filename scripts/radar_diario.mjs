import fs from 'node:fs';
import path from 'node:path';
import {
  normalizarTexto,
  normalizarUrl,
  similaridadeJaccard,
  diferencaDiasISO,
  dormir,
  enriquecerNoticiaComBuscaGoogle,
  chamarGeminiCuradoria,
  aplicarDecisaoNoTimeline
} from './curadoria_core.mjs';
import { gerarTudo } from './gerar_site.mjs';

const ROOT = process.cwd();
const TIMELINE_PATH = path.join(ROOT, 'dados', 'timeline.json');
const PROC_PATH = path.join(ROOT, 'dados', 'processados.json');
const KW_PATH = path.join(ROOT, 'dados', 'palavras_chave.json');
const RADAR_INDEX_PATH = path.join(ROOT, 'dados', 'noticias_radar.json');

function extrairDominio(urlStr = '') {
  try {
    const u = new URL(urlStr);
    return u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return String(urlStr || '')
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0]
      .toLowerCase()
      .trim();
  }
}

function extrairTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  if (!m) return '';
  return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extrairSourceInfo(itemXml) {
  const m = itemXml.match(/<source([^>]*)>([\s\S]*?)<\/source>/i);
  if (!m) return { nome: 'Imprensa', dominio: '' };
  const attrs = m[1] || '';
  const nome = (m[2] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').trim() || 'Imprensa';
  const urlMatch = attrs.match(/url=["']([^"']+)["']/i);
  const dominio = urlMatch ? extrairDominio(urlMatch[1]) : '';
  return { nome, dominio };
}

function converterDataISO(pubDateStr = '') {
  const d = new Date(pubDateStr);
  if (!Number.isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function addDiasISO(iso, dias) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function gerarBlocosRetroativos(dataInicio, dataFim, blocoDias = 60) {
  const blocos = [];
  let cursor = dataInicio;
  while (cursor <= dataFim) {
    let fimBloco = addDiasISO(cursor, blocoDias);
    if (fimBloco > addDiasISO(dataFim, 1)) {
      fimBloco = addDiasISO(dataFim, 1);
    }
    blocos.push({ after: cursor, before: fimBloco });
    cursor = fimBloco;
  }
  return blocos;
}

function ehPortalRelevante(noticia, listaPortais = []) {
  if (!Array.isArray(listaPortais) || listaPortais.length === 0) return true;
  const dom = (noticia.fonte_dominio || '').toLowerCase();
  const nomeNorm = normalizarTexto(noticia.fonte || '');

  return listaPortais.some(item => {
    const alvo = String(item || '').trim().toLowerCase();
    if (!alvo) return false;
    if (alvo.includes('.')) {
      const alvoDom = extrairDominio(alvo);
      if (dom && (dom === alvoDom || dom.endsWith('.' + alvoDom))) return true;
      const raizAlvo = alvoDom.split('.')[0];
      if (raizAlvo.length >= 4 && nomeNorm.includes(raizAlvo)) return true;
      return false;
    }
    const alvoNorm = normalizarTexto(alvo);
    return alvoNorm.length >= 2 && (nomeNorm.includes(alvoNorm) || (dom && dom.includes(alvoNorm)));
  });
}

async function buscarRssGoogleNews(queryCompleta, maxItens = 10) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(queryCompleta)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
  const resp = await fetch(url, { headers: { 'User-Agent': 'DossieOnilX-Radar/5.0' } });
  if (!resp.ok) return [];
  const xml = await resp.text();
  const itens = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  return itens.slice(0, maxItens).map(item => {
    const src = extrairSourceInfo(item);
    const tituloBruto = extrairTag(item, 'title');
    const sufixo = ` - ${src.nome}`;
    const tituloLimpo = tituloBruto.endsWith(sufixo) ? tituloBruto.slice(0, -sufixo.length).trim() : tituloBruto;
    const pubDate = extrairTag(item, 'pubDate');
    return {
      titulo: tituloLimpo || tituloBruto,
      link: extrairTag(item, 'link'),
      pubDate,
      data_rss: converterDataISO(pubDate),
      fonte: src.nome,
      fonte_dominio: src.dominio,
      descricao: extrairTag(item, 'description')
    };
  });
}

function carregarIndiceRadar() {
  if (!fs.existsSync(RADAR_INDEX_PATH)) {
    return { ultima_atualizacao: '', ultima_varredura_retroativa: null, noticias: [] };
  }
  return JSON.parse(fs.readFileSync(RADAR_INDEX_PATH, 'utf-8'));
}

function jaExisteNoIndice(indice, titulo, portal, url, dataISO) {
  const urlNorm = normalizarUrl(url);
  const titNorm = normalizarTexto(titulo);
  const portNorm = normalizarTexto(portal);
  return (indice.noticias || []).some(n => {
    if (urlNorm && normalizarUrl(n.url) === urlNorm) return true;
    if (normalizarTexto(n.titulo) === titNorm && normalizarTexto(n.portal) === portNorm) return true;
    if (diferencaDiasISO(n.data, dataISO) <= 4 && similaridadeJaccard(n.titulo, titulo) >= 0.72) return true;
    return false;
  });
}

function registrarNoticiaNoIndice(indice, registro) {
  indice.noticias = indice.noticias || [];
  if (jaExisteNoIndice(indice, registro.titulo, registro.portal, registro.url, registro.data)) {
    return false;
  }
  indice.noticias.unshift(registro);
  indice.noticias.sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  indice.noticias = indice.noticias.slice(0, 250);
  indice.ultima_atualizacao = new Date().toISOString().slice(0, 10);
  return true;
}

function criarFingerprint(titulo, dataISO) {
  return `${dataISO || 'sem-data'}|${normalizarTexto(titulo).slice(0, 90)}`;
}

async function main() {
  const proc = JSON.parse(fs.readFileSync(PROC_PATH, 'utf-8'));
  const kwCfg = JSON.parse(fs.readFileSync(KW_PATH, 'utf-8'));
  const indiceRadar = carregarIndiceRadar();

  const hoje = new Date().toISOString().slice(0, 10);
  const modoBusca = (process.env.MODO_BUSCA || 'diario').trim().toLowerCase(); // diario | retroativo
  const ehRetroativo = modoBusca === 'retroativo';

  const janelaDias = Number(kwCfg.janela_dias || 7);
  const maxItensPorConsulta = Number(kwCfg.max_itens_por_consulta || 10);
  const limiteEnv = Number(process.env.LIMITE_NOTICIAS || 0);
  const maxCuradas = limiteEnv > 0
    ? Math.min(limiteEnv, 40)
    : (ehRetroativo ? 20 : Number(kwCfg.max_noticias_curadas_por_execucao || 10));
  const somenteRelevantes = kwCfg.somente_portais_relevantes !== false;
  const usarEnriquecimento = kwCfg.usar_busca_google_enriquecimento !== false;
  const pausaMs = Number(kwCfg.pausa_entre_chamadas_ms || 3500);
  const portaisRelevantes = Array.isArray(kwCfg.portais_relevantes) ? kwCfg.portais_relevantes : [];
  const consultasAtivas = (kwCfg.consultas || []).filter(c => c.ativa !== false && c.query);

  const dataInicioRetro = /^\d{4}-\d{2}-\d{2}$/.test(process.env.DATA_INICIO || '')
    ? process.env.DATA_INICIO
    : (kwCfg.retroativo_data_inicio_padrao || '2025-11-01');
  const dataFimRetro = /^\d{4}-\d{2}-\d{2}$/.test(process.env.DATA_FIM || '')
    ? process.env.DATA_FIM
    : hoje;
  const blocoDias = Math.max(15, Number(kwCfg.retroativo_bloco_dias || 60));

  const vistosUrl = new Set((proc.urls_processadas || []).map(normalizarUrl));
  const vistosTitulo = new Set((proc.titulos_processados || []).map(normalizarTexto));
  const vistosFp = new Set(proc.fingerprints_processados || []);

  // Também carrega URLs/títulos já presentes no índice do Radar para garantir zero repetição mesmo se processados.json for limpo
  for (const n of (indiceRadar.noticias || [])) {
    if (n.url) vistosUrl.add(normalizarUrl(n.url));
    if (n.titulo) vistosTitulo.add(normalizarTexto(n.titulo));
  }

  const candidatas = [];
  const candidatasLoteUrl = new Set();
  const candidatasLoteTitulo = new Set();
  let ignoradasPorPortal = 0;
  let ignoradasJaProcessadas = 0;

  const janelasConsulta = ehRetroativo
    ? gerarBlocosRetroativos(dataInicioRetro, dataFimRetro, blocoDias)
    : [{ modo: 'recente', when: janelaDias }];

  console.log(
    ehRetroativo
      ? `Iniciando RADAR RETROATIVO (${dataInicioRetro} até ${dataFimRetro} em ${janelasConsulta.length} blocos de ${blocoDias}d | ${consultasAtivas.length} consultas | limite ${maxCuradas} matérias nesta rodada)`
      : `Iniciando RADAR DIÁRIO (janela ${janelaDias}d | ${consultasAtivas.length} consultas | limite ${maxCuradas} matérias)`
  );

  for (const bloco of janelasConsulta) {
    for (const itemCfg of consultasAtivas) {
      const qFinal = ehRetroativo
        ? `${itemCfg.query} after:${bloco.after} before:${bloco.before}`
        : `${itemCfg.query} when:${janelaDias}d`;
      try {
        const lista = await buscarRssGoogleNews(qFinal, ehRetroativo ? 25 : maxItensPorConsulta);
        for (const n of lista) {
          const urlNorm = normalizarUrl(n.link);
          const titNorm = normalizarTexto(n.titulo);
          const fp = criarFingerprint(n.titulo, n.data_rss);

          if (!urlNorm || !titNorm) continue;
          if (vistosUrl.has(urlNorm) || vistosTitulo.has(titNorm) || vistosFp.has(fp)) {
            ignoradasJaProcessadas++;
            continue;
          }
          if (candidatasLoteUrl.has(urlNorm) || candidatasLoteTitulo.has(titNorm)) continue;

          // Evita duplicatas quase idênticas dentro do mesmo lote (ex.: mesmo título com pequena variação em 2 buscas)
          const duplicadaNoLote = candidatas.some(c =>
            diferencaDiasISO(c.data_rss, n.data_rss) <= 3 &&
            similaridadeJaccard(c.titulo, n.titulo) >= 0.72
          );
          if (duplicadaNoLote) continue;

          if (somenteRelevantes && !ehPortalRelevante(n, portaisRelevantes)) {
            ignoradasPorPortal++;
            continue;
          }

          candidatasLoteUrl.add(urlNorm);
          candidatasLoteTitulo.add(titNorm);
          candidatas.push({ ...n, grupo_consulta: itemCfg.grupo || 'Geral' });
        }
      } catch (e) {
        console.error(`Falha na consulta "${qFinal}":`, e.message);
      }
    }
  }

  // No modo retroativo, processa do mais antigo para o mais recente para a linha do tempo evoluir na ordem certa
  // (Na hora de renderizar o site, o gerar_site.mjs sempre coloca os fatos MAIS RECENTES no topo!)
  if (ehRetroativo) {
    candidatas.sort((a, b) => (a.data_rss || '').localeCompare(b.data_rss || ''));
  } else {
    candidatas.sort((a, b) => (b.data_rss || '').localeCompare(a.data_rss || ''));
  }

  const loteAtual = candidatas.slice(0, maxCuradas);
  const pendentesRestantes = Math.max(0, candidatas.length - loteAtual.length);

  console.log(
    `Triagem RSS: ${candidatas.length} notícia(s) inédita(s) de portais relevantes ` +
    `(${ignoradasJaProcessadas} já processadas, ${ignoradasPorPortal} fora da lista de portais). ` +
    `Processando ${loteAtual.length} nesta rodada (${pendentesRestantes} restantes para próxima rodada se necessário).`
  );

  let alteracoesTimeline = 0;
  let novasIndexadas = 0;
  let vinculadasSemDuplicar = 0;
  let avaliadasComSucesso = 0;

  for (let idx = 0; idx < loteAtual.length; idx++) {
    const noticia = loteAtual[idx];
    if (idx > 0 && pausaMs > 0) {
      await dormir(pausaMs);
    }

    try {
      let enriquecida = {
        confirmada: true,
        pertence_ao_caso_onilx: true,
        data_publicacao: noticia.data_rss,
        url_direta: noticia.link,
        resumo_factual: noticia.descricao || noticia.titulo,
        fatos_chave: [],
        nota_defesa: ''
      };

      if (usarEnriquecimento) {
        enriquecida = await enriquecerNoticiaComBuscaGoogle(noticia);
        if (enriquecida.pertence_ao_caso_onilx === false) {
          console.log(`-> [descartada-busca] (${noticia.fonte}) ${noticia.titulo}`);
          vistosUrl.add(normalizarUrl(noticia.link));
          vistosTitulo.add(normalizarTexto(noticia.titulo));
          vistosFp.add(criarFingerprint(noticia.titulo, noticia.data_rss));
          avaliadasComSucesso++;
          continue;
        }
      }

      const urlFinal = enriquecida.url_direta || noticia.link;
      const urlFinalNorm = normalizarUrl(urlFinal);
      const dataFinal = enriquecida.data_publicacao || noticia.data_rss;

      if (urlFinalNorm && urlFinalNorm !== normalizarUrl(noticia.link) && vistosUrl.has(urlFinalNorm)) {
        console.log(`-> [duplicada-url-direta] (${noticia.fonte}) ${noticia.titulo}`);
        vistosUrl.add(normalizarUrl(noticia.link));
        vistosTitulo.add(normalizarTexto(noticia.titulo));
        vistosFp.add(criarFingerprint(noticia.titulo, dataFinal));
        avaliadasComSucesso++;
        continue;
      }

      if (jaExisteNoIndice(indiceRadar, noticia.titulo, noticia.fonte, urlFinal, dataFinal)) {
        console.log(`-> [ja-indexada] (${noticia.fonte}) ${noticia.titulo}`);
        vistosUrl.add(normalizarUrl(noticia.link));
        if (urlFinalNorm) vistosUrl.add(urlFinalNorm);
        vistosTitulo.add(normalizarTexto(noticia.titulo));
        vistosFp.add(criarFingerprint(noticia.titulo, dataFinal));
        avaliadasComSucesso++;
        continue;
      }

      const timelineAtual = JSON.parse(fs.readFileSync(TIMELINE_PATH, 'utf-8'));
      const resumoFrentes = timelineAtual.frentes || [];
      // Envia TODAS as etapas já existentes (resumidas) para o Gemini nunca repetir nenhum fato passado!
      const resumoBase = timelineAtual.fatos.map(f => ({
        id: f.id,
        codigo: f.codigo,
        categoria: f.categoria,
        titulo: f.titulo,
        data_inicial: f.data_inicial,
        ultima_atualizacao: f.ultima_atualizacao,
        status_atual: f.status_atual,
        etapas_existentes: (f.historico_atualizacoes || []).map(e => ({
          data: e.data,
          titulo_etapa: e.titulo_etapa,
          fonte: e.fonte
        }))
      }));

      const prompt = `MODO DE EXECUÇÃO: ${ehRetroativo ? 'BUSCA RETROATIVA HISTÓRICA (evite absolutamente repetir etapas já listadas em etapas_existentes; use "vincular_fonte" se o fato já estiver documentado!)' : 'RADAR DIÁRIO'}

NOTÍCIA CAPTADA DE PORTAL RELEVANTE (Grupo: ${noticia.grupo_consulta}):
Portal: ${noticia.fonte} (${noticia.fonte_dominio || 'domínio aferido'})
Título: ${noticia.titulo}
Data de publicação: ${dataFinal}
URL: ${urlFinal}
Resumo factual apurado da matéria: ${enriquecida.resumo_factual}
Fatos-chave extraídos: ${JSON.stringify(enriquecida.fatos_chave || [])}
Nota de defesa citada na matéria: ${enriquecida.nota_defesa || 'Não mencionada no trecho'}

STATUS ATUAL DAS 3 FRENTES:
${JSON.stringify(resumoFrentes, null, 2)}

BASE COMPLETA DE FATOS E ETAPAS JÁ DOCUMENTADAS NO DOSSIÊ:
${JSON.stringify(resumoBase, null, 2)}

Decida entre "ignorar", "vincular_fonte", "atualizar_fato" ou "criar_fato" seguindo estritamente a política anti-repetição e a blindagem jurídica.`;

      const decisao = await chamarGeminiCuradoria(prompt);
      const res = aplicarDecisaoNoTimeline(decisao, 'radar_diario');
      console.log(`-> [${res.acao}] (${noticia.fonte} | ${dataFinal}) ${noticia.titulo} | ${res.motivo}`);

      // Marca como processada somente após avaliação bem-sucedida
      vistosUrl.add(normalizarUrl(noticia.link));
      if (urlFinalNorm) vistosUrl.add(urlFinalNorm);
      vistosTitulo.add(normalizarTexto(noticia.titulo));
      vistosFp.add(criarFingerprint(noticia.titulo, dataFinal));
      avaliadasComSucesso++;

      if (res.alterado && res.acao !== 'vincular_fonte') {
        alteracoesTimeline++;
      }
      if (res.acao === 'vincular_fonte') {
        vinculadasSemDuplicar++;
      }

      if (res.indexar_radar) {
        const adicionouIndice = registrarNoticiaNoIndice(indiceRadar, {
          id: `rad-${dataFinal.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`,
          data: res.etapa_data || dataFinal,
          titulo: noticia.titulo,
          portal: noticia.fonte,
          dominio: noticia.fonte_dominio || extrairDominio(urlFinal),
          url: urlFinal,
          resumo: decisao.nova_etapa?.descricao || enriquecida.resumo_factual || noticia.titulo,
          grupo_consulta: noticia.grupo_consulta,
          acao_aplicada: res.acao,
          fato_id: res.fato_id || '',
          fato_codigo: res.fato_codigo || ''
        });
        if (adicionouIndice) novasIndexadas++;
      }
    } catch (err) {
      console.error(`Erro ao avaliar notícia "${noticia.titulo}" (ficará pendente para próxima rodada):`, err.message);
    }
  }

  if (novasIndexadas > 0 || ehRetroativo) {
    if (ehRetroativo) {
      indiceRadar.ultima_varredura_retroativa = {
        executada_em: new Date().toISOString(),
        periodo: `${dataInicioRetro} a ${dataFimRetro}`,
        avaliadas: avaliadasComSucesso,
        novas_etapas_timeline: alteracoesTimeline,
        fontes_vinculadas: vinculadasSemDuplicar,
        noticias_indexadas: novasIndexadas,
        pendentes_restantes: pendentesRestantes
      };
    }
    if (novasIndexadas > 0) {
      fs.writeFileSync(RADAR_INDEX_PATH, JSON.stringify(indiceRadar, null, 2), 'utf-8');
      gerarTudo();
    } else if (ehRetroativo && avaliadasComSucesso > 0) {
      fs.writeFileSync(RADAR_INDEX_PATH, JSON.stringify(indiceRadar, null, 2), 'utf-8');
    }
  }

  if (avaliadasComSucesso > 0 || alteracoesTimeline > 0 || novasIndexadas > 0) {
    proc.ultima_execucao_radar = new Date().toISOString();
    proc.urls_processadas = Array.from(vistosUrl).slice(-3000);
    proc.titulos_processados = Array.from(vistosTitulo).slice(-3000);
    proc.fingerprints_processados = Array.from(vistosFp).slice(-3000);
    proc.log_execucoes = [
      ...(proc.log_execucoes || []).slice(-39),
      {
        data: proc.ultima_execucao_radar,
        modo: modoBusca,
        periodo: ehRetroativo ? `${dataInicioRetro}..${dataFimRetro}` : `ultimos_${janelaDias}d`,
        consultas: consultasAtivas.length,
        relevantes_encontradas: candidatas.length,
        avaliadas_rodada: avaliadasComSucesso,
        pendentes_restantes: pendentesRestantes,
        filtradas_fora_lista: ignoradasPorPortal,
        alteracoes_timeline: alteracoesTimeline,
        fontes_vinculadas: vinculadasSemDuplicar,
        noticias_indexadas: novasIndexadas
      }
    ];
    fs.writeFileSync(PROC_PATH, JSON.stringify(proc, null, 2), 'utf-8');
  }

  console.log(
    `Radar v5 (${modoBusca}) finalizado. ` +
    `Novas etapas na linha do tempo: ${alteracoesTimeline} | ` +
    `Fontes vinculadas sem repetir: ${vinculadasSemDuplicar} | ` +
    `Notícias indexadas no Radar: ${novasIndexadas} | ` +
    `Pendentes restantes: ${pendentesRestantes}`
  );
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
