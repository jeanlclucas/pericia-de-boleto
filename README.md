# Perícia de boleto

Lê um boleto em PDF, recupera versões anteriores guardadas no arquivo e confere se os códigos e o texto combinam.

> **Em construção.** Hoje funciona pelo terminal. A tela, em que o arquivo não sai do navegador, vem nas próximas etapas.

```
$ npm run analisar -- testes/exemplos/alterado.pdf

Este arquivo guarda 2 versões do documento.

Da versão 1 para a 2:
  Trocado
    antes:  00091.11113 11111.111115 11111.111115 8 16920000015000
    depois: 00099.99996 99999.999990 99999.999990 3 16920000015000

Conferência do documento atual:
  Código de barras e linha digitável: confere. Os dois levam ao mesmo pagamento.
  Valor: confere. O código cobra R$ 150,00, e esse valor está escrito no boleto.
  ...

Antes de pagar, confira no aplicativo do banco o nome de quem vai receber.
```

## O problema

Em um golpe [descrito pela Kaspersky em 2024](https://www.hardware.com.br/noticias/2024-03/boletos-e-qrcode-pix-novo-golpe-frauda-pagamentos-sem-infectar-o-pc.html), o criminoso entra no e-mail da vítima e edita o boleto que já estava lá. O nome da empresa, o valor e o vencimento continuam certos. Só muda para onde vai o dinheiro.

## Como funciona

O programa procura a alteração de três jeitos, porque cada golpe deixa um rastro diferente.

### 1. Versões anteriores

Muitos programas não reescrevem o PDF quando salvam uma mudança. Eles acrescentam a parte nova no fim do arquivo, e a versão antiga continua ali:

```
[ versão 1 ... startxref 900 %%EOF ][ mudança ... startxref 1500 %%EOF ]
```

`src/versoes.ts` acha onde cada versão termina. Cortar o arquivo nesse ponto devolve o documento antigo, byte por byte. Depois, `src/comparar.ts` mostra o que foi trocado, movido, removido ou incluído.

### 2. Dados que não combinam

Um boleto repete os mesmos dados em vários lugares, e quem altera só um deles deixa uma diferença. O programa compara:

- o código de barras com a linha digitável;
- o valor, o vencimento e o banco do código com o que está escrito;
- o valor e o recebedor do Pix com os do boleto.

Ele também refaz as contas dos dígitos de conferência. As regras estão em `src/codigos/`.

### 3. Texto escondido

Um remendo cobre o texto antigo com um retângulo branco e escreve por cima. O texto some da tela, mas continua no arquivo. `src/sobrepostos.ts` acha textos diferentes no mesmo lugar.

## Decisões

| Decisão | Motivo |
|---|---|
| Achar as versões com código próprio | O pdf.js mostra só a versão atual. A parte difícil do projeto é justamente chegar às outras |
| Conferir o índice de cada versão | Procurar só a marca `%%EOF` acusaria PDFs que nunca foram alterados, como os preparados para abrir rápido na internet |
| Dizer o que mudou, e não "é golpe" | Uma assinatura digital também acrescenta uma versão ao arquivo. O programa mostra o fato, e a pessoa decide |
| Criar os PDFs de teste com outros programas | Se o mesmo código escrevesse e lesse os arquivos, um erro poderia esconder o outro |
| Ler os códigos da página desenhada | É o que a câmera do celular vê. Também funciona quando o boleto é uma foto |
| Analisar em um processo separado, com limite de tempo | O arquivo vem de um desconhecido. Um PDF de 4 KB pode mandar fazer milhões de desenhos para travar o programa |

## O que ele não faz

- **Não diz que um boleto é seguro.** Um golpista pode gerar um PDF do zero, com todos os dados combinando. Nesse caso, não há rastro no arquivo.
- Não confirma quem recebe. O nome escrito no Pix é livre, e o código de barras nem traz esse nome.
- Não lê contas de luz, água e impostos, que usam outro formato de código.
- Em uma foto, lê os códigos, mas não o texto.
- Pode apontar textos sobrepostos em documentos que já nascem assim. Em 475 PDFs comuns, isso aconteceu em 12.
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

Os testes usam PDFs fictícios de um banco que não existe. Eles cobrem arquivos alterados, remendados, escaneados, assinados, com senha, danificados ao acaso e feitos para travar a leitura. As contas dos códigos são testadas com os exemplos dos manuais do [Santander](https://cms.santander.com.br/sites/WPS/documentos/arq-cobranca-barras-port-jul22/25-05-06_134319_codigo-de+barras-santander-abril-2025-v36-ptbr.pdf) e do [Banco Central](https://www.bcb.gov.br/content/estabilidadefinanceira/spb_docs/ManualBRCode.pdf).

A contagem de versões também foi comparada com a do [pyHanko](https://github.com/MatthiasValvekens/pyHanko) em 517 PDFs de teste de outros projetos. O pyHanko abriu 501. Em 443, os números foram iguais. Os outros 58 são PDFs linearizados: esse formato usa dois índices em uma única gravação, o pyHanko conta os índices, e este projeto conta as gravações.

## Próximas etapas

- [x] Recuperar versões anteriores e mostrar o texto que mudou
- [x] Comparar código de barras, linha digitável, Pix e texto da página
- [ ] Criar a tela de antes e depois no navegador
- [ ] Testar com mais arquivos maliciosos, documentar as ameaças e publicar

## Licença

[MIT](LICENSE)
