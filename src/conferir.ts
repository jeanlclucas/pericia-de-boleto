/**
 * Confere se as partes do boleto contam a mesma história.
 *
 * Um boleto repete os mesmos dados em vários lugares: no código de barras, na linha digitável, no
 * QR Code do Pix e no texto. Quem altera só um deles deixa uma diferença.
 */

import { lerBarras, procurarLinhasDigitaveis, type CodigoDeBoleto } from "./codigos/boleto.ts";
import { lerPix, procurarPix, type Pix } from "./codigos/pix.ts";
import type { CodigoNaPagina } from "./imagens.ts";
import type { Linha } from "./texto.ts";

/**
 * - confere: as partes batem.
 * - diverge: as partes se contradizem. Em um boleto normal, isso não acontece.
 * - atencao: é diferente do esperado, mas pode ter uma explicação.
 * - ausente: falta uma das partes, então não dá para conferir.
 */
export type Situacao = "confere" | "diverge" | "atencao" | "ausente";

export interface Conferencia {
  assunto: string;
  situacao: Situacao;
  detalhe: string;
}

export function emReais(centavos: number): string {
  const inteiro = Math.floor(centavos / 100).toString().replace(/\B(?=(\d{3})+$)/g, ".");
  return `R$ ${inteiro},${String(centavos % 100).padStart(2, "0")}`;
}

function emData(data: Date): string {
  return data.toISOString().slice(0, 10).split("-").reverse().join("/");
}

/** Deixa só letras e números, sem acento, para comparar nomes escritos de formas diferentes. */
function simplificar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
}

function semRepetir(valores: string[]): string[] {
  return [...new Set(valores)];
}

/** Em um boleto inteiro, dá para fazer esta conferência. */
export const CONFERENCIA_PRINCIPAL = "Código de barras e linha digitável";

function conferirCodigos(linhas: CodigoDeBoleto[], barras: CodigoDeBoleto[]): Conferencia[] {
  const conferencias: Conferencia[] = [];
  const daLinha = semRepetir(linhas.map((codigo) => codigo.barras));
  const dasBarras = semRepetir(barras.map((codigo) => codigo.barras));

  if (linhas.length > 0) {
    const corretos = linhas.every((codigo) => codigo.digitosCorretos);
    conferencias.push({
      assunto: "Dígitos da linha digitável",
      situacao: corretos ? "confere" : "diverge",
      detalhe: corretos
        ? "Os dígitos de conferência batem."
        : "Os dígitos de conferência não batem. Algum número foi trocado ou lido errado.",
    });
  }
  if (daLinha.length > 1) {
    conferencias.push({
      assunto: "Linha digitável",
      situacao: "diverge",
      detalhe: `Há ${daLinha.length} linhas digitáveis diferentes no arquivo.`,
    });
  }

  const assunto = CONFERENCIA_PRINCIPAL;
  if (daLinha.length === 0 && dasBarras.length === 0) {
    conferencias.push({ assunto, situacao: "ausente", detalhe: "Não encontrei nenhum dos dois." });
  } else if (daLinha.length === 0) {
    const detalhe = "Li o código de barras, mas não encontrei a linha digitável como texto.";
    conferencias.push({ assunto, situacao: "ausente", detalhe });
  } else if (dasBarras.length === 0) {
    const detalhe = "Li a linha digitável, mas não consegui ler o código de barras.";
    conferencias.push({ assunto, situacao: "ausente", detalhe });
  } else {
    const iguais = daLinha.length === 1 && dasBarras.length === 1 && daLinha[0] === dasBarras[0];
    conferencias.push({
      assunto,
      situacao: iguais ? "confere" : "diverge",
      detalhe: iguais
        ? "Os dois levam ao mesmo pagamento."
        : "Os dois levam a pagamentos diferentes.",
    });
  }
  return conferencias;
}

