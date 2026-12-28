/**
 * Acha textos que estão no arquivo, mas não aparecem na página.
 *
 * Quem altera um boleto pode cobrir a linha digitável com uma imagem. A pessoa vê a imagem, e um
 * programa que lê só o texto continua vendo o número antigo. Para descobrir, a página é desenhada
 * duas vezes, com e sem as letras. Onde as duas ficam iguais, as letras não aparecem.
 *
 * Com a linha digitável, a exigência é maior. Escrita bem clara ou minúscula em um canto, ela
 * enganaria o programa sem ninguém notar, enquanto a imagem mostra outro número em destaque.
 */

import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

import { procurarLinhasDigitaveis } from "./codigos/boleto.ts";
import { caixaDaLinha, type Caixa } from "./diferencas.ts";
import { desenhar, PAGINAS_DESENHADAS } from "./imagens.ts";
import { comPdfAberto, type Linha } from "./texto.ts";

const ESCALA = 2;
/** Soma das diferenças de vermelho, verde e azul. Letras quase brancas também contam como escondidas. */
const DIFERENCA_MINIMA = 60;

/** Para a linha digitável: um cinza médio sobre o branco, e letras com pelo menos 1 mm. */
const DIFERENCA_PARA_LER = 300;
const ALTURA_PARA_LER = 3;
/** Em pontos por letra. Um número espremido também não dá para ler. */
const LARGURA_PARA_LER = 1.5;

/**
 * Conta em quantas partes da linha as letras aparecem. Cada parte é mais ou menos do tamanho de uma
 * letra maiúscula. Olhar a linha inteira de uma vez não basta: um remendo que deixasse a ponta de um
 * número para fora faria a linha toda parecer visível.
 */
function partesVisiveis(
  a: ImageData,
  b: ImageData,
  caixa: Caixa,
  minima: number,
): { visiveis: number; total: number; altura: number } {
  const inicioX = Math.max(0, Math.floor(caixa.x * a.width));
  const inicioY = Math.max(0, Math.floor(caixa.y * a.height));
  const fimX = Math.min(a.width, Math.ceil((caixa.x + caixa.largura) * a.width));
  const fimY = Math.min(a.height, Math.ceil((caixa.y + caixa.altura) * a.height));
  const lado = Math.max(1, fimY - inicioY);
  const partes = new Set<number>();
  const fileiras = new Set<number>();
  for (let y = inicioY; y < fimY; y++) {
    for (let x = inicioX; x < fimX; x++) {
      const i = (y * a.width + x) * 4;
      let diferenca = 0;
      for (let cor = i; cor < i + 3; cor++) diferenca += Math.abs((a.data[cor] ?? 0) - (b.data[cor] ?? 0));
      if (diferenca < minima) continue;
      partes.add(Math.floor((x - inicioX) / lado));
      fileiras.add(y);
    }
  }
  const total = Math.ceil((fimX - inicioX) / lado);
  return { visiveis: partes.size, total, altura: fileiras.size / a.height };
}

/** Uma linha está escondida quando menos da metade dela aparece. */
function escondida(linha: Linha, { visiveis, total }: { visiveis: number; total: number }): boolean {
  // Uma anotação pode ter uma caixa bem maior que o texto, então o número de letras também limita.
  const esperadas = Math.min(total, linha.texto.length * 0.3);
  return visiveis === 0 || visiveis < esperadas / 2;
}

export function procurarEscondidos(bytes: Uint8Array, linhas: Linha[], senha?: string): Promise<Linha[]> {
  return comPdfAberto(bytes, senha, async (pdf) => {
    const escondidos: Linha[] = [];
    const ruins: { linha: Linha; numeros: string[] }[] = [];
    const legiveis = new Set<string>();
    for (let pagina = 1; pagina <= Math.min(pdf.numPages, PAGINAS_DESENHADAS); pagina++) {
      // Texto inclinado tem largura zero, e não dá para saber que parte da página ele ocupa.
      const daPagina = linhas.filter((linha) => linha.pagina === pagina && linha.largura > 0);
      if (daPagina.length === 0) continue;
      const folha = await pdf.getPage(pagina);
      const completa = await desenhar(pdf, folha, ESCALA);
      const semLetras = await desenhar(
        pdf,
        folha,
        ESCALA,
        (i, { fnArray }) => fnArray[i] !== OPS.showText,
      );
      const tamanho = folha.getViewport({ scale: 1 });
      for (const linha of daPagina) {
        const caixa = caixaDaLinha(linha, tamanho);
        const numeros = procurarLinhasDigitaveis(linha.texto).map((codigo) => codigo.barras);
        if (escondida(linha, partesVisiveis(completa, semLetras, caixa, DIFERENCA_MINIMA))) {
          escondidos.push(linha);
        } else if (numeros.length > 0) {
          const partes = partesVisiveis(completa, semLetras, caixa, DIFERENCA_PARA_LER);
          const pequena =
            partes.altura * tamanho.height < ALTURA_PARA_LER ||
            linha.largura < linha.texto.length * LARGURA_PARA_LER;
          if (pequena || escondida(linha, partes)) ruins.push({ linha, numeros });
          else for (const numero of numeros) legiveis.add(numero);
        }
      }
    }
    // Repetir em letra miúda um número que já está bem visível não esconde nada.
    escondidos.push(
      ...ruins.filter(({ numeros }) => !numeros.every((numero) => legiveis.has(numero))).map(({ linha }) => linha),
    );
    return escondidos;
  });
}
