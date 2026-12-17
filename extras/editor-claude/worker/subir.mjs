// Sobe um arquivo DIRETO para o Blob privado do painel (sem o limite de 4,5 MB das funções).
// Uso: node worker/subir.mjs <arquivo> <pathname em media/...>   -> imprime JSON {mediaUrl, pathname}
import { readFile } from "node:fs/promises";
import { upload } from "@vercel/blob/client";

const [, , arquivo, pathname] = process.argv;
const painel = (process.env.PAINEL_URL || "https://SEU-PAINEL.vercel.app").replace(/\/$/, "");
const tok = process.env.PAINEL_TOKEN || process.env.MCP_TOKEN;
const buf = await readFile(arquivo);
const tipo = arquivo.endsWith(".mp4") ? "video/mp4" : arquivo.endsWith(".png") ? "image/png" : "image/jpeg";
const blob = await upload(pathname, new Blob([buf], { type: tipo }), {
  access: "private",
  handleUploadUrl: `${painel}/api/media/client-upload`,
  multipart: buf.length > 5 * 1024 * 1024,
  contentType: tipo,
  ...(tok ? { headers: { Authorization: `Bearer ${tok}` } } : {}),
});
console.log(JSON.stringify({ pathname: blob.pathname, mediaUrl: `/api/media/${blob.pathname}`, size: buf.length }));
