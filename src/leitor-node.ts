/** Leitor de códigos para o terminal, com o zxing. */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

import type { LeitorDeCodigos } from "./imagens.ts";

// Por padrão, o zxing-wasm baixa uma parte dele da internet. Aqui ela vem da pasta do projeto.
const caminho = createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm");
prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(readFileSync(caminho)).buffer } });

export const leitorNode: LeitorDeCodigos = async (imagem) => {
  const achados = await readBarcodes(imagem, { formats: ["ITF", "QRCode"], tryHarder: true });
  return achados
    .filter((achado) => achado.isValid)
    .map((achado) => ({ tipo: achado.format === "QRCode" ? "qr" : "barras", conteudo: achado.text }));
};
