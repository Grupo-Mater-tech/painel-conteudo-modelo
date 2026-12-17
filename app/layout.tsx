import type { Metadata } from "next";
import "./globals.css";
import { MARCA } from "@/lib/marca";

export const metadata: Metadata = {
  title: `Painel de Conteúdo — ${MARCA.handle}`,
  description:
    `Painel de ideias, aprovação, fontes e esteira de Reels do ${MARCA.handle} — Tecnologia, Repositórios e Prompts no padrão de roteiro.`,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
