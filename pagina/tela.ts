import { resumir } from "../src/resumo.ts";
import { TAMANHO_MAXIMO } from "../src/versoes.ts";
import type { Resposta } from "./mensagens.ts";
import { cancelar, pedirAnalise } from "./pedir.ts";
import { montarResultado } from "./resultado.ts";

function pegar<T extends HTMLElement>(id: string): T {
  const elemento = document.getElementById(id);
  if (!elemento) throw new Error(`Falta o elemento ${id}`);
  return elemento as T;
}

const PARTES = ["inicio", "espera", "pedir-senha", "falha", "resultado"] as const;
const entrada = pegar<HTMLInputElement>("arquivo");
const area = pegar("area");
const campoSenha = pegar<HTMLInputElement>("senha");
const resultado = pegar("resultado");

interface Arquivo {
  nome: string;
  bytes: Uint8Array;
}
let atual: Arquivo | null = null;
/** Muda a cada pedido. Uma resposta de um pedido antigo é ignorada. */
let pedidoAtual = 0;

/** Mostra uma parte da página e leva o foco para o título dela, para o leitor de tela anunciar. */
function mostrar(parte: (typeof PARTES)[number]): void {
  for (const id of PARTES) pegar(id).hidden = id !== parte;
  document.title = "Perícia de boleto";
  window.scrollTo(0, 0);
  pegar(parte).querySelector<HTMLElement>("h1[tabindex]")?.focus({ preventScroll: true });
}

function falhar(motivo: string): void {
  pegar("motivo").textContent = motivo;
  mostrar("falha");
}

function recomecar(): void {
  pedidoAtual++;
  cancelar();
  atual = null;
  entrada.value = "";
  campoSenha.value = "";
  resultado.replaceChildren();
  mostrar("inicio");
  entrada.focus();
}

function receber(arquivo: Arquivo, resposta: Resposta): void {
  if (resposta.tipo === "erro") {
    falhar(resposta.mensagem);
  } else if (resposta.tipo === "senha") {
    pegar("senha-errada").textContent = resposta.errada ? "Esta senha não abre o PDF." : "";
    mostrar("pedir-senha");
    campoSenha.value = "";
    if (resposta.errada) campoSenha.focus();
  } else {
    const resumo = resumir(resposta.analise);
    resultado.replaceChildren(montarResultado({ ...arquivo, ...resposta, resumo, recomecar }));
    mostrar("resultado");
    document.title = `${resumo.titulo} | Perícia de boleto`;
  }
}

async function analisar(arquivo: Arquivo, senha?: string): Promise<void> {
  const pedido = ++pedidoAtual;
  atual = arquivo;
  mostrar("espera");
  pegar("andamento").textContent = `Analisando ${arquivo.nome}`;
  const resposta = await pedirAnalise(arquivo.bytes, senha);
  if (pedido === pedidoAtual) receber(arquivo, resposta);
}

async function abrir(arquivo: File | undefined): Promise<void> {
  if (!arquivo) return;
  if (arquivo.size > TAMANHO_MAXIMO) {
    falhar("O arquivo passa de 20 MB. Um boleto costuma ter menos de 1 MB.");
    return;
  }
  try {
    await analisar({ nome: arquivo.name, bytes: new Uint8Array(await arquivo.arrayBuffer()) });
  } catch (erro) {
    console.error(erro);
    falhar("O navegador não conseguiu abrir este arquivo.");
  }
}

entrada.addEventListener("change", () => void abrir(entrada.files?.[0]));

// O arquivo pode ser solto em qualquer lugar. Sem isto, o navegador sairia da página para abri-lo.
document.addEventListener("dragover", (evento) => {
  evento.preventDefault();
  area.classList.add("recebendo");
});
document.addEventListener("dragleave", (evento) => {
  if (!evento.relatedTarget) area.classList.remove("recebendo");
});
document.addEventListener("drop", (evento) => {
  evento.preventDefault();
  area.classList.remove("recebendo");
  void abrir(evento.dataTransfer?.files[0]);
});

for (const botao of document.querySelectorAll<HTMLButtonElement>("[data-exemplo]")) {
  botao.addEventListener("click", () => {
    const nome = `${botao.dataset["exemplo"] ?? ""}.pdf`;
    void fetch(`exemplos/${nome}`)
      .then(async (resposta) => {
        if (!resposta.ok) throw new Error(nome);
        await analisar({ nome, bytes: new Uint8Array(await resposta.arrayBuffer()) });
      })
      .catch(() => falhar("Não consegui baixar o exemplo. Confira a sua internet."));
  });
}

pegar("formulario-senha").addEventListener("submit", (evento) => {
  evento.preventDefault();
  if (atual) void analisar(atual, campoSenha.value);
});
pegar("cancelar").addEventListener("click", recomecar);
for (const botao of document.querySelectorAll(".recomecar")) botao.addEventListener("click", recomecar);
