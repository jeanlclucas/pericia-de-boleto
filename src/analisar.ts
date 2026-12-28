/**
 * Junta as partes. Primeiro compara cada versão com a anterior. Depois confere se os códigos e o
 * texto da versão atual contam a mesma história.
 */

import { comparar, type Mudanca } from "./comparar.ts";
import { conferir, type Conferencia } from "./conferir.ts";
import { procurarEscondidos } from "./escondidos.ts";
import { lerCodigos, PAGINAS_DESENHADAS, type CodigoNaPagina, type LeitorDeCodigos } from "./imagens.ts";
import { procurarSobrepostos, temConteudo, type Sobreposicao } from "./sobrepostos.ts";
import { lerTexto, temImagemGrandeDemais, type Linha, type TextoDoPdf } from "./texto.ts";
import { ArquivoInvalido, recuperar, separarVersoes, type Aviso, type Versao } from "./versoes.ts";

export interface VersaoLida extends Versao {
  /** null quando esta versão não abre. */
  texto: TextoDoPdf | null;
  /** O que mudou em relação à versão anterior da lista. null quando não dá para comparar. */
  mudancas: Mudanca[] | null;
}

export interface Historico {
  versoes: VersaoLida[];
  avisos: (
    | Aviso
    | "versoes-demais"
    | "paginas-demais"
    | "texto-incompleto"
    | "versao-ilegivel"
    | "sem-texto"
  )[];
}

/** Um código de barras ou QR Code diferente do que havia na versão anterior. */
export interface CodigoTrocado {
  versao: number;
  tipo: CodigoNaPagina["tipo"];
  antes: string[];
  depois: string[];
}

export interface Analise extends Historico {
  codigosTrocados: CodigoTrocado[];
  /** As três listas abaixo tratam só da versão atual. */
  conferencias: Conferencia[];
  sobrepostos: Sobreposicao[];
  /** Linhas que estão no arquivo, mas não aparecem na página ou quase não dá para ler. */
  escondidos: Linha[];
}

/** Cada versão precisa ser desenhada, o que demora. Um boleto comum tem uma ou duas. */
const VERSOES_LIDAS = 8;

/**
 * A mais antiga entra sempre. Sem ela, bastaria salvar o boleto alterado muitas vezes, sem mudar
 * nada, para empurrar a alteração para fora do limite.
 */
function escolherVersoes(versoes: Versao[]): Versao[] {
  if (versoes.length <= VERSOES_LIDAS) return versoes;
  return [...versoes.slice(0, 1), ...versoes.slice(1 - VERSOES_LIDAS)];
}

export async function compararVersoes(bytes: Uint8Array, senha?: string): Promise<Historico> {
  const separadas = separarVersoes(bytes);
  const avisos: Historico["avisos"] = [...separadas.avisos];
  const escolhidas = escolherVersoes(separadas.versoes);
  if (escolhidas.length < separadas.versoes.length) avisos.push("versoes-demais");

  const versoes: VersaoLida[] = [];
  for (const versao of escolhidas) {
    let texto: TextoDoPdf | null = null;
    try {
      texto = await lerTexto(recuperar(bytes, versao), senha);
    } catch (erro) {
      // Sem ler o documento atual não há análise. Uma versão antiga ilegível vira só um aviso.
      if (versao === escolhidas.at(-1)) throw erro;
    }
    const anterior = versoes.at(-1)?.texto;
    versoes.push({
      ...versao,
      texto,
      mudancas: anterior && texto ? comparar(anterior.linhas, texto.linhas) : null,
    });
  }

  if (versoes.some((versao) => versao.texto === null)) avisos.push("versao-ilegivel");
  if (versoes.some((versao) => versao.texto?.incompleto)) avisos.push("texto-incompleto");
  const atual = versoes.at(-1)?.texto;
  if (atual?.linhas.length === 0) avisos.push("sem-texto");
  if (atual && atual.paginas > PAGINAS_DESENHADAS) avisos.push("paginas-demais");
  return { versoes, avisos };
}

function compararCodigos(
  versao: number,
  antes: CodigoNaPagina[],
  depois: CodigoNaPagina[],
): CodigoTrocado[] {
  const conteudos = (codigos: CodigoNaPagina[], tipo: CodigoNaPagina["tipo"]) =>
    [...new Set(codigos.filter((codigo) => codigo.tipo === tipo).map((codigo) => codigo.conteudo))].sort();
  return (["barras", "qr"] as const)
    .map((tipo) => ({ versao, tipo, antes: conteudos(antes, tipo), depois: conteudos(depois, tipo) }))
    .filter((troca) => troca.antes.join("\n") !== troca.depois.join("\n"));
}

export async function analisar(
  bytes: Uint8Array,
  leitor: LeitorDeCodigos,
  senha?: string,
): Promise<Analise> {
  const historico = await compararVersoes(bytes, senha);
  if (await temImagemGrandeDemais(bytes, PAGINAS_DESENHADAS, senha)) {
    throw new ArquivoInvalido("O arquivo tem uma imagem grande demais para um boleto. Desconfie dele.");
  }

  const codigosTrocados: CodigoTrocado[] = [];
  let codigos: CodigoNaPagina[] = [];
  let anteriorLida = false;
  for (const versao of historico.versoes) {
    if (!versao.texto) {
      anteriorLida = false;
      continue;
    }
    const daVersao = await lerCodigos(recuperar(bytes, versao), senha, leitor);
    if (anteriorLida) codigosTrocados.push(...compararCodigos(versao.numero, codigos, daVersao));
    codigos = daVersao;
    anteriorLida = true;
  }

  const linhas = historico.versoes.at(-1)?.texto?.linhas ?? [];
  const comConteudo = linhas.filter((linha) => temConteudo(linha.texto));
  const escondidos = await procurarEscondidos(bytes, comConteudo, senha);
  // A conferência usa só o que a pessoa vê. Um número escondido não pode servir de prova.
  const visiveis = linhas.filter((linha) => !escondidos.includes(linha));
  return {
    ...historico,
    codigosTrocados,
    conferencias: conferir(visiveis, codigos),
    sobrepostos: procurarSobrepostos(linhas),
    escondidos,
  };
}

/**
 * As duas versões que valem a pena ver lado a lado: a mais antiga que abriu e a atual. Assim, a
 * comparação mostra tudo o que mudou, mesmo que a alteração não seja a última gravação.
 */
export function primeiraEAtual({ versoes }: Historico): [VersaoLida, VersaoLida] | null {
  const atual = versoes.at(-1);
  const primeira = versoes.find((versao) => versao.texto !== null);
  return primeira && atual && primeira !== atual ? [primeira, atual] : null;
}
