import fs from 'node:fs';
import path from 'node:path';
import { chamarGeminiCuradoria, aplicarDecisaoNoTimeline } from './curadoria_core.mjs';

const ROOT = process.cwd();
const TIMELINE_PATH = path.join(ROOT, 'dados', 'timeline.json');
const PROC_PATH = path.join(ROOT, 'dados', 'processados.json');
const KW_PATH = path.join(ROOT, 'dados', 'palavras_chave.json');

function extrairTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  if (!m) return '';
  return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function buscarRssGoogleNews(query, janelaDias = 3, maxItens = 8) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:${janelaDias}d`)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
  const resp = await fetch(url, { headers: { 'User-Agent': 'DossieOnilX-Radar/2.0' } });
  if (!resp.ok) return [];
  const xml = await resp.text();
  const itens = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  return itens.slice(0, maxItens).map(item => ({
    titulo: extrairTag(item, 'title'),
    link: extrairTag(item, 'link'),
    pubDate: extrairTag(item, 'pubDate'),
    fonte: extrairTag(item, 'source') || 'Imprensa',
    descricao: extrairTag(item, 'description')
  }));
}

async function main() {
  const proc = JSON.parse(fs.readFileSync(PROC_PATH, 'utf-8'));
  const kwCfg = JSON.parse(fs.readFileSync(KW_PATH, 'utf-8'));
  const janelaDias = Number(kwCfg.janela_dias || 3);
  const maxItens = Number(kwCfg.max_itens_por_consulta || 8);
  const maxCuradas = Number(kwCfg.max_noticias_curadas_por_execucao || 10);
  const consultasAtivas = (kwCfg.consultas || []).filter(c => c.ativa !== false && c.query);

  const vistosUrl = new Set(proc.urls_processadas || []);
  const vistosTitulo = new Set(proc.titulos_processados || []);

  const candidatas = [];
  for (const itemCfg of consultasAtivas) {
    try {
      const lista = await buscarRssGoogleNews(itemCfg.query, janelaDias, maxItens);
      for (const n of lista) {
        const keyT = n.titulo.toLowerCase();
        if (!n.link || vistosUrl.has(n.link) || vistosTitulo.has(keyT)) continue;
        vistosUrl.add(n.link);
        vistosTitulo.add(keyT);
        candidatas.push({ ...n, grupo_consulta: itemCfg.grupo || 'Geral' });
      }
    } catch (e) {
      console.error(`Falha na consulta "${itemCfg.query}":`, e.message);
    }
  }

  console.log(`Radar v2 (${consultasAtivas.length} consultas ativas, janela ${janelaDias}d) encontrou ${candidatas.length} notícia(s) inédita(s).`);
  let alteracoes = 0;

  for (const noticia of candidatas.slice(0, maxCuradas)) {
    const timelineAtual = JSON.parse(fs.readFileSync(TIMELINE_PATH, 'utf-8'));
    const resumoBase = timelineAtual.fatos.map(f => ({
      id: f.id,
      codigo: f.codigo,
      categoria: f.categoria,
      titulo: f.titulo,
      status_atual: f.status_atual,
      ultima_atualizacao: f.ultima_atualizacao,
      etapas_recentes: (f.historico_atualizacoes || []).slice(-3)
    }));

    const prompt = `NOTÍCIA CAPTADA PELO RADAR DIÁRIO (Grupo: ${noticia.grupo_consulta}):
Título: ${noticia.titulo}
Fonte: ${noticia.fonte}
Data publicação: ${noticia.pubDate}
Link: ${noticia.link}
Trecho: ${noticia.descricao}

BASE ATUAL DE FATOS DO DOSSIÊ (para decidir entre ignorar, atualizar_fato ou criar_fato):
${JSON.stringify(resumoBase, null, 2)}

Analise com rigor editorial e jurídico. Só aprove se houver fato concreto e verificável relacionado ao Caso OnilX / Grupo Onil / Activosx / Flexchange / Fábio Lino / CVM / PF / TJPR / Rental Coins.`;

    try {
      const decisao = await chamarGeminiCuradoria(prompt);
      const res = aplicarDecisaoNoTimeline(decisao, 'radar_diario');
      console.log(`-> [${decisao.acao}] ${noticia.titulo} | ${res.motivo}`);
      if (res.alterado) alteracoes++;
    } catch (err) {
      console.error(`Erro ao curar notícia "${noticia.titulo}":`, err.message);
    }
  }

  proc.ultima_execucao_radar = new Date().toISOString();
  proc.urls_processadas = Array.from(vistosUrl).slice(-800);
  proc.titulos_processados = Array.from(vistosTitulo).slice(-800);
  proc.log_execucoes = [
    ...(proc.log_execucoes || []).slice(-29),
    { data: proc.ultima_execucao_radar, consultas: consultasAtivas.length, candidatas: candidatas.length, alteracoes }
  ];
  fs.writeFileSync(PROC_PATH, JSON.stringify(proc, null, 2), 'utf-8');
  console.log(`Radar finalizado. Total de atualizações aplicadas: ${alteracoes}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
