# Arthur Bottoni · cucina italiana, raiz capixaba

Site do chef Arthur Bottoni, nascido em Guaraná, Aracruz (ES): cursos de cozinha italiana, despensa, receitas, a história da imigração italiana no Espírito Santo e a agenda das turmas com reserva.

## Como abrir

- **Computador:** abra o `index.html` no navegador.
- **Celular:** o mesmo `index.html` se ajusta à tela do telefone.

O site é um arquivo só que se ajusta sozinho ao tamanho da tela. Fontes, algumas fotos e os QR codes vêm da internet, então é preciso estar conectado.

## Arquivos

| Arquivo | O que é |
| --- | --- |
| `index.html` | O site |
| `styles.css`, `tokens.css`, `base.css` | Visual: cores, letras e layout |
| `arthur-bottoni.webp`, `fotos/` | Fotos do chef e dos pratos dele |
| `favicon.svg` | Ícone da aba do navegador |

## Antes de publicar

- Preencher no `index.html`:
  - o link do grupo de WhatsApp em `const SITE = { grupo: '' }`, usado pelo QR da agenda;
  - as datas das turmas em `data-date=""` de cada curso da agenda;
  - o valor do curso (hoje aparece "valor a definir");
  - o endereço completo da imagem de compartilhamento em `og:image`, depois que o site tiver domínio;
  - o endereço que recebe as reservas em `data-endpoint=""` do formulário (hoje ele avisa que nada foi enviado).
- Trocar os textos de exemplo dos cursos, receitas e produtos pelos do Arthur.
- Trocar as fotos substitutas (mãos na massa, aba Cappelletti e produtos da despensa) por fotos próprias. Elas vêm da Wikimedia Commons, com os créditos no rodapé.

## Publicar no Cloudflare Pages

1. No painel do Cloudflare: **Workers & Pages → Create → Pages → Connect to Git** e escolha este repositório.
2. Configuração do build: **Framework preset** `None`, **Build command** vazio, **Build output directory** `/`.
3. Depois do primeiro deploy, em **Custom domains**, adicione o subdomínio da HMP3 (por exemplo `arthurbottoni.hmp3...`). Se o domínio já está no Cloudflare, o DNS é criado sozinho.

Cada push no `main` publica de novo automaticamente.
