/** Compara duas imagens da mesma página e devolve os lugares em que elas são diferentes. */

import type { Linha } from "./texto.ts";

/** Posição na página, de 0 a 1, para servir em qualquer tamanho de tela. */
export interface Caixa {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export interface Imagem {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** A página é dividida em quadrados deste tamanho, em pixels. */
const QUADRADO = 6;
/** Soma das diferenças de vermelho, verde e azul. Abaixo disso, a mudança mal se vê. */
const DIFERENCA_MINIMA = 60;
/** Quadrados separados por até esta distância formam uma caixa só, para não marcar letra por letra. */
const VIZINHANCA = 4;

function marcarQuadrados(a: Imagem, b: Imagem, colunas: number, fileiras: number): Uint8Array {
  const marcados = new Uint8Array(colunas * fileiras);
  const cor = (imagem: Imagem, i: number) => imagem.data[i] ?? 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4;
      const diferenca =
        Math.abs(cor(a, i) - cor(b, i)) +
        Math.abs(cor(a, i + 1) - cor(b, i + 1)) +
        Math.abs(cor(a, i + 2) - cor(b, i + 2));
      if (diferenca >= DIFERENCA_MINIMA) {
        marcados[Math.floor(y / QUADRADO) * colunas + Math.floor(x / QUADRADO)] = 1;
      }
    }
  }
  return marcados;
}

export function acharDiferencas(a: Imagem, b: Imagem): Caixa[] {
  // Se a página mudou de tamanho, não há como sobrepor as duas: a página toda é diferente.
  if (a.width !== b.width || a.height !== b.height) return [{ x: 0, y: 0, largura: 1, altura: 1 }];

  const colunas = Math.ceil(a.width / QUADRADO);
  const fileiras = Math.ceil(a.height / QUADRADO);
  const marcados = marcarQuadrados(a, b, colunas, fileiras);
  const caixas: Caixa[] = [];

  for (let inicio = 0; inicio < marcados.length; inicio++) {
    if (!marcados[inicio]) continue;
    // Junta os quadrados vizinhos, a partir deste, e guarda os limites do grupo.
    marcados[inicio] = 0;
    const fila = [inicio];
    let [esquerda, direita, topo, base] = [colunas, 0, fileiras, 0];
    for (let quadrado = fila.pop(); quadrado !== undefined; quadrado = fila.pop()) {
      const x = quadrado % colunas;
      const y = Math.floor(quadrado / colunas);
      esquerda = Math.min(esquerda, x);
      direita = Math.max(direita, x);
      topo = Math.min(topo, y);
      base = Math.max(base, y);
      for (let v = Math.max(0, y - VIZINHANCA); v <= Math.min(fileiras - 1, y + VIZINHANCA); v++) {
        for (let u = Math.max(0, x - VIZINHANCA); u <= Math.min(colunas - 1, x + VIZINHANCA); u++) {
          const vizinho = v * colunas + u;
          if (!marcados[vizinho]) continue;
          marcados[vizinho] = 0;
          fila.push(vizinho);
        }
      }
    }
    caixas.push({
      x: (esquerda * QUADRADO) / a.width,
      y: (topo * QUADRADO) / a.height,
      largura: Math.min(1, ((direita - esquerda + 1) * QUADRADO) / a.width),
      altura: Math.min(1, ((base - topo + 1) * QUADRADO) / a.height),
    });
  }
  return caixas;
}

/** Diz até onde a página tem conteúdo, de 0 a 1. Boletos costumam deixar a parte de baixo vazia. */
export function fimDoConteudo(imagem: Imagem): number {
  const porLinha = imagem.width * 4;
  for (let i = imagem.height * porLinha - 1; i >= 0; i--) {
    if ((imagem.data[i] ?? 255) < 240) return (Math.floor(i / porLinha) + 1) / imagem.height;
  }
  return 1;
}

/** O lugar que uma linha de texto ocupa em uma página com este tamanho, em pontos. */
export function caixaDaLinha(linha: Linha, pagina: { width: number; height: number }): Caixa {
  // A linha é medida a partir de baixo, e o desenho a partir de cima. As letras descem um pouco.
  return {
    x: linha.x / pagina.width,
    y: (pagina.height - linha.y - linha.altura) / pagina.height,
    largura: linha.largura / pagina.width,
    altura: (linha.altura * 1.25) / pagina.height,
  };
}
