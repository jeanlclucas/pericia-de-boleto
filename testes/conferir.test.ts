import assert from "node:assert/strict";
import { test } from "node:test";

import { analisar } from "../src/analisar.ts";
import { lerLinhaDigitavel } from "../src/codigos/boleto.ts";
import { CONFERENCIA_PRINCIPAL, conferir, emReais } from "../src/conferir.ts";
import { acharCopiaECola } from "../src/copia-e-cola.ts";
import { lerCodigos } from "../src/imagens.ts";
import { leitorNode } from "../src/leitor-node.ts";
import { acharLinhasDigitaveis } from "../src/linha-digitavel.ts";
import { resumir } from "../src/resumo.ts";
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

test("um carnê com três parcelas não é acusado", async () => {
  const analise = await analisar(exemplo("carne"), leitorNode);
  assert.ok(analise.conferencias.every((c) => c.situacao === "confere"));
  assert.match(analise.conferencias[1]?.detalhe ?? "", /^Achei 3 boletos/);
  assert.equal(resumir(analise).nivel, "neutro");
});

test("percebe a troca em uma só parcela do carnê", async () => {
  assert.equal((await situacoes("carne-alterado"))["Código de barras e linha digitável"], "diverge");
});

test("avisa quando não entende um QR Code ou um copia e cola", async () => {
  const analise = await analisar(exemplo("original"), leitorNode);
  const [linha] = analise.versoes[0]?.texto?.linhas ?? [];
  assert.ok(linha);
  const site = "https://golpe.example/pix";
  const repetido = "000201000201" + "5802BR".repeat(5) + "6304ABCD";
  const achadas = conferir(
    [{ ...linha, texto: repetido }],
    [{ tipo: "qr", conteudo: site, pagina: 1 }],
  ).filter((c) => c.situacao === "atencao");
  assert.deepEqual(achadas.map((c) => c.assunto), ["QR Code", "Pix copia e cola"]);
  assert.ok(achadas[0]?.detalhe.includes(site));
  // Mesmo com o resto certo, o resultado deixa de ser neutro.
  const completa = { ...analise, conferencias: [...analise.conferencias, ...achadas] };
  assert.equal(resumir(completa).titulo, "Há um detalhe para você conferir");
});

test("a linha digitável precisa estar na mesma página das barras", async () => {
  const analise = await analisar(exemplo("original"), leitorNode);
  const linhas = analise.versoes[0]?.texto?.linhas ?? [];
  const lida = lerLinhaDigitavel(linhas.find((linha) => linha.texto.startsWith("00091"))?.texto ?? "");
  assert.ok(lida);
  const situacao = (pagina: number) =>
    conferir(linhas, [{ tipo: "barras", conteudo: lida.barras, pagina }]).find(
      (c) => c.assunto === CONFERENCIA_PRINCIPAL,
    )?.situacao;
  assert.equal(situacao(1), "confere");
  assert.equal(situacao(2), "atencao");
});

const PIX_FICTICIO =
  "00020126580014br.gov.bcb.pix013600000000-0000-4000-8000-0000000000005204000053039865406150.005802BR5918LOJA FICTICIA LTDA6008CURITIBA62110507EXEMPLO63048017";

test("lê um copia e cola em várias linhas", async () => {
  const { versoes } = await analisar(exemplo("original"), leitorNode);
  const [linha] = versoes[0]?.texto?.linhas ?? [];
  assert.ok(linha);
  const escrever = (...textos: string[]) =>
    acharCopiaECola(textos.map((texto, i) => ({ ...linha, texto, x: 50, y: 480 - i * 9, altura: 7, largura: 240 })));
  assert.deepEqual(escrever(PIX_FICTICIO), [PIX_FICTICIO]);
  // O corte pode cair em qualquer lugar, até no espaço do nome ou no fim do código.
  for (const corte of [30, 60, PIX_FICTICIO.indexOf(" LTDA"), PIX_FICTICIO.length - 6]) {
    const [antes, depois] = [PIX_FICTICIO.slice(0, corte), PIX_FICTICIO.slice(corte).trimStart()];
    assert.deepEqual(escrever(`Pix copia e cola: ${antes}`, depois, "Outro texto"), [PIX_FICTICIO], `corte em ${corte}`);
  }
  assert.deepEqual(escrever("00020126", PIX_FICTICIO.slice(8, 70), PIX_FICTICIO.slice(70)), [PIX_FICTICIO]);
  // Sem o fim, ele não é válido, mas também não some.
  assert.equal(escrever(PIX_FICTICIO.slice(0, 60), "Outro texto").length, 1);
  assert.deepEqual(escrever("Documento 0002011234", "Outro texto"), []);
});

