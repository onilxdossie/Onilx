# Dossiê Caso OnilX v2 — Radar Diário Expansível + Curadoria + Galeria de Capas/Slides (SEO & GEO)

Plataforma 100% gratuita, sem servidor próprio e hospedada nos EUA (GitHub + GitHub Actions + Gemini API gratuita + Cloudflare Pages).

## Novidades da v2
1. **Radar Diário Expandido (`dados/palavras_chave.json`):** 13 grupos de busca cobrindo OnilX, Onil Group, Onil Exchange, Onil Business, Activosx, Flexchange, Fábio Lino de Almeida, Paulo Guedes, Atos da CVM (24.680 e 25.300), Proc. 19957.015252/2025-29, Polícia Federal / 9ª Vara Federal de Curitiba / Filipe Pace, Rental Coins (0018642-29.2025.8.16.0194), SISBAJUD, LLCs da Flórida (Linoamerica Overseas / LLFT Holdings), Santolino e sociedades citadas pela CVM. Tudo editável diretamente pelo `admin.html`.
2. **Anexo de Capas e Slides no `admin.html`:**
   - **Seção 2:** anexe imagens junto com uma nova apuração própria.
   - **Seção 3:** anexe capas e slides de carrossel em qualquer marco já publicado (inclusive no Dossiê Fixo de Fábio Lino).
   - Otimização automática no navegador (máx. 1400px JPEG), Lightbox em tela cheia no portal, `ImageObject` no JSON-LD e extensão `<image:image>` no `sitemap.xml` para indexação no Google Imagens.

---

## Configuração em 4 passos (custo zero)

### 1. Subir no GitHub
1. Crie um repositório em `github.com` (ex.: `dossie-onilx`, público ou privado).
2. Suba todas as pastas descompactadas mantendo `.github/workflows/` e `midia/`.

### 2. Chave gratuita do Gemini e permissões de Actions
1. Gere uma chave gratuita em `aistudio.google.com/apikey`.
2. No repositório: **Settings → Secrets and variables → Actions → New repository secret**:
   - **Name:** `GEMINI_API_KEY`
   - **Secret:** sua chave.
3. Em **Settings → Actions → General → Workflow permissions**, habilite **Read and write permissions** e **Allow GitHub Actions to create and approve pull requests**.

### 3. Conectar ao Cloudflare Pages
1. Em `dash.cloudflare.com`, acesse **Workers & Pages → Create → Pages → Connect to Git**.
2. Selecione `dossie-onilx`, deixe **Build command** vazio e **Build output directory** como `/`.
3. Após o primeiro deploy, ajuste `url_base` em `dados/timeline.json` para a URL definitiva (`*.pages.dev` ou domínio próprio).

### 4. Gerar o Token para o `admin.html`
1. No GitHub: **Settings (da conta) → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Em **Repository access**, selecione apenas `dossie-onilx`.
3. Em **Repository permissions**, conceda **duas permissões**:
   - **Actions:** Read and write
   - **Contents:** Read and write *(necessária para subir imagens em `midia/` e salvar `dados/palavras_chave.json`)*
4. Abra `https://SEU-SITE.pages.dev/admin.html`, salve usuário, repositório e token (armazenados apenas no `localStorage` do seu navegador).
