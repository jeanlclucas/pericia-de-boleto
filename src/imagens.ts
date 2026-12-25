/** Desenha as páginas e lê os códigos de barras e QR Codes que aparecem nelas. */

import { OPS, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

import { comPdfAberto } from "./texto.ts";

export interface CodigoNaPagina {
  tipo: "barras" | "qr";
  conteudo: string;
  pagina: number;
}

/**
 * Quem lê o código na imagem. Vem de fora porque o programa carrega o leitor de um jeito no
 * terminal e de outro no navegador.
 */
export type LeitorDeCodigos = (imagem: ImageData) => Promise<Omit<CodigoNaPagina, "pagina">[]>;

/** O pdf.js cria a tela certa para o terminal ou para o navegador, mas não publica este tipo. */
interface FabricaDeTelas {
  create(largura: number, altura: number): Tela;
  destroy(tela: Tela): void;
}
interface Tela {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
}

const PAGINAS_MAXIMAS = 3;
const PIXELS_MAXIMOS = 16_000_000;
/** As barras mais finas têm menos de 1 ponto. Com 3 ou 4 pixels por ponto elas ficam nítidas. */
const ESCALAS = [3, 4];

/**
 * Em um boleto escaneado, a página é uma foto. Desenhar a foto em outro tamanho borra as barras,
 * então também usamos a escala em que cada ponto da foto vira um ponto da tela.
 */
async function escalaDaFoto(folha: PDFPageProxy, larguraDaPagina: number): Promise<number[]> {
  const { fnArray, argsArray } = await folha.getOperatorList();
  let maior = 0;
  fnArray.forEach((operacao, i) => {
    if (operacao !== OPS.paintImageXObject) return;
    const largura: unknown = argsArray[i]?.[1];
    if (typeof largura === "number") maior = Math.max(maior, largura);
  });
  const escala = maior / larguraDaPagina;
  return escala > 1.5 && escala < 9 ? [escala] : [];
}

export function lerCodigos(
  bytes: Uint8Array,
  senha: string | undefined,
  leitor: LeitorDeCodigos,
): Promise<CodigoNaPagina[]> {
  return comPdfAberto(bytes, senha, async (pdf) => {
    const telas = pdf.canvasFactory as FabricaDeTelas;
    const achados = new Map<string, CodigoNaPagina>();
    for (let pagina = 1; pagina <= Math.min(pdf.numPages, PAGINAS_MAXIMAS); pagina++) {
      const folha = await pdf.getPage(pagina);
      const tamanho = folha.getViewport({ scale: 1 });
      const maior = Math.sqrt(PIXELS_MAXIMOS / (tamanho.width * tamanho.height));
      for (const escala of [...ESCALAS, ...(await escalaDaFoto(folha, tamanho.width))]) {
        const visao = folha.getViewport({ scale: Math.min(escala, maior) });
        const largura = Math.max(1, Math.round(visao.width));
        const altura = Math.max(1, Math.round(visao.height));
        const tela = telas.create(largura, altura);
        try {
          await folha.render({ canvas: tela.canvas, viewport: visao, background: "white" }).promise;
          const imagem = tela.context.getImageData(0, 0, largura, altura);
          // Os dois tamanhos podem achar códigos diferentes, então os resultados se somam.
          for (const { tipo, conteudo } of await leitor(imagem)) {
            achados.set(`${tipo}:${conteudo}`, { tipo, conteudo, pagina });
          }
        } finally {
          telas.destroy(tela);
        }
      }
    }
    return [...achados.values()];
  });
}
