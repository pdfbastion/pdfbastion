# Guia de uso do PDF Bastion

[English](../USER_GUIDE.md) · [Français](../fr/USER_GUIDE.md) · [Español](../es/USER_GUIDE.md) ·
[Deutsch](../de/USER_GUIDE.md) · **Português** · [العربية](../ar/USER_GUIDE.md)

O [pdfbastion.com](https://pdfbastion.com/pt) oferece ferramentas de PDF gratuitas que funcionam no
seu navegador. Este guia explica como usar cada ferramenta, o que ela não faz e o que fazer quando
algo dá errado.

## Seus arquivos ficam no seu aparelho

- Seus arquivos **nunca são enviados**. As ferramentas rodam no seu navegador, no celular ou no
  computador: ninguém mais pode ver seus documentos, nem nós.
- Nada é guardado: feche a página e tudo some.
- Sem conta, sem anúncios, sem marca d'água, sem limite diário.
- As ferramentas usam o [pdfbastion](https://github.com/pdfbastion/pdfbastion), uma biblioteca de
  código aberto que não faz nenhuma requisição de rede. Você pode conferir: abra as ferramentas de
  desenvolvedor do navegador, vá até a aba Rede e use uma ferramenta. Nenhum arquivo é enviado.

## Como cada ferramenta funciona

1. **Adicione seus arquivos.** Solte-os na página, cole-os (Ctrl+V ou ⌘V) ou escolha-os no seu
   aparelho. As ferramentas que aceitam vários arquivos também aceitam uma pasta inteira.
2. **Escolha as opções** da ferramenta e confira a prévia.
3. **Baixe o resultado.** Quando uma ferramenta gera vários arquivos, eles vêm juntos em um ZIP.

Se um PDF estiver protegido por senha, a ferramenta pede a senha. Todas as ferramentas funcionam
com mouse, toque ou teclado, e o site está em inglês, francês, espanhol, alemão, português e árabe.

## Organizar

### Juntar PDF

[Juntar PDF](https://pdfbastion.com/pt/merge-pdf) une vários PDFs em um só. Cada página aparece em
miniatura: arraste arquivos e páginas na ordem que quiser ou mova-os com as setas do teclado. Você
também pode girar ou excluir páginas e adicionar páginas em branco antes de juntar.

- Os campos de formulário são mantidos. Campos com o mesmo nome em dois arquivos são renomeados,
  para nenhum se perder.
- Um PDF protegido pode ser juntado se você souber a senha; o arquivo final não tem senha.

### Dividir PDF

[Dividir PDF](https://pdfbastion.com/pt/split-pdf) corta um PDF em vários arquivos:

- **cada página** em um arquivo próprio;
- **a cada poucas páginas**, por exemplo a cada 2 páginas;
- **intervalos personalizados**, separados por vírgulas: `1-3, 5, 8-` gera três arquivos: páginas
  1 a 3, página 5 e da página 8 até o fim.

As páginas são copiadas como estão: nada perde qualidade.

### Organizar PDF

[Organizar PDF](https://pdfbastion.com/pt/organize-pdf) permite mover, girar e excluir páginas, ou
adicionar páginas em branco, em um ou vários PDFs. Selecione várias páginas para girá-las ou
excluí-las juntas. Você recebe um PDF novo; o arquivo original não muda.

### Girar PDF

[Girar PDF](https://pdfbastion.com/pt/rotate-pdf) gira algumas páginas, ou todas, para a esquerda
ou para a direita. A rotação fica salva no arquivo, então qualquer leitor de PDF mostra as páginas
na posição certa. O conteúdo da página não é redesenhado e mantém a qualidade.

### Excluir páginas

[Excluir páginas](https://pdfbastion.com/pt/delete-pdf-pages) remove as páginas que você
selecionar. Elas saem mesmo do arquivo novo, não ficam só escondidas.

### Extrair páginas

[Extrair páginas](https://pdfbastion.com/pt/extract-pdf-pages) mantém só as páginas que você
escolher, em um único PDF ou em um PDF por página. Diferente de dividir, as outras páginas ficam de
fora.

### Comparar PDF

[Comparar PDF](https://pdfbastion.com/pt/compare-pdf) mostra o que mudou entre duas versões de um
documento, página por página. Confira qual arquivo é o original, troque-os se precisar e compare. O
que foi removido fica em vermelho, o que foi adicionado fica em azul, e as palavras removidas e
adicionadas são listadas. As páginas marcadas podem ser baixadas.

- Metadados, anexos e links não são comparados.
- Duas digitalizações da mesma página sempre diferem um pouco, e as palavras de um documento
  escaneado só são listadas se ele tiver sido lido com OCR.

## Converter

### PDF para JPG e PDF para PNG

[PDF para JPG](https://pdfbastion.com/pt/pdf-to-jpg) e
[PDF para PNG](https://pdfbastion.com/pt/pdf-to-png) transformam cada página em uma imagem. Escolha
a qualidade: **Tela** (72 DPI), **Padrão** (150 DPI) para ler na tela, ou **Alta** (300 DPI) para
imprimir.

- **JPG** gera arquivos menores, ideal para fotos.
- **PNG** mantém texto e linhas perfeitamente nítidos, com arquivos maiores.

### JPG, PNG, imagens e HEIC para PDF

[JPG para PDF](https://pdfbastion.com/pt/jpg-to-pdf), [PNG para PDF](https://pdfbastion.com/pt/png-to-pdf),
[Imagens para PDF](https://pdfbastion.com/pt/images-to-pdf) e
[HEIC para PDF](https://pdfbastion.com/pt/heic-to-pdf) colocam uma imagem em cada página. Arraste
as imagens para pô-las em ordem e escolha:

- o **tamanho da página**: o mesmo de cada imagem, A4 ou Carta (EUA);
- a **orientação**: automática, retrato ou paisagem;
- a **margem** em volta da imagem: nenhuma, pequena ou grande.

As fotos JPG entram no PDF como estão, sem perder qualidade. As imagens PNG mantêm suas áreas
transparentes. Imagens para PDF aceita JPG, PNG, WebP e HEIC juntos. HEIC é o formato de foto de
iPhones e iPads: adicione as fotos diretamente, não precisa convertê-las antes.

### PDF para texto

[PDF para texto](https://pdfbastion.com/pt/pdf-to-text) mostra o texto de cada página. Copie em um
clique ou baixe como arquivo `.txt`. Você recebe texto simples na ordem de leitura, sem fontes,
layout nem imagens.

Um documento escaneado é uma foto da página: não tem texto para extrair. Use [OCR PDF](#ocr-pdf)
para ler.

### OCR PDF

[OCR PDF](https://pdfbastion.com/pt/ocr-pdf) lê o texto das páginas escaneadas (OCR significa
reconhecimento de texto).

1. Escolha o **idioma do documento**: português, inglês, espanhol, francês, alemão ou árabe.
2. Escolha o resultado: um **PDF pesquisável**, com a mesma aparência, mas com texto que pode ser
   pesquisado e copiado, ou um **arquivo de texto**.
3. Confira nomes, números e datas: algumas palavras podem ser lidas errado.

- Páginas impressas e nítidas são bem lidas. Digitalizações ruins, letras pequenas, tabelas e fotos
  geram mais erros, e o árabe também. Escrita à mão não é compatível.
- As páginas que já têm texto não são lidas, a menos que você marque a opção.
- O arquivo de idioma (2 MB no máximo) é baixado de pdfbastion.com ao iniciar. Seu documento não é
  enviado.

## Editar e assinar

### Assinar PDF

[Assinar PDF](https://pdfbastion.com/pt/sign-pdf) coloca sua assinatura em uma página:

1. **Digite** seu nome, **desenhe** sua assinatura com o mouse, o dedo ou uma caneta, ou
   **importe** uma imagem dela.
2. **Coloque-a** na página e ajuste o tamanho. Você pode pô-la em uma página ou em todas, e
   adicionar a data de hoje embaixo.

É uma assinatura visível, como assinar no papel. **Não** é uma assinatura digital certificada: para
isso, use um serviço de assinatura confiável. Sua assinatura fica no seu navegador e não é salva.

### Preencher formulário PDF

[Preencher formulário PDF](https://pdfbastion.com/pt/fill-pdf-form) encontra os campos de um
formulário PDF: campos de texto, caixas de seleção, opções e listas. Preencha e escolha:

- **Tornar as respostas definitivas**: elas passam a fazer parte da página, como texto impresso, e
  não podem mais ser alteradas;
- ou deixar o formulário **editável**, para terminar depois.

Se a ferramenta não encontrar nenhum campo, o PDF é um formulário plano, feito para imprimir: use
Editar PDF para escrever nele.

### Editar PDF

[Editar PDF](https://pdfbastion.com/pt/edit-pdf) adiciona elementos por cima das páginas: texto
(tamanho e cor à sua escolha), imagens como um logotipo, molduras, destaques e caixas brancas.
Posicione e ajuste o tamanho em cada página.

- Ele **não muda o texto que já está no PDF**. Você pode cobri-lo com uma caixa branca e escrever
  por cima.
- Uma caixa branca só **esconde** o que está embaixo: o conteúdo continua no arquivo. Para remover
  conteúdo de verdade, use Ocultar dados em PDF.

### Marca d'água em PDF

[Marca d'água em PDF](https://pdfbastion.com/pt/watermark-pdf) escreve um texto como CONFIDENCIAL,
RASCUNHO ou CÓPIA em cada página. Escolha tamanho, cor, opacidade, direção (na diagonal em um
sentido ou no outro, ou na horizontal) e uma das nove posições. Coloque-a atrás do conteúdo para a
página continuar legível. A marca d'água passa a fazer parte da página: para impedir que seja
removida, use também Proteger PDF.

### Numerar páginas

[Numerar páginas](https://pdfbastion.com/pt/add-page-numbers) põe um número em cada página.
Escolha:

- o **formato**: `1`, `1 / 12` ou `- 1 -`;
- a **posição**: em cima ou embaixo, à esquerda, no centro ou à direita;
- o **tamanho** e o **primeiro número**, por exemplo para continuar outro documento;
- **Sem número na primeira página**, para uma capa.

## Segurança

### Proteger PDF

[Proteger PDF](https://pdfbastion.com/pt/protect-pdf) adiciona uma senha com criptografia AES-256, a
mais forte que os PDFs oferecem. Digite a senha duas vezes e escolha o que os leitores podem fazer:
imprimir, copiar texto e imagens, editar.

- **Guarde a senha em um lugar seguro.** Ninguém consegue abrir o arquivo sem ela, e ninguém pode
  recuperá-la para você, nem nós.
- A maioria dos leitores de PDF respeita as restrições de impressão, cópia e edição, mas alguns
  programas as ignoram. Já a senha protege o arquivo sempre.

### Desbloquear PDF

[Desbloquear PDF](https://pdfbastion.com/pt/unlock-pdf) remove a senha de um PDF que você consegue
abrir. Digite a senha e você recebe uma cópia sem ela; o original continua com a senha. A
ferramenta **precisa da senha certa**: ela nunca adivinha nem contorna uma senha.

### Ocultar dados em PDF

[Ocultar dados em PDF](https://pdfbastion.com/pt/redact-pdf) remove informações sensíveis **de vez**.
Escolha o que remover:

- **palavras ou frases**, uma por linha: cada ocorrência é removida;
- **dados pessoais**: endereços de e-mail, números de telefone, números de conta bancária (IBAN),
  números de cartão, datas de nascimento, números da previdência social francesa, números SIRET e
  SIREN;
- **áreas** que você desenha na página.

Confira as caixas na prévia e aplique. O texto, as imagens e os desenhos sob cada caixa são
apagados do arquivo, não só cobertos, e os campos de formulário, comentários, marcadores e
metadados correspondentes também são limpos. Escolha caixas pretas ou brancas, com um texto
opcional como `[OCULTO]`.

Por que não desenhar um retângulo preto em outro programa? Um retângulo preto só esconde o texto:
qualquer pessoa ainda pode selecioná-lo e copiá-lo por baixo.

- Texto dentro de imagens (documentos escaneados, fotos) só é encontrado depois de lido com [OCR
  PDF](#ocr-pdf). Você também pode desenhar uma área sobre ele.
- **Sempre revise um documento com dados ocultados antes de compartilhar e guarde o original.**

### Remover metadados

[Remover metadados](https://pdfbastion.com/pt/remove-pdf-metadata) remove dados ocultos antes de
você compartilhar um PDF. Escolha o que remover:

| Item                | O que é                                          |
| ------------------- | ------------------------------------------------ |
| Metadados           | Autor, título, programa, datas                   |
| Scripts             | JavaScript executado ao abrir o arquivo          |
| Anexos              | Arquivos guardados dentro do PDF                 |
| Camadas ocultas     | Conteúdo que não aparece na página               |
| Ações de formulário | Para onde os formulários enviam os dados         |
| Links               | Links para sites                                 |
| Miniaturas          | Prévias das páginas guardadas no arquivo         |
| Dados privados      | Dados deixados pelo programa que criou o arquivo |

O que as páginas mostram não muda.

## Otimizar

### Comprimir PDF

[Comprimir PDF](https://pdfbastion.com/pt/compress-pdf) deixa um PDF menor. Escolha **Leve**
(melhor qualidade), **Recomendada** ou **Forte** (menor arquivo); a ferramenta mostra o tamanho
antes e depois. As imagens são redimensionadas e recodificadas, enquanto texto e desenhos continuam
nítidos. Um PDF feito só de texto costuma já ser pequeno, então pode diminuir pouco.

### Reparar PDF

[Reparar PDF](https://pdfbastion.com/pt/repair-pdf) reconstrói a estrutura de um PDF danificado e
salva o que ainda pode ser lido. Um arquivo muito danificado ou cortado pode perder páginas, ou nem
ser salvo. Você pode reparar vários arquivos de uma vez.

## Quando algo dá errado

### A ferramenta pede uma senha

O PDF está protegido. Digite a senha que você usa para abri-lo. Se ela for recusada, confira o
layout do teclado e o Caps Lock. Sem a senha certa, nenhuma ferramenta consegue abrir o arquivo:
não há como contornar isso.

### Documentos escaneados

Um documento escaneado é uma imagem da página, não texto. Por isso PDF para texto não encontra nada
nele, e Ocultar dados em PDF não encontra palavras nem dados pessoais. Passe primeiro o documento
pelo [OCR PDF](#ocr-pdf) e depois abra o resultado nessas ferramentas.

O OCR pode ler uma palavra errado, e Ocultar dados em PDF não encontra uma palavra lida errado:
confira cada página depois de ocultar os dados e desenhe áreas sobre o que sobrou.

### Arquivos grandes

Não definimos limite de tamanho, mas um arquivo muito grande precisa de memória do seu aparelho, e
celulares têm menos que computadores. Se uma ferramenta parar ou a página recarregar:

- feche outras abas e aplicativos;
- use um computador em vez do celular;
- divida o arquivo primeiro e trabalhe nas partes;
- para imagens, escolha uma qualidade menor.

### A página não funciona

Use uma versão recente do Chrome, Edge, Firefox ou Safari, com JavaScript ativado. Algumas
extensões do navegador podem bloquear as ferramentas: tente uma janela anônima. As ferramentas
funcionam em celulares, tablets e computadores.

### O resultado aparece diferente em outro programa

Nem todos os leitores de PDF mostram os arquivos do mesmo jeito. Se algo parecer errado, abra o
arquivo em outro leitor, como o seu navegador. Se o problema continuar,
[avise-nos](https://github.com/pdfbastion/pdfbastion/issues) com um arquivo que mostre o problema e
que não tenha dados pessoais.

## Contato

Perguntas e sugestões: **contact@pdfbastion.com**. Nunca nos envie um documento confidencial.
