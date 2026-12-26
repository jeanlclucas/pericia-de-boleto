/**
 * Acha textos diferentes no mesmo lugar da página.
 *
 * Um jeito simples de mudar um boleto é cobrir o texto com um retângulo branco e escrever por cima.
 * O texto antigo some da tela, mas continua no arquivo.
 */

import type { Linha } from "./texto.ts";

export interface Sobreposicao {
  pagina: number;
  porBaixo: Linha;
  porCima: Linha;
}

/**
 * Pedaços muito curtos ficam de fora. Expoentes, notas e símbolos encostam no texto vizinho em
 * documentos comuns, e um valor ou nome trocado tem pelo menos quatro letras ou números.
 */
export function temConteudo(texto: string): boolean {
  return (texto.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 4;
}

/** Um arquivo feito para isso poderia gerar milhares de pares. Os primeiros já contam a história. */
const SOBREPOSTOS_MAXIMOS = 50;

function mesmoLugar(a: Linha, b: Linha): boolean {
  const menor = Math.min(a.altura, b.altura);
  if (menor <= 0 || Math.max(a.altura, b.altura) > menor * 2) return false;
  if (Math.abs(a.y - b.y) > menor * 0.5) return false;
  const emComum = Math.min(a.x + a.largura, b.x + b.largura) - Math.max(a.x, b.x);
  return emComum > Math.min(a.largura, b.largura) * 0.5;
}

export function procurarSobrepostos(todas: Linha[]): Sobreposicao[] {
  const linhas = todas.filter((linha) => temConteudo(linha.texto));
  const achados: Sobreposicao[] = [];
  for (const [i, a] of linhas.entries()) {
    for (const b of linhas.slice(i + 1)) {
      if (achados.length === SOBREPOSTOS_MAXIMOS) return achados;
      if (a.pagina !== b.pagina || !mesmoLugar(a, b)) continue;
      // Alguns programas desenham o mesmo texto duas vezes para parecer negrito.
      if (a.texto.includes(b.texto) || b.texto.includes(a.texto)) continue;
      const [baixo, cima] = a.ordem < b.ordem ? [a, b] : [b, a];
      achados.push({ pagina: a.pagina, porBaixo: baixo, porCima: cima });
    }
  }
  return achados;
}
