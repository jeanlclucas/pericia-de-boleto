/**
 * Faz a análise fora da página, em um Web Worker.
 *
 * Assim, a tela não congela, e um arquivo feito para travar pode ser interrompido. O worker também
 * não tem acesso ao conteúdo da página.
 */

// O pdf.js abriria outro worker para ler o arquivo. Com esta parte já carregada, ele usa este mesmo.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import enderecoDoZxing from "zxing-wasm/reader/zxing_reader.wasm?url";

import { analisar } from "../src/analisar.ts";
import type { LeitorDeCodigos } from "../src/imagens.ts";
import { desenharAtual, desenharComparacao } from "../src/paginas.ts";
import { configurarPdf, SenhaNecessaria } from "../src/texto.ts";
import { ArquivoInvalido } from "../src/versoes.ts";
import type { Pedido, Resposta } from "./mensagens.ts";

/** O pdf.js cria telas com `document`, que não existe em um worker. Só esta parte faz falta. */
const documentoMinimo = { createElement: () => new OffscreenCanvas(1, 1) };

/** Filtros de cor também dependem de `document`. Sem eles, algumas imagens raras mudam de tom. */
class SemFiltros {
  addFilter = () => "none";
  addHCMFilter = () => "none";
  addAlphaFilter = () => "none";
  addLuminosityFilter = () => "none";
  addKnockoutFilter = () => "none";
  addHighlightHCMFilter = () => "none";
  addSelectionHCMFilter = () => "none";
  addSelectionFilter = () => "none";
  createSelectionStyle = () => null;
  destroy = () => undefined;
}

class Fontes {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    if (kind !== "standardFontDataUrl") throw new Error(`Arquivo não disponível: ${filename}`);
    const resposta = await fetch(`${pastaDasFontes}${encodeURIComponent(filename)}`);
    if (!resposta.ok) throw new Error(`Fonte não encontrada: ${filename}`);
    return new Uint8Array(await resposta.arrayBuffer());
  }
}

let pastaDasFontes = "";
prepareZXingModule({ overrides: { locateFile: () => enderecoDoZxing } });

const leitor: LeitorDeCodigos = async (imagem) => {
  const achados = await readBarcodes(imagem, { formats: ["ITF", "QRCode"], tryHarder: true });
  return achados
    .filter((achado) => achado.isValid)
    .map((achado) => ({ tipo: achado.format === "QRCode" ? "qr" : "barras", conteudo: achado.text }));
};

async function responder(pedido: Pedido): Promise<Resposta> {
  pastaDasFontes = pedido.pastaDasFontes;
  configurarPdf({
    ownerDocument: documentoMinimo as unknown as HTMLDocument,
    FilterFactory: SemFiltros,
    BinaryDataFactory: Fontes,
    standardFontDataUrl: pastaDasFontes,
    useWorkerFetch: false,
    disableFontFace: true,
  });
  const { bytes, senha } = pedido;
  try {
    const analise = await analisar(bytes, leitor, senha);
    // A comparação mostra a última mudança, porque é ela que vale no documento atual.
    const [anterior, atual] = analise.versoes.slice(-2);
    const paginas =
      anterior?.texto && atual
        ? await desenharComparacao(bytes, anterior, atual, senha)
        : await desenharAtual(bytes, analise.sobrepostos, senha);
    return { tipo: "pronto", analise, paginas };
  } catch (erro) {
    console.error(erro);
    if (erro instanceof SenhaNecessaria) return { tipo: "senha", errada: erro.senhaErrada };
    const mensagem = erro instanceof ArquivoInvalido ? erro.message : "Não consegui ler este arquivo.";
    return { tipo: "erro", mensagem };
  }
}

self.addEventListener("message", (evento: MessageEvent<Pedido>) => {
  void responder(evento.data).then((resposta) => {
    self.postMessage(resposta);
  });
});
