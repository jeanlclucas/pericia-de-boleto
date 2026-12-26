/** Monta o resultado na tela. O texto do PDF entra sempre como texto, nunca como HTML. */

import type { Analise, CodigoTrocado } from "../src/analisar.ts";
import { compararPix, lerPix } from "../src/codigos/pix.ts";
import type { Mudanca } from "../src/comparar.ts";
import type { Situacao } from "../src/conferir.ts";
import type { PaginaDesenhada } from "../src/paginas.ts";
import type { Resumo } from "../src/resumo.ts";
import { recuperar } from "../src/versoes.ts";

type Filho = Node | string | null;

function criar<K extends keyof HTMLElementTagNameMap>(
  nome: K,
  atributos: Record<string, string> = {},
  ...filhos: Filho[]
): HTMLElementTagNameMap[K] {
  const elemento = document.createElement(nome);
  for (const [atributo, valor] of Object.entries(atributos)) elemento.setAttribute(atributo, valor);
  elemento.append(...filhos.filter((filho) => filho !== null));
  return elemento;
}

const SITUACOES: Record<Situacao, string> = {
  confere: "Confere",
  diverge: "Não combina",
  atencao: "Confira",
  ausente: "Não deu para conferir",
};

const AVISOS: Record<Analise["avisos"][number], string> = {
  "estrutura-danificada":
    "A estrutura do arquivo está danificada, e não deu para procurar versões anteriores.",
  "conteudo-depois-do-fim":
    "Há conteúdo depois do fim oficial do documento. Isso acontece em arquivos cortados ou mexidos.",
  "versoes-demais": "O arquivo tem muitas versões. Só as mais novas foram comparadas.",
  "texto-incompleto": "O documento é grande demais, e só o começo foi lido.",
  "sem-texto": "Este PDF não tem texto. Ele pode ser uma foto, e aí só dá para ler os códigos.",
  "versao-ilegivel": "Uma das versões anteriores não abriu e ficou fora da comparação.",
};

function folha(imagem: ImageData, pagina: PaginaDesenhada, descricao: string): HTMLElement {
  const { caixas, fim } = pagina;
  const canvas = criar("canvas", { role: "img", "aria-label": descricao });
  canvas.width = imagem.width;
  // A tela mais baixa que a imagem corta a parte vazia do fim da página.
  canvas.height = Math.round(imagem.height * fim);
  canvas.getContext("2d")?.putImageData(imagem, 0, 0);
  const marcas = caixas.map(({ x, y, largura, altura }) => {
    const marca = criar("span", { class: "marca-de-mudanca" });
    // As regras de segurança da página proíbem o atributo style, mas aceitam esta forma.
    Object.assign(marca.style, {
      left: `${x * 100}%`,
      top: `${(y / fim) * 100}%`,
      width: `${largura * 100}%`,
      height: `${(Math.min(altura, fim - y) / fim) * 100}%`,
    });
    return marca;
  });
  return criar("div", { class: "folha" }, canvas, ...marcas);
}

function comparacao({ paginas, analise }: Dados): HTMLElement {
  const [anterior, atual] = analise.versoes.slice(-2);
  const secao = criar("section", { class: "papeis", "aria-label": "Imagens do documento" });
  for (const desenhada of paginas) {
    const { pagina, antes, depois, caixas } = desenhada;
    const lugar = paginas.length > 1 ? `, página ${pagina}` : "";
    const marcados = caixas.length === 1 ? "1 lugar marcado" : `${caixas.length} lugares marcados`;
    const quantos = caixas.length > 0 ? `, com ${marcados}` : "";
    if (antes) {
      secao.append(
        criar(
          "figure",
          { class: "antes" },
          criar("figcaption", {}, `Antes (versão ${anterior?.numero ?? 1})${lugar}`),
          folha(antes, desenhada, `Documento antes da mudança${lugar}${quantos}`),
        ),
      );
    }
    const rotulo = antes ? `Agora (versão ${atual?.numero ?? 2})${lugar}` : `Documento${lugar}`;
    secao.append(
      criar(
        "figure",
        { class: "agora" },
        criar("figcaption", {}, rotulo),
        folha(depois, desenhada, `Documento atual${lugar}${quantos}`),
      ),
    );
  }
  return secao;
}

function troca(titulo: string, antes: string, depois: string): HTMLElement {
  return criar(
    "li",
    {},
    criar("h3", {}, titulo),
    criar(
      "dl",
      {},
      criar("dt", {}, "Antes"),
      criar("dd", { class: "saiu" }, antes || "Nada"),
      criar("dt", {}, "Agora"),
      criar("dd", { class: "entrou" }, depois || "Nada"),
    ),
  );
}

function descrever(mudanca: Mudanca): HTMLElement {
  switch (mudanca.tipo) {
    case "trocado":
      return troca("Texto trocado", mudanca.antes.texto, mudanca.depois.texto);
    case "movido":
      return criar("li", {}, criar("h3", {}, "Texto mudou de lugar"), criar("p", {}, mudanca.antes.texto));
    case "removido":
      return troca("Texto removido", mudanca.antes.texto, "");
    case "incluido":
      return troca("Texto incluído", "", mudanca.depois.texto);
  }
}

