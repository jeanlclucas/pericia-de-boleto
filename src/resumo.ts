/** Escolhe a frase que abre o resultado. Ela descreve o que foi achado, sem dizer que é golpe. */

import type { Analise } from "./analisar.ts";

export interface Resumo {
  /**
   * - alerta: há sinal de alteração ou contradição.
   * - atencao: algo pede uma olhada, mas pode ter explicação.
   * - neutro: nada foi achado, o que não prova que o boleto é verdadeiro.
   */
  nivel: "alerta" | "atencao" | "neutro";
  titulo: string;
  explicacao: string;
}

export function resumir(analise: Analise): Resumo {
  const { versoes, codigosTrocados, conferencias, sobrepostos, avisos } = analise;
  const mudouTexto = versoes.some((versao) => (versao.mudancas?.length ?? 0) > 0);
  const quantas = versoes.at(-1)?.numero ?? 1;

  if (codigosTrocados.length > 0) {
    return {
      nivel: "alerta",
      titulo: "O código de pagamento foi trocado",
      explicacao: `O arquivo guarda ${quantas} versões do documento, e o código que leva ao pagamento não é o mesmo em todas.`,
    };
  }
  if (conferencias.some((conferencia) => conferencia.situacao === "diverge")) {
    return {
      nivel: "alerta",
      titulo: "As partes deste boleto não combinam",
      explicacao: "Um boleto repete os mesmos dados em vários lugares. Neste, eles se contradizem.",
    };
  }
  if (sobrepostos.length > 0) {
    return {
      nivel: "alerta",
      titulo: "Há um texto escondido embaixo de outro",
      explicacao: "Alguém pode ter coberto o texto antigo e escrito por cima. Alguns documentos já nascem assim.",
    };
  }
  if (mudouTexto) {
    return {
      nivel: "alerta",
      titulo: "O texto mudou depois que o PDF foi criado",
      explicacao: `O arquivo guarda ${quantas} versões do documento, e o texto não é o mesmo em todas.`,
    };
  }
  if (avisos.includes("estrutura-danificada") || avisos.includes("conteudo-depois-do-fim")) {
    return {
      nivel: "atencao",
      titulo: "O arquivo está danificado",
      explicacao: "A estrutura do PDF não está inteira, então uma alteração pode ter passado sem ser vista.",
    };
  }
  if (conferencias.some((conferencia) => conferencia.situacao === "atencao")) {
    return {
      nivel: "atencao",
      titulo: "Há um detalhe para você conferir",
      explicacao: "Nada se contradiz, mas uma parte está diferente do esperado. Veja qual na lista abaixo.",
    };
  }
  if (versoes.length > 1) {
    return {
      nivel: "atencao",
      titulo: "O PDF foi salvo de novo, com o mesmo texto e os mesmos códigos",
      explicacao: "Isso é comum quando alguém assina ou anota o documento.",
    };
  }
  if (conferencias.every((conferencia) => conferencia.situacao === "ausente")) {
    return {
      nivel: "atencao",
      titulo: "Não achei um boleto neste arquivo",
      explicacao: "Não encontrei código de barras nem linha digitável de boleto bancário.",
    };
  }
  return {
    nivel: "neutro",
    titulo: "Não achei sinais de alteração",
    explicacao: "Isso não prova que o boleto é verdadeiro. Um golpista pode criar um do zero, sem deixar rastro.",
  };
}
