import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TIMELINE_PATH = path.join(ROOT, 'dados', 'timeline.json');
const MURO_PATH = path.join(ROOT, 'dados', 'muro.json');
const RADAR_INDEX_PATH = path.join(ROOT, 'dados', 'noticias_radar.json');

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateBR(iso = '') {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-');
  const meses = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  return `${d} ${meses[Number(m) - 1] || m} ${y}`;
}

function formatBRL(num = 0) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(num) || 0);
}

function catLabel(cat) {
  const map = {
    criminal: 'Criminal (PF/MPF)',
    regulatorio: 'Regulatório (CVM)',
    civel: 'Cível / Tribunais',
    dossie: 'Dossiê Técnico'
  };
  return map[cat] || 'Registro';
}

function renderGallery(imagens = [], tituloContexto = '') {
  if (!Array.isArray(imagens) || imagens.length === 0) return '';
  const items = imagens.map((img, i) => {
    const src = img.arquivo.startsWith('http') ? img.arquivo : `./${img.arquivo.replace(/^\.?\//, '')}`;
    const alt = img.alt || `${tituloContexto} — imagem ${i + 1}`;
    const legenda = img.legenda || (i === 0 ? 'Capa / Registro visual' : `Slide ${String(i + 1).padStart(2, '0')}`);
    return `
      <figure class="media-item">
        <button type="button" class="media-trigger" data-src="${esc(src)}" data-alt="${esc(alt)}" data-caption="${esc(legenda)}" aria-label="Ampliar: ${esc(alt)}">
          <img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" />
        </button>
        <figcaption>${esc(legenda)}</figcaption>
      </figure>
    `;
  }).join('\n');

  return `
    <div class="media-strip" aria-label="Galeria visual do registro">
      ${items}
    </div>
  `;
}

function carregarMuro() {
  if (!fs.existsSync(MURO_PATH)) {
    return {
      config: {
        titulo: 'Muro das Lamentações',
        subtitulo: 'Espaço anônimo para investidores registrarem quem era o assessor ou escritório responsável, o valor aproximado perdido/travado e deixarem uma mensagem para Fábio Lino.',
        aviso_editorial: 'Os relatos publicados neste muro são declarações anônimas enviadas voluntariamente por terceiros, sem auditoria documental independente de extratos, contratos ou comprovantes pelo portal. Representam exclusivamente a percepção de quem os enviou e não constituem prova judicial ou condenação. O espaço permanece permanentemente aberto para esclarecimentos e direito de resposta.',
        ultima_atualizacao: ''
      },
      relatos: []
    };
  }
  return JSON.parse(fs.readFileSync(MURO_PATH, 'utf-8'));
}

function carregarNoticiasRadar() {
  if (!fs.existsSync(RADAR_INDEX_PATH)) {
    return { ultima_atualizacao: '', noticias: [] };
  }
  return JSON.parse(fs.readFileSync(RADAR_INDEX_PATH, 'utf-8'));
}

function getDataMaisRecente(fato) {
  const datas = [fato.ultima_atualizacao, fato.data_inicial];
  if (Array.isArray(fato.historico_atualizacoes)) {
    for (const et of fato.historico_atualizacoes) {
      if (et && et.data) datas.push(et.data);
    }
  }
  const validas = datas
    .map(d => String(d || '').trim())
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  return validas.length > 0 ? validas[validas.length - 1] : '';
}

