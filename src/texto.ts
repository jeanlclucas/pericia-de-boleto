/** Lê o texto de um PDF, linha por linha, com a posição de cada linha na página. */

import { getDocument, PasswordResponses, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface Linha {
  pagina: number;
  texto: string;
  /** Distância da borda esquerda e da borda de baixo da página, em pontos (1 ponto = 0,35 mm). */
  x: number;
  y: number;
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

/** Só os campos usados aqui. O pdf.js não publica os tipos das anotações. */
interface AnotacaoDoPdfjs {
  fieldValue?: unknown;
  contentsObj?: { str?: string };
  rect?: number[];
}

interface Pedaco {
  texto: string;
  x: number;
  y: number;
  largura: number;
  altura: number;
}

/** Junta os pedaços que estão na mesma altura e perto um do outro. */
function juntarEmLinhas(pedacos: Pedaco[], pagina: number): Linha[] {
  const ordenados = pedacos.toSorted((a, b) => b.y - a.y || a.x - b.x);
  const alturas: Pedaco[][] = [];
  for (const pedaco of ordenados) {
    const atual = alturas.at(-1);
    if (atual?.[0] && Math.abs(atual[0].y - pedaco.y) < 2) atual.push(pedaco);
    else alturas.push([pedaco]);
  }

  const linhas: Linha[] = [];
  for (const grupo of alturas) {
    let linha: Linha | null = null;
    let fim = 0;
    for (const pedaco of grupo.toSorted((a, b) => a.x - b.x)) {
      const distancia = pedaco.x - fim;
      if (linha && distancia < pedaco.altura * 1.5) {
        linha.texto += (distancia > pedaco.altura * 0.15 ? " " : "") + pedaco.texto;
      } else {
        // Uma distância grande separa colunas, como "Vencimento" e "Valor".
        linha = { pagina, texto: pedaco.texto, x: pedaco.x, y: pedaco.y };
        linhas.push(linha);
      }
      fim = Math.max(fim, pedaco.x + pedaco.largura);
    }
  }
  return linhas
    .map((linha) => ({ ...linha, texto: linha.texto.replace(/\s+/g, " ").trim() }))
    .filter((linha) => linha.texto !== "");
}

/** Anotações e campos de formulário aparecem na tela, mas não fazem parte do texto da página. */
function textoDaAnotacao(anotacao: AnotacaoDoPdfjs, pagina: number): Linha | null {
  const valor = anotacao.fieldValue ?? anotacao.contentsObj?.str;
  if (typeof valor !== "string" || valor.trim() === "") return null;
  const [x = 0, y = 0] = anotacao.rect ?? [];
  return { pagina, texto: valor.replace(/\s+/g, " ").trim(), x, y };
}

export async function lerTexto(bytes: Uint8Array, senha?: string): Promise<TextoDoPdf> {
  const tarefa = getDocument({
    // O pdf.js toma posse da memória que recebe, então ele ganha uma cópia.
    data: bytes.slice(),
    ...(senha === undefined ? {} : { password: senha }),
    enableXfa: false,
    useSystemFonts: false,
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    const pdf = await tarefa.promise;
    const linhas: Linha[] = [];
    for (let pagina = 1; pagina <= Math.min(pdf.numPages, PAGINAS_MAXIMAS); pagina++) {
      const folha = await pdf.getPage(pagina);
      const conteudo = await folha.getTextContent();
      const pedacos: Pedaco[] = [];
      for (const item of conteudo.items) {
        if (!("str" in item) || item.str.trim() === "") continue;
        const [, , c, d, x, y] = item.transform as [number, number, number, number, number, number];
        pedacos.push({ texto: item.str, x, y, largura: item.width, altura: Math.hypot(c, d) });
      }
      linhas.push(...juntarEmLinhas(pedacos, pagina));
      for (const anotacao of (await folha.getAnnotations()) as AnotacaoDoPdfjs[]) {
        const linha = textoDaAnotacao(anotacao, pagina);
        if (linha) linhas.push(linha);
      }
    }
    return {
      paginas: pdf.numPages,
      linhas: linhas.slice(0, LINHAS_MAXIMAS),
      incompleto: pdf.numPages > PAGINAS_MAXIMAS || linhas.length > LINHAS_MAXIMAS,
    };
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
