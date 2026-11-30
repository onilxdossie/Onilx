import fs from 'node:fs';
import path from 'node:path';
import { gerarTudo } from './gerar_site.mjs';

const ROOT = process.cwd();
const MURO_PATH = path.join(ROOT, 'dados', 'muro.json');

const SYSTEM_MODERACAO_MURO = `Você é o moderador editorial do "Muro das Lamentações" no portal Dossiê Caso OnilX.
Sua função é fazer a triagem de relatos anônimos enviados por investidores que informam:
- assessor_escritorio (assessor ou escritório com quem operavam)
- cidade_uf (opcional)
- valor_perdido (valor aproximado declarado)
- mensagem_fabio_lino (mensagem livre direcionada a Fábio Lino)

REGRAS DE MODERAÇÃO:
1. "rejeitar" APENAS se o envio for:
   - spam comercial, propaganda, links maliciosos ou texto sem sentido ("teste", "asdfg");
   - ameaça explícita de violência física, morte ou crime contra a integridade de qualquer pessoa.
2. "aprovar_para_revisao" para todos os relatos genuínos (mesmo duros, indignados ou emocionais).
3. PRESERVAÇÃO DA VOZ + PRIVACIDADE:
   - Preserve fielmente o sentido, o desabafo e o nome do assessor/escritório declarado pelo visitante (não suavize nem reescreva como texto corporativo).
   - Mascare automaticamente qualquer dado pessoal sensível vazado acidentalmente no texto: CPF (troque por [CPF OCULTADO]), telefone/WhatsApp (troque por [TELEFONE OCULTADO]), e-mail (troque por [E-MAIL OCULTADO]), chave PIX/conta bancária ou endereço residencial completo (troque por [DADO PESSOAL OCULTADO]).
4. ALERTA PARA O EDITOR (para decisão no Pull Request):
   - Classifique nivel_risco_juridico como "baixo", "medio" ou "alto".
   - Se o relato citar nome completo de assessor pessoa física (não empresa) ou imputar crime específico/xingamento pesado, marque "medio" ou "alto" e explique brevemente em observacao_editor para que o editor decida antes do Merge se publica como está ou se prefere deixar apenas o nome do escritório/iniciais.

RESPONDA EXCLUSIVAMENTE EM JSON VÁLIDO:
{
  "acao": "aprovar_para_revisao" | "rejeitar",
  "motivo": "breve justificativa",
  "assessor_escritorio_limpo": "texto limpo preservando o que foi declarado",
  "cidade_uf_limpa": "cidade/UF ou string vazia",
  "mensagem_limpa": "mensagem preservando a voz do autor, apenas com eventuais CPFs/telefones/endereços mascarados",
  "nivel_risco_juridico": "baixo" | "medio" | "alto",
  "observacao_editor": "nota prática e curta para o editor decidir no Pull Request"
}`;

function mascararDadosBasicos(texto = '') {
  return String(texto)
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF OCULTADO]')
    .replace(/\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?(?:9\s?)?\d{4}-?\d{4}\b/g, '[TELEFONE OCULTADO]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[E-MAIL OCULTADO]');
}

function parseValor(raw) {
  let s = String(raw || '').trim().replace(/[R$\s]/g, '');
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function formatBRL(v) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);
}

async function moderarComGemini(payload) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      acao: 'aprovar_para_revisao',
      motivo: 'GEMINI_API_KEY ausente; aplicada apenas sanitização básica para revisão manual.',
      assessor_escritorio_limpo: mascararDadosBasicos(payload.assessor_escritorio),
      cidade_uf_limpa: mascararDadosBasicos(payload.cidade_uf),
      mensagem_limpa: mascararDadosBasicos(payload.mensagem_fabio_lino),
      nivel_risco_juridico: 'medio',
      observacao_editor: 'Revisar manualmente antes do Merge.'
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    system_instruction: { parts: [{ text: SYSTEM_MODERACAO_MURO }] },
    contents: [{
      role: 'user',
      parts: [{
        text: `RELATO ANÔNIMO RECEBIDO NO MURO DAS LAMENTAÇÕES:
Assessor ou Escritório: ${payload.assessor_escritorio}
Cidade/UF: ${payload.cidade_uf || '(não informada)'}
Valor declarado: ${formatBRL(payload.valor_numero)}
Mensagem para Fábio Lino:
${payload.mensagem_fabio_lino}`
      }]
    }],
    generationConfig: {
      temperature: 0.1,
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
    throw new Error(`Erro Gemini Moderação (${resp.status}): ${errText}`);
  }

  const json = await resp.json();
  const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error('Resposta vazia do Gemini na moderação.');
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  return JSON.parse(cleaned);
}

