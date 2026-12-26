import assert from "node:assert/strict";
import { test } from "node:test";

import { analisarComLimite } from "../src/limite-node.ts";
import { bytesDe, exemplo, pdfCom } from "./apoio.ts";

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
