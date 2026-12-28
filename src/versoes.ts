/**
 * Separa as versões guardadas dentro de um PDF.
 *
 * Muitos programas não reescrevem o arquivo ao salvar uma mudança: eles acrescentam a parte nova
 * no fim (é a "atualização incremental" da norma ISO 32000). O começo do arquivo continua igual,
 * então cortar o PDF no fim da versão antiga devolve o documento como ele era.
 *
 *   [ versão 1 ... startxref 900 %%EOF ][ mudança ... startxref 1500 %%EOF ]
 *
 * O número depois de "startxref" é a posição do índice daquela versão.
 */

import { lerDicionario, lerPosicao, pularEspacos, semCodigo, type Dicionario } from "./dicionario.ts";

export interface Versao {
  /** 1 é a mais antiga. */
  numero: number;
  /** Quantos bytes do arquivo formam esta versão. */
  tamanho: number;
  /** Verdadeiro se o trecho desta versão traz uma assinatura digital. A validade não é conferida. */
  temAssinatura: boolean;
}

export type Aviso = "estrutura-danificada" | "conteudo-depois-do-fim" | "versao-sem-marca";

export interface VersoesDoArquivo {
  versoes: Versao[];
  avisos: Aviso[];
}

export class ArquivoInvalido extends Error {}

export const TAMANHO_MAXIMO = 20 * 1024 * 1024;

/** Um arquivo feito para travar o programa poderia trazer milhões de marcas de fim. */
const MARCAS_MAXIMAS = 500;
/** Sem este limite, 500 índices poderiam obrigar o programa a reler o mesmo trecho enorme. */
const DICIONARIO_MAXIMO = 100_000;

/** Um caractere por byte. Assim, a posição no texto é a mesma do arquivo. */
function comoTexto(bytes: Uint8Array): string {
  const partes: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    partes.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return partes.join("");
}

interface Indice {
  /** Posição do índice anterior: undefined se não houver, null se não der para entender qual é. */
  anterior: number | null | undefined;
}

/** Lê o dicionário do objeto /XRef que fica em `posicao`. */
function lerObjetoXRef(texto: string, posicao: number): Dicionario | null {
  const objeto = /\s{0,64}\d{1,10}\s{1,10}\d{1,5}\s{1,10}obj/y;
  objeto.lastIndex = posicao;
  if (!objeto.test(texto)) return null;
  const comeco = objeto.lastIndex;
  const dicionario = lerDicionario(texto.slice(comeco, comeco + DICIONARIO_MAXIMO), 0);
  return semCodigo(dicionario?.valores.get("Type") ?? "") === "/XRef" ? dicionario : null;
}

/** Lê o índice que fica em `posicao`. Existem dois formatos: a tabela "xref" e o objeto /XRef. */
function lerIndice(texto: string, posicao: number): Indice | null {
  const inicio = posicao + pularEspacos(texto.slice(posicao, posicao + 64), 0);

  if (texto.startsWith("xref", inicio)) {
    let i = pularEspacos(texto, inicio + 4);
    // Cada bloco começa com "primeiro quantidade" e segue com linhas como "0000000015 00000 n".
    const linha = /(?:\d{10} \d{5} [nf]|\d{1,10} \d{1,10})\s{0,10}/y;
    for (;;) {
      linha.lastIndex = i;
      if (!linha.test(texto)) break;
      i = linha.lastIndex;
    }
    if (!texto.startsWith("trailer", i)) return null;
    const trailer = lerDicionario(texto.slice(i + 7, i + 7 + DICIONARIO_MAXIMO), 0);
    if (!trailer) return null;
    const anterior = lerPosicao(trailer, "Prev");
    // Um arquivo pode usar os dois formatos juntos, e aí o objeto /XRef também aponta para trás.
    const complemento = lerPosicao(trailer, "XRefStm");
    if (anterior !== undefined || typeof complemento !== "number") return { anterior };
    const objeto = lerObjetoXRef(texto, complemento);
    return { anterior: objeto ? lerPosicao(objeto, "Prev") : undefined };
  }

  const objeto = lerObjetoXRef(texto, inicio);
  return objeto && { anterior: lerPosicao(objeto, "Prev") };
}

