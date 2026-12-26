/** Desenha as páginas que a tela mostra, com os lugares que merecem atenção. */

import { acharDiferencas, caixaDaLinha, fimDoConteudo, type Caixa } from "./diferencas.ts";
import { desenhar, PAGINAS_DESENHADAS } from "./imagens.ts";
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

export function desenharAtual(
  bytes: Uint8Array,
  /** Linhas que merecem atenção. */
  linhas: Linha[],
  senha?: string,
): Promise<PaginaDesenhada[]> {
  return comPdfAberto(bytes, senha, async (pdf) => {
    const paginas: PaginaDesenhada[] = [];
    for (let pagina = 1; pagina <= Math.min(pdf.numPages, PAGINAS_DESENHADAS); pagina++) {
      const folha = await pdf.getPage(pagina);
      const depois = await desenhar(pdf, folha, ESCALA);
      paginas.push({
        pagina,
        antes: null,
        depois,
        fim: ondeCortar(depois),
        caixas: linhas
          .filter((linha) => linha.pagina === pagina)
          .map((linha) => caixaDaLinha(linha, folha.getViewport({ scale: 1 }))),
      });
    }
    return escolher(paginas);
  });
}
