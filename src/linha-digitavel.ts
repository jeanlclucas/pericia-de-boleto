/** Acha as linhas digitáveis escritas na página, mesmo quando os campos estão separados. */

import { procurarLinhasDigitaveis, type LinhaDigitavel } from "./codigos/boleto.ts";
import { COMECO_DA_LINHA, linhaDeBaixo, type Linha } from "./texto.ts";

export interface CodigoAchado extends LinhaDigitavel {
  pagina: number;
  /** As linhas de texto que formam o número. */
  pedacos: Linha[];
}

const SO_NUMEROS = /^[\d.\s|-]+$/;
/** São cinco campos, com um traço ou uma barra entre eles. */
const PEDACOS_MAXIMOS = 9;
const LINHAS_A_MAIS = 4;

/** Diz se o texto pode ser uma parte de uma linha digitável. */
export function podeSerPedaco(texto: string): boolean {
  return COMECO_DA_LINHA.test(texto) || SO_NUMEROS.test(texto);
}

/** Os números à direita, na mesma altura. */
function numerosAoLado(linha: Linha, linhas: Linha[]): Linha[] {
  return linhas
    .filter(
      (outra) =>
        outra.pagina === linha.pagina &&
        Math.abs(outra.y - linha.y) < 2 &&
        outra.x > linha.x &&
        SO_NUMEROS.test(outra.texto),
    )
    .sort((a, b) => a.x - b.x)
    .slice(0, PEDACOS_MAXIMOS);
}

function juntarCampos(linha: Linha, linhas: Linha[]): CodigoAchado[] {
  const comeco = linha.texto.search(COMECO_DA_LINHA);
  if (comeco === -1) return [];
  const candidatos = numerosAoLado(linha, linhas);
  // Em uma célula estreita, o número continua na linha de baixo.
  let baixo = linhaDeBaixo(linha, linhas);
  for (let i = 0; i < LINHAS_A_MAIS && baixo && SO_NUMEROS.test(baixo.texto); i++) {
    candidatos.push(baixo, ...numerosAoLado(baixo, linhas));
    baixo = linhaDeBaixo(baixo, linhas);
  }

  // Junta um pedaço por vez, para guardar só os que fazem parte do número.
  let junto = linha.texto.slice(comeco);
  for (let i = 0; i <= candidatos.length; i++) {
    // Números vizinhos poderiam se juntar por acaso. Os três primeiros campos têm um dígito de
    // conferência cada um, e isso basta para reconhecer o número sem esconder um valor trocado no fim.
    const codigos = procurarLinhasDigitaveis(junto.replace(/\s*[|-]\s*|\s+/g, " ")).filter(
      (codigo) => codigo.camposCorretos,
    );
    if (codigos.length > 0) {
      const pedacos = [linha, ...candidatos.slice(0, i)];
      return codigos.map((codigo) => ({ ...codigo, pagina: linha.pagina, pedacos }));
    }
    junto += ` ${candidatos[i]?.texto ?? ""}`;
  }
  return [];
}

export function acharLinhasDigitaveis(linhas: Linha[]): CodigoAchado[] {
  return linhas.flatMap((linha) => {
    const inteiras = procurarLinhasDigitaveis(linha.texto);
    if (inteiras.length === 0) return juntarCampos(linha, linhas);
    return inteiras.map((codigo) => ({ ...codigo, pagina: linha.pagina, pedacos: [linha] }));
  });
}