/**
 * Confere se o PDF cortado em `fim` tem todos os índices de que precisa.
 *
 * Um PDF "linearizado" (preparado para abrir rápido na internet) tem duas marcas de fim, mas uma
 * versão só. A primeira marca aponta para um índice que está mais à frente, e por isso é recusada.
 */
function versaoCompleta(
  buscarIndice: (posicao: number) => Indice | null,
  indiceInicial: number,
  fim: number,
): boolean {
  const visitados = new Set<number>();
  let posicao: number | null = indiceInicial;
  while (posicao !== null) {
    if (posicao >= fim || visitados.has(posicao)) return false;
    visitados.add(posicao);
    const indice = buscarIndice(posicao);
    if (!indice) return false;
    posicao = indice.anterior ?? null;
  }
  return true;
}

/**
 * Quem altera um PDF pode apagar a marca de fim da versão antiga para esconder que ela existe. Mas o
 * índice novo continua apontando para o antigo. Se nenhuma marca usa esse índice, falta uma versão.
 * Um apontamento que não dá para entender também conta, porque um leitor de PDF poderia entendê-lo.
 *
 * Em um PDF linearizado, o índice apontado fica mais à frente no arquivo, e não conta.
 */
function faltaUmaMarca(
  buscarIndice: (posicao: number) => Indice | null,
  marcados: Set<number>,
): boolean {
  return [...marcados].some((posicao) => {
    const anterior = buscarIndice(posicao)?.anterior;
    if (anterior === undefined) return false;
    return anterior === null || (anterior < posicao && !marcados.has(anterior));
  });
}

const ASSINATURA = /\/ByteRange\s*\[/;

export function separarVersoes(bytes: Uint8Array): VersoesDoArquivo {
  if (bytes.length > TAMANHO_MAXIMO) {
    throw new ArquivoInvalido("O arquivo passa de 20 MB.");
  }
  const texto = comoTexto(bytes);
  // Alguns arquivos têm lixo antes do cabeçalho, e as posições contam a partir dele.
  const cabecalho = texto.slice(0, 1024).indexOf("%PDF-");
  if (cabecalho === -1) throw new ArquivoInvalido("Este arquivo não é um PDF.");

  const lidos = new Map<number, Indice | null>();
  const buscarIndice = (posicao: number): Indice | null => {
    let indice = lidos.get(posicao);
    if (indice === undefined) {
      indice = lerIndice(texto, posicao) ?? lerIndice(texto, posicao + cabecalho);
      lidos.set(posicao, indice);
    }
    return indice;
  };

  const avisos: Aviso[] = [];
  const fins: number[] = [];
  const indicesVistos = new Set<number>();
  let marcas = 0;
  for (const marca of texto.matchAll(/startxref\s{1,20}(\d{1,15})\s{1,20}%%EOF(?:\r\n|\r|\n)?/g)) {
    if (++marcas > MARCAS_MAXIMAS) throw new ArquivoInvalido("O arquivo tem marcas de fim demais.");
    const indice = Number(marca[1]);
    const fim = marca.index + marca[0].length;
    // Uma marca repetida não traz índice novo, então não é uma versão nova.
    if (indicesVistos.has(indice)) continue;
    if (versaoCompleta(buscarIndice, indice, fim)) {
      fins.push(fim);
      indicesVistos.add(indice);
    }
  }

  if (faltaUmaMarca(buscarIndice, indicesVistos)) avisos.push("versao-sem-marca");
  const ultimoFim = fins.at(-1);
  if (ultimoFim === undefined) {
    avisos.push("estrutura-danificada");
    fins.push(bytes.length);
  } else if (/[^\0\s]/.test(texto.slice(ultimoFim))) {
    // O leitor de PDF abre o arquivo inteiro, então o que sobrou também conta como uma versão.
    avisos.push("conteudo-depois-do-fim");
    fins.push(bytes.length);
  } else {
    fins[fins.length - 1] = bytes.length;
  }

  const versoes = fins.map((tamanho, i) => ({
    numero: i + 1,
    tamanho,
    temAssinatura: ASSINATURA.test(texto.slice(fins[i - 1] ?? 0, tamanho)),
  }));
  return { versoes, avisos };
}

/** Devolve o PDF como ele era naquela versão. */
export function recuperar(bytes: Uint8Array, versao: Versao): Uint8Array {
  return bytes.subarray(0, versao.tamanho);
}
