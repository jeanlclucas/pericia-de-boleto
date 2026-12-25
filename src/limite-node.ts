/**
 * Analisa o arquivo com limite de tempo e de memória.
 *
 * Um PDF de 4 KB pode mandar o programa fazer milhões de desenhos. Não há como prever todos os
 * truques, então a análise roda em outro processo, que é encerrado se demorar demais.
 */

import { fork } from "node:child_process";

import type { Analise } from "./analisar.ts";

export interface Pedido {
  bytes: Uint8Array;
  senha: string | undefined;
}

/** O erro traz uma mensagem que já pode ser mostrada para a pessoa. */
export type Resposta = { analise: Analise } | { erro: string };

export function analisarComLimite(pedido: Pedido, segundos = 20): Promise<Resposta> {
  return new Promise((resolver) => {
    const processo = fork(new URL("./trabalho-node.ts", import.meta.url), {
      serialization: "advanced",
      execArgv: ["--max-old-space-size=1024"],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const terminar = (resposta: Resposta) => {
      clearTimeout(relogio);
      resolver(resposta);
      processo.kill("SIGKILL");
    };
    const relogio = setTimeout(() => {
      terminar({ erro: "A análise demorou demais e foi interrompida. Desconfie deste arquivo." });
    }, segundos * 1000);
    processo.once("message", (resposta) => terminar(resposta as Resposta));
    // Depois de uma resposta, estas chamadas não têm efeito: a promessa só aceita a primeira.
    processo.once("error", () => terminar({ erro: "Não consegui iniciar a análise." }));
    processo.once("exit", () => {
      terminar({ erro: "Este arquivo travou a leitura. Desconfie dele." });
    });
    processo.send(pedido);
  });
}
