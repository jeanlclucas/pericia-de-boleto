import assert from "node:assert/strict";
import { test } from "node:test";

import { analisar } from "../src/analisar.ts";
import { acharDiferencas, fimDoConteudo, type Imagem } from "../src/diferencas.ts";
import { leitorNode } from "../src/leitor-node.ts";
import { desenharAtual, desenharComparacao } from "../src/paginas.ts";
import { resumir } from "../src/resumo.ts";
import { exemplo } from "./apoio.ts";

function folha(pintados: [number, number][] = [], lado = 120): Imagem {
  const data = new Uint8ClampedArray(lado * lado * 4).fill(255);
  for (const [x, y] of pintados) data.set([0, 0, 0], (y * lado + x) * 4);
  return { width: lado, height: lado, data };
}

test("imagens iguais não têm diferenças", () => {
  assert.deepEqual(acharDiferencas(folha([[5, 5]]), folha([[5, 5]])), []);
});

test("marca o lugar certo e separa mudanças distantes", () => {
  const caixas = acharDiferencas(folha(), folha([[0, 0], [119, 119]]));
  assert.deepEqual(caixas, [
    { x: 0, y: 0, largura: 0.05, altura: 0.05 },
    { x: 0.95, y: 0.95, largura: 0.05, altura: 0.05 },
  ]);
});

test("mudanças próximas formam uma caixa só", () => {
  assert.equal(acharDiferencas(folha(), folha([[10, 10], [30, 10], [50, 12]])).length, 1);
});

test("página de outro tamanho é toda diferente", () => {
  assert.deepEqual(acharDiferencas(folha([], 60), folha()), [{ x: 0, y: 0, largura: 1, altura: 1 }]);
});

test("acha onde o conteúdo da página termina", () => {
  assert.equal(fimDoConteudo(folha([[3, 10], [100, 59]])), 0.5);
  assert.equal(fimDoConteudo(folha()), 1);
});

async function comparar(nome: string) {
  const bytes = exemplo(nome);
  const { versoes } = await analisar(bytes, leitorNode);
  const [anterior, atual] = versoes.slice(-2);
  assert.ok(anterior && atual);
  return desenharComparacao(bytes, anterior, atual);
}

test("mostra onde o QR Code foi trocado", async () => {
  const [pagina] = await comparar("qr-alterado");
  assert.ok(pagina?.antes);
  assert.equal(pagina.caixas.length, 1);
  // No boleto de exemplo, o QR Code ocupa de 430 a 540 pontos, de um total de 595.
  const [caixa] = pagina.caixas;
  assert.ok(caixa && caixa.x > 0.71 && caixa.x + caixa.largura < 0.92);
});

test("marca a linha digitável e o código de barras trocados", async () => {
  const [pagina] = await comparar("alterado");
  const alturas = pagina?.caixas.map((caixa) => caixa.y) ?? [];
  // A linha fica perto do alto da página, e as barras começam por volta de 28%.
  assert.ok(alturas.some((y) => y > 0.07 && y < 0.1));
  assert.ok(alturas.some((y) => y > 0.27 && y < 0.3));
  assert.ok(alturas.every((y) => y < 0.3));
});

test("uma assinatura invisível não muda o desenho", async () => {
  const [pagina] = await comparar("assinado");
  assert.deepEqual(pagina?.caixas, []);
});

test("marca o texto que está por cima de outro", async () => {
  const bytes = exemplo("remendado");
  const { sobrepostos } = await analisar(bytes, leitorNode);
  const [pagina] = await desenharAtual(bytes, sobrepostos.map(({ porCima }) => porCima));
  assert.equal(pagina?.antes, null);
  // A linha está a 760 pontos da borda de baixo, em uma página de 842.
  const [caixa] = pagina.caixas;
  assert.ok(caixa && caixa.y > 0.07 && caixa.y + caixa.altura < 0.11);
});

test("a frase principal descreve o que foi achado", async () => {
  const esperado = {
    original: ["neutro", "Não achei sinais de alteração"],
    alterado: ["alerta", "O código de pagamento foi trocado"],
    "qr-alterado": ["alerta", "O código de pagamento foi trocado"],
    remendado: ["alerta", "As partes deste boleto não combinam"],
    "valor-trocado": ["alerta", "As partes deste boleto não combinam"],
    anotado: ["alerta", "O texto mudou depois que o PDF foi criado"],
    assinado: ["atencao", "O PDF foi salvo de novo, com o mesmo texto e os mesmos códigos"],
  };
  for (const [nome, [nivel, titulo]] of Object.entries(esperado)) {
    const resumo = resumir(await analisar(exemplo(nome), leitorNode));
    assert.deepEqual([resumo.nivel, resumo.titulo], [nivel, titulo], nome);
  }
});
