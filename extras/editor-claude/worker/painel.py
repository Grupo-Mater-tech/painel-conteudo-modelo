"""Conversa com o painel (API REST). Usado pelo orquestrador e pelo Claude editor.
CLI:  python -X utf8 worker/painel.py etapa <0-6> <em-andamento|concluida|erro> "nota"
      (usa PROJECT_ID e PAINEL_URL do ambiente)
Etapas: 0 Recebido · 1 Voz/transcrição · 2 Composição · 3 Prévia · 4 Render · 5 Mixagem · 6 Entrega"""
import json, os, sys, urllib.request

PAINEL = os.environ.get("PAINEL_URL", "https://SEU-PAINEL.vercel.app").rstrip("/")


def _headers():
    h = {"Content-Type": "application/json", "User-Agent": "editor-claude"}
    tok = os.environ.get("PAINEL_TOKEN") or os.environ.get("MCP_TOKEN")
    if tok: h["Authorization"] = f"Bearer {tok}"
    return h


def req(method, path, body=None, timeout=60):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(PAINEL + path, data=data, method=method, headers=_headers())
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            return json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{method} {path} -> {e.code}: {e.read()[:400].decode('utf-8', 'ignore')}")


def projeto(pid): return req("GET", f"/api/editor-projects/{pid}")["project"]
def conteudo(cid): return req("GET", f"/api/contents/{cid}")


def etapa(pid, idx, status, nota=""):
    return req("PATCH", f"/api/editor-projects/{pid}", {"stageIndex": int(idx), "stageStatus": status, "note": nota})


def status(pid, st, nota=""):
    return req("PATCH", f"/api/editor-projects/{pid}", {"status": st, "note": nota})


def pacote(cid, video, capa, legenda, revisao):
    corpo = {"contentId": cid, "videoUrl": video, "coverUrl": capa, "caption": legenda}
    if revisao: corpo["review"] = revisao
    return req("POST", "/api/pipeline/package", corpo, timeout=120)


if __name__ == "__main__" and len(sys.argv) >= 4 and sys.argv[1] == "etapa":
    etapa(os.environ["PROJECT_ID"], sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else "")
    print("etapa", sys.argv[2], sys.argv[3], "ok")
