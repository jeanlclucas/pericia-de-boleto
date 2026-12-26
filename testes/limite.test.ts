import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { analisarComLimite } from "../src/limite-node.ts";
import { resumir } from "../src/resumo.ts";
import { bytesDe, comprimido, exemplo, pdfCom } from "./apoio.ts";

test("analisa um arquivo normal", async () => {
  const resposta = await analisarComLimite({ bytes: exemplo("com-senha"), senha: "12345" });
  assert.ok("analise" in resposta);
  assert.equal(resposta.analise.conferencias.length, 7);
});

test("explica o erro para a pessoa", async () => {
  const comSenha = await analisarComLimite({ bytes: exemplo("com-senha"), senha: undefined });
  assert.deepEqual(comSenha, { erro: "Este PDF precisa de senha." });
  const texto = await analisarComLimite({ bytes: bytesDe("oi"), senha: undefined });
  assert.deepEqual(texto, { erro: "Este arquivo não é um PDF." });
});

const formulario = (dentro: string, chama?: number) =>
  comprimido(
    dentro,
    `/Type /XObject /Subtype /Form /BBox [0 0 9 9] ${chama ? `/Resources << /XObject << /X ${chama} 0 R >> >>` : ""}`,
  );

/** Cada arquivo tenta gastar tempo ou memória de um jeito. Todos são pequenos. */
const ARMADILHAS: Record<string, () => Uint8Array> = {
  "milhões de comandos": () => pdfCom("q ".repeat(5_000_000)),
  "300 MB de espaços em poucos KB": () => pdfCom(" ".repeat(300_000_000)),
  "página de 350 mil quilômetros": () =>
    pdfCom("BT /F 12 Tf 9 9 Td (oi) Tj ET", { atributos: "/MediaBox [0 0 1000000000000 1000000000000]" }),
  "página sem tamanho": () => pdfCom("0 0 9 9 re f", { atributos: "/MediaBox [0 0 0 0]" }),
  "imagem que diz ter 3,6 bilhões de pontos": () =>
    pdfCom("500 0 0 500 0 0 cm /X Do", {
      recursos: "/XObject << /X 5 0 R >>",
      extras: [
        comprimido(
          "0",
          "/Type /XObject /Subtype /Image /Width 60000 /Height 60000 /ColorSpace /DeviceRGB /BitsPerComponent 8",
        ),
      ],
    }),
  "desenho que chama a si mesmo": () =>
    pdfCom("/X Do", { recursos: "/XObject << /X 5 0 R >>", extras: [formulario("/X Do", 5)] }),
  "desenhos dentro de desenhos, 10 bilhões no total": () =>
    pdfCom("/X Do", {
      recursos: "/XObject << /X 5 0 R >>",
      extras: Array.from({ length: 11 }, (_, i) =>
        i < 10 ? formulario("/X Do ".repeat(10), i + 6) : formulario("0 0 1 1 re f"),
      ),
    }),
  "listas dentro de listas": () => pdfCom("[".repeat(2_000_000)),
  "texto com 3 milhões de letras": () => pdfCom(`BT /F 1 Tf 9 9 Td (${"0".repeat(3_000_000)}) Tj ET`),
};

describe("arquivos feitos para travar", { concurrency: 3 }, () => {
  for (const [nome, criar] of Object.entries(ARMADILHAS)) {
    test(`não trava com ${nome}`, async () => {
      const bytes = criar();
      assert.ok(bytes.length < 500_000, `${bytes.length} bytes`);
      const inicio = Date.now();
      const resposta = await analisarComLimite({ bytes, senha: undefined }, 4);
      assert.ok(Date.now() - inicio < 9000);
      if (nome.startsWith("imagem")) {
        assert.ok("erro" in resposta && resposta.erro.includes("imagem grande demais"));
      } else if ("erro" in resposta) {
        assert.match(resposta.erro, /Desconfie/);
      } else {
        assert.notEqual(resumir(resposta.analise).nivel, "neutro");
        assert.ok(resposta.analise.versoes[0]?.texto?.linhas.every(({ texto }) => texto.length <= 2000));
      }
    });
  }
});
