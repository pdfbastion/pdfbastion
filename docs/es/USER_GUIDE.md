# Guía de uso de PDF Bastion

[English](../USER_GUIDE.md) · [Français](../fr/USER_GUIDE.md) · **Español** ·
[Deutsch](../de/USER_GUIDE.md) · [Português](../pt/USER_GUIDE.md) · [العربية](../ar/USER_GUIDE.md)

[pdfbastion.com](https://pdfbastion.com/es) ofrece herramientas PDF gratuitas que funcionan en tu
navegador. Esta guía explica cómo usar cada herramienta, qué no puede hacer y qué hacer si algo
falla.

## Tus archivos se quedan en tu dispositivo

- Tus archivos **nunca se suben**. Las herramientas funcionan en tu navegador, en tu móvil o tu
  ordenador: nadie más puede ver tus documentos, ni siquiera nosotros.
- No se guarda nada: cierra la página y todo desaparece.
- Sin cuenta, sin anuncios, sin marca de agua, sin límite diario.
- Las herramientas usan [pdfbastion](https://github.com/pdfbastion/pdfbastion), una biblioteca de
  código abierto que no hace ninguna petición de red. Puedes comprobarlo: abre las herramientas de
  desarrollo de tu navegador, ve a la pestaña Red y usa una herramienta. No se envía ningún
  archivo.

## Cómo funciona cada herramienta

1. **Añade tus archivos.** Suéltalos en la página, pégalos (Ctrl+V o ⌘V) o elígelos en tu
   dispositivo. Las herramientas que aceptan varios archivos también aceptan una carpeta entera.
2. **Elige las opciones** que ofrece la herramienta y revisa la vista previa.
3. **Descarga el resultado.** Cuando una herramienta crea varios archivos, llegan juntos en un ZIP.

Si un PDF está protegido con contraseña, la herramienta te la pide. Todas las herramientas se usan
con el ratón, el dedo o el teclado, y el sitio está en inglés, francés, español, alemán, portugués
y árabe.

## Organizar

### Unir PDF

[Unir PDF](https://pdfbastion.com/es/merge-pdf) junta varios PDF en uno. Cada página aparece en
miniatura: arrastra archivos y páginas en el orden que quieras, o muévelos con las flechas del
teclado. También puedes girar o eliminar páginas y añadir páginas en blanco antes de unir.

- Los campos de formulario se conservan. Los campos con el mismo nombre en dos archivos se
  renombran, para no perder ninguno.
- Un PDF protegido se puede unir si conoces su contraseña; el archivo unido no tiene contraseña.

### Dividir PDF

[Dividir PDF](https://pdfbastion.com/es/split-pdf) corta un PDF en varios archivos:

- **cada página** en su propio archivo;
- **cada pocas páginas**, por ejemplo cada 2 páginas;
- **rangos personalizados**, separados por comas: `1-3, 5, 8-` da tres archivos: las páginas 1 a
  3, la página 5 y de la página 8 al final.

Las páginas se copian tal cual: nada pierde calidad.

### Organizar PDF

[Organizar PDF](https://pdfbastion.com/es/organize-pdf) permite mover, girar y eliminar páginas, o
añadir páginas en blanco, en uno o varios PDF. Selecciona varias páginas para girarlas o
eliminarlas a la vez. Obtienes un PDF nuevo; tu archivo original no cambia.

### Girar PDF

[Girar PDF](https://pdfbastion.com/es/rotate-pdf) gira algunas páginas, o todas, a la izquierda o
a la derecha. El giro se guarda en el archivo, así que cualquier lector de PDF muestra las páginas
en el sentido correcto. El contenido de la página no se vuelve a dibujar y conserva su calidad.

### Eliminar páginas

[Eliminar páginas](https://pdfbastion.com/es/delete-pdf-pages) quita las páginas que selecciones.
Desaparecen de verdad del archivo nuevo, no solo se ocultan.

### Extraer páginas

[Extraer páginas](https://pdfbastion.com/es/extract-pdf-pages) conserva solo las páginas que
elijas, en un solo PDF o en un PDF por página. A diferencia de dividir, las demás páginas se
quedan fuera.

### Comparar PDF

[Comparar PDF](https://pdfbastion.com/es/compare-pdf) muestra qué ha cambiado entre dos versiones de
un documento, página por página. Comprueba cuál es el original, intercambia los archivos si hace
falta y compara. Lo eliminado aparece en rojo, lo añadido en azul, y se enumeran las palabras
eliminadas y añadidas. Puedes descargar las páginas marcadas.

- Los metadatos, los archivos adjuntos y los enlaces no se comparan.
- Dos escaneos de la misma página siempre difieren un poco, y las palabras de un escaneo solo se
  enumeran si se ha leído con OCR.

## Convertir

### PDF a JPG y PDF a PNG

[PDF a JPG](https://pdfbastion.com/es/pdf-to-jpg) y [PDF a PNG](https://pdfbastion.com/es/pdf-to-png)
convierten cada página en una imagen. Elige la calidad: **Pantalla** (72 DPI), **Estándar**
(150 DPI) para leer en pantalla, o **Alta** (300 DPI) para imprimir.

- **JPG** da archivos más pequeños, ideal para fotos.
- **PNG** mantiene el texto y las líneas perfectamente nítidos, con archivos más grandes.

### JPG, PNG, imágenes y HEIC a PDF

[JPG a PDF](https://pdfbastion.com/es/jpg-to-pdf), [PNG a PDF](https://pdfbastion.com/es/png-to-pdf),
[Imágenes a PDF](https://pdfbastion.com/es/images-to-pdf) y
[HEIC a PDF](https://pdfbastion.com/es/heic-to-pdf) ponen una imagen en cada página. Arrastra las
imágenes para ordenarlas y elige:

- el **tamaño de página**: el de cada imagen, A4 o Carta (EE. UU.);
- la **orientación**: automática, vertical u horizontal;
- el **margen** alrededor de la imagen: ninguno, pequeño o grande.

Las fotos JPG se colocan tal cual en el PDF, sin perder calidad. Las imágenes PNG conservan sus
zonas transparentes. Imágenes a PDF acepta JPG, PNG, WebP y HEIC juntos. HEIC es el formato de
foto de los iPhone y los iPad: añade las fotos directamente, no hace falta convertirlas antes.

### PDF a texto

[PDF a texto](https://pdfbastion.com/es/pdf-to-text) muestra el texto de cada página. Cópialo en
un clic o descárgalo como archivo `.txt`. Obtienes texto plano en orden de lectura, sin fuentes,
diseño ni imágenes.

Un documento escaneado es una foto de la página: no contiene texto que extraer. Usa [OCR
PDF](#ocr-pdf) para leerlo.

### OCR PDF

[OCR PDF](https://pdfbastion.com/es/ocr-pdf) lee el texto de las páginas escaneadas (OCR significa
reconocimiento de texto).

1. Elige el **idioma del documento**: español, inglés, francés, alemán, portugués o árabe.
2. Elige el resultado: un **PDF con texto**, que se ve igual pero permite buscar y copiar el texto,
   o un **archivo de texto**.
3. Comprueba nombres, números y fechas: algunas palabras pueden leerse mal.

- Las páginas impresas y nítidas se leen bien. Los escaneos malos, la letra pequeña, las tablas y
  las fotos dan más errores, y el árabe también. La escritura a mano no es compatible.
- Las páginas que ya tienen texto no se leen, salvo que marques la opción.
- El archivo de idioma (2 MB como máximo) se descarga de pdfbastion.com al empezar. Tu documento no
  se envía.

## Editar y firmar

### Firmar PDF

[Firmar PDF](https://pdfbastion.com/es/sign-pdf) añade tu firma a una página:

1. **Escribe** tu nombre, **dibuja** tu firma con el ratón, el dedo o un lápiz, o **importa** una
   imagen de tu firma.
2. **Colócala** en la página y ajusta su tamaño. Puedes ponerla en una página o en todas, y añadir
   la fecha de hoy debajo.

Es una firma visible, como firmar en papel. **No** es una firma electrónica certificada: para eso,
usa un servicio de firma de confianza. Tu firma se queda en tu navegador y no se guarda.

### Rellenar formulario PDF

[Rellenar formulario PDF](https://pdfbastion.com/es/fill-pdf-form) encuentra los campos de un
formulario PDF: campos de texto, casillas, opciones y listas. Rellénalos y elige:

- **Hacer definitivas las respuestas**: pasan a formar parte de la página, como texto impreso, y ya
  no se pueden cambiar;
- o dejar el formulario **editable**, para terminarlo más tarde.

Si la herramienta no encuentra ningún campo, el PDF es un formulario plano, hecho para imprimir:
usa Editar PDF para escribir encima.

### Editar PDF

[Editar PDF](https://pdfbastion.com/es/edit-pdf) añade elementos encima de las páginas: texto
(tamaño y color a tu elección), imágenes como un logotipo, marcos, resaltados y recuadros blancos.
Colócalos y ajusta su tamaño en cada página.

- **No puede cambiar el texto que ya está en el PDF**. Puedes taparlo con un recuadro blanco y
  escribir encima.
- Un recuadro blanco solo **oculta** lo que hay debajo: el contenido sigue en el archivo. Para
  eliminar contenido de verdad, usa Censurar PDF.

### Marca de agua PDF

[Marca de agua PDF](https://pdfbastion.com/es/watermark-pdf) escribe un texto como CONFIDENCIAL,
BORRADOR o COPIA en cada página. Elige su tamaño, color, opacidad, dirección (en diagonal en un
sentido u otro, u horizontal) y una de las nueve posiciones. Ponla detrás del contenido para que
la página siga legible. La marca de agua pasa a formar parte de la página: para impedir que la
quiten, usa también Proteger PDF.

### Numerar páginas

[Numerar páginas](https://pdfbastion.com/es/add-page-numbers) pone un número en cada página. Elige:

- el **formato**: `1`, `1 / 12` o `- 1 -`;
- la **posición**: arriba o abajo, a la izquierda, en el centro o a la derecha;
- el **tamaño** y el **primer número**, por ejemplo para continuar otro documento;
- **Sin número en la primera página**, para una portada.

## Seguridad

### Proteger PDF

[Proteger PDF](https://pdfbastion.com/es/protect-pdf) añade una contraseña con cifrado AES-256, el
más fuerte que ofrecen los PDF. Escribe la contraseña dos veces y elige qué pueden hacer los
lectores: imprimir, copiar texto e imágenes, editar.

- **Guarda la contraseña en un lugar seguro.** Nadie puede abrir el archivo sin ella, y nadie puede
  recuperarla por ti, ni siquiera nosotros.
- La mayoría de los lectores de PDF respetan las restricciones de impresión, copia y edición, pero
  algunos programas las ignoran. La contraseña, en cambio, siempre protege el archivo.

### Desbloquear PDF

[Desbloquear PDF](https://pdfbastion.com/es/unlock-pdf) quita la contraseña de un PDF que puedes
abrir. Escribe su contraseña y obtienes una copia sin ella; el original la conserva. La herramienta
**necesita la contraseña correcta**: nunca adivina ni elude una contraseña.

### Censurar PDF

[Censurar PDF](https://pdfbastion.com/es/redact-pdf) elimina información sensible **para siempre**.
Elige qué quitar:

- **palabras o frases**, una por línea: se elimina cada aparición;
- **datos personales**: correos electrónicos, números de teléfono, números de cuenta bancaria
  (IBAN), números de tarjeta, fechas de nacimiento, números de seguridad social franceses, números
  SIRET y SIREN;
- **zonas** que dibujas en la página.

Revisa los recuadros en la vista previa y aplica. El texto, las imágenes y los dibujos bajo cada
recuadro se eliminan del archivo, no solo se tapan, y también se limpian los campos de
formulario, comentarios, marcadores y metadatos que coinciden. Elige recuadros negros o blancos,
con un texto opcional como `[CENSURADO]`.

¿Por qué no dibujar un rectángulo negro en otro programa? Un rectángulo negro solo oculta el
texto: cualquiera puede seleccionarlo y copiarlo por debajo.

- El texto dentro de imágenes (escaneos, fotos) solo se encuentra después de leerlo con [OCR
  PDF](#ocr-pdf). También puedes dibujar una zona encima.
- **Revisa siempre un documento censurado antes de compartirlo y guarda tu original.**

### Quitar metadatos

[Quitar metadatos](https://pdfbastion.com/es/remove-pdf-metadata) elimina los datos ocultos antes
de compartir un PDF. Elige qué quitar:

| Elemento               | Qué es                                                |
| ---------------------- | ----------------------------------------------------- |
| Metadatos              | Autor, título, programa, fechas                       |
| Scripts                | JavaScript que se ejecuta al abrir el archivo         |
| Adjuntos               | Archivos guardados dentro del PDF                     |
| Capas ocultas          | Contenido que no se ve en la página                   |
| Acciones de formulario | Adónde envían sus datos los formularios               |
| Enlaces                | Enlaces a sitios web                                  |
| Miniaturas             | Vistas previas de las páginas guardadas en el archivo |
| Datos privados         | Datos dejados por el programa que creó el archivo     |

Lo que muestran las páginas no cambia.

## Optimizar

### Comprimir PDF

[Comprimir PDF](https://pdfbastion.com/es/compress-pdf) hace un PDF más pequeño. Elige **Ligera**
(mejor calidad), **Recomendada** o **Fuerte** (archivo más pequeño); la herramienta muestra el
tamaño antes y después. Las imágenes se redimensionan y se vuelven a codificar, mientras que el
texto y los dibujos siguen nítidos. Un PDF hecho solo de texto suele ser ya pequeño, así que puede
reducirse muy poco.

### Reparar PDF

[Reparar PDF](https://pdfbastion.com/es/repair-pdf) reconstruye la estructura de un PDF dañado y
salva lo que todavía se puede leer. Un archivo muy dañado o cortado puede perder páginas, o no
poder guardarse. Puedes reparar varios archivos a la vez.

## Si algo falla

### La herramienta pide una contraseña

El PDF está protegido. Escribe la contraseña que usas para abrirlo. Si se rechaza, revisa la
distribución del teclado y las mayúsculas. Sin la contraseña correcta, ninguna herramienta puede
abrir el archivo: no hay forma de evitarlo.

### Documentos escaneados

Un escaneo es una imagen de la página, no texto. Por eso PDF a texto no encuentra nada en él, y
Censurar PDF no puede encontrar palabras ni datos personales. Pasa primero el escaneo por [OCR
PDF](#ocr-pdf) y abre después el resultado en estas herramientas.

El OCR puede leer mal una palabra, y Censurar PDF no encuentra una palabra mal leída: revisa cada
página después de censurar y dibuja zonas sobre lo que quede.

### Archivos grandes

No ponemos ningún límite de tamaño, pero un archivo muy grande necesita memoria de tu dispositivo,
y un móvil tiene menos que un ordenador. Si una herramienta se detiene o la página se recarga:

- cierra otras pestañas y aplicaciones;
- usa un ordenador en lugar de un móvil;
- divide primero el archivo y trabaja con las partes;
- para las imágenes, elige una calidad más baja.

### La página no funciona

Usa una versión reciente de Chrome, Edge, Firefox o Safari, con JavaScript activado. Algunas
extensiones del navegador pueden bloquear las herramientas: prueba una ventana privada. Las
herramientas funcionan en móviles, tabletas y ordenadores.

### El resultado se ve distinto en otro programa

No todos los lectores de PDF muestran los archivos igual. Si algo se ve mal, abre el archivo en
otro lector, por ejemplo tu navegador. Si el problema sigue,
[infórmanos](https://github.com/pdfbastion/pdfbastion/issues) con un archivo que lo muestre y que
no contenga datos personales.

## Contacto

Preguntas y sugerencias: **contact@pdfbastion.com**. Nunca nos envíes un documento confidencial.
