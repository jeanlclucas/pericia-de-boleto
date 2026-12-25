/** Uso: npm run analisar -- arquivo.pdf [senha] */

import { readFile, stat } from "node:fs/promises";

import { analisar, type Analise } from "./analisar.ts";
import type { Mudanca } from "./comparar.ts";
import { SenhaNecessaria } from "./texto.ts";
import { ArquivoInvalido, TAMANHO_MAXIMO } from "./versoes.ts";

const AVISOS: Record<Analise["avisos"][number], string> = {
  "estrutura-danificada":
    "A estrutura do arquivo está danificada, e não deu para procurar versões anteriores.",
  "conteudo-depois-do-fim":
    "Há conteúdo depois do fim oficial do documento. Isso acontece em arquivos cortados ou mexidos.",
  "versoes-demais": "O arquivo tem muitas versões. Só as mais novas foram comparadas.",
  "texto-incompleto": "O documento é grande demais, e só o começo foi lido.",
  "versao-ilegivel": "Uma das versões anteriores não abriu e ficou fora da comparação.",
};

/** O texto vem do PDF. Caracteres de controle poderiam mudar o que o terminal mostra. */
function limpar(texto: string): string {
  return texto.replace(/[\p{Cc}\p{Cf}]/gu, "\uFFFD");
}

function descrever(mudanca: Mudanca): string {
  const antes = "antes" in mudanca ? limpar(mudanca.antes.texto) : "";
  const depois = "depois" in mudanca ? limpar(mudanca.depois.texto) : "";
  switch (mudanca.tipo) {
    case "trocado":
      return `  Trocado\n    antes:  ${antes}\n    depois: ${depois}`;
    case "movido":
      return `  Mudou de lugar: ${antes}`;
    case "removido":
      return `  Removido: ${antes}`;
    case "incluido":
      return `  Incluído: ${depois}`;
  }
}

function relatorio({ versoes, avisos }: Analise): string {
  const partes: string[] = [];
  if (versoes.length === 1 && avisos.length === 0) {
    partes.push(
      "Não há versões anteriores neste arquivo.",
      "Isso não prova que o boleto é verdadeiro: um PDF gerado de novo não guarda o que havia antes.",
    );
  } else if (versoes.length > 1) {
    partes.push(`Este arquivo guarda ${versoes.length} versões do documento.`);
  }
  for (const versao of versoes) {
    if (versao.mudancas === null) continue;
    partes.push("", `Da versão ${versao.numero - 1} para a ${versao.numero}:`);
    if (versao.temAssinatura) {
      partes.push("  Tem uma assinatura digital (a validade não foi conferida).");
    }
    if (versao.mudancas.length === 0) {
      partes.push("  O texto é o mesmo. Mudou outra coisa, como imagem, desenho ou assinatura.");
    }
    partes.push(...versao.mudancas.map(descrever));
  }
  if (avisos.length > 0) partes.push("", ...avisos.map((aviso) => `Atenção: ${AVISOS[aviso]}`));
  partes.push("", "Antes de pagar, confira no aplicativo do banco o nome de quem vai receber.");
  return partes.join("\n");
}

const [caminho, senha] = process.argv.slice(2);
if (!caminho) {
  console.error("Uso: npm run analisar -- arquivo.pdf [senha]");
  process.exit(2);
}
try {
  if ((await stat(caminho)).size > TAMANHO_MAXIMO) {
    throw new ArquivoInvalido("O arquivo passa de 20 MB.");
  }
  console.log(relatorio(await analisar(new Uint8Array(await readFile(caminho)), senha)));
} catch (erro) {
  const conhecido = erro instanceof ArquivoInvalido || erro instanceof SenhaNecessaria;
  console.error(conhecido ? erro.message : "Não consegui ler este arquivo.");
  process.exitCode = 1;
}
