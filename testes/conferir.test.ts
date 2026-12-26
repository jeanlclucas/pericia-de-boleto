import assert from "node:assert/strict";
import { test } from "node:test";

import { analisar } from "../src/analisar.ts";
import { conferir, emReais } from "../src/conferir.ts";
import { leitorNode } from "../src/leitor-node.ts";
import { procurarSobrepostos } from "../src/sobrepostos.ts";
import type { Linha } from "../src/texto.ts";
import { exemplo } from "./apoio.ts";

async function situacoes(nome: string): Promise<Record<string, string>> {
  const { conferencias } = await analisar(exemplo(nome), leitorNode);
  return Object.fromEntries(conferencias.map((c) => [c.assunto, c.situacao]));
}

const TUDO_CONFERE = {
  "Dígitos da linha digitável": "confere",
  "Código de barras e linha digitável": "confere",
  Valor: "confere",
  Vencimento: "confere",
  Banco: "confere",
  "Valor do Pix": "confere",
  "Recebedor do Pix": "confere",
};

test("em um boleto normal, tudo confere", async () => {
  for (const nome of ["original", "linearizado", "comprimido", "assinado"]) {
    assert.deepEqual(await situacoes(nome), TUDO_CONFERE, nome);
  }
});

test("percebe só a parte que foi trocada", async () => {
  assert.deepEqual(await situacoes("barras-trocadas"), {
    ...TUDO_CONFERE,
    "Código de barras e linha digitável": "diverge",
  });
  assert.deepEqual(await situacoes("valor-trocado"), { ...TUDO_CONFERE, Valor: "diverge" });
  assert.deepEqual(await situacoes("pix-trocado"), {
    ...TUDO_CONFERE,
    "Valor do Pix": "diverge",
    "Recebedor do Pix": "atencao",
  });
});

test("acha o texto antigo por baixo de um remendo, sem versão anterior no arquivo", async () => {
  const { versoes, sobrepostos } = await analisar(exemplo("remendado"), leitorNode);
  assert.equal(versoes.length, 1);
  assert.deepEqual(sobrepostos.map((s) => [s.pagina, s.porBaixo.texto, s.porCima.texto]), [
    [
      1,
      "00091.11113 11111.111115 11111.111115 8 16920000015000",
      "00099.99996 99999.999990 99999.999990 3 16920000015000",
    ],
  ]);
});

test("um boleto normal não tem textos sobrepostos", async () => {
  assert.deepEqual((await analisar(exemplo("original"), leitorNode)).sobrepostos, []);
});

test("em uma foto, lê os códigos e avisa que não há texto", async () => {
  const { conferencias, avisos } = await analisar(exemplo("escaneado"), leitorNode);
  assert.match(conferencias[0]?.detalhe ?? "", /^Li o código de barras/);
  assert.deepEqual(avisos, ["sem-texto"]);
  assert.deepEqual(conferencias.map((c) => [c.assunto, c.situacao]), [
    ["Código de barras e linha digitável", "ausente"],
    ["Valor do Pix", "confere"],
    ["Recebedor do Pix", "ausente"],
  ]);
});

test("percebe um QR Code trocado mesmo quando tudo combina e o texto é o mesmo", async () => {
  const { versoes, conferencias, codigosTrocados } = await analisar(exemplo("qr-alterado"), leitorNode);
  assert.deepEqual(versoes[1]?.mudancas, []);
  assert.ok(conferencias.every((c) => c.situacao === "confere"));
  assert.equal(codigosTrocados.length, 1);
  assert.equal(codigosTrocados[0]?.tipo, "qr");
  assert.notDeepEqual(codigosTrocados[0].antes, codigosTrocados[0].depois);
});

test("uma assinatura não muda os códigos", async () => {
  assert.deepEqual((await analisar(exemplo("assinado"), leitorNode)).codigosTrocados, []);
});

test("limite conhecido: um boleto falso, mas coerente, passa na conferência", async () => {
  // Todos os códigos foram trocados juntos. Só a versão anterior mostra a mudança.
  assert.deepEqual(await situacoes("alterado"), TUDO_CONFERE);
});

const linha = (texto: string, resto: Partial<Linha> = {}): Linha => ({
  ...{ texto, pagina: 1, x: 10, y: 10, largura: 100, altura: 10, ordem: 0 },
  ...resto,
});

test("texto repetido para parecer negrito não é remendo", () => {
  assert.deepEqual(procurarSobrepostos([linha("Valor"), linha("Valor", { x: 10.3, ordem: 1 })]), []);
});

test("um valor coberto por outro é remendo, mas um expoente não", () => {
  const coberto = [linha("R$ 150,00"), linha("950,00", { x: 25, largura: 60, ordem: 1 })];
  assert.equal(procurarSobrepostos(coberto).length, 1);
  assert.deepEqual(procurarSobrepostos([linha("Loja Exemplo"), linha("2", { ordem: 1 })]), []);
});

test("linhas vizinhas, colunas, páginas e marca-d'água não são remendo", () => {
  const base = linha("Valor");
  for (const outra of [{ y: 21 }, { x: 105 }, { pagina: 2 }, { altura: 60 }, { largura: 0 }]) {
    assert.deepEqual(procurarSobrepostos([base, linha("Outro", { ordem: 1, ...outra })]), []);
  }
});

test("sem nenhum código, diz que não deu para conferir", () => {
  assert.deepEqual(conferir([linha("uma carta qualquer")], []).map((c) => c.situacao), ["ausente"]);
});

test("um código de barras de conta de luz não é tratado como boleto", () => {
  const conta = { tipo: "barras" as const, conteudo: "8".padEnd(44, "0"), pagina: 1 };
  assert.deepEqual(conferir([], [conta]).map((c) => c.situacao), ["ausente"]);
});

test("escreve valores em reais", () => {
  assert.equal(emReais(5), "R$ 0,05");
  assert.equal(emReais(15000), "R$ 150,00");
  assert.equal(emReais(123456789), "R$ 1.234.567,89");
});
