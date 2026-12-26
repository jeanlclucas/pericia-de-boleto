/**
 * Junta as partes. Primeiro compara cada versão com a anterior. Depois confere se os códigos e o
 * texto da versão atual contam a mesma história.
 */

import { comparar, type Mudanca } from "./comparar.ts";
import { conferir, type Conferencia } from "./conferir.ts";
import { lerCodigos, type CodigoNaPagina, type LeitorDeCodigos } from "./imagens.ts";
import { procurarSobrepostos, type Sobreposicao } from "./sobrepostos.ts";
import { lerTexto, type TextoDoPdf } from "./texto.ts";
import { recuperar, separarVersoes, type Aviso, type Versao } from "./versoes.ts";

export interface VersaoLida extends Versao {
  /** null quando esta versão não abre. */
  texto: TextoDoPdf | null;
  /** O que mudou em relação à versão anterior. null na primeira e quando não dá para comparar. */
  mudancas: Mudanca[] | null;
}

export interface Historico {
  versoes: VersaoLida[];
  avisos: (Aviso | "versoes-demais" | "texto-incompleto" | "versao-ilegivel" | "sem-texto")[];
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
  /** As duas listas abaixo tratam só da versão atual. */
  conferencias: Conferencia[];
  sobrepostos: Sobreposicao[];
}

/** Só o texto das versões mais novas é lido. Um boleto comum tem uma ou duas. */
const VERSOES_LIDAS = 20;
/** Ler códigos exige desenhar a página, o que demora mais do que ler o texto. */
const VERSOES_COM_CODIGOS = 4;

export async function compararVersoes(bytes: Uint8Array, senha?: string): Promise<Historico> {
  const separadas = separarVersoes(bytes);
  const avisos: Historico["avisos"] = [...separadas.avisos];
  const recentes = separadas.versoes.slice(-VERSOES_LIDAS);
  if (recentes.length < separadas.versoes.length) avisos.push("versoes-demais");

  const versoes: VersaoLida[] = [];
  for (const versao of recentes) {
    let texto: TextoDoPdf | null = null;
    try {
      texto = await lerTexto(recuperar(bytes, versao), senha);
    } catch (erro) {
      // Sem ler o documento atual não há análise. Uma versão antiga ilegível vira só um aviso.
      if (versao === recentes.at(-1)) throw erro;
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
  if (versoes.at(-1)?.texto?.linhas.length === 0) avisos.push("sem-texto");
  return { versoes, avisos };
}

function compararCodigos(
  versao: number,
  antes: CodigoNaPagina[],
  depois: CodigoNaPagina[],
): CodigoTrocado[] {
  const conteudos = (codigos: CodigoNaPagina[], tipo: CodigoNaPagina["tipo"]) =>
    codigos.filter((codigo) => codigo.tipo === tipo).map((codigo) => codigo.conteudo).sort();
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

  const codigosTrocados: CodigoTrocado[] = [];
  let codigos: CodigoNaPagina[] = [];
  let anteriorLida = false;
  for (const versao of historico.versoes.slice(-VERSOES_COM_CODIGOS)) {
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
  return {
    ...historico,
    codigosTrocados,
    conferencias: conferir(linhas, codigos),
    sobrepostos: procurarSobrepostos(linhas),
  };
}
