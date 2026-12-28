/**
 * Leitura dos dicionários do PDF, que são listas de nome e valor: << /Size 10 /Prev 1234 >>
 *
 * Uma busca simples por "/Prev" no arquivo poderia achar esse texto dentro de uma string ou de
 * um dicionário interno. Por isso o texto é lido na ordem, separando cada parte.
 */

const ESPACO = "\0\t\n\f\r ";
const SEPARADOR = ESPACO + "()<>[]{}/%";

export function pularEspacos(texto: string, posicao: number): number {
  let i = posicao;
  while (i < texto.length) {
    const letra = texto.charAt(i);
    if (letra === "%") {
      // Comentário: vai até o fim da linha.
      while (i < texto.length && texto[i] !== "\n" && texto[i] !== "\r") i++;
    } else if (ESPACO.includes(letra)) {
      i++;
    } else {
      break;
    }
  }
  return i;
}

function fimDaString(texto: string, inicio: number): number | null {
  let abertos = 0;
  for (let i = inicio; i < texto.length; i++) {
    const letra = texto[i];
    if (letra === "\\") i++;
    else if (letra === "(") abertos++;
    else if (letra === ")" && --abertos === 0) return i + 1;
  }
  return null;
}

/** Devolve a posição depois da próxima parte: "<<", ">>", "[", "]", um nome, um número ou uma string. */
function fimDaParte(texto: string, inicio: number): number | null {
  const dois = texto.slice(inicio, inicio + 2);
  if (dois === "<<" || dois === ">>") return inicio + 2;
  const letra = texto[inicio];
  if (letra === undefined) return null;
  if (letra === "(") return fimDaString(texto, inicio);
  if (letra === "<") {
    const fim = texto.indexOf(">", inicio);
    return fim === -1 ? null : fim + 1;
  }
  if ("[]{}>)".includes(letra)) return inicio + 1;
  let i = inicio + 1;
  while (i < texto.length && !SEPARADOR.includes(texto.charAt(i))) i++;
  return i;
}

/** Um nome pode trazer letras em código: /#50rev é o mesmo que /Prev. */
export function semCodigo(nome: string): string {
  return nome.replace(/#([\dA-Fa-f]{2})/g, (_, codigo: string) => String.fromCharCode(parseInt(codigo, 16)));
}

export interface Dicionario {
  /** Valores do primeiro nível, como estão escritos no arquivo. */
  valores: Map<string, string>;
  fim: number;
}

/** Lê o dicionário que começa em `posicao`. Devolve null se não houver um dicionário completo ali. */
export function lerDicionario(texto: string, posicao: number): Dicionario | null {
  let i = pularEspacos(texto, posicao);
  if (!texto.startsWith("<<", i)) return null;
  i += 2;

  const valores = new Map<string, string>();
  let nome: string | null = null;
  let valor: string[] = [];
  let nivel = 0;
  const guardar = () => {
    // Com nome repetido vale o último, como no pdf.js. Os dois precisam ler o mesmo documento.
    if (nome !== null) valores.set(nome, valor.join(" "));
    valor = [];
  };

  for (;;) {
    i = pularEspacos(texto, i);
    const fim = fimDaParte(texto, i);
    if (fim === null) return null;
    const parte = texto.slice(i, fim);
    i = fim;

    if (nivel === 0 && parte === ">>") {
      guardar();
      return { valores, fim };
    }
    const comecaNome = nivel === 0 && parte.startsWith("/") && (nome === null || valor.length > 0);
    if (comecaNome) {
      guardar();
      nome = semCodigo(parte.slice(1));
      continue;
    }
    if (parte === "<<" || parte === "[") nivel++;
    else if (parte === ">>" || parte === "]") nivel--;
    if (nivel < 0) return null;
    valor.push(parte);
  }
}

/**
 * Lê uma posição do arquivo. "123", "+123", "123.0" e "123 0 R" valem o mesmo para o pdf.js.
 *
 * Devolve undefined se o nome não existe e null se ele existe, mas não dá para entender o valor. A
 * diferença importa: um valor estranho pode ser uma tentativa de esconder a versão anterior.
 */
export function lerPosicao(dicionario: Dicionario, nome: string): number | null | undefined {
  const valor = dicionario.valores.get(nome);
  if (valor === undefined) return undefined;
  const numero = /^\+?(\d{1,15})(?:\.0*| \d{1,5} R)?$/.exec(valor)?.[1];
  return numero === undefined ? null : Number(numero);
}