function conferirTexto(codigos: CodigoDeBoleto[], texto: string): Conferencia[] {
  const conferencias: Conferencia[] = [];

  const valores = new Set(texto.match(/(?<![\d.])\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)/g));
  const centavos = semRepetir(codigos.flatMap((c) => (c.centavos === null ? [] : [emReais(c.centavos)])));
  for (const valor of centavos) {
    const achou = valores.has(valor.slice(3));
    conferencias.push({
      assunto: "Valor",
      situacao: achou ? "confere" : "diverge",
      detalhe: achou
        ? `O código cobra ${valor}, e esse valor está escrito no boleto.`
        : `O código cobra ${valor}, e esse valor não está escrito no boleto.`,
    });
  }

  const datas = new Set(texto.match(/(?<!\d)\d{2}\/\d{2}\/\d{4}(?!\d)/g));
  const vencimentos = codigos[0]?.vencimentos.map(emData) ?? [];
  if (vencimentos.length > 0) {
    const achada = vencimentos.find((data) => datas.has(data));
    conferencias.push({
      assunto: "Vencimento",
      situacao: achada ? "confere" : "atencao",
      detalhe: achada
        ? `O código vence em ${achada}, e essa data está escrita no boleto.`
        : `O código vence em ${vencimentos.join(" ou ")}, e essa data não está escrita no boleto.`,
    });
  }

  const impressos = semRepetir([...texto.matchAll(/(?<![\d.])(\d{3})-[\dX](?!\d)/g)].map((m) => m[1] ?? ""));
  const banco = codigos[0]?.banco;
  if (banco && impressos.length > 0) {
    const achou = impressos.includes(banco);
    conferencias.push({
      assunto: "Banco",
      situacao: achou ? "confere" : "atencao",
      detalhe: achou
        ? `O código é do banco ${banco}, o mesmo que está impresso.`
        : `O código é do banco ${banco}, mas o boleto mostra ${impressos.join(", ")}.`,
    });
  }
  return conferencias;
}

function conferirPix(pix: Pix, boleto: CodigoDeBoleto | undefined, texto: string): Conferencia[] {
  const conferencias: Conferencia[] = [];
  if (!pix.conferenciaCorreta) {
    conferencias.push({
      assunto: "Código do Pix",
      situacao: "diverge",
      detalhe: "A conferência no fim do código não bate. Ele foi mudado ou está incompleto.",
    });
  }
  if (pix.centavos !== null && boleto?.centavos) {
    const iguais = pix.centavos === boleto.centavos;
    conferencias.push({
      assunto: "Valor do Pix",
      situacao: iguais ? "confere" : "diverge",
      detalhe: iguais
        ? "O Pix e o boleto cobram o mesmo valor."
        : `O Pix cobra ${emReais(pix.centavos)}, e o boleto cobra ${emReais(boleto.centavos)}.`,
    });
  }
  if (pix.endereco !== null) {
    conferencias.push({
      assunto: "Recebedor do Pix",
      situacao: "ausente",
      detalhe: `Os dados deste Pix ficam na internet, em ${pix.endereco.split("/")[0]}. Só o aplicativo do banco mostra quem recebe.`,
    });
    return conferencias;
  }
  if (texto === "") {
    const detalhe = `O Pix diz "${pix.recebedor}", mas não há texto no PDF para comparar.`;
    conferencias.push({ assunto: "Recebedor do Pix", situacao: "ausente", detalhe });
    return conferencias;
  }
  const nome = simplificar(pix.recebedor);
  const achou = nome !== "" && simplificar(texto).includes(nome);
  conferencias.push({
    assunto: "Recebedor do Pix",
    situacao: achou ? "confere" : "atencao",
    detalhe: achou
      ? `O Pix diz "${pix.recebedor}", nome que está no boleto. Quem cria o código escreve o nome que quiser, então confirme no aplicativo do banco.`
      : `O Pix diz "${pix.recebedor}", nome que não está no boleto.`,
  });
  return conferencias;
}

export function conferir(linhas: Linha[], codigos: CodigoNaPagina[]): Conferencia[] {
  const texto = linhas.map((linha) => linha.texto).join("\n");
  const digitaveis = linhas.flatMap((linha) => procurarLinhasDigitaveis(linha.texto));
  const conteudos = (tipo: CodigoNaPagina["tipo"]) =>
    codigos.filter((codigo) => codigo.tipo === tipo).map((codigo) => codigo.conteudo);
  const barras = conteudos("barras").map(lerBarras).filter((codigo) => codigo !== null);

  const doQr = conteudos("qr").map(lerPix).filter((pix) => pix !== null);
  const escritos = linhas.flatMap((linha) => procurarPix(linha.texto));
  const pix = [...new Map([...doQr, ...escritos].map((p) => [JSON.stringify(p), p])).values()];

  const conferencias = conferirCodigos(digitaveis, barras);
  const doBoleto = [...barras, ...digitaveis];
  if (texto !== "") conferencias.push(...conferirTexto(doBoleto, texto));
  if (pix.length > 1) {
    conferencias.push({
      assunto: "Pix",
      situacao: "diverge",
      detalhe: `Há ${pix.length} códigos Pix diferentes no arquivo.`,
    });
  }
  for (const um of pix) conferencias.push(...conferirPix(um, doBoleto[0], texto));
  return conferencias;
}
