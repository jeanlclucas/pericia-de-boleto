/** Jeitos de esconder uma alteração de quem analisa o arquivo. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { analisar, primeiraEAtual } from "../src/analisar.ts";
import { procurarEscondidos } from "../src/escondidos.ts";
import { leitorNode } from "../src/leitor-node.ts";
import { resumir } from "../src/resumo.ts";
import { lerTexto } from "../src/texto.ts";
import { separarVersoes } from "../src/versoes.ts";
import { bytesDe, exemplo, juntar, pdfCom, textoDe } from "./apoio.ts";

/** Salva o arquivo de novo várias vezes, sem mudar nada na página. */
function salvarDeNovo(bytes: Uint8Array, vezes: number): Uint8Array {
  const texto = textoDe(bytes);
  const raiz = [...texto.matchAll(/\/Root (\d+ 0 R)/g)].at(-1)?.[1];
  let indice = [...texto.matchAll(/startxref\s+(\d+)/g)].at(-1)?.[1];
  let pdf = bytes;
  for (let i = 0; i < vezes; i++) {
    const posicao = pdf.length + 1;
    const novo = `\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 99 /Root ${raiz} /Prev ${indice} >>\nstartxref\n${posicao}\n%%EOF\n`;
    pdf = juntar(pdf, bytesDe(novo));
    indice = String(posicao);
  }
  return pdf;
}

test("salvar muitas vezes não empurra a alteração para fora da análise", async () => {
  for (const nome of ["alterado", "qr-alterado"]) {
    const bytes = salvarDeNovo(exemplo(nome), 30);
    const analise = await analisar(bytes, leitorNode);
    assert.equal(analise.versoes.at(-1)?.numero, 32);
    assert.deepEqual(analise.avisos, ["versoes-demais"]);
    assert.equal(resumir(analise).titulo, "O código de pagamento foi trocado", nome);
    assert.deepEqual(primeiraEAtual(analise)?.map((versao) => versao.numero), [1, 32]);
  }
});

test("percebe que a marca da versão antiga foi apagada", async () => {
  for (const nome of ["alterado", "comprimido-e-alterado", "linearizado-e-alterado"]) {
    // Apaga todas as marcas de fim, menos a última, sem mudar o tamanho do arquivo.
    const texto = textoDe(exemplo(nome));
    const ultima = texto.lastIndexOf("startxref");
    const apagado = texto.slice(0, ultima).replaceAll("startxref", "         ") + texto.slice(ultima);
    const analise = await analisar(bytesDe(apagado), leitorNode);
    assert.equal(analise.versoes.length, 1);
    assert.ok(analise.avisos.includes("versao-sem-marca"), nome);
    assert.deepEqual(
      [resumir(analise).nivel, resumir(analise).titulo],
      ["atencao", "Não consegui abrir uma versão anterior"],
    );
  }
  for (const nome of ["original", "alterado", "linearizado", "linearizado-e-alterado", "assinado", "comprimido"]) {
    assert.deepEqual(separarVersoes(exemplo(nome)).avisos, [], nome);
  }
});

test("percebe a linha digitável coberta por uma imagem", async () => {
  const analise = await analisar(exemplo("coberto-por-imagem"), leitorNode);
  assert.deepEqual(
    analise.escondidos.map((linha) => linha.texto),
    ["00091.11113 11111.111115 11111.111115 8 16920000015000"],
  );
  // O número coberto não pode servir de prova de que o boleto está certo.
  assert.ok(!analise.conferencias.some(({ assunto }) => assunto === "Dígitos da linha digitável"));
  assert.equal(resumir(analise).titulo, "Há texto no arquivo que não aparece na página");
});

async function escondidosEm(desenho: string, atributos?: string): Promise<string[]> {
  const bytes = pdfCom(desenho, atributos ? { atributos } : {});
  const { linhas } = await lerTexto(bytes);
  return (await procurarEscondidos(bytes, linhas)).map((linha) => linha.texto);
}

