import fs from 'node:fs';
import path from 'node:path';
import { gerarTudo } from './gerar_site.mjs';

const ROOT = process.cwd();
const TIMELINE_PATH = path.join(ROOT, 'dados', 'timeline.json');

export const SYSTEM_CURADORIA = `Você é o editor jurídico-documental do portal "Dossiê Caso OnilX".
Sua missão é analisar notícias captadas automaticamente ou apurações enviadas pelo editor e decidir se elas devem:
1. "ignorar" — se for notícia repetida, boato sem fonte aferida, opinião sem fato novo, ou irrelevante ao caso OnilX/Onil Group/Fábio Lino/Rental Coins.
2. "atualizar_fato" — se for um desdobramento novo de um fato JÁ existente em timeline.json (ex.: nova decisão no inquérito da PF, novo despacho na falência da Rental Coins, nova decisão da CVM, atualização de ações cíveis/SISBAJUD). Nesse caso, PRESERVE o histórico anterior e adicione uma nova etapa datada em historico_atualizacoes.
3. "criar_fato" — se for um marco inédito que inaugura uma frente ou acontecimento totalmente novo.

REGRAS INEGOCIÁVEIS DE BLINDAGEM JURÍDICA:
- Presunção constitucional de inocência: NUNCA afirme culpa, crime consumado, golpe comprovado ou fraude definitiva sem trânsito em julgado. Use termos estritamente técnicos ("apura", "investiga", "alega", "questiona nos autos", "determina em caráter liminar").
- Separação fato vs. hipótese: diferencie claramente ato oficial/decisão judicial de tese investigativa ou relato de cliente.
- Contraponto obrigatório: todo fato novo ou atualizado deve incluir/manter o campo direito_defesa registrando a presunção de inocência e a posição pública do grupo Onil/OnilX (ou nota de que a defesa consta nos autos).
- Proteção a terceiros: NUNCA inclua CPF, endereços residenciais, telefones ou nomes de assessores, funcionários ou terceiros não citados nominalmente em atos oficiais ou imprensa aferida.
- Português impecável, linguagem jornalística objetiva, sem adjetivos sensacionalistas e sem tags de citação.

RESPONDA EXCLUSIVAMENTE EM JSON VÁLIDO seguindo exatamente este esquema:
{
  "acao": "ignorar" | "atualizar_fato" | "criar_fato",
  "motivo_editorial": "breve justificativa",
  "fato_id_alvo": "id existente (obrigatório se acao=atualizar_fato, senão null)",
  "novo_status_fato": "status atualizado curto do fato (se atualizar_fato)",
  "novo_resumo_fato": "resumo atualizado integrando o novo fato sem apagar o contexto anterior (opcional, se atualizar_fato)",
  "frente_atualizada": {
    "id": "criminal" | "regulatorio" | "civel" | null,
    "status": "novo status curto da frente",
    "resumo": "novo resumo curto da frente",
    "ultima_atualizacao": "YYYY-MM-DD"
  },
  "nova_etapa": {
    "data": "YYYY-MM-DD",
    "titulo_etapa": "título objetivo da nova etapa",
    "descricao": "descrição factual em 1 a 3 frases com dados verificáveis",
    "fonte": "nome da fonte aferida",
    "url": "url da fonte ou string vazia"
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
    "fontes": [{"nome": "Nome da fonte", "url": ""}]
  }
}`;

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

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Erro na API Gemini (${resp.status}): ${errText}`);
  }

  const json = await resp.json();
  const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error('Resposta vazia da API Gemini.');

  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  return JSON.parse(cleaned);
}

export function aplicarDecisaoNoTimeline(decisao, origem = 'radar_diario', imagensAnexas = []) {
  if (!decisao || decisao.acao === 'ignorar') {
    return { alterado: false, motivo: decisao?.motivo_editorial || 'Ignorado pela curadoria.' };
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
    fato.historico_atualizacoes.push(etapa);
    fato.ultima_atualizacao = etapa.data > (fato.ultima_atualizacao || '') ? etapa.data : fato.ultima_atualizacao;
    if (decisao.novo_status_fato) fato.status_atual = decisao.novo_status_fato;
    if (decisao.novo_resumo_fato) fato.resumo = decisao.novo_resumo_fato;
    if (etapa.fonte && !fato.fontes.some(s => s.nome === etapa.fonte)) {
      fato.fontes.push({ nome: etapa.fonte, url: etapa.url || '' });
    }
    if (imgsLimpa.length > 0) {
      fato.imagens = fato.imagens || [];
      for (const im of imgsLimpa) {
        if (!fato.imagens.some(x => x.arquivo === im.arquivo)) {
          fato.imagens.push(im);
        }
      }
    }
  } else if (decisao.acao === 'criar_fato' && decisao.novo_fato) {
    const nf = decisao.novo_fato;
    const dataInicial = nf.data_inicial || decisao.nova_etapa?.data || hoje;
    const novoRegistro = {
      id: nf.id || `marco-${Date.now()}`,
      codigo: nf.codigo || `MARCO ${String(timeline.fatos.length + 1).padStart(2, '0')}`,
      categoria: ['criminal', 'regulatorio', 'civel', 'dossie'].includes(nf.categoria) ? nf.categoria : 'civel',
      data_inicial: dataInicial,
      ultima_atualizacao: dataInicial,
      status_atual: nf.status_atual || 'Em acompanhamento',
      titulo: nf.titulo,
      resumo: nf.resumo,
      fatos_verificados: Array.isArray(nf.fatos_verificados) ? nf.fatos_verificados : [],
      direito_defesa: nf.direito_defesa || 'Os fatos relatados encontram-se em apuração ou tramitação, sem condenação definitiva. Todos os citados gozam da presunção constitucional de inocência.',
      fontes: Array.isArray(nf.fontes) ? nf.fontes : [{ nome: decisao.nova_etapa?.fonte || 'Registro público', url: decisao.nova_etapa?.url || '' }],
      imagens: imgsLimpa,
      historico_atualizacoes: [
        {
          data: dataInicial,
          titulo_etapa: decisao.nova_etapa?.titulo_etapa || nf.titulo,
          descricao: decisao.nova_etapa?.descricao || nf.resumo,
          fonte: decisao.nova_etapa?.fonte || (nf.fontes?.[0]?.nome ?? 'Fonte aferida'),
          url: decisao.nova_etapa?.url || (nf.fontes?.[0]?.url ?? ''),
          origem
        }
      ]
    };
    timeline.fatos.push(novoRegistro);
  }

  if (decisao.frente_atualizada && decisao.frente_atualizada.id) {
    const frente = timeline.frentes.find(f => f.id === decisao.frente_atualizada.id);
    if (frente) {
      if (decisao.frente_atualizada.status) frente.status = decisao.frente_atualizada.status;
      if (decisao.frente_atualizada.resumo) frente.resumo = decisao.frente_atualizada.resumo;
      frente.ultima_atualizacao = decisao.frente_atualizada.ultima_atualizacao || hoje;
    }
  }

  timeline.site.ultima_atualizacao = hoje;
  fs.writeFileSync(TIMELINE_PATH, JSON.stringify(timeline, null, 2), 'utf-8');
  gerarTudo();

  return { alterado: true, acao: decisao.acao, motivo: decisao.motivo_editorial };
}
