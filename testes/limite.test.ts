import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";

import { analisarComLimite } from "../src/limite-node.ts";
import { bytesDe, exemplo, juntar } from "./apoio.ts";

/** Um PDF de uma página com o desenho recebido. */
function pdfCom(desenho: string): Uint8Array {
  const conteudo = deflateSync(desenho);
  const objetos = [
    bytesDe("<< /Type /Catalog /Pages 2 0 R >>"),
    bytesDe("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    bytesDe("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>"),
    juntar(
      bytesDe(`<< /Length ${conteudo.length} /Filter /FlateDecode >>\nstream\n`),
      new Uint8Array(conteudo),
      bytesDe("\nendstream"),
    ),
  ];
  let pdf = bytesDe("%PDF-1.4\n");
  let tabela = "0000000000 65535 f \n";
  objetos.forEach((objeto, i) => {
    tabela += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf = juntar(pdf, bytesDe(`${i + 1} 0 obj\n`), objeto, bytesDe("\nendobj\n"));
  });
  const fim = `xref\n0 5\n${tabela}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  return juntar(pdf, bytesDe(fim));
}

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

test("interrompe um PDF pequeno feito para travar", async () => {
  const bytes = pdfCom("q ".repeat(5_000_000));
  assert.ok(bytes.length < 20_000);
  const inicio = Date.now();
  const resposta = await analisarComLimite({ bytes, senha: undefined }, 2);
  assert.ok("erro" in resposta);
  assert.match(resposta.erro, /Desconfie/);
  assert.ok(Date.now() - inicio < 10_000);
});
