/** Uso: npm run analisar -- arquivo.pdf [senha] */

import { readFile, stat } from "node:fs/promises";

import type { Analise } from "./analisar.ts";
import type { Mudanca } from "./comparar.ts";
import type { Situacao } from "./conferir.ts";
import { analisarComLimite, type Resposta } from "./limite-node.ts";
import { AVISOS } from "./resumo.ts";
import { TAMANHO_MAXIMO } from "./versoes.ts";

const SITUACOES: Record<Situacao, string> = {
  confere: "confere",
  diverge: "DIVERGE",
  atencao: "atenção",
  ausente: "não deu para conferir",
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

function relatorio(analise: Analise): string {
  const { versoes, codigosTrocados, conferencias, sobrepostos, escondidos, avisos } = analise;
  const partes: string[] = [];
  const semRastro = !avisos.includes("estrutura-danificada") && !avisos.includes("versao-sem-marca");
  if (versoes.length === 1 && semRastro) {
    partes.push(
      "Não há versões anteriores neste arquivo.",
      "Isso não prova que o boleto é verdadeiro: um PDF gerado de novo não guarda o que havia antes.",
    );
  } else if (versoes.length > 1) {
    partes.push(`Este arquivo guarda ${versoes.at(-1)?.numero ?? 1} versões do documento.`);
  }
  for (const [i, versao] of versoes.entries()) {
    if (versao.mudancas === null) continue;
    partes.push("", `Da versão ${versoes[i - 1]?.numero ?? 1} para a ${versao.numero}:`);
    if (versao.temAssinatura) {
      partes.push("  Tem uma assinatura digital (a validade não foi conferida).");
    }
    partes.push(...versao.mudancas.map(descrever));
    const trocados = codigosTrocados.filter((troca) => troca.versao === versao.numero);
    for (const { tipo, antes, depois } of trocados) {
      partes.push(`  ${tipo === "qr" ? "QR Code" : "Código de barras"} trocado`);
      partes.push(`    antes:  ${limpar(antes.join(", ")) || "nenhum"}`);
      partes.push(`    depois: ${limpar(depois.join(", ")) || "nenhum"}`);
    }
    if (versao.mudancas.length === 0 && trocados.length === 0) {
      partes.push("  O texto e os códigos são os mesmos. Mudou outra coisa, como imagem ou assinatura.");
    }
  }
  for (const { porBaixo, porCima } of sobrepostos) {
    partes.push("", "Há um texto escrito em cima de outro:");
    partes.push(`    por baixo: ${limpar(porBaixo.texto)}`, `    por cima:  ${limpar(porCima.texto)}`);
  }
  if (escondidos.length > 0) {
    partes.push("", "Há texto que não aparece ou quase não dá para ler:");
    partes.push(...escondidos.slice(0, 50).map((linha) => `    ${limpar(linha.texto)}`));
  }
  partes.push("", "Conferência do documento atual:");
  for (const { assunto, situacao, detalhe } of conferencias) {
    partes.push(`  ${assunto}: ${SITUACOES[situacao]}. ${limpar(detalhe)}`);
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

async function ler(arquivo: string): Promise<Resposta> {
  try {
    if ((await stat(arquivo)).size > TAMANHO_MAXIMO) return { erro: "O arquivo passa de 20 MB." };
    return await analisarComLimite({ bytes: new Uint8Array(await readFile(arquivo)), senha });
  } catch {
    return { erro: "Não consegui abrir este arquivo. Confira o caminho." };
  }
}

const resposta = await ler(caminho);
if ("erro" in resposta) {
  console.error(resposta.erro);
  process.exitCode = 1;
} else {
  console.log(relatorio(resposta.analise));
}
