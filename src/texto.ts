/** Lê o texto de um PDF, linha por linha, com a posição de cada linha na página. */

import {
  getDocument,
  PasswordResponses,
  VerbosityLevel,
  type PDFDocumentProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";

export interface Linha {
  pagina: number;
  texto: string;
  /** Distância da borda esquerda e da borda de baixo da página, em pontos (1 ponto = 0,35 mm). */
  x: number;
  y: number;
  largura: number;
  altura: number;
  /** Posição na ordem em que a página é desenhada. O que vem depois fica por cima. */
  ordem: number;
}

export interface TextoDoPdf {
  paginas: number;
  linhas: Linha[];
  /** Verdadeiro se o documento passou dos limites e uma parte ficou sem leitura. */
  incompleto: boolean;
}

export class SenhaNecessaria extends Error {
  readonly senhaErrada: boolean;
  constructor(senhaErrada: boolean) {
    super(senhaErrada ? "A senha não abre este PDF." : "Este PDF precisa de senha.");
    this.senhaErrada = senhaErrada;
  }
}

/** Um boleto tem uma ou duas páginas. Os limites evitam que um arquivo enorme trave o programa. */
const PAGINAS_MAXIMAS = 20;
const LINHAS_MAXIMAS = 4000;
const PEDACOS_POR_PAGINA = 20_000;

/** Só os campos usados aqui. O pdf.js não publica os tipos das anotações. */
interface AnotacaoDoPdfjs {
  subtype?: string;
  fieldType?: string;
  hidden?: boolean;
  fieldValue?: unknown;
  contentsObj?: { str?: string };
  rect?: number[];
}

type Pedaco = Omit<Linha, "pagina">;

/**
 * Junta os pedaços que estão na mesma altura, um logo depois do outro.
 *
 * Um pedaço que começa em cima de outro texto não é a continuação dele. Ele abre uma linha própria,
 * e assim um remendo não se mistura com o texto que ficou por baixo.
 */
function juntarEmLinhas(pedacos: Pedaco[], pagina: number): Linha[] {
  const alturas: Pedaco[][] = [];
  for (const pedaco of pedacos.toSorted((a, b) => b.y - a.y)) {
    const grupo = alturas.at(-1);
    if (grupo?.[0] && grupo[0].y - pedaco.y < 2) grupo.push(pedaco);
    else alturas.push([pedaco]);
  }

  const linhas: Linha[] = [];
  for (const grupo of alturas) {
    const abertas: Linha[] = [];
    for (const pedaco of grupo.toSorted((a, b) => a.x - b.x || a.ordem - b.ordem)) {
      const distanciaDe = (linha: Linha) => pedaco.x - (linha.x + linha.largura);
      // Uma distância grande separa colunas, como "Vencimento" e "Valor". Se dois textos ocupam o
      // mesmo lugar, o pedaço continua o que foi desenhado mais perto dele na ordem da página.
      const [continua] = abertas
        .filter((linha) => {
          const distancia = distanciaDe(linha);
          return distancia > -pedaco.altura * 0.3 && distancia < pedaco.altura * 1.5;
        })
        .sort((a, b) => Math.abs(a.ordem - pedaco.ordem) - Math.abs(b.ordem - pedaco.ordem));
      if (continua) {
        continua.texto += (distanciaDe(continua) > pedaco.altura * 0.15 ? " " : "") + pedaco.texto;
        continua.largura = pedaco.x + pedaco.largura - continua.x;
        continua.altura = Math.max(continua.altura, pedaco.altura);
        continua.ordem = pedaco.ordem;
      } else {
        const linha = { ...pedaco, pagina };
        linhas.push(linha);
        abertas.push(linha);
      }
    }
  }
  return linhas
    .map((linha) => ({ ...linha, texto: linha.texto.replace(/\s+/g, " ").trim() }))
    .filter((linha) => linha.texto !== "");
}

/**
 * Textos colados por cima e campos preenchidos aparecem na tela, mas não fazem parte do texto da
 * página. Comentários e botões ficam de fora, porque o conteúdo deles não aparece escrito.
 */
function textoDaAnotacao(anotacao: AnotacaoDoPdfjs, pagina: number, ordem: number): Linha | null {
  const campo = anotacao.fieldType === "Tx" || anotacao.fieldType === "Ch";
  if (anotacao.hidden || !(campo || anotacao.subtype === "FreeText")) return null;
  const valor = campo ? anotacao.fieldValue : anotacao.contentsObj?.str;
  if (typeof valor !== "string" || valor.trim() === "") return null;
  const [x = 0, y = 0, direita = x, topo = y] = anotacao.rect ?? [];
  const texto = valor.replace(/\s+/g, " ").trim();
  return { pagina, texto, x, y, largura: direita - x, altura: topo - y, ordem };
}

type OpcoesDoPdfjs = Exclude<Parameters<typeof getDocument>[0], string | URL | ArrayBufferLike>;
let opcoesDoAmbiente: Partial<OpcoesDoPdfjs> = {};

/** O navegador precisa dizer ao pdf.js como criar telas e onde estão as fontes. */
export function configurarPdf(opcoes: Partial<OpcoesDoPdfjs>): void {
  opcoesDoAmbiente = opcoes;
}

/** Abre o PDF, entrega para `usar` e fecha no fim, mesmo se der erro. */
export async function comPdfAberto<T>(
  bytes: Uint8Array,
  senha: string | undefined,
  usar: (pdf: PDFDocumentProxy) => Promise<T>,
): Promise<T> {
  const tarefa = getDocument({
    ...opcoesDoAmbiente,
    // O pdf.js toma posse da memória que recebe, então ele ganha uma cópia.
    data: bytes.slice(),
    ...(senha === undefined ? {} : { password: senha }),
    enableXfa: false,
    useSystemFonts: false,
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    return await usar(await tarefa.promise);
  } catch (erro) {
    if (erro instanceof Error && erro.name === "PasswordException") {
      const codigo = (erro as Error & { code?: number }).code;
      throw new SenhaNecessaria(codigo === PasswordResponses.INCORRECT_PASSWORD);
    }
    throw erro;
  } finally {
    await tarefa.destroy();
  }
}

export function lerTexto(bytes: Uint8Array, senha?: string): Promise<TextoDoPdf> {
  return comPdfAberto(bytes, senha, async (pdf) => {
    const linhas: Linha[] = [];
    let cortado = false;
    for (let pagina = 1; pagina <= Math.min(pdf.numPages, PAGINAS_MAXIMAS); pagina++) {
      const folha = await pdf.getPage(pagina);
      const conteudo = await folha.getTextContent();
      const pedacos: Pedaco[] = [];
      cortado ||= conteudo.items.length > PEDACOS_POR_PAGINA;
      for (const item of conteudo.items.slice(0, PEDACOS_POR_PAGINA)) {
        if (!("str" in item) || item.str.trim() === "") continue;
        const [a, b, c, d, x, y] = item.transform as [number, number, number, number, number, number];
        pedacos.push({
          texto: item.str,
          x,
          y,
          // Texto inclinado, como uma marca-d'água, não ocupa uma faixa reta da página.
          largura: Math.abs(b) < Math.abs(a) * 0.01 ? item.width : 0,
          altura: Math.hypot(c, d),
          ordem: pedacos.length,
        });
      }
      linhas.push(...juntarEmLinhas(pedacos, pagina));
      for (const anotacao of (await folha.getAnnotations()) as AnotacaoDoPdfjs[]) {
        const linha = textoDaAnotacao(anotacao, pagina, linhas.length + pedacos.length);
        if (linha) linhas.push(linha);
      }
    }
    return {
      paginas: pdf.numPages,
      linhas: linhas.slice(0, LINHAS_MAXIMAS),
      incompleto: cortado || pdf.numPages > PAGINAS_MAXIMAS || linhas.length > LINHAS_MAXIMAS,
    };
  });
}