/** O texto dentro de um QR Code do Pix é difícil de ler. Quando dá, mostra só os dados que mudaram. */
function codigoTrocado({ tipo, antes, depois }: CodigoTrocado): HTMLElement[] {
  if (tipo === "barras") {
    return [troca("Código de barras trocado", antes.join("\n"), depois.join("\n"))];
  }
  const velho = antes.length === 1 ? lerPix(antes[0] ?? "") : null;
  const novo = depois.length === 1 ? lerPix(depois[0] ?? "") : null;
  const dados = velho && novo ? compararPix(velho, novo) : [];
  if (dados.length === 0) return [troca("QR Code trocado", antes.join("\n"), depois.join("\n"))];
  return dados.map((dado) => troca(`${dado.dado} no QR Code`, dado.antes, dado.depois));
}

/** Uma lista enorme travaria a página. Um boleto alterado tem poucas mudanças. */
const MUDANCAS_MOSTRADAS = 50;

function mudancas({ analise }: Dados): HTMLElement | null {
  const partes: HTMLElement[] = [];
  for (const versao of analise.versoes) {
    const itens = [
      ...analise.codigosTrocados
        .filter((codigo) => codigo.versao === versao.numero)
        .flatMap(codigoTrocado),
      ...(versao.mudancas ?? []).map(descrever),
    ];
    if (itens.length === 0) continue;
    const sobra = itens.length - MUDANCAS_MOSTRADAS;
    if (analise.versoes.length > 2) {
      partes.push(criar("h3", {}, `Da versão ${versao.numero - 1} para a ${versao.numero}`));
    }
    partes.push(criar("ul", { class: "trocas" }, ...itens.slice(0, MUDANCAS_MOSTRADAS)));
    if (sobra > 0) partes.push(criar("p", {}, `E mais ${sobra} mudanças.`));
  }
  if (partes.length === 0) return null;
  return criar("section", {}, criar("h2", {}, "O que mudou"), ...partes);
}

function escondidos({ analise }: Dados): HTMLElement | null {
  if (analise.sobrepostos.length === 0) return null;
  const itens = analise.sobrepostos.slice(0, MUDANCAS_MOSTRADAS).map(({ porBaixo, porCima }) =>
    criar(
      "li",
      {},
      criar(
        "dl",
        {},
        criar("dt", {}, "Embaixo"),
        criar("dd", { class: "saiu" }, porBaixo.texto),
        criar("dt", {}, "Em cima"),
        criar("dd", { class: "entrou" }, porCima.texto),
      ),
    ),
  );
  return criar(
    "section",
    {},
    criar("h2", {}, "Texto escondido"),
    criar("ul", { class: "trocas" }, ...itens),
  );
}

function conferencia({ analise }: Dados): HTMLElement {
  const itens = analise.conferencias.map(({ assunto, situacao, detalhe }) =>
    criar(
      "li",
      { class: situacao },
      criar("span", { class: "situacao" }, SITUACOES[situacao]),
      criar("div", {}, criar("h3", {}, assunto), criar("p", {}, detalhe)),
    ),
  );
  return criar(
    "section",
    {},
    criar("h2", {}, "Os dados combinam?"),
    criar("ul", { class: "conferencias" }, ...itens),
  );
}

/** Oferece o PDF recuperado, para a pessoa abrir e comparar por conta própria. */
function baixarAnterior({ analise, bytes }: Dados): HTMLElement | null {
  const anterior = analise.versoes.at(-2);
  if (!anterior) return null;
  const botao = criar("button", { type: "button", class: "secundario" }, `Baixar a versão ${anterior.numero}`);
  botao.addEventListener("click", () => {
    const copia = new Uint8Array(recuperar(bytes, anterior));
    const endereco = URL.createObjectURL(new Blob([copia], { type: "application/pdf" }));
    criar("a", { href: endereco, download: `versao-${anterior.numero}.pdf` }).click();
    setTimeout(() => URL.revokeObjectURL(endereco), 60_000);
  });
  return botao;
}

export interface Dados {
  nome: string;
  bytes: Uint8Array;
  analise: Analise;
  paginas: PaginaDesenhada[];
  resumo: Resumo;
  recomecar: () => void;
}

export function montarResultado(dados: Dados): DocumentFragment {
  const { nome, analise, resumo, recomecar } = dados;
  const outro = criar("button", { type: "button" }, "Analisar outro PDF");
  outro.addEventListener("click", recomecar);

  const fragmento = document.createDocumentFragment();
  fragmento.append(
    criar(
      "header",
      { class: `resumo ${resumo.nivel}` },
      criar("p", { class: "nome" }, nome),
      criar("h1", { tabindex: "-1" }, resumo.titulo),
      criar("p", {}, resumo.explicacao),
      criar("div", { class: "acoes" }, outro, baixarAnterior(dados)),
    ),
  );
  const listas = [mudancas(dados), escondidos(dados), conferencia(dados)];
  if (dados.paginas.some((pagina) => pagina.antes)) {
    fragmento.append(comparacao(dados), criar("div", { class: "detalhes" }, ...listas));
  } else {
    // Sem o antes para comparar, as listas ficam ao lado do documento.
    const coluna = criar("div", { class: "coluna" }, ...listas);
    fragmento.append(criar("div", { class: "detalhes sozinho" }, comparacao(dados), coluna));
  }
  if (analise.avisos.length > 0) {
    fragmento.append(
      criar(
        "section",
        { class: "avisos" },
        criar("h2", {}, "Limites desta análise"),
        criar("ul", {}, ...analise.avisos.map((aviso) => criar("li", {}, AVISOS[aviso]))),
      ),
    );
  }
  return fragmento;
}
