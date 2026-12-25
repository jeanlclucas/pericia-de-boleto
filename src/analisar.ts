/**
 * Junta as partes. Primeiro compara cada versão com a anterior. Depois confere se os códigos e o
 * texto da versão atual contam a mesma história.
 */

import { comparar, type Mudanca } from "./comparar.ts";
import { conferir, type Conferencia } from "./conferir.ts";
import { lerCodigos, type LeitorDeCodigos } from "./imagens.ts";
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

export interface Analise extends Historico {
  /** As duas listas tratam só da versão atual. */
  conferencias: Conferencia[];
  sobrepostos: Sobreposicao[];
}

/** Só o texto das versões mais novas é lido. Um boleto comum tem uma ou duas. */
const VERSOES_LIDAS = 20;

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

export async function analisar(
  bytes: Uint8Array,
  leitor: LeitorDeCodigos,
  senha?: string,
): Promise<Analise> {
  const historico = await compararVersoes(bytes, senha);
  const linhas = historico.versoes.at(-1)?.texto?.linhas ?? [];
  const codigos = await lerCodigos(bytes, senha, leitor);
  return {
    ...historico,
    conferencias: conferir(linhas, codigos),
    sobrepostos: procurarSobrepostos(linhas),
  };
}
