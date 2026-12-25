/** Compara o texto de duas versões e descreve o que mudou. */

import type { Linha } from "./texto.ts";

export type Mudanca =
  | { tipo: "trocado"; pagina: number; antes: Linha; depois: Linha }
  | { tipo: "movido"; pagina: number; antes: Linha; depois: Linha }
  | { tipo: "removido"; pagina: number; antes: Linha }
  | { tipo: "incluido"; pagina: number; depois: Linha };

/** Diferença de posição, em pontos, para duas linhas ainda contarem como o mesmo lugar. */
const MESMO_LUGAR = 6;

function distancia(a: Linha, b: Linha): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/** Forma pares entre as duas listas e tira das listas o que já tem par. */
function formarPares(
  antes: Linha[],
  depois: Linha[],
  combina: (a: Linha, b: Linha) => boolean,
): [Linha, Linha][] {
  const pares: [Linha, Linha][] = [];
  for (let i = antes.length - 1; i >= 0; i--) {
    const linha = antes[i];
    if (!linha) continue;
    let escolhida = -1;
    let menor = Infinity;
    depois.forEach((outra, j) => {
      const d = distancia(linha, outra);
      if (d < menor && combina(linha, outra)) {
        escolhida = j;
        menor = d;
      }
    });
    const par = depois[escolhida];
    if (!par) continue;
    pares.push([linha, par]);
    antes.splice(i, 1);
    depois.splice(escolhida, 1);
  }
  return pares;
}

export function comparar(antes: Linha[], depois: Linha[]): Mudanca[] {
  const mudancas: Mudanca[] = [];
  const paginas = new Set([...antes, ...depois].map((linha) => linha.pagina));

  for (const pagina of paginas) {
    const velhas = antes.filter((linha) => linha.pagina === pagina);
    const novas = depois.filter((linha) => linha.pagina === pagina);

    // 1. O que está igual, no mesmo lugar, sai da conta.
    formarPares(velhas, novas, (a, b) => a.texto === b.texto && distancia(a, b) < MESMO_LUGAR);
    // 2. Texto diferente no mesmo lugar foi trocado. Vem antes do "movido" para que dois valores
    //    invertidos de lugar apareçam como duas trocas.
    for (const [a, b] of formarPares(velhas, novas, (a, b) => distancia(a, b) < MESMO_LUGAR)) {
      mudancas.push({ tipo: "trocado", pagina, antes: a, depois: b });
    }
    // 3. O mesmo texto em outro lugar foi movido.
    for (const [a, b] of formarPares(velhas, novas, (a, b) => a.texto === b.texto)) {
      mudancas.push({ tipo: "movido", pagina, antes: a, depois: b });
    }
    // 4. O resto só existe em um dos lados.
    for (const linha of velhas) mudancas.push({ tipo: "removido", pagina, antes: linha });
    for (const linha of novas) mudancas.push({ tipo: "incluido", pagina, depois: linha });
  }

  // Ordem de leitura: página, de cima para baixo, da esquerda para a direita.
  const lugar = (m: Mudanca) => (m.tipo === "incluido" ? m.depois : m.antes);
  return mudancas.sort((a, b) => {
    const p = lugar(a);
    const q = lugar(b);
    return a.pagina - b.pagina || q.y - p.y || p.x - q.x;
  });
}