test("acha o texto que não aparece, seja qual for o truque", async () => {
  const truques = {
    "letras brancas": "1 g BT /F 12 Tf 50 700 Td (numero) Tj ET",
    "letras sem tinta": "BT 3 Tr /F 12 Tf 50 700 Td (numero) Tj ET",
    "retângulo por cima": "BT /F 12 Tf 50 700 Td (numero) Tj ET 1 g 40 690 200 30 re f",
    "área cortada": "0 0 10 10 re W n BT /F 12 Tf 50 700 Td (numero) Tj ET",
  };
  for (const [truque, desenho] of Object.entries(truques)) {
    assert.deepEqual(await escondidosEm(desenho), ["numero"], truque);
  }
  // Deixar um pedaço do número de fora não salva o remendo.
  const longo = "1".repeat(40);
  const quaseTodo = `BT /F 12 Tf 50 700 Td (${longo}) Tj ET 1 g 65 690 400 30 re f`;
  assert.deepEqual(await escondidosEm(quaseTodo), [longo]);
  // O texto fora da página nem chega a ser lido, então também não serve de prova.
  assert.deepEqual((await lerTexto(pdfCom("BT /F 12 Tf 50 900 Td (numero) Tj ET"))).linhas, []);
});

test("texto comum não é apontado como escondido, nem em página girada", async () => {
  const comum = "0.5 g BT /F 12 Tf 50 700 Td (cinza) Tj ET 0 g BT /F 6 Tf 50 100 Td (pequeno) Tj ET";
  for (const giro of [0, 90, 180, 270]) {
    assert.deepEqual(await escondidosEm(comum, `/MediaBox [0 0 595 842] /Rotate ${giro}`), [], `${giro} graus`);
  }
  assert.deepEqual(await escondidosEm(comum, "/MediaBox [-100 50 595 842]"), []);
  // Um carimbo que cobre só o fim da linha não a esconde.
  assert.deepEqual(await escondidosEm(`BT /F 12 Tf 50 700 Td (${"1".repeat(40)}) Tj ET 1 g 250 690 90 30 re f`), []);
  // Letras brancas sobre um fundo escuro aparecem.
  assert.deepEqual(await escondidosEm("0 g 0 0 595 842 re f 1 g BT /F 12 Tf 50 700 Td (branco) Tj ET"), []);
});

test("a posição do texto acompanha a página girada", async () => {
  const bytes = pdfCom("BT 0 1 -1 0 100 50 Tm /F 10 Tf (deitado) Tj ET", {
    atributos: "/MediaBox [0 0 595 842] /Rotate 90",
  });
  const [linha] = (await lerTexto(bytes)).linhas;
  assert.ok(linha && linha.largura > 20);
  assert.deepEqual([Math.round(linha.x), Math.round(linha.y)], [50, 495]);
});

test("boleto sem código de barras legível não recebe resultado neutro", async () => {
  const semBarras = await analisar(exemplo("original"), async (imagem) =>
    (await leitorNode(imagem)).filter((codigo) => codigo.tipo === "qr"),
  );
  assert.deepEqual(
    [resumir(semBarras).nivel, resumir(semBarras).titulo],
    ["atencao", "Só consegui conferir uma parte"],
  );
});

test("letras invisíveis não escondem a linha digitável", async () => {
  const numero = "00091.11113 11111.111115 11111.111115 8 16920000015000";
  // Um espaço de largura zero (200B) depois de cada letra.
  const disfarcado = Array.from(numero, (letra) => `00${letra.charCodeAt(0).toString(16)}200B`).join("");
  const nota = `<< /Type /Annot /Subtype /FreeText /Rect [50 700 400 720] /Contents <FEFF${disfarcado}> >>`;
  const { linhas } = await lerTexto(pdfCom("", { atributos: `/MediaBox [0 0 595 842] /Annots [${nota}]` }));
  assert.deepEqual(linhas.map((linha) => linha.texto), [numero]);
});

test("o texto do PDF não controla o terminal", () => {
  const pasta = mkdtempSync(join(tmpdir(), "pericia-"));
  try {
    const arquivo = join(pasta, "a.pdf");
    // \\033 é o caractere que inicia um comando de terminal, como mudar a cor ou apagar a tela.
    writeFileSync(arquivo, pdfCom("1 g BT /F 12 Tf 50 700 Td (antes\\033[2Jdepois) Tj ET"));
    const terminal = fileURLToPath(new URL("../src/terminal.ts", import.meta.url));
    const { stdout } = spawnSync(process.execPath, [terminal, arquivo], { encoding: "utf8" });
    assert.match(stdout, /antes.*depois/);
    assert.ok(!stdout.includes("\u001b"));
  } finally {
    rmSync(pasta, { recursive: true });
  }
});
