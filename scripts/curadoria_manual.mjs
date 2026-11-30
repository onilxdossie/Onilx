import fs from 'node:fs';
import path from 'node:path';
import { chamarGeminiCuradoria, aplicarDecisaoNoTimeline } from './curadoria_core.mjs';

const ROOT = process.cwd();
const TIMELINE_PATH = path.join(ROOT, 'dados', 'timeline.json');

async function main() {
  const modoAlvo = process.env.MODO_ALVO || 'auto';
  const fatoId = process.env.FATO_ID || '';
  const dataFato = process.env.DATA_FATO || new Date().toISOString().slice(0, 10);
  const fonteNome = process.env.FONTE_NOME || 'Apuração documental';
  const fonteUrl = process.env.FONTE_URL || '';
  const textoApuracao = (process.env.TEXTO_APURACAO || '').trim();
  const imagensRaw = (process.env.IMAGENS_JSON || '[]').trim();

  if (!textoApuracao) {
    throw new Error('O campo TEXTO_APURACAO está vazio.');
  }

  let imagensAnexas = [];
  try {
    const parsed = JSON.parse(imagensRaw);
    if (Array.isArray(parsed)) imagensAnexas = parsed;
  } catch {
    console.warn('IMAGENS_JSON inválido, prosseguindo sem imagens anexas.');
  }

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

  const instrucaoModo =
    modoAlvo === 'atualizar_fato' && fatoId
      ? `O editor indicou que esta apuração ATUALIZA o fato existente de id "${fatoId}". Use acao="atualizar_fato" e fato_id_alvo="${fatoId}", aplicando toda a blindagem jurídica.`
      : modoAlvo === 'criar_fato'
      ? `O editor indicou que esta apuração inaugura um NOVO MARCO. Use acao="criar_fato", aplicando toda a blindagem jurídica.`
      : `Decida automaticamente se esta apuração deve usar acao="atualizar_fato" (vinculando ao fato existente mais adequado) ou acao="criar_fato". Só use "ignorar" se o texto estiver completamente sem substância factual.`;

  const prompt = `APURAÇÃO ENCAMINHADA DIRETAMENTE PELO EDITOR DO DOSSIÊ:
Data informada: ${dataFato}
Fonte informada: ${fonteNome}
Link da fonte: ${fonteUrl || '(não informado)'}
Instrução de destino: ${instrucaoModo}

CONTEÚDO APURADO PELO EDITOR:
${textoApuracao}

BASE ATUAL DE FATOS DO DOSSIÊ:
${JSON.stringify(resumoBase, null, 2)}

Reescreva mantendo a curadoria jurídica prévia (presunção de inocência, separação fato vs. hipótese, direito de defesa obrigatório, sem exposição de terceiros não oficiais e otimização clara para SEO/GEO).`;

  const decisao = await chamarGeminiCuradoria(prompt);
  const res = aplicarDecisaoNoTimeline(decisao, 'apuracao_manual', imagensAnexas);
  console.log('Resultado da curadoria manual:', JSON.stringify(res, null, 2));
  if (!res.alterado) {
    throw new Error(`Submissão não publicada pela curadoria: ${res.motivo}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
