import assert from "node:assert/strict";
import { test } from "node:test";

import { lerBarras, lerLinhaDigitavel, procurarLinhasDigitaveis } from "../src/codigos/boleto.ts";
import { compararPix, lerPix, procurarPix } from "../src/codigos/pix.ts";

// Exemplo do manual de cobrança do Santander (versão 3.6, abril de 2025).
const BARRAS = "03398204600000273719028203356661245780020101";
const LINHA = "03399.02827 03356.661243 57800.201014 8 20460000027371";

test("lê o exemplo do manual do banco", () => {
  const codigo = lerBarras(BARRAS);
  assert.equal(codigo?.banco, "033");
  assert.equal(codigo.centavos, 27371);
  assert.equal(codigo.digitosCorretos, true);
  assert.deepEqual(lerLinhaDigitavel(LINHA), { ...codigo, camposCorretos: true });
});

test("qualquer número trocado na linha digitável é percebido", () => {
  const numeros = LINHA.replace(/\D/g, "");
  for (let i = 0; i < numeros.length; i++) {
    const trocado = numeros.slice(0, i) + String((Number(numeros[i]) + 1) % 10) + numeros.slice(i + 1);
    assert.notEqual(lerLinhaDigitavel(trocado)?.digitosCorretos, true, `número ${i + 1}`);
  }
});

test("lê o vencimento antes e depois do recomeço da contagem", () => {
  const datas = (fator: string) =>
    lerBarras(`00091${fator}${"0".repeat(35)}`)?.vencimentos.map((d) => d.toISOString().slice(0, 10));
  assert.deepEqual(datas("0000"), []);
  assert.deepEqual(datas("1000"), ["2000-07-03", "2025-02-22"]);
  assert.deepEqual(datas("1002"), ["2000-07-05", "2025-02-24"]);
  assert.deepEqual(datas("9999"), ["2025-02-21", "2049-10-13"]);
});

test("não confunde outros números com um boleto", () => {
  assert.equal(lerBarras("8".padEnd(44, "0")), null);
  assert.equal(lerBarras("123"), null);
  assert.equal(lerLinhaDigitavel("0".repeat(47)), null);
  assert.equal(procurarLinhasDigitaveis("1" + LINHA.replace(/\D/g, "")).length, 0);
});

test("acha a linha digitável no meio do texto", () => {
  const achadas = procurarLinhasDigitaveis(`Banco 033-7 ${LINHA} Local de pagamento`);
  assert.deepEqual(achadas.map((codigo) => codigo.barras), [BARRAS]);
});

// Exemplo do Manual do BR Code, do Banco Central.
const PIX =
  "00020104141234567890123426580014BR.GOV.BCB.PIX0136123e4567-e12b-12d1-a456-426655440000" +
  "27300012BR.COM.OUTRO011001234567895204000053039865406123.455802BR5917NOME DO RECEBEDOR" +
  "6008BRASILIA61087007490062190515RP12345678-201980390012BR.COM.OUTRO01190123.ABCD.3456.WXYZ6304AD38";

test("lê o exemplo do manual do Banco Central", () => {
  assert.deepEqual(lerPix(PIX), {
    recebedor: "NOME DO RECEBEDOR",
    cidade: "BRASILIA",
    chave: "123e4567-e12b-12d1-a456-426655440000",
    endereco: null,
    centavos: 12345,
    conferenciaCorreta: true,
  });
});

test("percebe um Pix mudado sem refazer a conferência", () => {
  assert.equal(lerPix(PIX.replace("123.45", "923.45"))?.conferenciaCorreta, false);
});

test("lê o endereço de um Pix dinâmico", () => {
  const conta = "0014BR.GOV.BCB.PIX2522pix.exemplo.com/abc123";
  // O valor escrito no código (campo 54) deve ser ignorado: vale o que o banco buscar na internet.
  const pix = lerPix(`00020126${conta.length}${conta}52040000530398654045.005802BR5904LOJA6008CURITIBA63040000`);
  assert.equal(pix?.endereco, "pix.exemplo.com/abc123");
  assert.equal(pix.chave, null);
  assert.equal(pix.centavos, null);
});

test("recusa o que não é um Pix", () => {
  for (const texto of ["", "abc", "https://exemplo.com", "000201", "00020199", PIX.slice(0, -1), PIX.repeat(4)]) {
    assert.equal(lerPix(texto), null, texto);
  }
  assert.equal(lerPix(PIX.replace("BR.GOV.BCB.PIX", "BR.GOV.BCB.XXX")), null);
  // Um banco poderia ler estes valores de outro jeito, então não dá para dizer que o Pix está sem valor.
  for (const valor of ["123,45", "12.345"]) assert.equal(lerPix(PIX.replace("123.45", valor)), null, valor);
});

test("acha o copia e cola no meio do texto", () => {
  assert.deepEqual(procurarPix(`Pague com Pix: ${PIX} Obrigado`), [PIX]);
  // Uma chave aleatória pode ter, por acaso, o mesmo trecho que marca o fim.
  const comFalsoFim = PIX.replace("123e4567", "6304e567");
  assert.deepEqual(procurarPix(comFalsoFim), [comFalsoFim]);
});

test("mostra só o que mudou entre dois códigos Pix", () => {
  const antes = lerPix(PIX);
  assert.ok(antes);
  assert.deepEqual(compararPix(antes, antes), []);
  assert.deepEqual(compararPix(antes, { ...antes, chave: "outra", centavos: 99900 }), [
    { dado: "Chave Pix", antes: "123e4567-e12b-12d1-a456-426655440000", depois: "outra" },
    { dado: "Valor do Pix", antes: "123,45", depois: "999,00" },
  ]);
});
