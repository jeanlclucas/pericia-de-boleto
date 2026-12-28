/** Escolhe a frase que abre o resultado. Ela descreve o que foi achado, sem dizer que é golpe. */

import type { Analise } from "./analisar.ts";
import { CONFERENCIA_PRINCIPAL } from "./conferir.ts";

export const AVISOS: Record<Analise["avisos"][number], string> = {
  "estrutura-danificada":
    "A estrutura do arquivo está danificada, e não deu para procurar versões anteriores.",
  "conteudo-depois-do-fim":
    "Há conteúdo depois do fim oficial do documento. Isso acontece em arquivos cortados ou mexidos.",
  "versao-sem-marca":
    "O arquivo cita uma versão anterior, mas a marca que mostra onde ela termina não está lá.",
  "versoes-demais": "O arquivo tem muitas versões. Só a primeira e as mais novas foram comparadas.",
  "paginas-demais": "Os códigos e os textos escondidos só foram procurados nas 3 primeiras páginas.",
  "texto-incompleto": "O documento é grande demais, e uma parte do texto não foi lida.",
  "sem-texto": "Este PDF não tem texto. Ele pode ser uma foto, e aí só dá para ler os códigos.",
  "versao-ilegivel": "Uma das versões anteriores não abriu e ficou fora da comparação.",
};

/** Diz o que ficou sem conferir, ou null se nenhuma parte importante faltou. */
function oQueFaltou({ conferencias, avisos }: Analise): string | null {
  const principal = conferencias.find(({ assunto }) => assunto === CONFERENCIA_PRINCIPAL);
  if (principal?.situacao === "ausente") {
    return `Não achei sinais de alteração no que deu para ler, mas a conferência mais importante ficou de fora. ${principal.detalhe}`;
  }
  if (avisos.includes("paginas-demais") || avisos.includes("texto-incompleto")) {
    return "Não achei sinais de alteração no que deu para ler. Veja abaixo o que ficou de fora.";
  }
  return null;
}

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
  const { versoes, codigosTrocados, conferencias, sobrepostos, escondidos, avisos } = analise;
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
  if (escondidos.length > 0) {
    return {
      nivel: "atencao",
      titulo: "Há texto que não aparece ou quase não dá para ler",
      explicacao:
        "Ele pode estar coberto por uma imagem ou escrito com letras claras, pequenas ou deitadas. Também é comum em documentos escaneados, que guardam o texto lido da foto.",
    };
  }
  if (avisos.includes("versao-sem-marca") || avisos.includes("versao-ilegivel")) {
    return {
      nivel: "atencao",
      titulo: "Não consegui abrir uma versão anterior",
      explicacao: "O arquivo já foi diferente, mas não dá para mostrar como. Pode ser um defeito ou um rastro apagado.",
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
  const explicacao = oQueFaltou(analise);
  if (explicacao !== null) return { nivel: "atencao", titulo: "Só consegui conferir uma parte", explicacao };
  return {
    nivel: "neutro",
    titulo: "Não achei sinais de alteração",
    explicacao: "Isso não prova que o boleto é verdadeiro. Um golpista pode criar um do zero, sem deixar rastro.",
  };
}
