/**
 * Lê o código de um boleto bancário, que aparece de duas formas no papel:
 *
 * - código de barras: 44 números, na ordem que o leitor do banco usa;
 * - linha digitável: os mesmos dados em outra ordem, com um dígito de conferência em cada campo.
 *
 * Se as duas não trazem os mesmos dados, alguém mudou só uma delas.
 */

export interface CodigoDeBoleto {
  /** Os 44 números, na ordem do código de barras. */
  barras: string;
  banco: string;
  /** null quando o boleto deixa o valor em aberto. */
  centavos: number | null;
  /** As datas possíveis. A contagem recomeçou em 22/02/2025, então um número pode ter duas leituras. */
  vencimentos: Date[];
  /** Falso se algum dígito de conferência não bate com a conta. */
  digitosCorretos: boolean;
}

const DIA = 24 * 60 * 60 * 1000;

export function modulo10(numeros: string): number {
  let soma = 0;
  for (let i = 0; i < numeros.length; i++) {
    const numero = Number(numeros[numeros.length - 1 - i]);
    const produto = i % 2 === 0 ? numero * 2 : numero;
    soma += produto > 9 ? produto - 9 : produto;
  }
  return (10 - (soma % 10)) % 10;
}

export function modulo11(numeros: string): number {
  let soma = 0;
  for (let i = 0; i < numeros.length; i++) {
    soma += Number(numeros[numeros.length - 1 - i]) * (2 + (i % 8));
  }
  const digito = 11 - (soma % 11);
  return digito > 9 ? 1 : digito;
}

function lerVencimentos(fator: number): Date[] {
  if (fator === 0) return [];
  const datas = [new Date(Date.UTC(1997, 9, 7) + fator * DIA)];
  if (fator >= 1000) datas.push(new Date(Date.UTC(2025, 1, 22) + (fator - 1000) * DIA));
  return datas;
}

/** Lê os 44 números do código de barras. Devolve null se não for de um boleto bancário em reais. */
export function lerBarras(barras: string): CodigoDeBoleto | null {
  if (!/^\d{3}9\d{40}$/.test(barras)) return null;
  // Contas de luz, água e impostos começam com 8 e seguem outro formato.
  if (barras.startsWith("8")) return null;
  const centavos = Number(barras.slice(9, 19));
  return {
    barras,
    banco: barras.slice(0, 3),
    centavos: centavos === 0 ? null : centavos,
    vencimentos: lerVencimentos(Number(barras.slice(5, 9))),
    digitosCorretos: modulo11(barras.slice(0, 4) + barras.slice(5)) === Number(barras[4]),
  };
}

export interface LinhaDigitavel extends CodigoDeBoleto {
  /** Verdadeiro se os três primeiros campos batem, mesmo que o resto do número tenha um erro. */
  camposCorretos: boolean;
}

/** Lê os 47 números da linha digitável, com ou sem pontos e espaços. */
export function lerLinhaDigitavel(linha: string): LinhaDigitavel | null {
  const n = linha.replace(/[.\s-]/g, "");
  if (!/^\d{47}$/.test(n)) return null;
  const campos = [n.slice(0, 10), n.slice(10, 21), n.slice(21, 32)];
  const livre = n.slice(4, 9) + n.slice(10, 20) + n.slice(21, 31);
  const codigo = lerBarras(n.slice(0, 4) + n.slice(32, 47) + livre);
  if (!codigo) return null;
  const camposCorretos = campos.every((campo) => modulo10(campo.slice(0, -1)) === Number(campo.at(-1)));
  return { ...codigo, camposCorretos, digitosCorretos: codigo.digitosCorretos && camposCorretos };
}

/** Contas de luz, água e impostos têm outro formato: 44 números nas barras e 48 na linha, começando com 8. */
export function procurarContas(texto: string): string[] {
  return (
    texto.match(/(?<!\d)8(?:\d{43}(?!\d)|\d{10}[\s-]?\d(?:\s{0,5}\d{11}[\s-]?\d){3}(?!\d))/g) ?? []
  );
}

const LINHA_DIGITAVEL =
  /(?<!\d)\d{5}[.\s]?\d{5}\s{0,5}\d{5}[.\s]?\d{6}\s{0,5}\d{5}[.\s]?\d{6}\s{0,5}\d\s{0,5}\d{14}(?!\d)/g;

export function procurarLinhasDigitaveis(texto: string): LinhaDigitavel[] {
  return [...texto.matchAll(LINHA_DIGITAVEL)]
    .map((achado) => lerLinhaDigitavel(achado[0]))
    .filter((codigo) => codigo !== null);
}
