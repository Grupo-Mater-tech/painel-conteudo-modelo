# Painel de Conteúdo — modelo limpo

Painel para produzir Reels com IA, do começo ao fim:

1. Organiza ideias e roteiros em 3 categorias.
2. Aprova o que vai para produção.
3. Manda editar, pelo **agente editor via MCP** ou pelo **Claude no seu PC**.
4. Recebe vídeo, capa e legenda numa esteira de aprovação, já conferidos por um **revisor automático**.
5. Agenda a postagem (Upload-Post) e a automação de DM (OpenReply).

Este repositório é um **modelo**:
- não tem dados, marca nem chave de ninguém;
- cada cliente cria a própria cópia, liga a própria Vercel e cadastra os próprios dados e APIs;
- nada fica compartilhado com o painel de origem.

> **Tempo:** cerca de 30 minutos para o painel básico no ar (passos 1 a 6). As integrações (passo 7) são opcionais e independentes.

---

## O que você precisa

| Conta | Para quê | Obrigatório? |
|---|---|---|
| GitHub | guardar a sua cópia do código | sim |
| Vercel (o plano grátis serve para começar) | colocar o painel no ar e guardar os dados (Blob) | sim |
| ElevenLabs | voz da narração | só para editar com voz |
| Upload-Post | publicar e agendar no Instagram, TikTok e YouTube | opcional |
| OpenReply | DM automática para quem comenta a palavra-chave | opcional |
| Magnific | imagens e vídeos de IA (Método 02) | opcional |

---

## Passo a passo

### 1. Criar a sua cópia do código
1. Abra este repositório no GitHub e clique em **Use this template → Create a new repository**.
2. Dê um nome, por exemplo `painel-conteudo-minhamarca`, e marque **Private**.
3. Clique em **Create repository**.

### 2. Colocar no ar na Vercel
1. Em vercel.com, clique em **Add New → Project** e importe o repositório que você acabou de criar.
2. Em **Framework**, confira se está **Next.js** (ele detecta sozinho). Não mexa nos comandos de build.
3. Clique em **Deploy**. O primeiro deploy sobe sem dados; isso é normal.

### 3. Ligar o armazenamento (Blob)
Sem esse passo, nada que você salva fica guardado.
1. No projeto da Vercel, vá em **Storage → Create → Blob**.
2. Dê um nome, por exemplo `painel-conteudo-state`, e clique em **Connect** ao projeto, marcando os ambientes **Production, Preview e Development**.
3. A Vercel cria sozinha as variáveis `BLOB_READ_WRITE_TOKEN` e `BLOB_STORE_ID`. Não precisa copiar nada.

### 4. Cadastrar a sua marca e a senha
Vá em **Settings → Environment Variables** e cadastre, no ambiente **Production**:

| Variável | Exemplo | O que faz |
|---|---|---|
| `NEXT_PUBLIC_MARCA_NOME` | `Minha Marca` | nome que aparece no painel |
| `NEXT_PUBLIC_MARCA_HANDLE` | `@minhamarca` | o @ do Instagram, com a arroba |
| `PANEL_ADMIN_TOKEN` | uma frase longa e aleatória | **liga a senha do painel**: sem ela, qualquer pessoa com o link entra e altera tudo |
| `PANEL_ACCESS_PASSWORD` | uma senha fácil de digitar | senha da tela de entrada. Se ficar em branco, a senha é o próprio `PANEL_ADMIN_TOKEN` |

