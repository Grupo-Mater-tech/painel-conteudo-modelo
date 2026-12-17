"""Orquestrador do botão "Editar com Claude". Roda no PC, chamado pelo workflow do GitHub.
Ambiente: PROJECT_ID, CONTENT_ID, REASON (producao|ajuste), PAINEL_URL; opcional PAINEL_TOKEN/MCP_TOKEN.
Fluxo: lê o briefing → Claude EDITOR (sessão 1) → Claude REVISOR independente (sessão 2, sem o contexto do editor)
       → até 2 rodadas de correção → sobe vídeo e capa direto no Blob → registra o pacote com a revisão
       → o painel move para Em aprovação (revisão aprovada) ou segura em Em revisão (reprovada).
Teste local: python -X utf8 worker/editar.py   (com as variáveis acima no ambiente)"""
import datetime, json, os, shutil, subprocess, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import painel

RAIZ = Path(__file__).resolve().parent.parent
BASE = Path(os.environ.get("EDITOR_BASE", "C:/edicoes-claude"))
PID, CID = os.environ["PROJECT_ID"], os.environ["CONTENT_ID"]
REASON = os.environ.get("REASON", "producao")
RODADAS = 3  # 1 edição + até 2 correções pedidas pelo revisor
CLAUDE = shutil.which("claude") or str(Path.home() / ".local/bin/claude.exe")
FERRAMENTAS = ["Bash", "Read", "Write", "Edit", "Glob", "Grep", "Skill", "Agent", "WebFetch", "WebSearch", "TodoWrite"]
sys.stdout.reconfigure(line_buffering=True)


def log(msg): print(f"[{datetime.datetime.now():%H:%M:%S}] {msg}")


def env_claude():
    """Assinatura Max (OAuth), nunca crédito de API: mesmo que o atalho claude-max.cmd."""
    e = dict(os.environ)
    for k in [k for k in e if k.startswith("CLAUDE_CODE") or k == "CLAUDECODE"]:  # sessão limpa, como no runner
        e.pop(k, None)
    for k in ("ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_MODEL", "ANTHROPIC_SMALL_FAST_MODEL"):
        e.pop(k, None)
    e["PROJECT_ID"], e["CONTENT_ID"] = PID, CID
    e["BASH_DEFAULT_TIMEOUT_MS"], e["BASH_MAX_TIMEOUT_MS"] = "600000", "3600000"
    return e


def rodar_claude(papel, prompt, pasta, limite_min):
    log(f"Claude {papel}: começou")
    t0 = time.time()
    r = subprocess.run([CLAUDE, "-p", prompt, "--output-format", "json", "--permission-mode", "acceptEdits",
                        "--allowedTools", *FERRAMENTAS, "--add-dir", str(RAIZ)],
                       cwd=pasta, env=env_claude(), capture_output=True, text=True, encoding="utf-8", timeout=limite_min * 60)
    (Path(pasta) / f"log-{papel}.json").write_text(r.stdout or "", encoding="utf-8")
    try:
        res = json.loads(r.stdout)
    except Exception:
        res = {"result": (r.stdout or "")[-2000:] + (r.stderr or "")[-2000:], "is_error": True}
    log(f"Claude {papel}: terminou em {(time.time() - t0) / 60:.1f} min | custo/uso: {res.get('total_cost_usd', '?')} | {str(res.get('result', ''))[-300:]}")
    if r.returncode != 0 or res.get("is_error"):
        raise RuntimeError(f"Claude {papel} falhou: {str(res.get('result', ''))[-500:]}")
    return res


def prompt(nome, **kw):
    t = (RAIZ / "prompts" / f"{nome}.md").read_text(encoding="utf-8")
    for k, v in kw.items(): t = t.replace("{" + k + "}", str(v))
    return t


def subir(arquivo, destino):
    r = subprocess.run(["node", str(RAIZ / "worker/subir.mjs"), str(arquivo), destino], cwd=RAIZ,
                       capture_output=True, text=True, encoding="utf-8", env=dict(os.environ), timeout=1800)
    if r.returncode != 0: raise RuntimeError(f"upload falhou: {r.stderr[-500:]}")
    return json.loads(r.stdout.strip().splitlines()[-1])["mediaUrl"]


class NaoEhDoClaude(Exception):
    """O dono trocou o projeto para o Muse: não tocar em nada dele."""


def conferir_dono():
    ed = painel.projeto(PID).get("editor")
    if ed != "claude": raise NaoEhDoClaude(f"Projeto {PID} agora é do editor {ed!r}; o Claude não mexe nele.")


