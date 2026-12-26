/** O que a página e o worker dizem um ao outro. */

import type { Analise } from "../src/analisar.ts";
import type { PaginaDesenhada } from "../src/paginas.ts";

export interface Pedido {
  bytes: Uint8Array;
  senha: string | undefined;
  pastaDasFontes: string;
}

export type Resposta =
  | { tipo: "pronto"; analise: Analise; paginas: PaginaDesenhada[] }
  | { tipo: "senha"; errada: boolean }
  | { tipo: "erro"; mensagem: string };
