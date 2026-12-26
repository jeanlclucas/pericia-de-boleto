/**
 * Lê o texto que fica dentro do QR Code do Pix, o mesmo do "copia e cola".
 *
 * Ele segue o padrão BR Code: cada campo tem 2 números de identificação, 2 de tamanho e o conteúdo.
 *
 *   59 13 LOJA FICTICIA    campo 59 (nome de quem recebe), com 13 letras
 */

export interface Pix {
  /** O nome escrito no código. Quem cria o código escreve o que quiser: o banco mostra o verdadeiro. */
  recebedor: string;
  cidade: string;
  /** A chave de quem recebe. Só existe no Pix estático. */
  chave: string | null;
  /** O endereço onde o banco busca a cobrança. Só existe no Pix dinâmico. */
  endereco: string | null;
  /** null quando o valor não está no código, como no Pix dinâmico. */
  centavos: number | null;
  /** Falso se o código foi mudado sem refazer a conferência do final. */
  conferenciaCorreta: boolean;
}

function lerCampos(texto: string): Map<string, string> | null {
  const campos = new Map<string, string>();
  let i = 0;
  while (i < texto.length) {
    const cabeca = /^(\d{2})(\d{2})$/.exec(texto.slice(i, i + 4));
    if (!cabeca?.[1]) return null;
    const fim = i + 4 + Number(cabeca[2]);
    if (fim > texto.length || campos.has(cabeca[1])) return null;
    campos.set(cabeca[1], texto.slice(i + 4, fim));
    i = fim;
  }
  return campos;
}

/** CRC-16/CCITT, a conta de conferência que o padrão exige no último campo. */
export function crc16(bytes: Uint8Array): string {
  let resto = 0xffff;
  for (const byte of bytes) {
    resto ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      resto = resto & 0x8000 ? ((resto << 1) ^ 0x1021) & 0xffff : (resto << 1) & 0xffff;
    }
  }
  return resto.toString(16).toUpperCase().padStart(4, "0");
}

export function lerPix(texto: string): Pix | null {
  const codigo = texto.trim();
  if (codigo.length > 1000) return null;
  const campos = lerCampos(codigo);
  if (campos?.get("00") !== "01") return null;

  // A conta do Pix fica em um dos campos de 26 a 51, identificada por este nome.
  let conta: Map<string, string> | null = null;
  for (const [id, valor] of campos) {
    if (Number(id) < 26 || Number(id) > 51) continue;
    const dentro = lerCampos(valor);
    if (dentro?.get("00")?.toUpperCase() === "BR.GOV.BCB.PIX") {
      conta = dentro;
      break;
    }
  }
  if (!conta) return null;

  const valor = campos.get("54");
  const centavos = valor && /^\d{1,10}(\.\d{1,2})?$/.test(valor) ? Math.round(Number(valor) * 100) : 0;
  const endereco = conta.get("25") ?? null;
  const conferencia = campos.get("63");
  return {
    recebedor: campos.get("59") ?? "",
    cidade: campos.get("60") ?? "",
    chave: conta.get("01") ?? null,
    endereco,
    // No Pix dinâmico, a norma manda ignorar um valor escrito aqui.
    centavos: endereco || centavos === 0 ? null : centavos,
    conferenciaCorreta:
      codigo.at(-8) === "6" &&
      crc16(new TextEncoder().encode(codigo.slice(0, -4))) === conferencia?.toUpperCase(),
  };
}

/** Acha um "copia e cola" escrito na página. Todo código termina com 6304 e quatro letras ou números. */
export function procurarPix(texto: string): Pix[] {
  return [...texto.matchAll(/000201.{20,900}?6304[0-9A-Fa-f]{4}/g)]
    .map((achado) => lerPix(achado[0]))
    .filter((pix) => pix !== null);
}

/** Mostra só os dados diferentes entre dois códigos, com nomes que a pessoa entende. */
export function compararPix(antes: Pix, depois: Pix): { dado: string; antes: string; depois: string }[] {
  const dados = (pix: Pix): Record<string, string> => ({
    "Chave Pix": pix.chave ?? "",
    "Endereço da cobrança": pix.endereco ?? "",
    "Nome de quem recebe": pix.recebedor,
    Cidade: pix.cidade,
    "Valor do Pix": pix.centavos === null ? "" : (pix.centavos / 100).toFixed(2).replace(".", ","),
  });
  const novos = dados(depois);
  return Object.entries(dados(antes))
    .map(([dado, valor]) => ({ dado, antes: valor, depois: novos[dado] ?? "" }))
    .filter((linha) => linha.antes !== linha.depois);
}
