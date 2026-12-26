/**
 * Acha textos que estão no arquivo, mas não aparecem na página.
 *
 * Quem altera um boleto pode cobrir a linha digitável com uma imagem. A pessoa vê a imagem, e um
 * programa que lê só o texto continua vendo o número antigo. Para descobrir, a página é desenhada
 * duas vezes, com e sem as letras. Onde as duas ficam iguais, as letras não aparecem.
 */

import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

import { caixaDaLinha, type Caixa } from "./diferencas.ts";
import { desenhar, PAGINAS_DESENHADAS } from "./imagens.ts";
import { comPdfAberto, type Linha } from "./texto.ts";

const ESCALA = 2;
/** Soma das diferenças de vermelho, verde e azul. Letras quase brancas também contam como escondidas. */
const DIFERENCA_MINIMA = 60;

/**
 * Conta em quantas partes da linha as letras aparecem. Cada parte é mais ou menos do tamanho de uma
 * letra maiúscula. Olhar a linha inteira de uma vez não basta: um remendo que deixasse a ponta de um
 * número para fora faria a linha toda parecer visível.
 */
function partesVisiveis(a: ImageData, b: ImageData, caixa: Caixa): { visiveis: number; total: number } {
  const inicioX = Math.max(0, Math.floor(caixa.x * a.width));
  const inicioY = Math.max(0, Math.floor(caixa.y * a.height));
  const fimX = Math.min(a.width, Math.ceil((caixa.x + caixa.largura) * a.width));
  const fimY = Math.min(a.height, Math.ceil((caixa.y + caixa.altura) * a.height));
  const lado = Math.max(1, fimY - inicioY);
  const partes = new Set<number>();
  for (let y = inicioY; y < fimY; y++) {
    for (let x = inicioX; x < fimX; x++) {
      const i = (y * a.width + x) * 4;
      let diferenca = 0;
      for (let cor = i; cor < i + 3; cor++) diferenca += Math.abs((a.data[cor] ?? 0) - (b.data[cor] ?? 0));
      if (diferenca >= DIFERENCA_MINIMA) partes.add(Math.floor((x - inicioX) / lado));
    }
  }
  return { visiveis: partes.size, total: Math.ceil((fimX - inicioX) / lado) };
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
        ...daPagina.filter((linha) =>
          escondida(linha, partesVisiveis(completa, semLetras, caixaDaLinha(linha, tamanho))),
        ),
      );
    }
    return escondidos;
  });
}