function garantirArquivoMuro() {
  if (!fs.existsSync(MURO_PATH)) {
    const inicial = {
      config: {
        titulo: 'Muro das Lamentações',
        subtitulo: 'Espaço anônimo para investidores registrarem quem era o assessor ou escritório responsável, o valor aproximado perdido/travado e deixarem uma mensagem para Fábio Lino.',
        aviso_editorial: 'Os relatos publicados neste muro são declarações anônimas enviadas voluntariamente por terceiros, sem auditoria documental independente de extratos, contratos ou comprovantes pelo portal. Representam exclusivamente a percepção de quem os enviou e não constituem prova judicial ou condenação. O espaço permanece permanentemente aberto para esclarecimentos e direito de resposta.',
        ultima_atualizacao: new Date().toISOString().slice(0, 10)
      },
      relatos: []
    };
    fs.writeFileSync(MURO_PATH, JSON.stringify(inicial, null, 2), 'utf-8');
  }
}

async function main() {
  garantirArquivoMuro();

  const modoExecucao = (process.env.MODO_EXECUCAO || 'submissao').trim();
  if (modoExecucao === 'rebuild') {
    gerarTudo();
    console.log('Reconstrução completa do portal concluída com sucesso.');
    return;
  }

  const assessor = (process.env.ASSESSOR_ESCRITORIO || '').trim();
  const cidade = (process.env.CIDADE_UF || '').trim();
  const valorNum = parseValor(process.env.VALOR_PERDIDO || '0');
  const mensagem = (process.env.MENSAGEM_FABIO_LINO || '').trim();
  const origem = (process.env.ORIGEM || 'muro_publico').trim();

  if (!assessor || valorNum <= 0 || !mensagem) {
    throw new Error('Campos obrigatórios ausentes (assessor_escritorio, valor_perdido ou mensagem_fabio_lino).');
  }

  const triagem = await moderarComGemini({
    assessor_escritorio: assessor,
    cidade_uf: cidade,
    valor_numero: valorNum,
    mensagem_fabio_lino: mensagem
  });

  console.log('Resultado da triagem:', JSON.stringify(triagem, null, 2));

  if (triagem.acao === 'rejeitar') {
    console.log(`Relato descartado automaticamente pela moderação: ${triagem.motivo}`);
    return;
  }

  const muro = JSON.parse(fs.readFileSync(MURO_PATH, 'utf-8'));
  const hoje = new Date().toISOString().slice(0, 10);
  const proxNum = (muro.relatos?.length || 0) + 1;
  const codigo = `RELATO #${String(proxNum).padStart(3, '0')}`;

  const novoRelato = {
    id: `relato-${String(proxNum).padStart(3, '0')}-${Date.now().toString().slice(-4)}`,
    codigo,
    data: hoje,
    assessor_escritorio: mascararDadosBasicos(triagem.assessor_escritorio_limpo || assessor),
    cidade_uf: mascararDadosBasicos(triagem.cidade_uf_limpa ?? cidade),
    valor_numero: valorNum,
    mensagem_fabio_lino: mascararDadosBasicos(triagem.mensagem_limpa || mensagem),
    origem
  };

  muro.relatos = muro.relatos || [];
  muro.relatos.push(novoRelato);
  muro.config = muro.config || {};
  muro.config.ultima_atualizacao = hoje;

  fs.writeFileSync(MURO_PATH, JSON.stringify(muro, null, 2), 'utf-8');
  gerarTudo();

  // Monta resumo para o corpo do Pull Request (facilitando revisão em 1 clique)
  const prSummary = [
    `### Novo relato anônimo recebido no Muro das Lamentações (${codigo})`,
    '',
    `| Campo | Conteúdo |`,
    `| :--- | :--- |`,
    `| **Assessor / Escritório** | ${novoRelato.assessor_escritorio.replace(/\|/g, '/')} |`,
    `| **Cidade / UF** | ${novoRelato.cidade_uf || 'Não informada'} |`,
    `| **Valor Declarado** | **${formatBRL(novoRelato.valor_numero)}** |`,
    `| **Risco Jurídico (Triagem IA)** | \`${String(triagem.nivel_risco_juridico || 'medio').toUpperCase()}\` |`,
    '',
    `**Mensagem para Fábio Lino:**`,
    `> ${novoRelato.mensagem_fabio_lino.replace(/\n/g, '\n> ')}`,
    '',
    `**Nota da moderação:** ${triagem.observacao_editor || triagem.motivo || 'Sem observações adicionais.'}`,
    '',
    `---`,
    `- Para **publicar** no site: clique em **Merge pull request**.`,
    `- Para **editar** antes de publicar (ex.: abreviar sobrenome de pessoa física): edite \`dados/muro.json\` neste PR e rode **Reconstruir Site** no \`admin.html\`, ou feche o PR para descartar.`
  ].join('\n');

  fs.writeFileSync('/tmp/muro_pr_body.md', prSummary, 'utf-8');
  console.log(`Relato ${codigo} salvo em dados/muro.json e site regenerado.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
