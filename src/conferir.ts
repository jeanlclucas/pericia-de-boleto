/**
 * Confere se as partes do boleto contam a mesma história.
 *
 * Um boleto repete os mesmos dados em vários lugares: no código de barras, na linha digitável, no
 * QR Code do Pix e no texto. Quem altera só um deles deixa uma diferença.
 */

import { lerBarras, procurarContas, procurarLinhasDigitaveis, type CodigoDeBoleto } from "./codigos/boleto.ts";
import { lerPix, type Pix } from "./codigos/pix.ts";
import { acharCopiaECola } from "./copia-e-cola.ts";
import { PAGINAS_DESENHADAS, type CodigoNaPagina } from "./imagens.ts";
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

/** Um código e a página em que ele aparece. */
interface CodigoAchado extends CodigoDeBoleto {
  pagina: number;
}

function semPar(codigos: CodigoAchado[], outros: CodigoAchado[]): CodigoAchado[] {
  return codigos.filter((codigo) => !outros.some((outro) => outro.barras === codigo.barras));
}

/**
 * Em um carnê, cada parcela tem um vencimento. Dois códigos com o mesmo valor e o mesmo vencimento,
 * mas com destinos diferentes, são o sinal de uma cobrança trocada.
 */
function mesmaCobranca(a: CodigoDeBoleto, b: CodigoDeBoleto): boolean {
  const cobranca = (codigo: CodigoDeBoleto) => codigo.barras.slice(5, 19);
  return a.barras !== b.barras && cobranca(a) === cobranca(b) && Number(cobranca(a)) !== 0;
}

/** Compara as linhas digitáveis com os códigos de barras. Um carnê tem vários boletos no arquivo. */
function compararLinhasEBarras(
  linhas: CodigoAchado[],
  barras: CodigoAchado[],
): Omit<Conferencia, "assunto"> {
  if (linhas.length === 0 && barras.length === 0) {
    return { situacao: "ausente", detalhe: "Não encontrei nenhum dos dois." };
  }
  if (linhas.length === 0) {
    const detalhe = "Li o código de barras, mas não encontrei a linha digitável como texto.";
    return { situacao: "ausente", detalhe };
  }
  if (barras.length === 0) {
    const detalhe = "Li a linha digitável, mas não consegui ler o código de barras.";
    return { situacao: "ausente", detalhe };
  }

  const linhasSemPar = semPar(linhas, barras);
  const barrasSemPar = semPar(barras, linhas);
  const quantos = semRepetir(linhas.map((codigo) => codigo.barras)).length;
  if (linhasSemPar.length === 0 && barrasSemPar.length === 0) {
    const aoLado = (barra: CodigoAchado) =>
      linhas.some((linha) => linha.pagina === barra.pagina && linha.barras === barra.barras);
    if (!barras.every(aoLado)) {
      const detalhe =
        "Os dois levam ao mesmo pagamento, mas não achei a linha digitável na página das barras. Veja se os números são iguais.";
      return { situacao: "atencao", detalhe };
    }
    const detalhe =
      quantos === 1
        ? "Os dois levam ao mesmo pagamento."
        : `Achei ${quantos} boletos. Em cada um, os dois levam ao mesmo pagamento.`;
    return { situacao: "confere", detalhe };
  }

  const todos = [...linhas, ...barras];
  const umBoleto = quantos === 1 && semRepetir(barras.map((codigo) => codigo.barras)).length === 1;
  const trocado =
    umBoleto ||
    linhasSemPar.some((linha) => barrasSemPar.some((barra) => barra.pagina === linha.pagina)) ||
    [...linhasSemPar, ...barrasSemPar].some((codigo) => todos.some((outro) => mesmaCobranca(codigo, outro)));
  if (trocado) return { situacao: "diverge", detalhe: "Os dois levam a pagamentos diferentes." };
  return {
    situacao: "ausente",
    detalhe: "Há mais de um boleto no arquivo, e não consegui ler os dois códigos de todos.",
  };
}

function conferirCodigos(linhas: CodigoAchado[], barras: CodigoAchado[]): Conferencia[] {
  const conferencias: Conferencia[] = [];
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
  // As barras só são lidas nas primeiras páginas, então as linhas das outras não entram na comparação.
  const comparaveis = linhas.filter((codigo) => codigo.pagina <= PAGINAS_DESENHADAS);
  conferencias.push({ assunto: CONFERENCIA_PRINCIPAL, ...compararLinhasEBarras(comparaveis, barras) });
  return conferencias;
}

/** Acha valores com ou sem o ponto de milhar e devolve todos com ele: "1234,56" vira "R$ 1.234,56". */
function valoresEscritos(texto: string): Set<string> {
  const achados = texto.match(/(?<![\d.,])(?:\d{1,3}(?:\.\d{3}){1,4}|\d{1,12}),\d{2}(?!\d)/g) ?? [];
  return new Set(achados.map((valor) => emReais(Number(valor.replace(/[.,]/g, "")))));
}

/** Acha datas como 15/01/2027, 15.01.2027 ou 15/01/27 e devolve todas no primeiro formato. */
function datasEscritas(texto: string): Set<string> {
  const achadas = texto.matchAll(/(?<![\d/.-])(\d{2})([/.-])(\d{2})\2(\d{4}|\d{2})(?!\d)/g);
  return new Set([...achadas].map(([, dia, , mes, ano = ""]) => `${dia}/${mes}/${ano.padStart(4, "20")}`));
}

