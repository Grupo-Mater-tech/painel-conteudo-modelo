# editor-claude

Executor do botão **"Editar com Claude"** do painel de conteúdo (`SEU-PAINEL.vercel.app`, repo `seu-usuario/painel-conteudo`).

## Como funciona

1. No painel, o dono clica em **Enviar para produção · Claude** (card) ou **🤖 Editar com Claude** (Esteira).
2. O servidor do painel cria o projeto `edicao-<conteúdo>` com `editor: "claude"` e status `aguardando-claude`, e chama o `workflow_dispatch` deste repositório (`.github/workflows/editar.yml`) com `projectId`, `contentId` e `reason` (`producao` ou `ajuste`).
3. O job roda no **runner self-hosted `meu-pc`** (PC do dono, `C:\actions-runner`) e executa `worker/editar.py`:
   - lê o projeto e o conteúdo no painel; o método vem de `briefing.method` (Cat 1 → Método 02 · Notícias, senão Método 01 · Ferramentas);
   - roda `claude -p` como **editor** (`prompts/editor.md`, assinatura Max, skills instaladas no PC) em `C:\edicoes-claude\<projeto>\<data>`;
   - roda outro `claude -p` como **revisor independente** (`prompts/revisor.md`): checklist de 11 itens com evidência, transcrição × roteiro, capa e legenda; até 2 rodadas de correção;
   - sobe vídeo e capa direto no Blob (`worker/subir.mjs` → `/api/media/client-upload`) e registra `/api/pipeline/package` com a revisão;
   - revisão aprovada → **Em aprovação**; reprovada ou recusada → o vídeo volta mesmo assim, segurado em **Em revisão** com o motivo.
4. Pedido de ajuste num projeto do Claude (Esteira ou "Ajuste de trecho" no editor) dispara de novo com `reason=ajuste`.

## Exclusividade com o Muse

Projetos do Claude não aparecem na fila pública (`GET /api/editor-projects`) nem na MCP (`list_editor_projects`), e a MCP recusa alterá-los. Os status `aguardando-agente`/`ajuste-solicitado` (que o vigia do Muse lê) nunca são usados em projeto do Claude. Clicar no Muse troca o dono de volta; se isso acontecer durante uma edição, o executor para sem tocar no projeto.

## Configuração

| Onde | Nome | Valor |
|---|---|---|
| Vercel (painel, Production) | `PANEL_ADMIN_TOKEN` | senha do painel (protege a escrita) |
| Vercel | `CLAUDE_DISPATCH_TOKEN` | token fine-grained do GitHub, só este repo, Actions: read and write |
| Vercel | `CLAUDE_DISPATCH_REPO` | `seu-usuario/editor-claude` |
| GitHub (este repo, Secrets) | `PAINEL_TOKEN` | a mesma senha do `PANEL_ADMIN_TOKEN` |

Depois de mudar variável na Vercel, é preciso **Redeploy**.

## Runner no PC

- Pasta: `C:\actions-runner`, nome e rótulo `meu-pc`.
- Inicia no logon pelo atalho `iniciar-runner-github.cmd` na pasta Inicializar do Windows (cópia em `setup/iniciar-runner.cmd`); abre minimizado como "Runner GitHub - editor Claude". Fechar a janela para o runner.
- O PC não pode dormir; se estiver desligado, o GitHub segura o pedido por até 24 h.
- Precisa no PATH: `claude` (logado na conta Max), `python`, `node`, `ffmpeg`; e `ELEVENLABS_API_KEY` no ambiente do usuário.

Reinstalar (PowerShell, em `C:\actions-runner` com o zip oficial de github.com/actions/runner extraído):

```powershell
.\config.cmd --unattended --url https://github.com/seu-usuario/editor-claude --token <token de gh api -X POST repos/seu-usuario/editor-claude/actions/runners/registration-token --jq .token> --name meu-pc --labels meu-pc --work _work --replace
```

## Teste manual

```powershell
gh workflow run editar.yml -R seu-usuario/editor-claude -f projectId=edicao-<id> -f contentId=<id> -f reason=producao
```

Localmente (sem GitHub): `PROJECT_ID=edicao-<id> CONTENT_ID=<id> REASON=producao python -X utf8 worker/editar.py`.