Para gerar um `PANEL_ADMIN_TOKEN` forte (PowerShell):

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | % {[char]$_})
```

### 5. Publicar de novo
Variável nova só vale depois de um novo deploy: vá em **Deployments → ⋯ no último → Redeploy**.

### 6. Primeiro acesso: confira estes 4 pontos
1. Abra o link do painel. Deve aparecer a tela **"Acesso restrito"**.
2. Entre com a senha. O navegador fica liberado por 30 dias.
3. O título e os textos devem mostrar o **seu @**.
4. Em **Ideias** há um card **EXEMPLO**. Clique em aprovar e veja se ele muda de coluna; se mudou, o armazenamento está gravando. Depois, apague o exemplo.

Se algum ponto falhar, veja **Problemas comuns** no fim.

---

### 7. Integrações (opcionais, ligue só o que for usar)

Cada integração aparece na aba **Integrações** do painel com um selo: **conectado** ou **não conectado**. Cadastre as variáveis, faça Redeploy e clique em **Verificar agora**.

#### Voz: ElevenLabs
| Variável | Onde pegar |
|---|---|
| `ELEVENLABS_API_KEY` | elevenlabs.io → Profile → API Keys |
| `ELEVENLABS_VOICE_ID` e `NEXT_PUBLIC_VOZ_ID` (o **mesmo** valor nas duas) | elevenlabs.io → Voices → sua voz → copie o *Voice ID* |
| `NEXT_PUBLIC_VOZ_NOME` | o nome da voz, só para exibição |
| `ELEVENLABS_MODEL_ID` (opcional) | padrão `eleven_v4` |

Regra do método: velocidade **natural**, nunca acelerar a voz.

#### Postagem: Upload-Post
| Variável | Onde pegar |
|---|---|
| `UPLOAD_POST_API_KEY` | painel do Upload-Post → API Keys |
| `UPLOAD_POST_USER` | o *profile/user* que você criou no Upload-Post, com as redes conectadas |
| `UPLOAD_POST_WEBHOOK_SECRET` (opcional) | segredo do webhook de status |

#### DM automática: OpenReply
| Variável | Onde pegar |
|---|---|
| `OPENREPLY_BASE_URL` | endereço da sua instância, por exemplo `https://openreply.suaempresa.com` |
| `OPENREPLY_API_KEY` | na sua instância → API & MCP |

#### Imagens e vídeos de IA: Magnific
`MAGNIFIC_API_KEY`, que você pega na conta Magnific/Freepik → API.

#### Agente editor via MCP (qualquer agente de IA que fale MCP)
- O painel expõe `https://SEU-DOMINIO/api/mcp`, com ferramentas para listar conteúdos, pegar a fila de edição, atualizar etapas e entregar o pacote.
- Cadastre `MCP_TOKEN` (uma frase aleatória) e configure o agente para mandar `Authorization: Bearer <MCP_TOKEN>`.
- A aba **Integrações** do painel mostra exemplos prontos de chamada.

#### Editor Claude no seu PC (botão "Editar com Claude")
O clique no painel dispara a edição num PC seu, onde o Claude Code edita, revisa e devolve o vídeo para aprovação. O guia completo está em [`extras/editor-claude/README.md`](extras/editor-claude/README.md). Em resumo:
1. Crie um repositório **privado** com o conteúdo de `extras/editor-claude/`.
2. Instale um *runner* do GitHub Actions no PC, com o rótulo `meu-pc` ou outro que você ajustar no `editar.yml`.
3. Cadastre na Vercel `CLAUDE_DISPATCH_TOKEN` (token *fine-grained* do GitHub, só esse repositório, permissão **Actions: Read and write**) e `CLAUDE_DISPATCH_REPO` (`seu-usuario/seu-repo`).
4. No GitHub desse repositório, em **Settings → Secrets → Actions**, cadastre `PAINEL_TOKEN` com o mesmo valor do `PANEL_ADMIN_TOKEN`.
5. O PC precisa ter o Claude Code logado, `python`, `node` e `ffmpeg`, além das **skills de edição** dos métodos que você vai usar (por exemplo `reel-explicativo-3d`, `reel-noticia-tech` e `reel-arquivo-editorial`).

---

## Personalizar