function conferirTexto(codigos: CodigoDeBoleto[], texto: string): Conferencia[] {
  const conferencias: Conferencia[] = [];

  const valores = valoresEscritos(texto);
  const centavos = semRepetir(codigos.flatMap((c) => (c.centavos === null ? [] : [emReais(c.centavos)])));
  for (const valor of centavos) {
    const achou = valores.has(valor);
    conferencias.push({
      assunto: "Valor",
      situacao: achou ? "confere" : "diverge",
      detalhe: achou
        ? `O código cobra ${valor}, e esse valor está escrito no boleto.`
        : `O código cobra ${valor}, e esse valor não está escrito no boleto.`,
    });
  }

  const datas = datasEscritas(texto);
  // As duas leituras de um vencimento ficam juntas, porque só uma delas precisa estar escrita.
  const vencimentos = new Map(codigos.map(({ vencimentos: v }) => [v.map(emData).join(" ou "), v.map(emData)]));
  for (const [leituras, possiveis] of vencimentos) {
    if (possiveis.length === 0) continue;
    const achada = possiveis.find((data) => datas.has(data));
    conferencias.push({
      assunto: "Vencimento",
      situacao: achada ? "confere" : "atencao",
      detalhe: achada
        ? `O código vence em ${achada}, e essa data está escrita no boleto.`
        : `O código vence em ${leituras}, e essa data não está escrita no boleto.`,
    });
  }

  const impressos = semRepetir([...texto.matchAll(/(?<![\d.])(\d{3})-[\dX](?!\d)/g)].map((m) => m[1] ?? ""));
  for (const banco of impressos.length > 0 ? semRepetir(codigos.map((codigo) => codigo.banco)) : []) {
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

/** Um código que o programa não entende pode levar a um pagamento que ninguém conferiu. */
function avisarCodigoDesconhecido(assunto: string, conteudo: string): Conferencia {
  const curto = conteudo.length > 60 ? `${conteudo.slice(0, 60)}...` : conteudo;
  return {
    assunto,
    situacao: "atencao",
    detalhe: `Há um código que não consegui ler como Pix. Ele diz "${curto}". Não pague por ele sem conferir quem recebe.`,
  };
}

function conferirPix(pix: Pix, boletos: CodigoDeBoleto[], texto: string): Conferencia[] {
  const conferencias: Conferencia[] = [];
  if (!pix.conferenciaCorreta) {
    conferencias.push({
      assunto: "Código do Pix",
      situacao: "diverge",
      detalhe: "A conferência no fim do código não bate. Ele foi mudado ou está incompleto.",
    });
  }
  // Em um carnê, basta o Pix ter o valor de uma das parcelas.
  const valores = semRepetir(boletos.flatMap(({ centavos }) => (centavos === null ? [] : [emReais(centavos)])));
  if (pix.centavos !== null && valores.length > 0) {
    const iguais = valores.includes(emReais(pix.centavos));
    conferencias.push({
      assunto: "Valor do Pix",
      situacao: iguais ? "confere" : "diverge",
      detalhe: iguais
        ? "O Pix e o boleto cobram o mesmo valor."
        : `O Pix cobra ${emReais(pix.centavos)}, e o boleto cobra ${valores.join(" ou ")}.`,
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
  const digitaveis = linhas.flatMap(({ texto: escrito, pagina }) =>
    procurarLinhasDigitaveis(escrito).map((codigo) => ({ ...codigo, pagina })),
  );
  const conteudos = (tipo: CodigoNaPagina["tipo"]) =>
    codigos.filter((codigo) => codigo.tipo === tipo).map((codigo) => codigo.conteudo);
  const barras = codigos.flatMap(({ tipo, conteudo, pagina }) => {
    const codigo = tipo === "barras" ? lerBarras(conteudo) : null;
    return codigo ? [{ ...codigo, pagina }] : [];
  });

  const qrs = conteudos("qr");
  const escritos = acharCopiaECola(linhas);
  const lidos = [...qrs, ...escritos].map(lerPix).filter((pix) => pix !== null);
  const pix = [...new Map(lidos.map((p) => [JSON.stringify(p), p])).values()];

  const conferencias = conferirCodigos(digitaveis, barras);
  const doBoleto = [...barras, ...digitaveis];
  if (texto !== "") conferencias.push(...conferirTexto(doBoleto, texto));
  const boletos = semRepetir(doBoleto.map((codigo) => codigo.barras)).length;
  if (pix.length > Math.max(1, boletos)) {
    conferencias.push({
      assunto: "Pix",
      situacao: "diverge",
      detalhe: `Há ${pix.length} códigos Pix diferentes no arquivo.`,
    });
  }
  for (const um of pix) conferencias.push(...conferirPix(um, doBoleto, texto));
  // Sozinho, um código desses é só uma conta de luz ou um imposto. Junto de um boleto, é estranho.
  if (boletos > 0 && [texto, ...conteudos("barras")].some((lugar) => procurarContas(lugar).length > 0)) {
    conferencias.push({
      assunto: "Código de conta ou imposto",
      situacao: "atencao",
      detalhe: "Além do boleto, há um código de conta ou imposto, que este programa não confere.",
    });
  }
  for (const [assunto, conteudos] of [["QR Code", qrs], ["Pix copia e cola", escritos]] as const) {
    const desconhecidos = conteudos.filter((conteudo) => lerPix(conteudo) === null);
    conferencias.push(...desconhecidos.map((conteudo) => avisarCodigoDesconhecido(assunto, conteudo)));
  }
  // As parcelas de um carnê repetem o banco e o recebedor. Uma vez de cada basta.
  return [...new Map(conferencias.map((c) => [`${c.assunto}|${c.detalhe}`, c])).values()];
}
