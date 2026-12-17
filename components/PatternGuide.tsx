import { CATEGORIES } from "@/lib/types";
import { CategoryBadge } from "./Badges";

const PATTERNS = [
  {
    category: 1 as const,
    steps: [
      "Abertura — o que é + o que faz de diferente, numa frase, com preço ou número de choque.",
      "Exemplos práticos em sequência, na 2ª pessoa, verbos de ação, vida real — os fatos chegam dentro dos exemplos.",
      "Virada — uma frase que resume o “e daí”.",
      "Revelação do nome — só depois da virada, antes do compartilhar.",
      "Linha de compartilhar.",
      "Legenda pronta, depois de tudo.",
    ],
    closing: "Fecha no compartilhar. SEM CTA, SEM DM, SEM link.",
    donts: "Não tem: bloco de desenvolvimento, pergunta ao usuário, saudação final, “o que mostrar na tela”.",
  },
  {
    category: 2 as const,
    steps: [
      "Abertura — o que faz, sem dizer o nome, com pergunta que dói e número de choque (estrelas, preço).",
      "Exemplos práticos em sequência, na 2ª pessoa — o que a ferramenta faz na sua vida.",
      "Virada — uma frase que resume o “e daí”.",
      "Revelação do nome + CTA — o nome do repo só aparece aqui, junto com “Comenta [PALAVRA]”.",
      "Legenda pronta, depois de tudo.",
      "DM exata — com o link do repo (oficial, verificado) e o link do post de referência.",
    ],
    closing: "CTA de palavra-chave + DM com o link do projeto.",
    donts: "1 ferramenta por Reel. Repo público, link oficial — cuidado com cópias.",
  },
  {
    category: 3 as const,
    steps: [
      "Abertura — o que o prompt faz e o resultado, sem dizer o nome.",
      "Exemplos práticos — benefícios e resultado, não o passo a passo.",
      "Virada — uma frase que resume o “e daí”.",
      "Revelação do nome + CTA — “Comenta [PALAVRA] que eu te mando o prompt na DM”.",
      "Legenda pronta, depois de tudo.",
      "DM exata — com o PROMPT COPIÁVEL completo dentro.",
    ],
    closing: "CTA de palavra-chave + DM com o prompt.",
    donts: "Testar o prompt antes: funciona no ChatGPT/Gemini? Se pedir link de vídeo, reescrever para descrição + print.",
  },
];

const VIRAL_TECHNIQUES = [
  "Gap de curiosidade: o gancho promete o que faz, não o que é. O nome só no final.",
  "Loop aberto: “Fica até o final que eu te digo o nome dele”.",
  "Pergunta que dói no gancho — a pessoa se reconhece na hora.",
  "Número de choque nos 3 primeiros segundos: preço, estrelas, quantidade.",
  "“E tem mais” entre os exemplos — mini-gancho no meio.",
  "Contraste antes/depois.",
  "Prova social: estrelas, likes, ranking — número real, verificado.",
  "Segunda pessoa o tempo todo: “você”.",
  "Frases curtas, sem enrolação.",
];

export default function PatternGuide() {
  return (
    <section className="pattern-guide">
      <h2>O padrão de roteiro — padrão de roteiro</h2>
      <p className="section-sub">
        A estrutura é a mesma nos três tipos; o que muda é o final. O nome da ferramenta, do repo
        ou do prompt só aparece <strong>depois da virada</strong>, junto com o CTA (na Cat 1,
        depois da virada, antes do compartilhar). Antes disso é curiosidade pura.
      </p>
      <div className="pattern-grid">
        {PATTERNS.map((p) => {
          const cat = CATEGORIES[p.category];
          return (
            <article key={p.category} className="pattern-card" style={{ borderTop: `4px solid ${cat.color}` }}>
<CategoryBadge category={p.category} />
              <p className="pattern-desc">{cat.description}</p>
              <ol>
                {p.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <p className="pattern-closing" style={{ color: cat.color }}>
                {p.closing}
              </p>
              <p className="note">{p.donts}</p>
            </article>
          );
        })}
      </div>
      <details className="techniques">
        <summary>9 técnicas de viralização (copy que gruda)</summary>
        <ul>
          {VIRAL_TECHNIQUES.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
      <p className="note izabela-rule">
        <strong>@perfil.referencia é espelho SÓ da estrutura do roteiro — NUNCA fonte de
        ideias.</strong> Antes de roteirizar, conferir se o assunto já apareceu num vídeo dela —
        se sim, descartar. As ideias vêm de outras fontes mundiais validadas.
      </p>
    </section>
  );
}