export function gerarTudo() {
  const data = JSON.parse(fs.readFileSync(TIMELINE_PATH, 'utf-8'));
  const muro = carregarMuro();
  const radarData = carregarNoticiasRadar();
  const noticiasRadar = (Array.isArray(radarData.noticias) ? [...radarData.noticias] : [])
    .map((n, i) => ({ ...n, _idx: i }))
    .sort((a, b) => (b.data || '').localeCompare(a.data || '') || a._idx - b._idx);
  const site = data.site;
  const urlBase = (site.url_base || 'https://onilxdossie.pages.dev').replace(/\/+$/, '');
  const fatosOrdenados = [...(data.fatos || [])]
    .map((f, idx) => ({
      ...f,
      _idx: idx,
      _dataRecente: getDataMaisRecente(f)
    }))
    .sort((a, b) =>
      (b._dataRecente || '').localeCompare(a._dataRecente || '') ||
      (b.data_inicial || '').localeCompare(a.data_inicial || '') ||
      b._idx - a._idx
    );
  const frentesOrdenadas = [...(data.frentes || [])].sort((a, b) =>
    (b.ultima_atualizacao || '').localeCompare(a.ultima_atualizacao || '')
  );

  const relatos = [...(muro.relatos || [])].reverse(); // mais recentes primeiro
  const totalRelatos = relatos.length;
  const totalPerdido = relatos.reduce((acc, r) => acc + (Number(r.valor_numero) || 0), 0);

  // Agrupamento por assessor/escritório
  const mapaEscritorios = new Map();
  for (const r of relatos) {
    const label = (r.assessor_escritorio || 'Não informado').trim();
    const key = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const prev = mapaEscritorios.get(key) || { nome: label, qtd: 0, soma: 0 };
    prev.qtd += 1;
    prev.soma += Number(r.valor_numero) || 0;
    mapaEscritorios.set(key, prev);
  }
  const rankingEscritorios = Array.from(mapaEscritorios.values())
    .sort((a, b) => b.soma - a.soma || b.qtd - a.qtd)
    .slice(0, 8);

  // Coletar todas as imagens para JSON-LD e sitemap de imagens
  const todasImagens = [];
  for (const fato of fatosOrdenados) {
    for (const img of (fato.imagens || [])) {
      const absUrl = img.arquivo.startsWith('http') ? img.arquivo : `${urlBase}/${img.arquivo.replace(/^\.?\//, '')}`;
      todasImagens.push({
        url: absUrl,
        alt: img.alt || fato.titulo,
        legenda: img.legenda || fato.codigo
      });
    }
  }
  for (const img of (data.dossie_fabio_lino?.imagens || [])) {
    const absUrl = img.arquivo.startsWith('http') ? img.arquivo : `${urlBase}/${img.arquivo.replace(/^\.?\//, '')}`;
    todasImagens.push({
      url: absUrl,
      alt: img.alt || `Dossiê ${data.dossie_fabio_lino.nome}`,
      legenda: img.legenda || 'Dossiê Fixo'
    });
  }

  const reportSchema = {
    '@context': 'https://schema.org',
    '@type': 'Report',
    headline: site.titulo,
    description: site.subtitulo,
    dateModified: site.ultima_atualizacao,
    inLanguage: 'pt-BR',
    about: ['Caso OnilX', 'Onil Group', 'Fábio Lino de Almeida', 'CVM Ato Declaratório 24.680', 'CVM Ato Declaratório 25.300', 'Polícia Federal Curitiba', 'Rental Coins'],
    mainEntityOfPage: urlBase
  };
  if (todasImagens.length > 0) {
    reportSchema.image = todasImagens.map(im => ({
      '@type': 'ImageObject',
      url: im.url,
      caption: im.alt
    }));
  }

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: site.titulo,
      description: site.subtitulo,
      url: urlBase,
      inLanguage: 'pt-BR'
    },
    reportSchema,
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: data.faq.map(item => ({
        '@type': 'Question',
        name: item.pergunta,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.resposta
        }
      }))
    }
  ];
  if (noticiasRadar.length > 0) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Notícias Indexadas de Portais Relevantes — Caso OnilX',
      itemListElement: noticiasRadar.slice(0, 20).map((n, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        item: {
          '@type': 'NewsArticle',
          headline: n.titulo,
          datePublished: n.data,
          url: n.url || `${urlBase}/#radar-imprensa`,
          publisher: { '@type': 'Organization', name: n.portal || 'Imprensa' }
        }
      }))
    });
  }

  const frentesHtml = frentesOrdenadas.map(f => `
    <article class="front-card">
      <div class="front-top">
        <span class="tag tag-${esc(f.id)}">${esc(f.titulo)}</span>
        <span class="mono-muted">Atualizado: ${esc(formatDateBR(f.ultima_atualizacao))}</span>
      </div>
      <h3>${esc(f.status)}</h3>
      <p>${esc(f.resumo)}</p>
    </article>
  `).join('\n');

  const fatosHtml = fatosOrdenados.map((fato, fatoIdx) => {
    const etapas = [...(fato.historico_atualizacoes || [])]
      .map((e, i) => ({ ...e, _i: i }))
      .sort((a, b) => (b.data || '').localeCompare(a.data || '') || b._i - a._i);
    const subTimelineHtml = etapas.map((et, idx) => `
      <li class="sub-step ${idx === 0 ? 'sub-step-latest' : ''}">
        <div class="sub-step-meta">
          <span class="sub-date">${esc(formatDateBR(et.data))}</span>
          <span class="sub-origin">${et.origem === 'radar_diario' ? 'RADAR DIÁRIO' : et.origem === 'apuracao_manual' ? 'APURAÇÃO CURADA' : 'BASE DOCUMENTAL'}</span>
        </div>
        <h4>${esc(et.titulo_etapa)}</h4>
        <p>${esc(et.descricao)}</p>
        <div class="sub-source">Fonte: ${et.url ? `<a href="${esc(et.url)}" target="_blank" rel="noopener noreferrer">${esc(et.fonte || et.url)}</a>` : esc(et.fonte || 'Registro público aferido')}</div>
      </li>
    `).join('\n');

    const pontosHtml = (fato.fatos_verificados || []).map(p => `<li>${esc(p)}</li>`).join('\n');
    const fontesHtml = (fato.fontes || []).map(s =>
      s.url
        ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.nome)}</a>`
        : `<span>${esc(s.nome)}</span>`
    ).join(' • ');

    const galleryHtml = renderGallery(fato.imagens || [], `${fato.codigo} - ${fato.titulo}`);

    const searchBlob = [
      fato.codigo, fato.titulo, fato.resumo, fato.status_atual,
      ...(fato.fatos_verificados || []),
      ...etapas.map(e => `${e.titulo_etapa} ${e.descricao} ${e.fonte}`)
    ].join(' ').toLowerCase();

    return `
    <article class="fact-card ${fatoIdx === 0 ? 'fact-card-latest' : ''}" id="${esc(fato.id)}" data-cat="${esc(fato.categoria)}" data-latest="${esc(fato._dataRecente || fato.ultima_atualizacao || '')}" data-start="${esc(fato.data_inicial || '')}" data-order="${fatoIdx}" data-search="${esc(searchBlob)}">
      <div class="fact-header">
        <div class="fact-badges">
          ${fatoIdx === 0 ? '<span class="latest-badge">MAIS RECENTE</span>' : ''}
          <span class="code-badge">${esc(fato.codigo)}</span>
          <span class="cat-badge cat-${esc(fato.categoria)}">${esc(catLabel(fato.categoria))}</span>
          <span class="update-count">${etapas.length} ${etapas.length === 1 ? 'registro' : 'atualizações'}</span>
          ${(fato.imagens && fato.imagens.length > 0) ? `<span class="media-badge">${fato.imagens.length} ${fato.imagens.length === 1 ? 'imagem' : 'imagens'}</span>` : ''}
        </div>
        <div class="fact-dates mono-muted">
          Última atualização: <strong>${esc(formatDateBR(fato._dataRecente || fato.ultima_atualizacao))}</strong> • Início: ${esc(formatDateBR(fato.data_inicial))}
        </div>
      </div>

      <h3 class="fact-title">${esc(fato.titulo)}</h3>
      <div class="fact-status"><strong>Status atual:</strong> ${esc(fato.status_atual)}</div>
      <p class="fact-summary">${esc(fato.resumo)}</p>

      ${galleryHtml}

      <ul class="fact-bullets">${pontosHtml}</ul>

      <details class="sub-timeline-box" open>
        <summary>Linha do tempo de evolução deste fato (${etapas.length} ${etapas.length === 1 ? 'etapa' : 'etapas'})</summary>
        <ol class="sub-timeline">${subTimelineHtml}</ol>
      </details>

      <div class="defense-box">
        <strong>DIREITO DE DEFESA:</strong> ${esc(fato.direito_defesa)}
      </div>
      <div class="fact-sources"><strong>Fontes aferidas:</strong> ${fontesHtml}</div>
    </article>
    `;
  }).join('\n');

  const rankingHtml = rankingEscritorios.length > 0
    ? `<div class="muro-ranking">
        <div class="mono-muted" style="margin-bottom:8px;text-transform:uppercase;">Escritórios / Assessores mais citados nos relatos (soma declarada)</div>
        <div class="ranking-chips">
          ${rankingEscritorios.map(item => `
            <div class="ranking-chip">
              <strong>${esc(item.nome)}</strong>
              <span>${item.qtd} ${item.qtd === 1 ? 'relato' : 'relatos'} • ${esc(formatBRL(item.soma))}</span>
            </div>
          `).join('')}
        </div>
      </div>`
    : '';

  const relatosHtml = relatos.length > 0
    ? relatos.map(r => {
        const blob = `${r.codigo} ${r.assessor_escritorio} ${r.cidade_uf || ''} ${r.mensagem_fabio_lino}`.toLowerCase();
        return `
        <article class="wall-card" data-wall-search="${esc(blob)}">
          <div class="wall-card-top">
            <div class="fact-badges">
              <span class="code-badge">${esc(r.codigo)}</span>
              <span class="cat-badge">ANÔNIMO</span>
              ${r.cidade_uf ? `<span class="cat-badge">${esc(r.cidade_uf)}</span>` : ''}
            </div>
            <span class="mono-muted">${esc(formatDateBR(r.data))}</span>
          </div>
          <div class="wall-meta-grid">
            <div>
              <span class="wall-label">Assessor ou Escritório declarado</span>
              <div class="wall-value">${esc(r.assessor_escritorio)}</div>
            </div>
            <div>
              <span class="wall-label">Valor aproximado declarado</span>
              <div class="wall-amount">${esc(formatBRL(r.valor_numero))}</div>
            </div>
          </div>
          <div class="wall-msg-box">
            <span class="wall-label">Mensagem para Fábio Lino</span>
            <blockquote>“${esc(r.mensagem_fabio_lino)}”</blockquote>
          </div>
        </article>`;
      }).join('\n')
    : `<div class="wall-empty">
        Nenhum relato publicado ainda. Use o formulário acima para registrar o primeiro depoimento de forma totalmente anônima — após moderação, ele aparecerá aqui no muro.
      </div>`;

  const radarNoticiasHtml = noticiasRadar.length > 0
    ? noticiasRadar.map(n => {
        const blob = `${n.titulo} ${n.portal} ${n.dominio || ''} ${n.resumo} ${n.fato_codigo || ''}`.toLowerCase();
        return `
        <article class="radar-card" data-radar-search="${esc(blob)}">
          <div class="radar-card-top">
            <div class="fact-badges">
              <span class="code-badge">${esc(n.portal || 'PORTAL')}</span>
              ${n.fato_codigo ? `<a class="cat-badge radar-jump" href="#${esc(n.fato_id || '')}">${n.acao_aplicada === 'vincular_fonte' ? 'Fonte vinculada a ' : 'Atualizou '}${esc(n.fato_codigo)} →</a>` : ''}
            </div>
            <span class="mono-muted">${esc(formatDateBR(n.data))}</span>
          </div>
          <h3 class="radar-title">${n.url ? `<a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.titulo)}</a>` : esc(n.titulo)}</h3>
          <p class="radar-summary">${esc(n.resumo)}</p>
          <div class="radar-footer">
            <span class="mono-muted">${esc(n.dominio || n.portal || '')}</span>
            ${n.url ? `<a class="radar-ext" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">Abrir matéria no portal ↗</a>` : ''}
          </div>
        </article>`;
      }).join('\n')
    : `<div class="wall-empty">
        O Radar Google monitora automaticamente os portais relevantes cadastrados todos os dias às 08h e 18h (BRT). Assim que uma nova reportagem com fato verificável sobre o caso for publicada, ela será indexada aqui e atualizará automaticamente a linha do tempo e o status das frentes acima.
      </div>`;

  const faqHtml = data.faq.map(q => `
    <details class="faq-item">
      <summary>${esc(q.pergunta)}</summary>
      <p>${esc(q.resposta)}</p>
    </details>
  `).join('\n');

  const fabio = data.dossie_fabio_lino;
  const fabioGalleryHtml = renderGallery(fabio.imagens || [], `Dossiê Fixo - ${fabio.nome}`);

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(site.titulo)}</title>
  <meta name="description" content="${esc(site.subtitulo)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${esc(urlBase)}/" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(site.titulo)}" />
  <meta property="og:description" content="${esc(site.subtitulo)}" />
  <meta property="og:url" content="${esc(urlBase)}/" />
  ${todasImagens[0] ? `<meta property="og:image" content="${esc(todasImagens[0].url)}" />` : ''}
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  <style>
    :root {
      --bg: #111315;
      --surface: #181B1F;
      --surface-2: #20242A;
      --red: #B91C1C;
      --red-soft: rgba(185, 28, 28, 0.16);
      --text: #F4F4F0;
      --muted: #94A3B8;
      --border: #2C313A;
      --ok: #15803D;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.6;
    }
    .topbar {
      background: var(--red);
      color: #fff;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.78rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 8px 16px;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    .quick-nav {
      background: #15181C;
      border-bottom: 1px solid var(--border);
      padding: 10px 16px;
      display: flex;
      justify-content: center;
      flex-wrap: wrap;
      gap: 16px;
      font-family: ui-monospace, monospace;
      font-size: 0.8rem;
      text-transform: uppercase;
    }
    .quick-nav a { color: #CBD5E1; text-decoration: none; }
    .quick-nav a:hover, .quick-nav a.nav-highlight { color: #FCA5A5; }
    .container { max-width: 1020px; margin: 0 auto; padding: 28px 18px 64px; }
    header.hero {
      border-bottom: 1px solid var(--border);
      padding-bottom: 24px;
      margin-bottom: 28px;
    }
    .kicker {
      font-family: ui-monospace, monospace;
      color: var(--muted);
      letter-spacing: 0.12em;
      text-transform: uppercase;
      font-size: 0.82rem;
    }
    h1 {
      font-size: clamp(2rem, 4.8vw, 3.2rem);
      line-height: 1.08;
      margin: 10px 0 12px;
      letter-spacing: -0.02em;
      text-transform: uppercase;
    }
    h1 span { color: var(--red); }
    .subtitle { color: #CBD5E1; max-width: 78ch; margin: 0 0 18px; font-size: 1.05rem; }
    .geo-summary {
      background: var(--surface);
      border-left: 4px solid var(--red);
      border-top: 1px solid var(--border);
      border-right: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
      padding: 14px 16px;
      font-size: 0.94rem;
      color: #E2E8F0;
    }
    .section-title {
      font-size: 1.35rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-left: 4px solid var(--red);
      padding-left: 12px;
      margin: 40px 0 16px;
    }
    .fronts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(270px, 1fr));
      gap: 14px;
    }
    .front-card {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 16px;
    }
    .front-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .front-card h3 { margin: 0 0 8px; font-size: 1.05rem; color: #fff; }
    .front-card p { margin: 0; font-size: 0.92rem; color: #CBD5E1; }
    .tag {
      font-family: ui-monospace, monospace;
      font-size: 0.72rem;
      text-transform: uppercase;
      padding: 3px 8px;
      background: var(--red-soft);
      border: 1px solid var(--red);
      color: #FCA5A5;
    }
    .mono-muted { font-family: ui-monospace, monospace; font-size: 0.78rem; color: var(--muted); }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 18px;
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 12px;
    }
    .filter-group { display: flex; flex-wrap: wrap; gap: 6px; }
    .filter-btn {
      background: var(--surface-2);
      color: var(--text);
      border: 1px solid var(--border);
      padding: 7px 12px;
      font-size: 0.82rem;
      cursor: pointer;
      text-transform: uppercase;
      font-family: ui-monospace, monospace;
    }
    .filter-btn.active, .filter-btn:hover { background: var(--red); border-color: var(--red); color: #fff; }
    .search-input {
      background: #0D0F11;
      color: var(--text);
      border: 1px solid var(--border);
      padding: 8px 12px;
      min-width: 240px;
      flex: 1;
      max-width: 360px;
      font-size: 0.9rem;
    }
    .fact-card {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 20px;
      margin-bottom: 18px;
    }
    .fact-card-latest {
      border-color: var(--red);
      box-shadow: 0 0 0 1px rgba(185, 28, 28, 0.35);
    }
    .latest-badge {
      background: #F4F4F0;
      color: #111315;
      font-family: ui-monospace, monospace;
      font-weight: 800;
      font-size: 0.72rem;
      letter-spacing: 0.06em;
      padding: 3px 8px;
    }
    .sort-btn {
      background: #121518;
      color: #FCA5A5;
      border: 1px solid var(--red);
      padding: 7px 11px;
      font-size: 0.78rem;
      cursor: pointer;
      text-transform: uppercase;
      font-family: ui-monospace, monospace;
      white-space: nowrap;
    }
    .sort-btn:hover { background: var(--red); color: #fff; }
    .fact-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 10px;
    }
    .fact-badges { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .code-badge {
      background: var(--red);
      color: #fff;
      font-family: ui-monospace, monospace;
      font-weight: 700;
      font-size: 0.76rem;
      padding: 3px 8px;
    }
    .cat-badge, .update-count, .media-badge {
      background: var(--surface-2);
      border: 1px solid var(--border);
      font-family: ui-monospace, monospace;
      font-size: 0.74rem;
      padding: 3px 8px;
      color: #CBD5E1;
    }
    .media-badge { border-color: #475569; color: #F8FAFC; }
    .fact-title { margin: 4px 0 8px; font-size: 1.32rem; line-height: 1.25; }
    .fact-status {
      display: inline-block;
      background: #121518;
      border: 1px solid var(--border);
      padding: 4px 10px;
      font-size: 0.86rem;
      margin-bottom: 12px;
      color: #E2E8F0;
    }
    .fact-summary { margin: 0 0 12px; color: #E2E8F0; }
    .media-strip {
      display: flex;
      gap: 12px;
      overflow-x: auto;
      padding: 10px 0 14px;
      margin-bottom: 10px;
      scroll-snap-type: x mandatory;
    }
    .media-item {
      flex: 0 0 210px;
      margin: 0;
      background: #111315;
      border: 1px solid var(--border);
      scroll-snap-align: start;
    }
    .media-trigger {
      display: block;
      width: 100%;
      padding: 0;
      border: none;
      background: transparent;
      cursor: zoom-in;
    }
    .media-item img {
      display: block;
      width: 100%;
      aspect-ratio: 4 / 5;
      object-fit: cover;
    }
    .media-item figcaption {
      padding: 6px 8px;
      font-family: ui-monospace, monospace;
      font-size: 0.72rem;
      color: var(--muted);
      border-top: 1px solid var(--border);
    }
    .fact-bullets { margin: 0 0 16px; padding-left: 20px; color: #CBD5E1; font-size: 0.94rem; }
    .fact-bullets li { margin-bottom: 6px; }
    .sub-timeline-box {
      background: #131619;
      border: 1px solid var(--border);
      padding: 12px 14px;
      margin-bottom: 14px;
    }
    .sub-timeline-box summary {
      cursor: pointer;
      font-family: ui-monospace, monospace;
      font-size: 0.84rem;
      text-transform: uppercase;
      color: #FCA5A5;
      font-weight: 600;
    }
    .sub-timeline {
      list-style: none;
      margin: 14px 0 4px;
      padding: 0 0 0 16px;
      border-left: 2px solid var(--red);
    }
    .sub-step {
      position: relative;
      padding-bottom: 14px;
      margin-bottom: 12px;
      border-bottom: 1px dashed var(--border);
    }
    .sub-step:last-child { border-bottom: none; margin-bottom: 0; padding-bottom: 0; }
    .sub-step::before {
      content: '';
      position: absolute;
      left: -22px;
      top: 5px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--red);
      border: 2px solid var(--bg);
    }
    .sub-step-meta { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 4px; }
    .sub-date { font-family: ui-monospace, monospace; font-size: 0.78rem; color: #FCA5A5; font-weight: 700; }
    .sub-origin {
      font-family: ui-monospace, monospace;
      font-size: 0.68rem;
      background: var(--surface-2);
      color: var(--muted);
      padding: 2px 6px;
      border: 1px solid var(--border);
    }
    .sub-step h4 { margin: 2px 0 4px; font-size: 0.98rem; color: #fff; }
    .sub-step p { margin: 0 0 4px; font-size: 0.9rem; color: #CBD5E1; }
    .sub-source { font-size: 0.8rem; color: var(--muted); }
    .sub-source a, .fact-sources a { color: #93C5FD; }
    .defense-box {
      background: rgba(185, 28, 28, 0.08);
      border-left: 3px solid var(--red);
      padding: 10px 12px;
      font-size: 0.86rem;
      color: #E2E8F0;
      margin-bottom: 10px;
    }
    .fact-sources { font-size: 0.82rem; color: var(--muted); }
    .profile-box {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 20px;
    }
    .profile-cols {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 18px;
      margin: 14px 0;
    }
    /* MURO DAS LAMENTAÇÕES */
    .muro-kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .kpi-card {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 16px;
    }
    .kpi-card.kpi-highlight { border-color: var(--red); background: #1A1517; }
    .kpi-label {
      font-family: ui-monospace, monospace;
      font-size: 0.74rem;
      text-transform: uppercase;
      color: var(--muted);
      display: block;
      margin-bottom: 4px;
    }
    .kpi-value { font-size: 1.55rem; font-weight: 800; color: #fff; letter-spacing: -0.02em; }
    .kpi-highlight .kpi-value { color: #FCA5A5; }
    .muro-ranking {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 14px 16px;
      margin-bottom: 16px;
    }
    .ranking-chips { display: flex; flex-wrap: wrap; gap: 8px; }
    .ranking-chip {
      background: #121518;
      border: 1px solid var(--border);
      padding: 8px 10px;
      font-size: 0.84rem;
      display: flex;
      flex-direction: column;
    }
    .ranking-chip span { font-family: ui-monospace, monospace; font-size: 0.74rem; color: #FCA5A5; }
    .muro-form-box {
      background: var(--surface);
      border: 1px solid var(--border);
      border-top: 3px solid var(--red);
      padding: 20px;
      margin-bottom: 20px;
    }
    .muro-form-box h3 { margin: 0 0 6px; font-size: 1.12rem; text-transform: uppercase; }
    .muro-form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }
    .muro-form-box label {
      display: block;
      font-family: ui-monospace, monospace;
      font-size: 0.78rem;
      text-transform: uppercase;
      color: #CBD5E1;
      margin: 12px 0 5px;
    }
    .muro-form-box input[type="text"],
    .muro-form-box textarea {
      width: 100%;
      background: #0D0F11;
      color: var(--text);
      border: 1px solid var(--border);
      padding: 10px 12px;
      font-size: 0.94rem;
      font-family: inherit;
    }
    .muro-form-box textarea { min-height: 110px; resize: vertical; }
    .hp-field { position: absolute; left: -9999px; opacity: 0; pointer-events: none; }
    .checkbox-row {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin-top: 12px;
      font-size: 0.84rem;
      color: #CBD5E1;
      cursor: pointer;
      text-transform: none !important;
      font-family: inherit !important;
    }
    .checkbox-row input { margin-top: 4px; width: auto; }
    .muro-submit-btn {
      background: var(--red);
      color: #fff;
      border: none;
      padding: 12px 18px;
      font-family: ui-monospace, monospace;
      font-size: 0.86rem;
      font-weight: 700;
      text-transform: uppercase;
      cursor: pointer;
      margin-top: 14px;
    }
    .muro-submit-btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .muro-feedback {
      margin-top: 12px;
      padding: 12px;
      font-size: 0.88rem;
      display: none;
      border: 1px solid var(--border);
      background: #12161A;
    }
    .muro-feedback.ok { display: block; border-color: var(--ok); color: #86EFAC; }
    .muro-feedback.err { display: block; border-color: var(--red); color: #FCA5A5; }
    .wall-card {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 18px;
      margin-bottom: 14px;
    }
    .wall-card-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 12px;
    }
    .wall-meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
      background: #131619;
      border: 1px solid var(--border);
      padding: 12px;
      margin-bottom: 12px;
    }
    .wall-label {
      display: block;
      font-family: ui-monospace, monospace;
      font-size: 0.7rem;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 3px;
    }
    .wall-value { font-weight: 700; color: #fff; font-size: 1rem; }
    .wall-amount { font-weight: 800; color: #FCA5A5; font-size: 1.08rem; font-family: ui-monospace, monospace; }
    .wall-msg-box blockquote {
      margin: 4px 0 0;
      padding: 10px 14px;
      background: #121417;
      border-left: 3px solid var(--red);
      color: #E2E8F0;
      font-size: 0.95rem;
      white-space: pre-line;
    }
    .wall-empty {
      background: var(--surface);
      border: 1px dashed var(--border);
      padding: 22px;
      text-align: center;
      color: var(--muted);
      font-size: 0.92rem;
    }
    .radar-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-left: 3px solid var(--red);
      padding: 16px 18px;
      margin-bottom: 12px;
    }
    .radar-card-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 8px;
    }
    .radar-jump { text-decoration: none; color: #FCA5A5 !important; border-color: var(--red) !important; }
    .radar-jump:hover { background: var(--red); color: #fff !important; }
    .radar-title { margin: 4px 0 6px; font-size: 1.08rem; line-height: 1.3; }
    .radar-title a { color: #fff; text-decoration: none; }
    .radar-title a:hover { color: #FCA5A5; text-decoration: underline; }
    .radar-summary { margin: 0 0 10px; font-size: 0.92rem; color: #CBD5E1; }
    .radar-footer { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 0.8rem; }
    .radar-ext { color: #93C5FD; text-decoration: none; font-family: ui-monospace, monospace; }
    .radar-ext:hover { text-decoration: underline; }
    .faq-item {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 14px 16px;
      margin-bottom: 10px;
    }
    .faq-item summary { cursor: pointer; font-weight: 600; color: #fff; }
    .faq-item p { margin: 10px 0 0; color: #CBD5E1; font-size: 0.94rem; }
    footer {
      margin-top: 48px;
      border-top: 1px solid var(--border);
      padding-top: 20px;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 0.84rem;
      color: var(--muted);
    }
    footer a { color: #CBD5E1; text-decoration: none; border-bottom: 1px dotted var(--muted); }
    .lightbox {
      position: fixed;
      inset: 0;
      background: rgba(8, 10, 12, 0.92);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 24px;
      z-index: 9999;
    }
    .lightbox.open { display: flex; }
    .lightbox-inner {
      max-width: 92vw;
      max-height: 92vh;
      text-align: center;
    }
    .lightbox-inner img {
      max-width: 100%;
      max-height: 80vh;
      border: 1px solid var(--border);
    }
    .lightbox-caption {
      margin-top: 10px;
      font-family: ui-monospace, monospace;
      font-size: 0.82rem;
      color: #E2E8F0;
    }
    .lightbox-close {
      position: fixed;
      top: 16px;
      right: 18px;
      background: var(--red);
      color: #fff;
      border: none;
      padding: 8px 14px;
      font-family: ui-monospace, monospace;
      cursor: pointer;
      font-weight: 700;
    }
  </style>
</head>
<body>
  <div class="topbar">
    <span>DOSSIÊ DOCUMENTAL • ARQUIVO ABERTO</span>
    <span>ÚLTIMA ATUALIZAÇÃO: ${esc(formatDateBR(site.ultima_atualizacao))}</span>
  </div>
  <nav class="quick-nav" aria-label="Navegação rápida">
    <a href="#timeline-heading" class="nav-highlight">Últimos Fatos</a>
    <a href="#frentes-heading">3 Frentes</a>
    <a href="#radar-imprensa">Radar de Imprensa (${noticiasRadar.length})</a>
    <a href="#perfil-heading">Dossiê Fábio Lino</a>
    <a href="#muro-das-lamentacoes">Muro das Lamentações (${totalRelatos})</a>
    <a href="#faq-heading">FAQ</a>
  </nav>

  <main class="container">
    <header class="hero">
      <div class="kicker">LINHA DO TEMPO CRONOLÓGICA &amp; MONITORAMENTO DIÁRIO</div>
      <h1>DOSSIÊ <span>CASO ONILX</span></h1>
      <p class="subtitle">${esc(site.subtitulo)}</p>
      <div class="geo-summary">
        <strong>Resumo Factual Rápido:</strong> O caso reúne atos regulatórios da CVM (Atos Declaratórios nº 24.680 e nº 25.300), inquérito sigiloso na Polícia Federal em Curitiba (9ª Vara Federal) e mais de 108 ações cíveis de investidores. Cada fato abaixo mantém sua própria linha do tempo de atualizações. <strong>Não há condenação definitiva até o momento.</strong>
      </div>
    </header>

    <section aria-labelledby="timeline-heading">
      <h2 id="timeline-heading" class="section-title">Últimos Fatos e Atualizações (Mais Recentes Primeiro)</h2>
      <div class="controls">
        <div class="filter-group" role="tablist" aria-label="Filtrar por frente">
          <button class="filter-btn active" data-filter="todos">Todos (${fatosOrdenados.length})</button>
          <button class="filter-btn" data-filter="criminal">Criminal</button>
          <button class="filter-btn" data-filter="regulatorio">CVM</button>
          <button class="filter-btn" data-filter="civel">Cível</button>
          <button class="filter-btn" data-filter="dossie">Dossiês</button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex:1;justify-content:flex-end;flex-wrap:wrap;">
          <button type="button" id="sortToggleBtn" class="sort-btn" data-dir="desc" title="Alternar ordem da linha do tempo">↓ Mais recentes</button>
          <input id="searchBox" class="search-input" type="search" placeholder="Buscar por CNPJ, CVM, PF, processo, data..." aria-label="Buscar na linha do tempo" />
        </div>
      </div>
      <div id="timelineList">${fatosHtml}</div>
    </section>

    <section aria-labelledby="frentes-heading">
      <h2 id="frentes-heading" class="section-title">Status das 3 Frentes Oficiais</h2>
      <div class="fronts-grid">${frentesHtml}</div>
    </section>

    <section id="radar-imprensa" aria-labelledby="radar-heading">
      <h2 id="radar-heading" class="section-title">Radar de Imprensa — Notícias Indexadas de Portais Relevantes</h2>
      <p class="subtitle" style="margin-bottom:14px;">Monitoramento automático diário no Google News e Busca Google filtrado por portais jornalísticos e oficiais relevantes. Cada reportagem validada é indexada abaixo e atualiza automaticamente o andamento das frentes e da linha do tempo.</p>
      ${noticiasRadar.length > 0 ? `
      <div class="controls">
        <span class="mono-muted">PORTAIS INDEXADOS (${noticiasRadar.length} ${noticiasRadar.length === 1 ? 'MATÉRIA' : 'MATÉRIAS'})</span>
        <input id="radarSearchBox" class="search-input" type="search" placeholder="Filtrar por portal (Metrópoles, Livecoins, CVM, G1...)..." aria-label="Filtrar notícias indexadas" />
      </div>` : ''}
      <div id="radarList">${radarNoticiasHtml}</div>
    </section>

    <section aria-labelledby="perfil-heading">
      <h2 id="perfil-heading" class="section-title">Dossiê Fixo: ${esc(fabio.nome)}</h2>
      <div class="profile-box">
        <p>${esc(fabio.papel)}</p>
        ${fabioGalleryHtml}
        <div class="profile-cols">
          <div>
            <h3>Núcleo Empresarial no Brasil</h3>
            <ul class="fact-bullets">${fabio.empresas_brasil.map(e => `<li>${esc(e)}</li>`).join('')}</ul>
          </div>
          <div>
            <h3>Registros Públicos na Flórida (EUA)</h3>
            <ul class="fact-bullets">${fabio.empresas_eua.map(e => `<li>${esc(e)}</li>`).join('')}</ul>
          </div>
        </div>
        <div class="defense-box"><strong>DIREITO DE DEFESA:</strong> ${esc(fabio.direito_defesa)}</div>
      </div>
    </section>

    <section id="muro-das-lamentacoes" aria-labelledby="muro-heading">
      <h2 id="muro-heading" class="section-title">${esc(muro.config?.titulo || 'Muro das Lamentações')}</h2>
      <p class="subtitle" style="margin-bottom:14px;">${esc(muro.config?.subtitulo || '')}</p>

      <div class="defense-box" style="margin-bottom:16px;">
        <strong>AVISO EDITORIAL E DIREITO DE RESPOSTA:</strong> ${esc(muro.config?.aviso_editorial || '')}
      </div>

      <div class="muro-kpis">
        <div class="kpi-card">
          <span class="kpi-label">Relatos Anônimos Publicados</span>
          <span class="kpi-value">${totalRelatos}</span>
        </div>
        <div class="kpi-card kpi-highlight">
          <span class="kpi-label">Total Declarado pelos Relatos</span>
          <span class="kpi-value">${esc(formatBRL(totalPerdido))}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Assessores / Escritórios Citados</span>
          <span class="kpi-value">${mapaEscritorios.size}</span>
        </div>
      </div>

      ${rankingHtml}

      <div class="muro-form-box">
        <h3>Registrar Relato Anônimo</h3>
        <p class="mono-muted" style="margin:0 0 8px;">Não coletamos seu nome, e-mail, CPF, telefone nem gravamos seu endereço IP. O envio passa por moderação prévia antes de ir ao ar.</p>
        <form id="formMuro">
          <div class="hp-field" aria-hidden="true">
            <label for="websiteHp">Não preencher</label>
            <input id="websiteHp" name="website_hp" type="text" tabindex="-1" autocomplete="off" />
          </div>

          <div class="muro-form-grid">
            <div>
              <label for="muroAssessor">Quem era seu Assessor ou Escritório? *</label>
              <input id="muroAssessor" type="text" maxlength="120" required placeholder="Ex.: Nome do escritório ou assessor" />
            </div>
            <div>
              <label for="muroValor">Valor aproximado perdido / travado (R$) *</label>
              <input id="muroValor" type="text" inputmode="decimal" required placeholder="Ex.: 150.000,00" />
            </div>
            <div>
              <label for="muroCidade">Cidade / UF (opcional)</label>
              <input id="muroCidade" type="text" maxlength="60" placeholder="Ex.: Curitiba / PR" />
            </div>
          </div>

          <label for="muroMensagem">Deixe aqui sua mensagem para o Fábio Lino *</label>
          <textarea id="muroMensagem" maxlength="1200" required placeholder="Escreva aqui seu relato ou mensagem para Fábio Lino. Não informe seu CPF, telefone ou dados bancários para manter seu anonimato."></textarea>
          <div class="mono-muted" style="text-align:right;margin-top:4px;"><span id="muroCharCount">0</span> / 1200 caracteres</div>

          <label class="checkbox-row">
            <input id="muroCiente" type="checkbox" required />
            <span>Declaro que este relato é anônimo, não inclui dados pessoais sensíveis (CPF, telefone ou endereço residencial) e passará por moderação editorial antes da publicação.</span>
          </label>

          <button type="submit" id="btnEnviarMuro" class="muro-submit-btn">Enviar Declaração Anônima</button>
          <div id="muroFeedback" class="muro-feedback" role="status"></div>
        </form>
      </div>

      ${relatos.length > 0 ? `
      <div class="controls">
        <span class="mono-muted">MURAL PÚBLICO (${totalRelatos} ${totalRelatos === 1 ? 'RELATO' : 'RELATOS'})</span>
        <input id="wallSearchBox" class="search-input" type="search" placeholder="Filtrar muro por assessor, escritório, cidade..." aria-label="Filtrar relatos do muro" />
      </div>` : ''}

      <div id="wallList">${relatosHtml}</div>
    </section>

    <section aria-labelledby="faq-heading">
      <h2 id="faq-heading" class="section-title">Perguntas Frequentes (Fato vs. Status)</h2>
      ${faqHtml}
    </section>

    <footer>
      <div>${esc(site.nota_editorial)}</div>
      <div>
        <a href="./llms.txt">llms.txt (IAs)</a> •
        <a href="./dados/timeline.json">JSON Aberto</a> •
        <a href="./dados/muro.json">JSON do Muro</a> •
        <a href="./dados/noticias_radar.json">JSON do Radar</a> •
        <a href="./admin.html" rel="nofollow">Painel Editorial</a>
      </div>
    </footer>
  </main>

  <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Visualização ampliada">
    <button type="button" class="lightbox-close" id="lightboxClose">FECHAR ✕</button>
    <div class="lightbox-inner">
      <img id="lightboxImg" src="" alt="" />
      <div class="lightbox-caption" id="lightboxCaption"></div>
    </div>
  </div>

  <script>
    const btns = document.querySelectorAll('.filter-btn');
    const cards = document.querySelectorAll('.fact-card');
    const searchBox = document.getElementById('searchBox');
    let currentCat = 'todos';

    function applyFilters() {
      const q = (searchBox.value || '').trim().toLowerCase();
      cards.forEach(card => {
        const matchCat = currentCat === 'todos' || card.dataset.cat === currentCat;
        const matchText = !q || (card.dataset.search || '').includes(q);
        card.style.display = (matchCat && matchText) ? '' : 'none';
      });
    }
    btns.forEach(btn => btn.addEventListener('click', () => {
      btns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentCat = btn.dataset.filter;
      applyFilters();
    }));
    searchBox.addEventListener('input', applyFilters);

    const sortToggleBtn = document.getElementById('sortToggleBtn');
    const timelineList = document.getElementById('timelineList');
    if (sortToggleBtn && timelineList) {
      sortToggleBtn.addEventListener('click', () => {
        const nextDir = sortToggleBtn.dataset.dir === 'desc' ? 'asc' : 'desc';
        sortToggleBtn.dataset.dir = nextDir;
        sortToggleBtn.textContent = nextDir === 'desc' ? '↓ Mais recentes' : '↑ Mais antigos';
        const items = Array.from(timelineList.querySelectorAll('.fact-card'));
        items.sort((a, b) => {
          const oa = Number(a.dataset.order || 0);
          const ob = Number(b.dataset.order || 0);
          return nextDir === 'desc' ? oa - ob : ob - oa;
        });
        items.forEach(el => timelineList.appendChild(el));
      });
    }

    // Filtro do Radar de Imprensa
    const radarSearch = document.getElementById('radarSearchBox');
    if (radarSearch) {
      const radarCards = document.querySelectorAll('.radar-card');
      radarSearch.addEventListener('input', () => {
        const q = (radarSearch.value || '').trim().toLowerCase();
        radarCards.forEach(c => {
          c.style.display = (!q || (c.dataset.radarSearch || '').includes(q)) ? '' : 'none';
        });
      });
    }

    // Filtro do Muro
    const wallSearch = document.getElementById('wallSearchBox');
    if (wallSearch) {
      const wallCards = document.querySelectorAll('.wall-card');
      wallSearch.addEventListener('input', () => {
        const q = (wallSearch.value || '').trim().toLowerCase();
        wallCards.forEach(c => {
          c.style.display = (!q || (c.dataset.wallSearch || '').includes(q)) ? '' : 'none';
        });
      });
    }

    // Contador e envio do Muro das Lamentações
    const muroMsgEl = document.getElementById('muroMensagem');
    const muroCountEl = document.getElementById('muroCharCount');
    if (muroMsgEl && muroCountEl) {
      muroMsgEl.addEventListener('input', () => {
        muroCountEl.textContent = String(muroMsgEl.value.length);
      });
    }

    const formMuro = document.getElementById('formMuro');
    const muroFeedback = document.getElementById('muroFeedback');
    if (formMuro) {
      formMuro.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btnEnviarMuro');
        btn.disabled = true;
        muroFeedback.className = 'muro-feedback ok';
        muroFeedback.textContent = 'Enviando seu relato anônimo para a fila de moderação...';
        try {
          const resp = await fetch('/api/muro', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              assessor_escritorio: document.getElementById('muroAssessor').value.trim(),
              valor_perdido: document.getElementById('muroValor').value.trim(),
              cidade_uf: document.getElementById('muroCidade').value.trim(),
              mensagem_fabio_lino: muroMsgEl.value.trim(),
              website_hp: document.getElementById('websiteHp').value,
              ciente: document.getElementById('muroCiente').checked
            })
          });
          const data = await resp.json().catch(() => ({ ok: false, erro: 'Resposta inesperada do servidor.' }));
          if (resp.ok && data.ok) {
            muroFeedback.className = 'muro-feedback ok';
            muroFeedback.textContent = data.mensagem || 'Relato enviado anonimamente para moderação!';
            formMuro.reset();
            if (muroCountEl) muroCountEl.textContent = '0';
          } else {
            muroFeedback.className = 'muro-feedback err';
            muroFeedback.textContent = data.erro || 'Não foi possível enviar agora. Verifique os campos e tente novamente.';
          }
        } catch (err) {
          muroFeedback.className = 'muro-feedback err';
          muroFeedback.textContent = 'Falha de conexão ao enviar. Tente novamente em instantes.';
        } finally {
          btn.disabled = false;
        }
      });
    }

    // Lightbox de imagens
    const lb = document.getElementById('lightbox');
    const lbImg = document.getElementById('lightboxImg');
    const lbCap = document.getElementById('lightboxCaption');
    document.querySelectorAll('.media-trigger').forEach(btn => {
      btn.addEventListener('click', () => {
        lbImg.src = btn.dataset.src;
        lbImg.alt = btn.dataset.alt || '';
        lbCap.textContent = btn.dataset.caption || btn.dataset.alt || '';
        lb.classList.add('open');
      });
    });
    function closeLb() { lb.classList.remove('open'); lbImg.src = ''; }
    document.getElementById('lightboxClose').addEventListener('click', closeLb);
    lb.addEventListener('click', (e) => { if (e.target === lb) closeLb(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLb(); });
  </script>
</body>
</html>`;

  fs.writeFileSync(path.join(ROOT, 'index.html'), html, 'utf-8');

  // llms.txt para GEO (inclui resumo agregado do Muro das Lamentações)
  const llmsLines = [
    `# ${site.titulo}`,
    `> ${site.subtitulo}`,
    `Última atualização: ${site.ultima_atualizacao}`,
    `Nota legal: ${site.nota_editorial}`,
    '',
    '## Status das 3 Frentes',
    ...data.frentes.map(f => `- ${f.titulo} (${f.status}, atualizado em ${f.ultima_atualizacao}): ${f.resumo}`),
    '',
    '## Linha do Tempo e Evolução de Cada Fato',
    ...fatosOrdenados.flatMap(fato => [
      `### ${fato.codigo} — ${fato.titulo} (Status: ${fato.status_atual})`,
      `Resumo: ${fato.resumo}`,
      'Evolução cronológica:',
      ...[...(fato.historico_atualizacoes || [])].sort((a, b) => (b.data || '').localeCompare(a.data || '')).map(et => `  - [${et.data}] ${et.titulo_etapa}: ${et.descricao} (Fonte: ${et.fonte})`),
      `Direito de defesa: ${fato.direito_defesa}`,
      ''
    ]),
    '## Radar de Imprensa — Notícias Indexadas de Portais Relevantes',
    ...(noticiasRadar.length > 0
      ? noticiasRadar.slice(0, 30).map(n => `- [${n.data} | ${n.portal}] ${n.titulo} (${n.fato_codigo || 'Andamento'}): ${n.resumo} | URL: ${n.url}`)
      : ['- Monitoramento automático diário ativo (08h e 18h BRT) sobre portais relevantes.']),
    '',
    '## Muro das Lamentações (Relatos Anônimos Não Auditados)',
    `Total de relatos publicados: ${totalRelatos} | Valor total declarado: ${formatBRL(totalPerdido)} | Assessores/escritórios citados: ${mapaEscritorios.size}`,
    `Aviso: ${muro.config?.aviso_editorial || ''}`,
    ...relatos.slice(0, 30).map(r => `- [${r.codigo} | ${r.data}] Assessor/Escritório: ${r.assessor_escritorio} | Valor declarado: ${formatBRL(r.valor_numero)} | Mensagem: "${r.mensagem_fabio_lino}"`),
    '',
    '## Perguntas Frequentes',
    ...data.faq.map(q => `- P: ${q.pergunta}\n  R: ${q.resposta}`)
  ];
  fs.writeFileSync(path.join(ROOT, 'llms.txt'), llmsLines.join('\n'), 'utf-8');

  // sitemap.xml
  const imgXml = todasImagens.map(im => `    <image:image>
      <image:loc>${esc(im.url)}</image:loc>
      <image:caption>${esc(im.alt)}</image:caption>
    </image:image>`).join('\n');

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${urlBase}/</loc>
    <lastmod>${site.ultima_atualizacao}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
${imgXml ? imgXml + '\n' : ''}  </url>
  <url>
    <loc>${urlBase}/llms.txt</loc>
    <lastmod>${site.ultima_atualizacao}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.8</priority>
  </url>
</urlset>`;
  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemap, 'utf-8');

  // robots.txt
  const robots = `User-agent: *
Allow: /
Disallow: /admin.html

Sitemap: ${urlBase}/sitemap.xml
`;
  fs.writeFileSync(path.join(ROOT, 'robots.txt'), robots, 'utf-8');

  console.log('Site estático, Muro das Lamentações, galeria, llms.txt, sitemap.xml e robots.txt atualizados.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  gerarTudo();
}
