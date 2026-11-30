import fs from 'node:fs';
import path from 'node:path';
import { gerarTudo } from './gerar_site.mjs';

const ROOT = process.cwd();
const TIMELINE_PATH = path.join(ROOT, 'dados', 'timeline.json');

function main() {
  const alvoId = (process.env.ALVO_ID || '').trim();
  const modo = (process.env.MODO_MIDIA || 'adicionar').trim(); // adicionar | substituir
  const imagensRaw = (process.env.IMAGENS_JSON || '[]').trim();

  if (!alvoId) throw new Error('ALVO_ID não informado.');
  const novas = JSON.parse(imagensRaw);
  if (!Array.isArray(novas) || novas.length === 0) {
    throw new Error('Nenhuma imagem válida enviada em IMAGENS_JSON.');
  }

  const timeline = JSON.parse(fs.readFileSync(TIMELINE_PATH, 'utf-8'));
  const hoje = new Date().toISOString().slice(0, 10);

  const limpas = novas.filter(im => im && im.arquivo).map(im => ({
    arquivo: String(im.arquivo).replace(/^\.?\//, ''),
    alt: String(im.alt || '').trim(),
    legenda: String(im.legenda || '').trim()
  }));

  let alvo;
  if (alvoId === 'dossie-fixo-fabio-lino') {
    alvo = timeline.dossie_fabio_lino;
  } else {
    alvo = timeline.fatos.find(f => f.id === alvoId);
  }
  if (!alvo) throw new Error(`Alvo não encontrado no timeline.json: ${alvoId}`);

  alvo.imagens = alvo.imagens || [];
  if (modo === 'substituir') {
    alvo.imagens = limpas;
  } else {
    for (const im of limpas) {
      if (!alvo.imagens.some(x => x.arquivo === im.arquivo)) {
        alvo.imagens.push(im);
      }
    }
  }

  timeline.site.ultima_atualizacao = hoje;
  fs.writeFileSync(TIMELINE_PATH, JSON.stringify(timeline, null, 2), 'utf-8');
  gerarTudo();
  console.log(`Mídia atualizada com sucesso em "${alvoId}" (${limpas.length} imagem(ns), modo: ${modo}).`);
}

main();
