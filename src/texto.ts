/** Lê o texto de um PDF, linha por linha, com a posição de cada linha na página. */

import {
  getDocument,
  PasswordResponses,
  Util,
  VerbosityLevel,
  type PageViewport,
  type PDFDocumentProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";

export interface Linha {
  pagina: number;
  texto: string;
  /**
   * Distância da borda esquerda e da borda de baixo da página, em pontos (1 ponto = 0,35 mm). Vale
   * para a página como ela aparece, mesmo quando o PDF manda girá-la.
   */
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

/** O primeiro campo de uma linha digitável, como "00091.11113". */
export const COMECO_DA_LINHA = /(?<!\d)\d{5}[.\s]?\d{5}(?!\d)/;

/** A linha logo abaixo, com letras do mesmo tamanho. */
export function linhaDeBaixo(linha: Linha, linhas: Linha[]): Linha | undefined {
  return linhas
    .filter((outra) => {
      const descida = linha.y - outra.y;
      return (
        outra.pagina === linha.pagina &&
        descida > linha.altura * 0.5 &&
        descida < linha.altura * 2.5 &&
        Math.abs(outra.altura - linha.altura) < linha.altura * 0.2 &&
        outra.x < linha.x + linha.largura &&
        outra.x + outra.largura > linha.x
      );
    })
    .sort((a, b) => b.y - a.y || Math.abs(a.x - linha.x) - Math.abs(b.x - linha.x))[0];
}

/** Um boleto tem uma ou duas páginas. Os limites evitam que um arquivo enorme trave o programa. */
const PAGINAS_MAXIMAS = 20;
const LINHAS_MAXIMAS = 4000;
const PEDACOS_POR_PAGINA = 20_000;
/** O maior texto útil de um boleto é o código do Pix, com menos de mil letras. */
const LETRAS_POR_PEDACO = 2000;

/** Em pontos. Uma folha A4 escaneada com muita qualidade (600 DPI) tem 35 milhões. */
const IMAGEM_MAXIMA = 40_000_000;

/** Só os campos usados aqui. O pdf.js não publica os tipos das anotações. */
interface AnotacaoDoPdfjs {
  subtype?: string;
  fieldType?: string;
  hidden?: boolean;
  fieldValue?: unknown;
  contentsObj?: { str?: string };
  hasAppearance?: boolean;
  /** O texto que a anotação desenha na tela. */
  textContent?: string[];
  rect?: number[];
}

type Pedaco = Omit<Linha, "pagina">;

/**
 * Letras invisíveis no meio de um número impediriam o programa de reconhecer o número. Letras muito
 * espaçadas também: "R$ 150,00" chega aqui como "R $ 1 5 0 , 0 0".
 */
function arrumar(texto: string): string {
  const limpo = texto.replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();
  return /^\S(?: \S){5,}$/u.test(limpo) ? limpo.replaceAll(" ", "") : limpo;
}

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
    .map((linha) => ({ ...linha, texto: arrumar(linha.texto) }))
    .filter((linha) => linha.texto !== "");
}

/**
 * O pdf.js nem sempre consegue ler o texto que um campo desenha. O que está guardado nele ainda ajuda,
 * mas uma linha digitável que ninguém viu não pode servir de prova.
 */
function podeUsarGuardado(campo: boolean, guardado: unknown): boolean {
  return campo && typeof guardado === "string" && !COMECO_DA_LINHA.test(guardado);
}

/**
 * Textos colados por cima e campos preenchidos aparecem na tela, mas não fazem parte do texto da
 * página. Comentários e botões ficam de fora, porque o conteúdo deles não aparece escrito.
 */
function textoDaAnotacao(
  anotacao: AnotacaoDoPdfjs,
  visao: PageViewport,
  lugar: { pagina: number; ordem: number },
): Linha | null {
  const campo = anotacao.fieldType === "Tx" || anotacao.fieldType === "Ch";
  if (anotacao.hidden || !(campo || anotacao.subtype === "FreeText")) return null;
  const guardado = campo ? anotacao.fieldValue : anotacao.contentsObj?.str;
  // Uma anotação pode guardar um texto e desenhar outro. Vale o que aparece para quem lê.
  const desenhado = anotacao.hasAppearance ? anotacao.textContent?.join(" ") : undefined;
  if (anotacao.hasAppearance && desenhado === undefined && !podeUsarGuardado(campo, guardado)) return null;
  const valor = desenhado ?? guardado;
  if (typeof valor !== "string" || valor.trim() === "") return null;
  const [x1 = 0, y1 = 0, x2 = x1, y2 = y1] = anotacao.rect ?? [];
  const [a = 0, b = 0] = visao.convertToViewportPoint(x1, y1) as number[];
  const [c = 0, d = 0] = visao.convertToViewportPoint(x2, y2) as number[];
  const texto = arrumar(valor.slice(0, LETRAS_POR_PEDACO));
  return {
    ...lugar,
    texto,
    x: Math.min(a, c),
    y: visao.height - Math.max(b, d),
    largura: Math.abs(c - a),
    altura: Math.abs(d - b),
  };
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
  opcoes: Partial<OpcoesDoPdfjs> = {},
): Promise<T> {
  const tarefa = getDocument({
    ...opcoesDoAmbiente,
    // O pdf.js toma posse da memória que recebe, então ele ganha uma cópia.
    data: bytes.slice(),
    ...(senha === undefined ? {} : { password: senha }),
    enableXfa: false,
    maxImageSize: IMAGEM_MAXIMA,
    useSystemFonts: false,
    verbosity: VerbosityLevel.ERRORS,
    ...opcoes,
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
      const visao = folha.getViewport({ scale: 1 });
      const conteudo = await folha.getTextContent();
      const pedacos: Pedaco[] = [];
      cortado ||= conteudo.items.length > PEDACOS_POR_PAGINA;
      for (const item of conteudo.items.slice(0, PEDACOS_POR_PAGINA)) {
        if (!("str" in item) || item.str.trim() === "") continue;
        const posicao = Util.transform(visao.transform, item.transform) as number[];
        const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = posicao;
        cortado ||= item.str.length > LETRAS_POR_PEDACO;
        pedacos.push({
          texto: item.str.slice(0, LETRAS_POR_PEDACO),
          x,
          y: visao.height - y,
          // Texto inclinado, como uma marca-d'água, não ocupa uma faixa reta da página.
          largura: Math.abs(b) < a * 0.01 ? item.width : 0,
          altura: Math.hypot(c, d),
          ordem: pedacos.length,
        });
      }
      linhas.push(...juntarEmLinhas(pedacos, pagina));
      for (const anotacao of (await folha.getAnnotations()) as AnotacaoDoPdfjs[]) {
        const linha = textoDaAnotacao(anotacao, visao, {
          pagina,
          ordem: linhas.length + pedacos.length,
        });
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

/**
 * Procura imagens maiores que o limite nas primeiras páginas.
 *
 * Um PDF de menos de 1 KB pode dizer que tem uma imagem de 3,6 bilhões de pontos, e abrir isso acaba com
 * a memória. O pdf.js pula essas imagens, mas só conta no console. É preciso saber, porque a imagem
 * pulada poderia estar cobrindo um texto, e o desenho mostraria algo diferente do que a pessoa vê.
 */
export function temImagemGrandeDemais(bytes: Uint8Array, paginas: number, senha?: string): Promise<boolean> {
  return comPdfAberto(
    bytes,
    senha,
    async (pdf) => {
      const avisar = console.warn;
      let achou = false;
      console.warn = (aviso: unknown) => {
        achou ||= String(aviso).includes("Image exceeded maximum allowed size");
      };
      try {
        for (let pagina = 1; pagina <= Math.min(pdf.numPages, paginas); pagina++) {
          await (await pdf.getPage(pagina)).getOperatorList();
        }
      } finally {
        console.warn = avisar;
      }
      return achou;
    },
    { verbosity: VerbosityLevel.WARNINGS },
  );
}
