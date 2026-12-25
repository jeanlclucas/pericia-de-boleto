/** Junta as partes: separa as versões, lê o texto de cada uma e compara cada versão com a anterior. */

import { comparar, type Mudanca } from "./comparar.ts";
import { lerTexto, type TextoDoPdf } from "./texto.ts";
import { recuperar, separarVersoes, type Aviso, type Versao } from "./versoes.ts";

export interface VersaoLida extends Versao {
  /** null quando esta versão não abre. */
  texto: TextoDoPdf | null;
  /** O que mudou em relação à versão anterior. null na primeira e quando não dá para comparar. */
  mudancas: Mudanca[] | null;
}

export interface Analise {
  versoes: VersaoLida[];
  avisos: (Aviso | "versoes-demais" | "texto-incompleto" | "versao-ilegivel")[];
}

/** Só o texto das versões mais novas é lido. Um boleto comum tem uma ou duas. */
const VERSOES_LIDAS = 20;

export async function analisar(bytes: Uint8Array, senha?: string): Promise<Analise> {
  const separadas = separarVersoes(bytes);
  const avisos: Analise["avisos"] = [...separadas.avisos];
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
  return { versoes, avisos };
}
