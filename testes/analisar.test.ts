import assert from "node:assert/strict";
import { test } from "node:test";

import { compararVersoes } from "../src/analisar.ts";
import { comparar, type Mudanca } from "../src/comparar.ts";
import { SenhaNecessaria, type Linha } from "../src/texto.ts";
import { ArquivoInvalido } from "../src/versoes.ts";
import { bytesDe, exemplo, textoDe } from "./apoio.ts";

function resumir(mudancas: Mudanca[] | null | undefined) {
  return mudancas?.map((mudanca) => [
    mudanca.tipo,
    "antes" in mudanca ? mudanca.antes.texto : null,
    "depois" in mudanca ? mudanca.depois.texto : null,
  ]);
}

const TROCA_DA_LINHA = [
  "trocado",
  "00091.11113 11111.111115 11111.111115 8 16920000015000",
  "00099.99996 99999.999990 99999.999990 3 16920000015000",
];

test("mostra só o que foi trocado no boleto", async () => {
  for (const nome of ["alterado", "comprimido-e-alterado", "linearizado-e-alterado"]) {
    const { versoes, avisos } = await compararVersoes(exemplo(nome));
    assert.deepEqual(versoes.map((versao) => resumir(versao.mudancas)), [undefined, [TROCA_DA_LINHA]], nome);
    assert.deepEqual(avisos, []);
  }
});

test("compara cada versão com a anterior", async () => {
  const { versoes } = await compararVersoes(exemplo("alterado-duas-vezes"));
  assert.deepEqual(
    versoes.map((versao) => resumir(versao.mudancas)),
    [undefined, [TROCA_DA_LINHA], [["trocado", "R$ 150,00", "R$ 950,00"]]],
  );
});

test("uma assinatura digital não muda o texto", async () => {
  const { versoes } = await compararVersoes(exemplo("assinado"));
  assert.deepEqual(versoes[1]?.mudancas, []);
});

test("mostra o texto de uma anotação colocada por cima", async () => {
  const { versoes } = await compararVersoes(exemplo("anotado"));
  assert.deepEqual(resumir(versoes[1]?.mudancas), [["incluido", null, "pago"]]);
});

test("limite conhecido: um PDF gravado de novo não guarda a versão anterior", async () => {
  const { versoes } = await compararVersoes(exemplo("alterado-e-regravado"));
  assert.equal(versoes.length, 1);
  assert.ok(versoes[0]?.texto?.linhas.some((linha) => linha.texto === TROCA_DA_LINHA[2]));
});

test("pede a senha, recusa a errada e abre com a certa", async () => {
  await assert.rejects(compararVersoes(exemplo("com-senha")), (erro) => erro instanceof SenhaNecessaria && !erro.senhaErrada);
  await assert.rejects(compararVersoes(exemplo("com-senha"), "54321"), (erro) => erro instanceof SenhaNecessaria && erro.senhaErrada);
  const { versoes } = await compararVersoes(exemplo("com-senha"), "12345");
  assert.ok(versoes[0]?.texto?.linhas.some((linha) => linha.texto === "Ana Exemplo"));
});

test("uma versão antiga ilegível vira aviso e não impede a análise", async () => {
  const texto = textoDe(exemplo("alterado"));
  const estragado = texto.replace(/\/Root \d/, "/Root 0");
  assert.notEqual(estragado, texto);
  const { versoes, avisos } = await compararVersoes(bytesDe(estragado));
  assert.deepEqual(avisos, ["versao-ilegivel"]);
  assert.equal(versoes[0]?.texto, null);
  assert.ok(versoes[1]?.texto);
  assert.equal(versoes[1].mudancas, null);
});

test("não muda os bytes recebidos", async () => {
  const bytes = exemplo("alterado");
  await compararVersoes(bytes);
  assert.deepEqual(bytes, exemplo("alterado"));
});

test("arquivos estragados ao acaso terminam em resultado ou em erro, sem travar", { timeout: 60_000 }, async () => {
  // Sorteio com semente fixa: se um caso falhar, ele se repete na próxima vez.
  let semente = 2027;
  const sortear = (limite: number) => {
    semente = (semente * 48271) % 2147483647;
    return semente % limite;
  };
  let lidos = 0;
  for (let i = 0; i < 400; i++) {
    let bytes = exemplo(["alterado", "comprimido-e-alterado", "assinado", "linearizado"][i % 4] ?? "original");
    for (let j = 0; j <= sortear(12); j++) bytes[sortear(bytes.length)] = sortear(256);
    if (i % 5 === 0) bytes = bytes.slice(0, sortear(bytes.length));
    try {
      const { versoes } = await compararVersoes(bytes);
      assert.ok(versoes.length >= 1);
      lidos++;
    } catch (erro) {
      if (erro instanceof assert.AssertionError) throw erro;
      const nome = erro instanceof Error ? erro.name : "";
      const esperado = erro instanceof ArquivoInvalido || erro instanceof SenhaNecessaria || /PDF|Exception/.test(nome);
      assert.ok(esperado, `caso ${i}: ${String(erro)}`);
    }
  }
  assert.ok(lidos > 100, `só ${lidos} arquivos foram lidos`);
});

const linha = (texto: string, x: number, y: number, pagina = 1): Linha => ({
  ...{ texto, x, y, pagina },
  ...{ largura: 50, altura: 10, ordem: 0 },
});

test("dois valores invertidos de lugar aparecem como duas trocas", () => {
  const antes = [linha("100", 10, 50), linha("900", 10, 20)];
  const depois = [linha("900", 10, 50), linha("100", 10, 20)];
  assert.deepEqual(resumir(comparar(antes, depois)), [["trocado", "100", "900"], ["trocado", "900", "100"]]);
});

test("separa o que foi movido, removido e incluído", () => {
  const antes = [linha("fica", 10, 90), linha("anda", 10, 50), linha("some", 10, 20)];
  const depois = [linha("fica", 11, 90), linha("anda", 200, 50), linha("novo", 300, 5)];
  assert.deepEqual(resumir(comparar(antes, depois)), [
    ["movido", "anda", "anda"],
    ["removido", "some", null],
    ["incluido", null, "novo"],
  ]);
});

test("não mistura páginas diferentes", () => {
  const mudancas = comparar([linha("a", 10, 10, 1)], [linha("a", 10, 10, 2)]);
  assert.deepEqual(mudancas.map((m) => [m.tipo, m.pagina]), [["removido", 1], ["incluido", 2]]);
});
