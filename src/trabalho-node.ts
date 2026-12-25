/** Faz a análise em um processo separado. Veja limite-node.ts. */

import { analisar } from "./analisar.ts";
import { leitorNode } from "./leitor-node.ts";
import type { Pedido, Resposta } from "./limite-node.ts";
import { SenhaNecessaria } from "./texto.ts";
import { ArquivoInvalido } from "./versoes.ts";

async function responder({ bytes, senha }: Pedido): Promise<Resposta> {
  try {
    return { analise: await analisar(bytes, leitorNode, senha) };
  } catch (erro) {
    const conhecido = erro instanceof ArquivoInvalido || erro instanceof SenhaNecessaria;
    return { erro: conhecido ? erro.message : "Não consegui ler este arquivo." };
  }
}

process.once("message", (pedido) => {
  void responder(pedido as Pedido).then((resposta) => process.send?.(resposta));
});