def main():
    proj, cont = painel.projeto(PID), painel.conteudo(CID)
    conferir_dono()
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    work = BASE / PID / stamp; saida = work / "saida"; saida.mkdir(parents=True, exist_ok=True)
    briefing = dict(proj.get("briefing") or {})
    briefing.setdefault("method", "Método 02 · Notícias" if cont.get("category") == 1 else "Método 01 · Ferramentas")
    if proj.get("adjustmentNote") and REASON == "ajuste": briefing.setdefault("adjustmentNote", proj["adjustmentNote"])
    briefing.update({"conteudo": {k: cont.get(k) for k in ("id", "title", "category", "categoryName", "hook", "script", "caption",
                                                            "ctaKeyword", "dm", "sourceUrl", "sourceHandle", "driveUrl", "observation")},
                     "reason": REASON, "projectId": PID})
    anterior = sorted([p for p in (BASE / PID).iterdir() if p.is_dir() and p.name != stamp])
    if REASON == "ajuste" and anterior:
        briefing["versaoAnterior"] = str(anterior[-1])
    (work / "briefing.json").write_text(json.dumps(briefing, ensure_ascii=False, indent=2), encoding="utf-8")
    painel.status(PID, "em-edicao", f"Claude recebeu o gatilho no PC ({REASON}). Pasta: {work}")
    for n in range(1, 7):  # zera as etapas da entrega anterior (o painel deduz o status delas)
        painel.etapa(PID, n, "pendente", "")
    painel.etapa(PID, 0, "concluida", f"Gatilho recebido no PC · {briefing.get('method')}")

    revisao = None
    for rodada in range(1, RODADAS + 1):
        rodar_claude(f"editor-{rodada}", prompt("editor", WORK=work, RAIZ=RAIZ, RODADA=rodada), work, 120)
        if not (saida / "video.mp4").exists():
            raise RuntimeError("O editor terminou sem saida/video.mp4")
        (saida / "revisao.json").unlink(missing_ok=True)
        rodar_claude(f"revisor-{rodada}", prompt("revisor", WORK=work, RAIZ=RAIZ), work, 45)
        try:
            revisao = json.loads((saida / "revisao.json").read_text(encoding="utf-8"))
        except Exception as e:  # sem revisão válida o vídeo ainda volta, segurado em Em revisão
            log(f"Revisor não gravou revisao.json válido: {e}"); revisao = None; break
        log(f"Revisão {rodada}: {revisao.get('verdict')}")
        if revisao.get("verdict") == "aprovado": break
        if rodada < RODADAS:
            (work / "correcoes.json").write_text(json.dumps({"rodada": rodada, "corrections": revisao.get("corrections", []),
                                                             "notes": revisao.get("notes", ""), "checklist": revisao.get("checklist", [])},
                                                            ensure_ascii=False, indent=2), encoding="utf-8")
            painel.etapa(PID, 3, "em-andamento", f"Revisor reprovou a versão {rodada}; editor corrigindo")

    conferir_dono()  # o dono pode ter trocado para o Muse durante a edição
    painel.etapa(PID, 6, "em-andamento", "Subindo vídeo e capa direto para o armazenamento")
    base = f"media/pacotes/{PID}/{stamp}"
    video = subir(saida / "video.mp4", f"{base}/video.mp4")
    capa = subir(saida / "capa.jpg", f"{base}/capa.jpg") if (saida / "capa.jpg").exists() else None
    legenda = (saida / "legenda.txt").read_text(encoding="utf-8").strip() if (saida / "legenda.txt").exists() else None
    motivo = None
    if revisao:
        revisao = {**revisao, "reviewer": "claude-revisor (sessão independente)", "videoUrl": video}
        try:
            res = painel.pacote(CID, video, capa, legenda, revisao)
        except RuntimeError as e:
            if "-> 4" not in str(e): raise
            motivo = f"o painel recusou a revisão ({str(e)[:200]})"  # pacote volta mesmo assim, segurado
            revisao = None
    else:
        motivo = "o revisor não entregou a revisão"
    if revisao is None:
        res = painel.pacote(CID, video, capa, legenda, None)
    liberado = bool(revisao) and revisao.get("verdict") == "aprovado"
    if liberado:
        for n in range(1, 6):  # etapas que ficaram abertas (ex.: rodada de correção) fecham na entrega
            painel.etapa(PID, n, "concluida", "")
    painel.etapa(PID, 6, "concluida" if liberado else "em-andamento",
                 "Entregue: revisão aprovada, está em Em aprovação" if liberado else
                 f"Vídeo entregue e segurado em Em revisão: {motivo or f'revisor reprovou {RODADAS} vezes'}. Você decide.")
    log(f"Pacote registrado: {json.dumps(res, ensure_ascii=False)[:300]}")


if __name__ == "__main__":
    try:
        main()
    except NaoEhDoClaude as e:
        log(str(e)); sys.exit(1)
    except Exception as e:
        log(f"ERRO: {e}")
        try:
            conferir_dono()
            painel.status(PID, "erro", f"Claude: {str(e)[:400]}")
        except Exception as e2: log(f"também falhou avisar o painel: {e2}")
        sys.exit(1)
