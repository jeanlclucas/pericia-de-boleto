# Ameaças

Este documento diz o que o projeto protege, de quem, e o que fica de fora. Cada defesa da lista tem um teste.

## O que está em jogo

1. **A decisão de quem vai pagar.** Um resultado tranquilo em um boleto alterado é o pior erro possível.
2. **Os dados do boleto.** Ele tem nome, CPF, endereço e valor.
3. **O computador de quem abre o arquivo.** O PDF veio de um desconhecido.

O atacante escolhe cada byte do PDF, inclusive o nome do arquivo. Ele também pode ler este código e procurar brechas. O projeto não protege de um computador já infectado nem de uma extensão maliciosa no navegador.

## Esconder a alteração

| Tentativa | O que acontece | Teste |
|---|---|---|
| Trocar o código e salvar por cima | A versão antiga é recuperada, e a troca aparece | `analisar.test.ts` |
| Salvar o arquivo muitas vezes depois da troca, para ela ficar fora do limite | A primeira versão sempre entra na comparação | `golpes.test.ts` |
| Apagar a marca do fim da versão antiga | O índice novo ainda aponta para ela, e aparece um aviso | `golpes.test.ts` |
| Escrever esse apontamento de um jeito incomum, como `/Prev 123.0` ou `/Pre#76` | Ele é entendido como o pdf.js entende. O que não dá para entender também gera o aviso | `golpes.test.ts` e `dicionario.test.ts` |
| Cobrir o texto com um retângulo e escrever por cima | Os dois textos aparecem no resultado | `conferir.test.ts` |
| Cobrir o texto com uma imagem, ou usar letras brancas | A página é desenhada com e sem as letras. Se menos da metade de uma linha aparece, ela está escondida e não conta na conferência | `golpes.test.ts` |
| Mostrar a linha falsa em uma imagem e deixar a verdadeira clara, minúscula, espremida ou deitada em um canto | A linha digitável precisa de contraste, tamanho e posição para ser lida. Sem isso, ela não vale como prova, e aparece um aviso | `golpes.test.ts` |
| Deixar a linha verdadeira só em outra página | Um aviso pede para comparar os números | `conferir.test.ts` |
| Cobrir um pedaço da linha digitável com outro número em imagem | Um vão no meio do número gera um aviso | `golpes.test.ts` |
| Usar uma caixa de texto que guarda o número certo e mostra o falso | Vale o texto que aparece na página | `golpes.test.ts` |
| Pôr um QR Code ou um copia e cola que o programa não entende | O conteúdo aparece no resultado, com um aviso. Um valor fora do padrão conta como não entendido, e o copia e cola também é lido em várias linhas | `conferir.test.ts` e `codigos.test.ts` |
| Juntar ao boleto um código de conta ou imposto | Um aviso diz que esse código não foi conferido | `conferir.test.ts` |
| [Estragar as barras](https://www.contabeis.com.br/noticias/51888/boleto-falso-confira-como-identificar-e-evite-golpes/), para a pessoa digitar o número falso | O resultado diz que só uma parte foi conferida | `golpes.test.ts` |
| Quebrar a linha digitável em pedaços e deixar um deles claro ou minúsculo | Os pedaços são juntados, e cada um precisa dar para ler | `golpes.test.ts` e `conferir.test.ts` |
| Pôr letras invisíveis no meio da linha digitável | Elas são retiradas antes da leitura | `golpes.test.ts` |

## Atacar quem analisa

| Tentativa | O que acontece | Teste |
|---|---|---|
| Fazer milhões de desenhos com um arquivo de poucos KB | A análise roda separada e é encerrada: depois de 40 segundos no navegador e de 20 no terminal | `limite.test.ts` e `tela.spec.ts` |
| Declarar uma imagem de 3,6 bilhões de pontos em menos de 1 KB | O arquivo é recusado antes de abrir a imagem. Sem essa defesa, ele fazia o navegador usar mais de 5 GB de memória, o que pode fechar a aba | `limite.test.ts` e `tela.spec.ts` |
| Pôr código no nome do arquivo ou no texto | Tudo entra na página como texto. A regra de segurança da página (CSP) também só aceita código do próprio site | `tela.spec.ts` |
| Usar caracteres que mudam o que o terminal mostra | Eles são trocados por um símbolo visível | `golpes.test.ts` |
| Enviar o boleto para outro endereço | A CSP bloqueia a conexão, mesmo se uma biblioteca tentar | `tela.spec.ts` |

## O que passa

- **Um boleto criado do zero.** Se todos os dados combinam, não há rastro. Vale também para um PDF alterado e depois gerado de novo com o código, as barras e o Pix trocados.
- **Uma letra que mostra um número e diz ser outro.** Um PDF pode trazer uma fonte em que o desenho do 9 está registrado como 1. O programa lê o que está registrado e não percebe a diferença. Quem usa as barras paga certo, mas quem digita o que vê paga errado.
- **Uma linha falsa em uma imagem, com a verdadeira bem legível em outro lugar.** O programa não lê números dentro de imagens. As duas ficam à vista, e só quem compara percebe. Também não nota um remendo em imagem sobre até três números da linha.
- **Uma tarja preta sobre a linha digitável, feita com uma letra.** O programa confere se há letras ali, e a tarja conta como uma. Ela fica à vista de quem abre o boleto.
- **Um arquivo em que o apontamento para a versão antiga foi retirado,** e não só disfarçado. Sem ele, sobra o mesmo que em um PDF gerado de novo.
- **Um QR Code que o leitor não encontra,** como um muito enfeitado. O programa não sabe que ele está ali.
- **Um arquivo que gasta muita memória de outro jeito.** O navegador não deixa limitar a memória de uma parte da página. No pior caso, a aba fecha.
- **Um [ataque de sombra](https://www.ndss-symposium.org/ndss-paper/shadow-attacks-hiding-and-replacing-content-in-signed-pdfs) em um PDF assinado.** O programa mostra as versões, mas não diz se a assinatura vale.
- **Da quarta página em diante,** só o texto é conferido. Os códigos e os textos escondidos não são procurados, e o resultado avisa.
- **O nome dentro do Pix.** Quem cria o código escreve o nome que quiser.

Por isso o melhor resultado possível é "Não achei sinais de alteração", e nunca "boleto seguro". Quem confirma o recebedor é o aplicativo do banco.

## Dependências

Ler um PDF e desenhar a página fica com o [pdf.js](https://github.com/mozilla/pdf.js), que também abre PDFs no Firefox. Ler os códigos fica com o [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp). As versões são fixas, e a checagem automática falha se alguma tiver uma vulnerabilidade grave conhecida.
