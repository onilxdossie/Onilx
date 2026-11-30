export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    }
  });
}

function jsonResp(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function parseBRL(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  let s = String(raw || '').trim().replace(/[R$\s]/g, '');
  if (!s) return NaN;
  // Se tem vírgula e ponto (ex.: 150.000,50) -> padrão BR
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    // Ex.: 150.000 (milhar sem centavos)
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResp({ ok: false, erro: 'Formato de envio inválido.' }, 400);
  }

  // Honeypot anti-spam (se preenchido por bot, responde 200 sem acionar o GitHub)
  if (body.website_hp && String(body.website_hp).trim() !== '') {
    return jsonResp({ ok: true, mensagem: 'Relato recebido para análise.' }, 200);
  }

  const assessor = String(body.assessor_escritorio || '').replace(/\s+/g, ' ').trim();
  const cidade = String(body.cidade_uf || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const valorNum = parseBRL(body.valor_perdido);
  const mensagem = String(body.mensagem_fabio_lino || '').trim();
  const ciente = Boolean(body.ciente);

  if (!ciente) {
    return jsonResp({ ok: false, erro: 'Marque a caixa de ciência antes de enviar seu relato.' }, 400);
  }
  if (assessor.length < 2 || assessor.length > 120) {
    return jsonResp({ ok: false, erro: 'Informe o nome do assessor ou escritório (entre 2 e 120 caracteres).' }, 400);
  }
  if (!Number.isFinite(valorNum) || valorNum <= 0 || valorNum > 1000000000) {
    return jsonResp({ ok: false, erro: 'Informe um valor aproximado válido maior que zero.' }, 400);
  }
  if (mensagem.length < 5 || mensagem.length > 1200) {
    return jsonResp({ ok: false, erro: 'Escreva sua mensagem para o Fábio Lino (entre 5 e 1.200 caracteres).' }, 400);
  }

  const token = env.GITHUB_TOKEN;
  const owner = env.GITHUB_OWNER || 'onilxdossie';
  const repo = env.GITHUB_REPO || 'Onilx';

  if (!token) {
    return jsonResp({
      ok: false,
      erro: 'O Muro ainda está em configuração no servidor (falta cadastrar GITHUB_TOKEN nas variáveis do Cloudflare Pages).'
    }, 503);
  }

  // Nunca encaminha IP, User-Agent ou qualquer dado de rede do visitante (anonimato preservado)
  const ghUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/moderar-muro.yml/dispatches`;
  const ghResp = await fetch(ghUrl, {
    method: 'POST',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'DossieOnilX-Muro/1.0'
    },
    body: JSON.stringify({
      ref: 'main',
      inputs: {
        modo_execucao: 'submissao',
        assessor_escritorio: assessor,
        cidade_uf: cidade,
        valor_perdido: valorNum.toFixed(2),
        mensagem_fabio_lino: mensagem,
        origem: 'muro_publico',
        modo_publicacao: 'pr'
      }
    })
  });

  if (ghResp.status !== 204) {
    return jsonResp({
      ok: false,
      erro: `Não foi possível registrar seu envio agora (código ${ghResp.status}). Tente novamente em instantes.`
    }, 502);
  }

  return jsonResp({
    ok: true,
    mensagem: 'Relato recebido anonimamente! Ele passou para a fila de moderação editorial e será publicado no muro após revisão.'
  }, 200);
}
