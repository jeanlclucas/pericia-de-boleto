/** Desenha as páginas que a tela mostra, com os lugares que merecem atenção. */

import { acharDiferencas, fimDoConteudo, type Caixa } from "./diferencas.ts";
import { desenhar, PAGINAS_DESENHADAS } from "./imagens.ts";
import type { Sobreposicao } from "./sobrepostos.ts";
import { comPdfAberto, type Linha } from "./texto.ts";
import { recuperar, type Versao } from "./versoes.ts";

export interface PaginaDesenhada {
  pagina: number;
  /** null quando não há versão anterior ou quando esta página não existia nela. */
  antes: ImageData | null;
  depois: ImageData;
  caixas: Caixa[];
  /** Até onde vale mostrar, de 0 a 1. O resto da página está em branco. */
  fim: number;
}

const MARGEM = 0.04;
function ondeCortar(...imagens: (ImageData | null)[]): number {
  const fins = imagens.map((imagem) => (imagem ? fimDoConteudo(imagem) : 0));
  return Math.min(1, Math.max(...fins) + MARGEM);
}

const ESCALA = 2;

/** Só devolve as páginas com alguma marca. Se nenhuma tiver, devolve a primeira. */
function escolher(paginas: PaginaDesenhada[]): PaginaDesenhada[] {
  const marcadas = paginas.filter((pagina) => pagina.caixas.length > 0);
  return marcadas.length > 0 ? marcadas : paginas.slice(0, 1);
}

export function desenharComparacao(
  bytes: Uint8Array,
  anterior: Versao,
  atual: Versao,
  senha?: string,
): Promise<PaginaDesenhada[]> {
  return comPdfAberto(recuperar(bytes, anterior), senha, (velho) =>
    comPdfAberto(recuperar(bytes, atual), senha, async (novo) => {
      const paginas: PaginaDesenhada[] = [];
      for (let pagina = 1; pagina <= Math.min(novo.numPages, PAGINAS_DESENHADAS); pagina++) {
        const depois = await desenhar(novo, await novo.getPage(pagina), ESCALA);
        const antes =
          pagina <= velho.numPages ? await desenhar(velho, await velho.getPage(pagina), ESCALA) : null;
        const caixas = antes
          ? acharDiferencas(antes, depois)
          : [{ x: 0, y: 0, largura: 1, altura: 1 }];
        paginas.push({ pagina, antes, depois, caixas, fim: ondeCortar(antes, depois) });
      }
      return escolher(paginas);
    }),
  );
}

/** Passa um ponto da página do PDF para a posição dele no desenho. */
function noDesenho(transformacao: number[], x: number, y: number): [number, number] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = transformacao;
  return [a * x + c * y + e, b * x + d * y + f];
}

export function desenharAtual(
  bytes: Uint8Array,
  sobrepostos: Sobreposicao[],
  senha?: string,
): Promise<PaginaDesenhada[]> {
  return comPdfAberto(bytes, senha, async (pdf) => {
    const paginas: PaginaDesenhada[] = [];
    for (let pagina = 1; pagina <= Math.min(pdf.numPages, PAGINAS_DESENHADAS); pagina++) {
      const folha = await pdf.getPage(pagina);
      const visao = folha.getViewport({ scale: 1 });
      const caixaDe = ({ x, y, largura, altura }: Linha): Caixa => {
        // No PDF, a contagem começa embaixo e as letras descem um pouco da linha.
        const [a, b] = noDesenho(visao.transform, x, y - altura * 0.25);
        const [c, d] = noDesenho(visao.transform, x + largura, y + altura);
        return {
          x: Math.min(a, c) / visao.width,
          y: Math.min(b, d) / visao.height,
          largura: Math.abs(c - a) / visao.width,
          altura: Math.abs(d - b) / visao.height,
        };
      };
      const depois = await desenhar(pdf, folha, ESCALA);
      paginas.push({
        pagina,
        antes: null,
        depois,
        fim: ondeCortar(depois),
        caixas: sobrepostos.filter((s) => s.pagina === pagina).map((s) => caixaDe(s.porCima)),
      });
    }
    return escolher(paginas);
  });
}
