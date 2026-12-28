import assert from "node:assert/strict";
import { test } from "node:test";

import { lerDicionario, lerPosicao } from "../src/dicionario.ts";

function anterior(texto: string): number | null | undefined {
  const dicionario = lerDicionario(texto, 0);
  assert.ok(dicionario, texto);
  return lerPosicao(dicionario, "Prev");
}

test("lê os valores do primeiro nível", () => {
  const dicionario = lerDicionario("<</Size 10/Root 1 0 R/ID[<aa><bb>]/Prev 123>>", 0);
  assert.deepEqual(
    [...(dicionario?.valores ?? [])],
    [["Size", "10"], ["Root", "1 0 R"], ["ID", "[ <aa> <bb> ]"], ["Prev", "123"]],
  );
});

test("não confunde o que está dentro de strings, comentários e dicionários internos", () => {
  assert.equal(anterior("<< /Nota (abre \\( /Prev 9 (dentro) >>) /Prev 1 >>"), 1);
  assert.equal(anterior("<< % /Prev 9 >>\n/Prev 2 >>"), 2);
  assert.equal(anterior("<< /Info << /Prev 9 >> /Prev 3 >>"), 3);
  assert.equal(anterior("<< /Info << /Prev 9 >> >>"), undefined);
});

test("aceita um nome como valor", () => {
  assert.equal(lerDicionario("<</Type/XRef/Prev 4>>", 0)?.valores.get("Type"), "/XRef");
});

test("devolve null quando o dicionário não termina", () => {
  for (const texto of ["", "<<", "<< /A", "<< /A (sem fim", "<< /A <12", "<< /A ] >>", "abc"]) {
    assert.equal(lerDicionario(texto, 0), null, texto);
  }
});

test("entende a posição como o pdf.js, seja qual for a escrita", () => {
  for (const escrita of ["/Prev 123", "/Prev +123", "/Prev 123.", "/Prev 123.0", "/Prev 123 0 R", "/#50r#65v 123"]) {
    assert.equal(anterior(`<< ${escrita} >>`), 123, escrita);
  }
});

test("separa uma posição que falta de uma que não dá para entender", () => {
  assert.equal(anterior("<< /Size 1 >>"), undefined);
  for (const valor of ["-5", "1.5", "+ 7", "[7]", "99999999999999999999", "/Nome"]) {
    assert.equal(anterior(`<< /Prev ${valor} >>`), null, valor);
  }
});
