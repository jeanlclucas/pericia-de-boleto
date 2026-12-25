# Perícia de boleto

Lê um boleto em PDF, procura versões anteriores guardadas dentro do arquivo e mostra o que mudou.

> **Em construção.** Hoje funciona pelo terminal. A tela, em que o arquivo não sai do navegador, vem nas próximas etapas.

```
$ npm run analisar -- testes/exemplos/alterado.pdf

Este arquivo guarda 2 versões do documento.

Da versão 1 para a 2:
  Trocado
    antes:  00091.11113 11111.111115 11111.111115 8 16920000015000
    depois: 00099.99996 99999.999990 99999.999990 3 16920000015000

Antes de pagar, confira no aplicativo do banco o nome de quem vai receber.
```

## O problema

Em um golpe [descrito pela Kaspersky em 2024](https://www.hardware.com.br/noticias/2024-03/boletos-e-qrcode-pix-novo-golpe-frauda-pagamentos-sem-infectar-o-pc.html), o criminoso entra no e-mail da vítima e edita o boleto que já estava lá. O nome da empresa, o valor e o vencimento continuam certos. Só muda para onde vai o dinheiro.

## Como funciona

Muitos programas não reescrevem o PDF quando salvam uma mudança. Eles acrescentam a parte nova no fim do arquivo, e a versão antiga continua ali:

```
[ versão 1 ... startxref 900 %%EOF ][ mudança ... startxref 1500 %%EOF ]
```

1. `src/versoes.ts` acha onde cada versão termina. Cortar o arquivo nesse ponto devolve o documento antigo, byte por byte.
2. `src/texto.ts` lê o texto de cada versão com o [pdf.js](https://mozilla.github.io/pdf.js/), o leitor de PDF do Firefox.
3. `src/comparar.ts` compara as versões e separa o que foi trocado, movido, removido ou incluído.

## Decisões

| Decisão | Motivo |
|---|---|
| Achar as versões com código próprio | O pdf.js mostra só a versão atual. A parte difícil do projeto é justamente chegar às outras |
| Conferir o índice de cada versão | Procurar só a marca `%%EOF` acusaria PDFs que nunca foram alterados, como os preparados para abrir rápido na internet |
| Dizer o que mudou, e não "é golpe" | Uma assinatura digital também acrescenta uma versão ao arquivo. O programa mostra o fato, e a pessoa decide |
| Criar os PDFs de teste com outros programas | Se o mesmo código escrevesse e lesse os arquivos, um erro poderia esconder o outro |
| Limitar tamanho, páginas e versões | O arquivo vem de um desconhecido e pode ter sido feito para travar o programa |

## O que ele não faz

- **Não diz que um boleto é seguro.** Um PDF gerado do zero, ou "impresso" de novo, não guarda a versão anterior.
- Ainda não compara o código de barras, a linha digitável e o Pix entre si.
- Ainda não mostra mudanças em imagens e desenhos. Só avisa que algo além do texto mudou.
- Não confere se uma assinatura digital é válida.
- Não consulta bancos. Quem confirma o beneficiário é o aplicativo do banco, na hora de pagar.

## Rodar

Precisa do Node.js 22.18 ou mais novo.

```bash
npm ci
npm run analisar -- caminho/do/boleto.pdf          # acrescente a senha no fim, se houver
npm test
```

Se for testar com um boleto seu, ponha o arquivo na pasta `meus-boletos/`. Ela fica fora do Git.

## Testes

Os testes usam PDFs fictícios de um banco que não existe. Eles cobrem arquivos alterados uma e duas vezes, assinados, com anotação, com senha, danificados ao acaso e feitos para travar a leitura.

A contagem de versões também foi comparada com a do [pyHanko](https://github.com/MatthiasValvekens/pyHanko) em 517 PDFs de teste de outros projetos. O pyHanko abriu 501. Em 443, os números foram iguais. Os outros 58 são PDFs linearizados: esse formato usa dois índices em uma única gravação, o pyHanko conta os índices, e este projeto conta as gravações.

## Próximas etapas

- [x] Recuperar versões anteriores e mostrar o texto que mudou
- [ ] Comparar código de barras, linha digitável, Pix e texto da página
- [ ] Criar a tela de antes e depois no navegador
- [ ] Testar com mais arquivos maliciosos, documentar as ameaças e publicar

## Licença

[MIT](LICENSE)
