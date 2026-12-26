/**
 * Acha textos que estão no arquivo, mas não aparecem na página.
 *
 * Quem altera um boleto pode cobrir a linha digitável com uma imagem. A pessoa vê a imagem, e um
 * programa que lê só o texto continua vendo o número antigo. Para descobrir, a página é desenhada
 * duas vezes, com e sem as letras. Se o lugar de uma linha fica igual nas duas, ela não aparece.
 */

import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

import { caixaDaLinha, type Caixa } from "./diferencas.ts";
import { desenhar, PAGINAS_DESENHADAS } from "./imagens.ts";
import { comPdfAberto, type Linha } from "./texto.ts";

const ESCALA = 2;
/** Soma das diferenças de vermelho, verde e azul. Letras quase brancas também contam como escondidas. */
const DIFERENCA_MINIMA = 60;

function muda(a: ImageData, b: ImageData, caixa: Caixa): boolean {
  const inicioX = Math.max(0, Math.floor(caixa.x * a.width));
  const inicioY = Math.max(0, Math.floor(caixa.y * a.height));
  const fimX = Math.min(a.width, Math.ceil((caixa.x + caixa.largura) * a.width));
  const fimY = Math.min(a.height, Math.ceil((caixa.y + caixa.altura) * a.height));
  for (let y = inicioY; y < fimY; y++) {
    for (let x = inicioX; x < fimX; x++) {
      const i = (y * a.width + x) * 4;
      let diferenca = 0;
      for (let cor = i; cor < i + 3; cor++) diferenca += Math.abs((a.data[cor] ?? 0) - (b.data[cor] ?? 0));
      if (diferenca >= DIFERENCA_MINIMA) return true;
    }
  }
  return false;
}

export function procurarEscondidos(bytes: Uint8Array, linhas: Linha[], senha?: string): Promise<Linha[]> {
  return comPdfAberto(bytes, senha, async (pdf) => {
    const escondidos: Linha[] = [];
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
      escondidos.push(
        ...daPagina.filter((linha) => !muda(completa, semLetras, caixaDaLinha(linha, tamanho))),
      );
    }
    return escondidos;
  });
}