test("lê a linha digitável com os campos separados", async () => {
  const { versoes } = await analisar(exemplo("original"), leitorNode);
  const linhas = versoes[0]?.texto?.linhas ?? [];
  const inteira = linhas.find(({ texto }) => /^\d{5}\./.test(texto));
  assert.ok(inteira);
  const [esperado] = acharLinhasDigitaveis([inteira]);
  assert.ok(esperado);
  const campos = inteira.texto.split(" ");
  const aoLado = campos.map((texto, i) => ({ ...inteira, texto, x: 100 + i * 90, largura: 60 }));
  const ler = (escritas: Linha[]) => acharLinhasDigitaveis(escritas).map((codigo) => codigo.barras);
  assert.deepEqual(ler(aoLado), [esperado.barras]);
  const emDuas = [campos.slice(0, 3), campos.slice(3)].map((parte, i) => ({
    ...inteira,
    texto: parte.join(" "),
    y: inteira.y - i * 12,
  }));
  assert.deepEqual(ler(emDuas), [esperado.barras]);
  assert.deepEqual(ler([{ ...inteira, texto: campos.join(" | ") }]), [esperado.barras]);
  // Um valor trocado no fim do número precisa aparecer como erro, e não sumir.
  const valorTrocado = aoLado.map((linha, i) => (i === 4 ? { ...linha, texto: "16920000099000" } : linha));
  assert.deepEqual(acharLinhasDigitaveis(valorTrocado).map((codigo) => codigo.digitosCorretos), [false]);
  // Números soltos que só têm o tamanho certo não são uma linha digitável.
  const acaso = aoLado.map((linha, i) => (i === 1 ? { ...linha, texto: "12345.678901" } : linha));
  assert.deepEqual(ler(acaso), []);
});

test("sem a linha digitável, o resultado diz que a conferência ficou incompleta", async () => {
  const analise = await analisar(exemplo("original"), leitorNode);
  const linhas = (analise.versoes[0]?.texto?.linhas ?? []).filter(({ texto }) => !/^\d{5}\./.test(texto));
  const codigos = await lerCodigos(exemplo("original"), undefined, leitorNode);
  const resumo = resumir({ ...analise, conferencias: conferir(linhas, codigos) });
  assert.equal(resumo.nivel, "atencao");
  assert.match(resumo.explicacao, /não encontrei a linha digitável/);
});

test("avisa quando há um código de conta junto do boleto", async () => {
  const analise = await analisar(exemplo("original"), leitorNode);
  const linhas = analise.versoes[0]?.texto?.linhas ?? [];
  const barras = "81770000000010936599704113107970300143370831";
  const comLinha = "81770000000-0 01093659970-2 41131079703-9 00143370831-8";
  const assuntos = (...partes: Parameters<typeof conferir>) => conferir(...partes).map((c) => c.assunto);
  assert.ok(linhas[0]);
  const outra = { ...linhas[0], texto: comLinha };
  assert.ok(assuntos(linhas, [{ tipo: "barras", conteudo: barras, pagina: 1 }]).includes("Código de conta ou imposto"));
  assert.ok(assuntos([...linhas, outra], []).includes("Código de conta ou imposto"));
  assert.ok(!assuntos([outra], []).includes("Código de conta ou imposto"));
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

const A = "00091.11113 11111.111115 11111.111115 8 16920000015000";
const BARRAS_A = "00098169200000150001111111111111111111111111";
/** Outra conta, com o mesmo valor e o mesmo vencimento. */
const B = "00099.99996 99999.999990 99999.999990 3 16920000015000";
const BARRAS_B = "00093169200000150009999999999999999999999999";
/** A mesma conta de A, com vencimento um mês depois. */
const OUTRO_MES = "00091.11113 11111.111115 11111.111115 5 17230000015000";
/** Um boleto de R$ 1.234,56 com vencimento em 15/01/2027. */
const MIL = "00091.11113 11111.111115 11111.111115 2 16920000123456";
const principal = (linhas: Linha[], barras: [string, number][]) =>
  conferir(linhas, barras.map(([conteudo, pagina]) => ({ tipo: "barras" as const, conteudo, pagina }))).find(
    (c) => c.assunto === CONFERENCIA_PRINCIPAL,
  )?.situacao;

test("separa uma parcela sem barras legíveis de uma cobrança trocada", () => {
  assert.equal(principal([linha(A), linha(OUTRO_MES)], [[BARRAS_A, 1]]), "ausente");
  // Mesmo valor e mesmo vencimento, com destinos diferentes.
  assert.equal(principal([linha(A), linha(B)], [[BARRAS_A, 1]]), "diverge");
  assert.equal(principal([linha(A)], [[BARRAS_A, 1], [BARRAS_B, 1]]), "diverge");
  // Um boleto só, mesmo com as barras em outra página.
  assert.equal(principal([linha(OUTRO_MES)], [[BARRAS_A, 2]]), "diverge");
  // As barras não são lidas da quarta página em diante.
  assert.equal(principal([linha(A), linha(OUTRO_MES, { pagina: 4 })], [[BARRAS_A, 1]]), "confere");
});

test("aceita valores e datas escritos de outras formas", () => {
  const situacao = (assunto: string, escrito: string) =>
    conferir([linha(MIL), linha(escrito)], []).find((c) => c.assunto === assunto)?.situacao;
  for (const valor of ["1.234,56", "1234,56", "R$1234,56", "Valor: R$ 1.234,56."]) {
    assert.equal(situacao("Valor", valor), "confere", valor);
  }
  for (const valor of ["234,56", "11234,56", "1.234,567", "12.34,56"]) {
    assert.equal(situacao("Valor", valor), "diverge", valor);
  }
  for (const data of ["15/01/2027", "15.01.2027", "15-01-2027", "15/01/27"]) {
    assert.equal(situacao("Vencimento", data), "confere", data);
  }
  for (const data of ["15/01/2028", "15/02/27", "115/01/2027"]) {
    assert.equal(situacao("Vencimento", data), "atencao", data);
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
