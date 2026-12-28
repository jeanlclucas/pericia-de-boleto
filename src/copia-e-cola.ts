/** Acha o Pix "copia e cola" escrito na página, mesmo quando ele ocupa várias linhas. */

import { lerPix, procurarPix } from "./codigos/pix.ts";
import type { Linha } from "./texto.ts";

/** Um código tem menos de mil letras. Em letra miúda, isso cabe em poucas linhas. */
const LINHAS_MAXIMAS = 8;
/** Cada quebra de linha dobra as leituras possíveis, então é preciso um limite. */
const LEITURAS_MAXIMAS = 64;

const COMECO = /(?<!\d)000201(?=\d{4}|\d{0,3}$)/;

/** A linha logo abaixo, com letras do mesmo tamanho. */
function linhaDeBaixo(linha: Linha, linhas: Linha[]): Linha | undefined {
  return linhas
    .filter((outra) => {
      const descida = linha.y - outra.y;
      return (
        outra.pagina === linha.pagina &&
        descida > linha.altura * 0.5 &&
        descida < linha.altura * 2.5 &&
        Math.abs(outra.altura - linha.altura) < linha.altura * 0.2 &&
        outra.x < linha.x + linha.largura &&
        outra.x + outra.largura > linha.x
      );
    })
    .sort((a, b) => b.y - a.y || Math.abs(a.x - linha.x) - Math.abs(b.x - linha.x))[0];
}

function lerAPartirDe(linha: Linha, comeco: number, linhas: Linha[]): string | null {
  // Um nome pode ser cortado bem no espaço, que some no fim da linha. Por isso cada quebra tem duas
  // leituras, com e sem espaço. O tamanho escrito em cada campo do Pix mostra qual é a certa.
  let leituras = [linha.texto.slice(comeco)];
  let atual: Linha | undefined = linha;
  for (let i = 0; i < LINHAS_MAXIMAS; i++) {
    const inteiro = leituras.flatMap(procurarPix).find((codigo) => lerPix(codigo) !== null);
    if (inteiro !== undefined) return inteiro;
    atual = linhaDeBaixo(atual, linhas);
    if (!atual) break;
    const { texto } = atual;
    leituras = leituras.flatMap((leitura) => [leitura + texto, `${leitura} ${texto}`]).slice(0, LEITURAS_MAXIMAS);
  }
  // Não deu para entender. Se é mesmo um Pix, quem analisa precisa saber que ele ficou sem conferir.
  const [junta = ""] = leituras;
  return procurarPix(linha.texto)[0] ?? (/br\.gov\.bcb\.pix/i.test(junta) ? junta : null);
}

/** Devolve cada código encontrado. Os que não formam um Pix válido também vêm, para gerar um aviso. */
export function acharCopiaECola(linhas: Linha[]): string[] {
  return linhas.flatMap((linha) => {
    const comeco = linha.texto.search(COMECO);
    const codigo = comeco === -1 ? null : lerAPartirDe(linha, comeco, linhas);
    return codigo === null ? [] : [codigo];
  });
}
