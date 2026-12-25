import assert from "node:assert/strict";
import { test } from "node:test";

import { ArquivoInvalido, recuperar, separarVersoes } from "../src/versoes.ts";
import { bytesDe, exemplo, juntar, textoDe } from "./apoio.ts";

function quantas(bytes: Uint8Array): number {
  return separarVersoes(bytes).versoes.length;
}

function primeira(bytes: Uint8Array): Uint8Array {
  const [versao] = separarVersoes(bytes).versoes;
  assert.ok(versao);
  return recuperar(bytes, versao);
}

test("recupera o arquivo original, byte por byte", () => {
  for (const [alterado, original] of [
    ["alterado", "original"],
    ["alterado-duas-vezes", "original"],
    ["comprimido-e-alterado", "comprimido"],
    ["linearizado-e-alterado", "linearizado"],
    ["assinado", "original"],
    ["anotado", "original"],
  ] as const) {
    assert.deepEqual(primeira(exemplo(alterado)), exemplo(original), alterado);
  }
});

test("conta cada alteração como uma versão", () => {
  assert.equal(quantas(exemplo("alterado")), 2);
  assert.equal(quantas(exemplo("alterado-duas-vezes")), 3);
});

test("não acusa um PDF que nunca foi alterado", () => {
  for (const nome of ["original", "comprimido", "linearizado", "com-senha"]) {
    assert.deepEqual(separarVersoes(exemplo(nome)).avisos, [], nome);
    assert.equal(quantas(exemplo(nome)), 1, nome);
  }
});

test("o PDF linearizado tem duas marcas de fim, mas uma versão", () => {
  const linearizado = exemplo("linearizado");
  assert.equal(textoDe(linearizado).split("%%EOF").length - 1, 2);
  assert.equal(quantas(linearizado), 1);
});

test("não corta um linearizado na primeira marca, mesmo com a posição preenchida", () => {
  // Costuma vir "startxref 0" ali. Para não mudar as posições, o número novo ocupa espaços vazios.
  const texto = textoDe(exemplo("linearizado-e-alterado"));
  const posicao = /startxref\n([1-9]\d*)\n/.exec(texto)?.[1];
  assert.ok(posicao);
  const semEspaco = texto
    .replace(new RegExp(`(/Prev \\d+) {${posicao.length - 1}}`), "$1")
    .replace("startxref\n0\n", `startxref\n${posicao}\n`);
  assert.equal(semEspaco.length, texto.length);
  assert.notEqual(semEspaco, texto);
  const { versoes } = separarVersoes(bytesDe(semEspaco));
  assert.deepEqual(versoes.map((versao) => versao.tamanho), [exemplo("linearizado").length, texto.length]);
});

test("marca só a versão que traz assinatura", () => {
  const { versoes } = separarVersoes(exemplo("assinado"));
  assert.deepEqual(versoes.map((versao) => versao.temAssinatura), [false, true]);
});

test("acha a versão antiga mesmo quando a nova não aponta para ela", () => {
  const texto = textoDe(exemplo("alterado"));
  const semLigacao = texto.replace(/\/Prev \d+/, (achado) => " ".repeat(achado.length));
  assert.notEqual(semLigacao, texto);
  assert.equal(quantas(bytesDe(semLigacao)), 2);
});

test("ignora uma marca de fim falsa escrita no meio do arquivo", () => {
  const texto = textoDe(exemplo("original"));
  const falso = texto.replace("startxref", "% startxref 5 %%EOF\nstartxref");
  const { versoes, avisos } = separarVersoes(bytesDe(falso));
  assert.equal(versoes.length, 1);
  assert.deepEqual(avisos, []);
});

test("aceita lixo antes do cabeçalho", () => {
  assert.equal(quantas(juntar(bytesDe("lixo\n"), exemplo("alterado"))), 2);
});

test("avisa quando há conteúdo depois do fim", () => {
  const { versoes, avisos } = separarVersoes(juntar(exemplo("original"), bytesDe("9 0 obj << >> endobj")));
  assert.deepEqual(avisos, ["conteudo-depois-do-fim"]);
  assert.equal(versoes.length, 2);
});

test("repetir a marca de fim não cria uma versão com índice próprio", () => {
  const original = exemplo("original");
  const marca = /startxref\s+\d+\s+%%EOF\s*$/.exec(textoDe(original))?.[0];
  assert.ok(marca);
  assert.deepEqual(separarVersoes(juntar(original, bytesDe(marca))).avisos, ["conteudo-depois-do-fim"]);
});

test("espaços e linhas em branco no fim não contam como alteração", () => {
  const { versoes, avisos } = separarVersoes(juntar(exemplo("original"), bytesDe("\r\n\0 \n")));
  assert.deepEqual(avisos, []);
  assert.equal(versoes.length, 1);
});

test("avisa quando a estrutura está danificada", () => {
  const cortado = exemplo("original").slice(0, 1200);
  assert.deepEqual(separarVersoes(cortado).avisos, ["estrutura-danificada"]);
});

test("recusa o que não é PDF", () => {
  assert.throws(() => separarVersoes(bytesDe("<html></html>")), ArquivoInvalido);
  assert.throws(() => separarVersoes(new Uint8Array()), ArquivoInvalido);
});

test("recusa arquivos grandes demais", () => {
  assert.throws(() => separarVersoes(new Uint8Array(20 * 1024 * 1024 + 1)), /20 MB/);
});

test("índices que apontam um para o outro não travam a leitura", () => {
  const cabeca = "%PDF-1.4\n";
  const tabela = (anterior: number) =>
    `xref\n0 0\ntrailer << /Prev ${String(anterior).padStart(4, "0")} >>\n`;
  const segunda = cabeca.length + tabela(0).length;
  const texto = `${cabeca}${tabela(segunda)}${tabela(cabeca.length)}startxref\n${segunda}\n%%EOF`;
  assert.deepEqual(separarVersoes(bytesDe(texto)).avisos, ["estrutura-danificada"]);
});

test("recusa milhares de marcas de fim", () => {
  const texto = "%PDF-1.4\n" + "startxref\n1\n%%EOF\n".repeat(100_000);
  assert.throws(() => separarVersoes(bytesDe(texto)), /marcas de fim demais/);
});

test("arquivos de 15 MB feitos para travar terminam em poucos segundos", { timeout: 20_000 }, () => {
  const marcas = Array.from({ length: 499 }, (_, i) => `startxref\n${20 + i * 11}\n%%EOF\n`).join("");
  const enchimentos = {
    espacos: " ".repeat(15_000_000),
    parenteses: "1 0 obj <<(".repeat(1_360_000),
    dicionarios: "1 0 obj <<\n".repeat(1_360_000),
    tabela: "xref\n0 1 \n".repeat(1_500_000),
  };
  for (const [nome, enchimento] of Object.entries(enchimentos)) {
    const { avisos } = separarVersoes(bytesDe(`%PDF-1.4\n${enchimento}\n${marcas}`));
    assert.deepEqual(avisos, ["estrutura-danificada"], nome);
  }
});
