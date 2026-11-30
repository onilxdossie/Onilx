import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TIMELINE_PATH = path.join(ROOT, 'dados', 'timeline.json');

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

export function gerarTudo() {
  const data = JSON.parse(fs.readFileSync(TIMELINE_PATH, 'utf-8'));
  const site = data.site;
  const urlBase = (site.url_base || 'https://dossie-onilx.pages.dev').replace(/\/+$/, '');
  const fatosOrdenados = [...data.fatos].sort((a, b) => (a.data_inicial || '').localeCompare(b.data_inicial || ''));

  // Coletar todas as imagens para JSON-LD e sitemap de imagens (Google Imagens)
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

  const frentesHtml = data.frentes.map(f => `
    <article class="front-card">
      <div class="front-top">
        <span class="tag tag-${esc(f.id)}">${esc(f.titulo)}</span>
        <span class="mono-muted">Atualizado: ${esc(formatDateBR(f.ultima_atualizacao))}</span>
      </div>
      <h3>${esc(f.status)}</h3>
      <p>${esc(f.resumo)}</p>
    </article>
  `).join('\n');

  const fatosHtml = fatosOrdenados.map(fato => {
    const etapas = [...(fato.historico_atualizacoes || [])].sort((a, b) => (b.data || '').localeCompare(a.data || ''));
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
    <article class="fact-card" id="${esc(fato.id)}" data-cat="${esc(fato.categoria)}" data-search="${esc(searchBlob)}">
      <div class="fact-header">
        <div class="fact-badges">
          <span class="code-badge">${esc(fato.codigo)}</span>
          <span class="cat-badge cat-${esc(fato.categoria)}">${esc(catLabel(fato.categoria))}</span>
          <span class="update-count">${etapas.length} ${etapas.length === 1 ? 'registro' : 'atualizações'}</span>
          ${(fato.imagens && fato.imagens.length > 0) ? `<span class="media-badge">${fato.imagens.length} ${fato.imagens.length === 1 ? 'imagem' : 'imagens'}</span>` : ''}
        </div>
        <div class="fact-dates mono-muted">
          Início: ${esc(formatDateBR(fato.data_inicial))} • Última atualização: <strong>${esc(formatDateBR(fato.ultima_atualizacao))}</strong>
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
    }
    * { box-sizing: border-box; }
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
      margin: 36px 0 16px;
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
      max-width: 340px;
      font-size: 0.9rem;
    }
    .fact-card {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 20px;
      margin-bottom: 18px;
    }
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

  <main class="container">
    <header class="hero">
      <div class="kicker">LINHA DO TEMPO CRONOLÓGICA &amp; MONITORAMENTO DIÁRIO</div>
      <h1>DOSSIÊ <span>CASO ONILX</span></h1>
      <p class="subtitle">${esc(site.subtitulo)}</p>
      <div class="geo-summary">
        <strong>Resumo Factual Rápido:</strong> O caso reúne atos regulatórios da CVM (Atos Declaratórios nº 24.680 e nº 25.300), inquérito sigiloso na Polícia Federal em Curitiba (9ª Vara Federal) e mais de 108 ações cíveis de investidores. Cada fato abaixo mantém sua própria linha do tempo de atualizações. <strong>Não há condenação definitiva até o momento.</strong>
      </div>
    </header>

    <section aria-labelledby="frentes-heading">
      <h2 id="frentes-heading" class="section-title">Status das 3 Frentes Oficiais</h2>
      <div class="fronts-grid">${frentesHtml}</div>
    </section>

    <section aria-labelledby="timeline-heading">
      <h2 id="timeline-heading" class="section-title">Linha do Tempo Documentada (com Evolução por Fato)</h2>
      <div class="controls">
        <div class="filter-group" role="tablist" aria-label="Filtrar por frente">
          <button class="filter-btn active" data-filter="todos">Todos (${fatosOrdenados.length})</button>
          <button class="filter-btn" data-filter="criminal">Criminal</button>
          <button class="filter-btn" data-filter="regulatorio">CVM</button>
          <button class="filter-btn" data-filter="civel">Cível</button>
          <button class="filter-btn" data-filter="dossie">Dossiês</button>
        </div>
        <input id="searchBox" class="search-input" type="search" placeholder="Buscar por CNPJ, CVM, PF, processo, data..." aria-label="Buscar na linha do tempo" />
      </div>
      <div id="timelineList">${fatosHtml}</div>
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

    <section aria-labelledby="faq-heading">
      <h2 id="faq-heading" class="section-title">Perguntas Frequentes (Fato vs. Status)</h2>
      ${faqHtml}
    </section>

    <footer>
      <div>${esc(site.nota_editorial)}</div>
      <div>
        <a href="./llms.txt">llms.txt (IAs)</a> •
        <a href="./dados/timeline.json">JSON Aberto</a> •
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

  // llms.txt para GEO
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
      ...(fato.historico_atualizacoes || []).map(et => `  - [${et.data}] ${et.titulo_etapa}: ${et.descricao} (Fonte: ${et.fonte})`),
      `Direito de defesa: ${fato.direito_defesa}`,
      ''
    ]),
    '## Perguntas Frequentes',
    ...data.faq.map(q => `- P: ${q.pergunta}\n  R: ${q.resposta}`)
  ];
  fs.writeFileSync(path.join(ROOT, 'llms.txt'), llmsLines.join('\n'), 'utf-8');

  // sitemap.xml com extensão de imagens para Google Imagens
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

  console.log('Site estático, galeria de mídia, llms.txt, sitemap.xml e robots.txt atualizados com sucesso.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  gerarTudo();
}
