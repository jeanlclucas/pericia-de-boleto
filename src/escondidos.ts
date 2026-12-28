/**
 * Acha textos que estão no arquivo, mas não aparecem na página.
 *
 * Quem altera um boleto pode cobrir a linha digitável com uma imagem. A pessoa vê a imagem, e um
 * programa que lê só o texto continua vendo o número antigo. Para descobrir, a página é desenhada
 * duas vezes, com e sem as letras. Onde as duas ficam iguais, as letras não aparecem.
 *
 * Com a linha digitável, a exigência é maior. Escrita bem clara ou minúscula em um canto, ela
 * enganaria o programa sem ninguém notar, enquanto a imagem mostra outro número em destaque.
 */

import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

import { caixaDaLinha, type Caixa } from "./diferencas.ts";
import { desenhar, PAGINAS_DESENHADAS } from "./imagens.ts";
import { acharLinhasDigitaveis, podeSerPedaco } from "./linha-digitavel.ts";
import { temConteudo } from "./sobrepostos.ts";
import { comPdfAberto, type Linha } from "./texto.ts";

/** Com 3 pixels por ponto, dá para medir a altura de letras miúdas. */
const ESCALA = 3;
/** Soma das diferenças de vermelho, verde e azul. Letras quase brancas também contam como escondidas. */
const DIFERENCA_MINIMA = 60;

/** Para a linha digitável: um cinza médio sobre o branco, e números com pelo menos 1,4 mm. */
const DIFERENCA_PARA_LER = 360;
const ALTURA_PARA_LER = 3.9;
/** Em pontos por letra. Um número espremido também não dá para ler. */
const LARGURA_PARA_LER = 1.5;
/** Em letras. Um espaço vazio maior que este, no meio do número, é um pedaço coberto. */
const VAO_PARA_LER = 4;

interface Visivel {
  visiveis: number;
  total: number;
  /** A altura das letras e o maior espaço sem letras, de 0 a 1, em relação à página. */
  altura: number;
  vao: number;
}

/**
 * Conta em quantas partes da linha as letras aparecem. Cada parte é mais ou menos do tamanho de uma
 * letra maiúscula. Olhar a linha inteira de uma vez não basta: um remendo que deixasse a ponta de um
 * número para fora faria a linha toda parecer visível.
 */
function partesVisiveis(
  a: ImageData,
  b: ImageData,
  caixa: Caixa,
  minima: number,
): Visivel {
  const inicioX = Math.max(0, Math.floor(caixa.x * a.width));
  const inicioY = Math.max(0, Math.floor(caixa.y * a.height));
  const fimX = Math.min(a.width, Math.ceil((caixa.x + caixa.largura) * a.width));
  const fimY = Math.min(a.height, Math.ceil((caixa.y + caixa.altura) * a.height));
  const lado = Math.max(1, fimY - inicioY);
  const partes = new Set<number>();
  const fileiras = new Set<number>();
  const colunas = new Set<number>();
  for (let y = inicioY; y < fimY; y++) {
    for (let x = inicioX; x < fimX; x++) {
      const i = (y * a.width + x) * 4;
      let diferenca = 0;
      for (let cor = i; cor < i + 3; cor++) diferenca += Math.abs((a.data[cor] ?? 0) - (b.data[cor] ?? 0));
      if (diferenca < minima) continue;
      partes.add(Math.floor((x - inicioX) / lado));
      fileiras.add(y);
      colunas.add(x);
    }
  }
  const total = Math.ceil((fimX - inicioX) / lado);
  let vao = 0;
  let ultima = inicioX - 1;
  for (const x of [...[...colunas].sort((m, n) => m - n), fimX]) {
    vao = Math.max(vao, x - ultima - 1);
    ultima = x;
  }
  return { visiveis: partes.size, total, altura: fileiras.size / a.height, vao: vao / a.width };
}

/** Uma linha está escondida quando menos da metade dela aparece. */
function escondida(linha: Linha, { visiveis, total }: Visivel): boolean {
  // Uma anotação pode ter uma caixa bem maior que o texto, então o número de letras também limita.
  const esperadas = Math.min(total, linha.texto.length * 0.3);
  return visiveis === 0 || visiveis < esperadas / 2;
}

/** Diz se dá para ler a linha digitável inteira: nítida, com um tamanho razoável e sem pedaço coberto. */
function daParaLer(linha: Linha, visivel: Visivel, pagina: { width: number; height: number }): boolean {
  const porLetra = linha.largura / linha.texto.length;
  return (
    !escondida(linha, visivel) &&
    visivel.altura * pagina.height >= ALTURA_PARA_LER &&
    porLetra >= LARGURA_PARA_LER &&
    visivel.vao * pagina.width <= porLetra * VAO_PARA_LER
  );
}

export function procurarEscondidos(bytes: Uint8Array, linhas: Linha[], senha?: string): Promise<Linha[]> {
  return comPdfAberto(bytes, senha, async (pdf) => {
    const escondidos: Linha[] = [];
    const ruins = new Set<Linha>();
    for (let pagina = 1; pagina <= Math.min(pdf.numPages, PAGINAS_DESENHADAS); pagina++) {
      const daPagina = linhas.filter(
        ({ pagina: onde, texto }) => onde === pagina && (temConteudo(texto) || podeSerPedaco(texto)),
      );
      if (daPagina.length === 0) continue;
      const folha = await pdf.getPage(pagina);
      const completa = await desenhar(pdf, folha, ESCALA);
      const semLetras = await desenhar(
        pdf,
        folha,
        ESCALA,
        (i, { fnArray }) => fnArray[i] !== OPS.showText,
      );
      const tamanho = folha.getViewport({ scale: 1 });
      for (const linha of daPagina) {
        if (linha.largura === 0) {
          // Texto inclinado tem largura zero, e não dá para saber que parte da página ele ocupa. Uma
          // marca-d'água pode ser assim, mas uma linha digitável, não.
          if (podeSerPedaco(linha.texto)) ruins.add(linha);
          continue;
        }
        const caixa = caixaDaLinha(linha, tamanho);
        if (escondida(linha, partesVisiveis(completa, semLetras, caixa, DIFERENCA_MINIMA))) {
          // Sozinho, um pedaço muito curto não diz nada. Ele só importa se fizer parte do número.
          if (temConteudo(linha.texto)) escondidos.push(linha);
          else ruins.add(linha);
        } else if (podeSerPedaco(linha.texto)) {
          const nitida = partesVisiveis(completa, semLetras, caixa, DIFERENCA_PARA_LER);
          if (!daParaLer(linha, nitida, tamanho)) ruins.add(linha);
        }
      }
    }
    // Repetir em letra miúda um número que já está bem visível não esconde nada. Sem os pedaços retirados,
    // os que sobraram podem formar outro número, e por isso a busca se repete.
    let novos: Linha[];
    do {
      const codigos = acharLinhasDigitaveis(linhas.filter((linha) => !escondidos.includes(linha)));
      const legiveis = new Set(
        codigos.filter(({ pedacos }) => !pedacos.some((linha) => ruins.has(linha))).map(({ barras }) => barras),
      );
      const semProva = codigos.filter(({ barras }) => !legiveis.has(barras)).flatMap(({ pedacos }) => pedacos);
      novos = [...new Set(semProva)].filter((linha) => ruins.has(linha));
      escondidos.push(...novos);
    } while (novos.length > 0);
    return escondidos;
  });
}