| Quero mudar | Onde |
|---|---|
| nome, @ e voz | variáveis `NEXT_PUBLIC_*` (passo 4), com Redeploy |
| nome e descrição das 3 categorias | `lib/types.ts` (rótulos) e `lib/store.ts` (nome padrão) |
| métodos e estilos de edição | `lib/editor.ts` (lista `EDIT_STYLES`) |
| checklist do revisor automático | `lib/review.ts` |
| regras da voz (modelo, grave, volume) | `lib/voice.ts` |
| conteúdos iniciais | `data/contents.json` (mantenha os mesmos campos do exemplo) |

---

## Todas as variáveis

| Variável | Obrigatória | Para quê |
|---|---|---|
| `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID` | sim (a Vercel cria) | guardar dados e mídias |
| `PANEL_ADMIN_TOKEN` | sim | senha e proteção de escrita |
| `PANEL_ACCESS_PASSWORD` | não | senha mais fácil para a tela de entrada |
| `NEXT_PUBLIC_MARCA_NOME`, `NEXT_PUBLIC_MARCA_HANDLE` | recomendado | sua marca |
| `NEXT_PUBLIC_VOZ_ID`, `NEXT_PUBLIC_VOZ_NOME`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_API_BASE` | não | voz |
| `UPLOAD_POST_API_KEY`, `UPLOAD_POST_USER`, `UPLOAD_POST_WEBHOOK_SECRET`, `UPLOAD_POST_API_BASE` | não | postagem |
| `OPENREPLY_BASE_URL`, `OPENREPLY_API_KEY` | não | DM automática |
| `MAGNIFIC_API_KEY` (e `MAGNIFIC_API_BASE`, `MAGNIFIC_IMAGE_PATH`, `MAGNIFIC_VIDEO_PATH`, `MAGNIFIC_IMAGE_RESOLUTION`) | não | imagens e vídeos de IA |
| `MCP_TOKEN` | não | agente editor via MCP |
| `CLAUDE_DISPATCH_TOKEN`, `CLAUDE_DISPATCH_REPO` (e `CLAUDE_DISPATCH_WORKFLOW`, `CLAUDE_DISPATCH_REF`) | não | botão "Editar com Claude" |

O arquivo `.env.example` tem a mesma lista, para rodar localmente.

---

## Rodar no próprio computador (opcional)

```powershell
npm install
copy .env.example .env.local
npm run dev
```

Preencha o `.env.local` e abra http://localhost:3000. Sem Blob configurado, os dados ficam só na memória e somem ao reiniciar.

---

## Problemas comuns

| Sintoma | Causa e solução |
|---|---|
| O painel abre sem pedir senha | Falta `PANEL_ADMIN_TOKEN`, ou faltou o Redeploy. |
| "Senha incorreta" com a senha certa | Você mudou a variável e não fez Redeploy, ou tem espaço sobrando no valor. |
| Aprovo um card e ele volta | Blob não conectado ao ambiente Production (passo 3). |
| Ainda aparece "@seuperfil" | `NEXT_PUBLIC_MARCA_HANDLE` não cadastrado, ou faltou Redeploy (essas variáveis entram no build). |
| Integração "não conectado" | Variável com nome errado ou no ambiente errado. O nome tem que ser exatamente o da tabela. |
| "Gatilho do Claude não configurado" | Faltam `CLAUDE_DISPATCH_TOKEN` e `CLAUDE_DISPATCH_REPO`, mais o Redeploy. |

## Segurança
- **Chave nenhuma vai no código.** Tudo fica nas variáveis da Vercel ou nos *Secrets* do GitHub.
- **A fila de edição e os links de mídia (`/api/...`) são abertos para leitura**, porque o agente editor e a postagem precisam deles. Toda escrita exige a senha, a sessão ou o `MCP_TOKEN`.
- **Ligue a senha (`PANEL_ADMIN_TOKEN`) antes de ligar o botão do Claude.** Sem ela, qualquer pessoa com o link poderia disparar a edição no seu PC.
