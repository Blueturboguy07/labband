// One line for each text: English | Español | Português. "=" is the same text as in English. * stands for any text, # for a number, // for a new line.
// A new text in the app needs a line here (web/lang/lang.test.ts tells which one). Names of effects, presets, styles, sounds and keys stay as they are: names.txt.
// Speak like a musician in Latin America and Brazil: short, "tú" and "você". Most buttons have no place for a text that is much longer than in English.
export const TABLE = `
# Bars, menus and main pages
Studio | = | =
Lyrics | Letra | Letra
Settings | Ajustes | Ajustes
Effects | Efectos | Efeitos
Duplicate | Duplicar | Duplicar
Move Up | Subir | Mover para cima
Move Down | Bajar | Mover para baixo
Expand | Expandir | Expandir
Collapse | Contraer | Recolher
Hide Takes | Ocultar tomas | Ocultar takes
Show Takes | Mostrar tomas | Mostrar takes
Remove all Takes | Quitar las tomas | Remover takes
Unfreeze | Descongelar | Descongelar
Unfreeze the track to edit it | Descongela la pista para editarla | Descongele a faixa para editá-la
No room for another frozen track. Unfreeze one to make room | No hay espacio para otra pista congelada. Descongela una para hacer espacio | Não há espaço para outra faixa congelada. Descongele uma para liberar espaço
Freeze | Congelar | Congelar
Rename | Renombrar | Renomear
Change Color | Cambiar color | Mudar cor
Export as M4A | Exportar en M4A | Exportar em M4A
Export as WAV | Exportar en WAV | Exportar em WAV
Export as MP3 | Exportar en MP3 | Exportar em MP3
Export as FLAC | Exportar en FLAC | Exportar em FLAC
Export as OGG | Exportar en OGG | Exportar em OGG
Export as MIDI | Exportar en MIDI | Exportar em MIDI
about # MB | aprox. # MB | cerca de # MB
about # kB | aprox. # kB | cerca de # kB
Export failed | No se pudo exportar | Não deu para exportar
Remove | Quitar | Remover
Track name | Nombre de la pista | Nome da faixa
Exit | Salir | Sair
Save | Guardar | Salvar
Cancel | Cancelar | Cancelar
Close sheet | Cerrar panel | Fechar painel
Close menu | Cerrar menú | Fechar menu
Clear | Borrar | Limpar
Loading | Cargando | Carregando
Track | Pista | Faixa
Untitled | Sin título | Sem título
New Project | Proyecto nuevo | Novo projeto
Imported Song | Canción importada | Música importada
Voice/Audio | Voz/Audio | Voz/Áudio
Guitar | Guitarra | Guitarra
Bass | Bajo | Baixo
Drum Machine | Caja de ritmos | Drum Machine
Song | Canción | Música
Audio | = | Áudio
Language | Idioma | Idioma
Appearance | Apariencia | Aparência
System Theme | Tema del sistema | Tema do sistema
Dark theme | Oscuro | Escuro
Light theme | Claro | Claro
System | Sistema | Sistema
AI | IA | IA
NEW | NUEVO | NOVO

# Messages of the phone and the sound
Phone Microphone | Micrófono del teléfono | Microfone do celular
Built–in | Integrado | Integrado
Wired Headset | Auriculares con cable | Fone com fio
USB Headset | Auriculares USB | Fone USB
Line In | Entrada de línea | Entrada de linha
Allow the microphone in the phone settings to record | Para grabar, permite el micrófono en los ajustes del teléfono | Para gravar, permita o microfone nos ajustes do celular
The microphone did not start. Close other apps that use it and try again | El micrófono no arrancó. Cierra otras apps que lo usen y prueba otra vez | O microfone não ligou. Feche outros apps que usam ele e tente de novo
That take is almost silent. Check the microphone. | Esa toma casi no tiene sonido. Revisa el micrófono. | Esse take está quase sem som. Confira o microfone.
The phone did not start the sound. Close other sound apps | El teléfono no inició el sonido. Cierra otras apps de audio | O celular não ligou o som. Feche outros apps de áudio
The sound does not run. Open the app again | El sonido no funciona. Abre la app otra vez | O som parou. Abra o app de novo
No beeps heard. Unplug headphones and turn the volume up, or use Advanced Settings | No se oyeron los pitidos. Desconecta los auriculares y sube el volumen, o usa los ajustes avanzados | Não ouvi os bipes. Tire o fone e aumente o volume, ou use os ajustes avançados
Please do the test in Latency Fix again: this phone now plays the sound in another way | Repite la prueba de Corregir latencia: este teléfono ahora reproduce el sonido de otra forma | Repita o teste em Corrigir latência: este celular agora toca o som de outro jeito
The results were not steady. Find a quiet place | Los resultados no fueron estables. Busca un lugar tranquilo | Os resultados não foram estáveis. Procure um lugar silencioso
This recording has gaps. The phone was too slow | Esta grabación tiene cortes. El teléfono iba muy lento | Esta gravação tem falhas. O celular estava lento demais
The phone is full. A part of the recording is not saved | El teléfono está lleno. Una parte de la grabación no se guardó | O celular está cheio. Uma parte da gravação não foi salva
The phone did not save a part of the recording | El teléfono no guardó una parte de la grabación | O celular não salvou uma parte da gravação
The phone did not save the file. Try again | El teléfono no guardó el archivo. Prueba otra vez | O celular não salvou o arquivo. Tente de novo
This video does not open. Choose another one | Este video no se abre. Elige otro | Este vídeo não abre. Escolha outro
There is nothing to export yet | Todavía no hay nada para exportar | Ainda não há nada para exportar
This file does not open. Change it to MP3, WAV or M4A and try again | Este archivo no se abre. Conviértelo a MP3, WAV o M4A y prueba otra vez | Este arquivo não abre. Converta para MP3, WAV ou M4A e tente de novo
This phone cannot open * files. Change it to MP3, WAV or M4A first | Este teléfono no puede abrir archivos *. Conviértelo primero a MP3, WAV o M4A | Este celular não consegue abrir arquivos *. Converta antes para MP3, WAV ou M4A
LabBand cannot get this file from the other app. Save it on the phone first and try again | LabBand no puede obtener este archivo de la otra app. Guárdalo primero en el teléfono y prueba otra vez | O LabBand não consegue pegar este arquivo do outro app. Salve no celular primeiro e tente de novo
This file is longer than 60 minutes. Cut it first | Este archivo dura más de 60 minutos. Córtalo primero | Este arquivo tem mais de 60 minutos. Corte antes
Unable to import file. Please check that your file is not corrupted. | No se pudo importar el archivo. Revisa que no esté dañado. | Não deu para importar o arquivo. Veja se ele não está corrompido.
Report | Reportar | Relatar
This works in the app on a phone | Esto funciona en la app del teléfono | Isto funciona no app do celular
Another window is open | Hay otra ventana abierta | Há outra janela aberta
This phone has no window for files. Turn on the app “Files” in the phone settings | Este teléfono no tiene una ventana de archivos. Activa la app “Archivos” en los ajustes del teléfono | Este telefone não tem uma janela de arquivos. Ative o app “Arquivos” nos ajustes do telefone
Stop the recording first | Primero detén la grabación | Pare a gravação primeiro
This device gives LabBand only its first channel | Este dispositivo solo le da a LabBand su primer canal | Este dispositivo só dá ao LabBand o seu primeiro canal
The file could not be made | No se pudo crear el archivo | Não deu para criar o arquivo
No notes found in this sound | No hay notas en este sonido | Nenhuma nota neste som
There is no sound to mix yet | Todavía no hay sonido para mezclar | Ainda não há som para mixar
The sound file is missing | Falta el archivo de audio | Falta o arquivo de áudio
This ZIP is damaged. Download it again | Este ZIP está dañado. Descárgalo otra vez | Este ZIP está com defeito. Baixe de novo
This ZIP has a password. Unpack it first | Este ZIP tiene contraseña. Descomprímelo primero | Este ZIP tem senha. Descompacte antes
LabBand cannot unpack this ZIP. Unpack it first | LabBand no puede abrir este ZIP. Descomprímelo primero | O LabBand não consegue abrir este ZIP. Descompacte antes
This is not a MIDI file | Este no es un archivo MIDI | Este não é um arquivo MIDI
This MIDI file has no notes | Este archivo MIDI no tiene notas | Este arquivo MIDI não tem notas
The MIDI file has a track with the volume 0. That track is muted | El archivo MIDI tiene una pista con el volumen en 0. Esa pista está en silencio | O arquivo MIDI tem uma faixa com o volume em 0. Essa faixa está silenciada
This is a MIDI file. Use Import in a song to bring in its notes | Este es un archivo MIDI. Usa Importar en una canción para traer sus notas | Este é um arquivo MIDI. Use Importar em uma música para trazer as notas
This file has no sound | Este archivo no tiene sonido | Este arquivo não tem som
The file is gone. Choose it again | El archivo ya no está. Elígelo otra vez | O arquivo sumiu. Escolha de novo
The phone is full. Free some space and try again | El teléfono está lleno. Libera espacio y prueba otra vez | O celular está cheio. Libere espaço e tente de novo
This song is too long for so many tracks. Choose fewer tracks | Esta canción es muy larga para tantas pistas. Elige menos pistas | Esta música é longa demais para tantas faixas. Escolha menos faixas
Something went wrong (*) | Algo salió mal (*) | Algo deu errado (*)
Monitoring disabled | Monitoreo desactivado | Monitoramento desligado
Monitoring enabled | Monitoreo activado | Monitoramento ligado
Monitoring enabled. You hear yourself late with Bluetooth | Monitoreo activado. Con Bluetooth te escuchas con retraso | Monitoramento ligado. Com Bluetooth, você se ouve com atraso
Hear yourself with Bluetooth? | ¿Quieres escucharte con Bluetooth? | Quer se ouvir com Bluetooth?
You will hear yourself late. For no delay, use wired headphones. Do not use a Bluetooth speaker: it can howl. | Te vas a escuchar con retraso. Si no quieres retraso, usa auriculares con cable. No uses un parlante Bluetooth: puede acoplarse. | Você vai se ouvir com atraso. Se não quer atraso, use um fone com fio. Não use uma caixa de som Bluetooth: pode dar microfonia.
Turn On | Activar | Ligar
Starting the microphone | Iniciando el micrófono | Ligando o microfone
Your last recording is back | Recuperamos tu última grabación | Sua última gravação voltou
This project does not open | Este proyecto no se abre | Este projeto não abre
This phone could not save the change | El teléfono no pudo guardar el cambio | O celular não conseguiu salvar a mudança

# Sign in
publik is not reachable. Check your connection. | No hay conexión con publik. Revisa tu internet. | Sem conexão com o publik. Verifique sua internet.
publik did not send a sign-in link for this phone. Tap Sign in with publik to try again. | publik no envió un enlace para este teléfono. Toca Entrar con publik para probar otra vez. | O publik não enviou um link para este celular. Toque em Entrar com publik para tentar de novo.
publik is busy. Try again later. | publik está ocupado. Prueba más tarde. | O publik está ocupado. Tente mais tarde.
This build has no publik app token. Ask the developer for a new build. | Esta versión no tiene token de publik. Pide otra al desarrollador. | Esta versão não tem token do publik. Peça outra ao desenvolvedor.
This app token is not valid. Ask the developer for a new build. | El token de esta app no es válido. Pide otra versión al desarrollador. | O token deste app não é válido. Peça outra versão ao desenvolvedor.
publik could not set up this phone (*). | publik no pudo configurar este teléfono (*). | O publik não conseguiu configurar este celular (*).
This phone could not keep its publik key. | El teléfono no pudo guardar su clave de publik. | O celular não conseguiu guardar a chave do publik.
This phone could not keep its publik key (*). | El teléfono no pudo guardar su clave de publik (*). | O celular não conseguiu guardar a chave do publik (*).
This app uses your publik account. Tap Sign in with publik and sign in here. No browser opens. | Esta app usa tu cuenta de publik. Toca Entrar con publik e inicia sesión aquí. No se abre el navegador. | Este app usa sua conta do publik. Toque em Entrar com publik e faça login aqui. O navegador não abre.
Sign in with publik | Entrar con publik | Entrar com publik
Retry | Reintentar | Tentar de novo
Sign out of publik | Salir de publik | Sair do publik
Count app use | Contar el uso de la app | Contar o uso do app
publik counts how many people open the app. Your songs stay on this phone. | publik cuenta cuántas personas abren la app. Tus canciones se quedan en este teléfono. | O publik conta quantas pessoas abrem o app. Suas músicas ficam neste celular.

# Bug report and new version
Report a bug | Reportar un error | Relatar um erro
Report a Bug | Reportar un error | Relatar um erro
This page has a problem | Esta página tiene un problema | Esta página tem um problema
Your songs are safe. A report tells us the reason. | Tus canciones están a salvo. Un reporte nos dice la causa. | Suas músicas estão a salvo. Um relato nos mostra a causa.
Report sent | Reporte enviado | Relato enviado
Thank you. It is now with the people who build LabBand. | Gracias. Ya lo tienen las personas que hacen LabBand. | Obrigado. Ele já está com as pessoas que fazem o LabBand.
What went wrong, or what is your idea? | ¿Qué falló, o cuál es tu idea? | O que deu errado, ou qual é a sua ideia?
What did you do? What happened? What do you want to see? | ¿Qué hiciste? ¿Qué pasó? ¿Qué quieres ver? | O que você fez? O que aconteceu? O que você quer ver?
Screenshots (optional) | Capturas (opcional) | Capturas de tela (opcional)
Screenshot # | Captura # | Captura #
Remove Screenshot # | Quitar captura # | Remover captura #
Add Screenshot | Agregar captura | Adicionar captura
Email (optional) | Correo (opcional) | E-mail (opcional)
We will respond to you within 24 hours | Respondemos en menos de 24 horas | Vamos responder em até 24 horas
We will respond to you within 24 hours. | Te responderemos en menos de 24 horas. | Vamos responder em até 24 horas.
Also sent: | También se envía: | Também enviamos:
We can answer to your publik account. Your songs and recordings are not sent. | Podemos responder a tu cuenta de publik. Tus canciones y grabaciones no se envían. | Podemos responder na sua conta do publik. Suas músicas e gravações não são enviadas.
Sending... | Enviando... | Enviando...
Send Report | Enviar reporte | Enviar relato
* (edited) | * (editado) | * (editado)
* Your text stays here. | * Tu texto se queda aquí. | * Seu texto continua aqui.
Got It | Entendido | Entendi
Found a bug? Have an idea? | ¿Un error? ¿Una idea? | Achou um erro? Tem uma ideia?
Press this button at the top right at any time. Tell us what is broken, what you miss, or what you think of LabBand. | Toca este botón, arriba a la derecha, cuando quieras. Dinos qué falla, qué te falta o qué piensas de LabBand. | Toque neste botão no alto à direita quando quiser. Conte o que não funciona, o que falta ou o que você acha do LabBand.
Leave your email, and we will respond to you within 24 hours. | Déjanos tu correo y te responderemos en menos de 24 horas. | Deixe seu e-mail e vamos responder em até 24 horas.
Send Feedback | Enviar opinión | Enviar opinião
LabBand * is here. Iris installs the update. | Ya está LabBand *. Iris instala la actualización. | Chegou o LabBand *. O Iris instala a atualização.
Later | Más tarde | Depois
Update | Actualizar | Atualizar
Version * is ready | La versión * está lista | A versão * está pronta
Version * is ready. Update is on the Create page. | La versión * está lista. Actualiza en la página Crear. | A versão * está pronta. Atualize na página Criar.
To update, Android must allow LabBand to install apps. Turn it on, then come back. | Para actualizar, Android debe permitir que LabBand instale apps. Actívalo y vuelve aquí. | Para atualizar, o Android precisa permitir que o LabBand instale apps. Ative e volte aqui.
Open settings | Abrir ajustes | Abrir ajustes
Downloading version * | Descargando la versión * | Baixando a versão *
Installing version * | Instalando la versión * | Instalando a versão *
LabBand closes for the update. Open it again after a few seconds. | LabBand se cierra para actualizarse. Ábrela de nuevo en unos segundos. | O LabBand fecha para atualizar. Abra de novo em alguns segundos.
#% (* of *) | #% (* de *) | #% (* de *)
Waiting for the connection… | Esperando la conexión… | Esperando a conexão…
Checking the file | Comprobando el archivo | Verificando o arquivo
Then Android asks you. Tap Install. | Luego Android te pregunta. Toca Instalar. | Depois o Android pergunta. Toque em Instalar.
Android asks you now | Android te pregunta ahora | O Android pergunta agora
Tap Install. | Toca Instalar. | Toque em Instalar.
LabBand closes for the update. Then it opens again by itself. This can take a minute. | LabBand se cierra para actualizarse. Luego se abre sola. Puede tardar un minuto. | O LabBand fecha para atualizar. Depois ele abre sozinho. Pode levar um minuto.
Updated to * | Actualizada a * | Atualizado para *
The update did not work. Nothing changed. | La actualización no funcionó. Nada cambió. | A atualização não funcionou. Nada mudou.
Check for updates | Buscar actualizaciones | Buscar atualizações
Update automatically | Actualizar automáticamente | Atualizar automaticamente
# Sentences of Android (publik_update.xml)
The download did not work. Check your connection, then try again. | La descarga no funcionó. Revisa tu conexión y prueba de nuevo. | O download não funcionou. Verifique sua conexão e tente de novo.
The download uses * of mobile data. | La descarga usa * de datos móviles. | O download usa * de dados móveis.
Something in LabBand is not finished, for example a recording, a call or a report. Finish it first. Then press Update. | Algo en LabBand no ha terminado, por ejemplo una grabación, una llamada o un reporte. Termínalo primero. Luego toca Actualizar. | Algo no LabBand não terminou, por exemplo uma gravação, uma chamada ou um relato. Termine primeiro. Depois toque em Atualizar.
Sound plays, or the microphone is in use. Stop it first. Then press Update. | Hay sonido, o el micrófono está en uso. Detenlo primero. Luego toca Actualizar. | Há som, ou o microfone está em uso. Pare primeiro. Depois toque em Atualizar.
This phone does not have enough free storage. Make space, then press Update. | Este teléfono no tiene suficiente espacio libre. Libera espacio y toca Actualizar. | Este celular não tem espaço livre suficiente. Libere espaço e toque em Atualizar.
Checking for updates… | Buscando actualizaciones… | Buscando atualizações…
You have version *. | Tienes la versión *. | Você tem a versão *.
Version * is the newest version. | La versión * es la más nueva. | A versão * é a mais nova.
No update found. You have version *. | No hay actualización. Tienes la versión *. | Nenhuma atualização. Você tem a versão *.
On Wi-Fi, LabBand downloads a new version. It installs the version when you leave the app. | Con Wi-Fi, LabBand descarga la versión nueva. La instala cuando sales de la app. | No Wi-Fi, o LabBand baixa a versão nova. Ele instala quando você sai do app.
On Wi-Fi, LabBand downloads a new version. Then it asks you before it installs the version. | Con Wi-Fi, LabBand descarga la versión nueva. Te pregunta antes de instalarla. | No Wi-Fi, o LabBand baixa a versão nova. Ele pergunta antes de instalar.

# Create, Home, Library
Create | Crear | Criar
Start New Project | Empezar un proyecto | Começar um projeto
Import File | Importar archivo | Importar arquivo
Record Audio | Grabar audio | Gravar áudio
Recent Projects | Proyectos recientes | Projetos recentes
Tools | Herramientas | Ferramentas
All | Todo | Tudo
Practice | Practicar | Praticar
Compose | Componer | Compor
Produce | Producir | Produzir
Mastering | Masterización | Masterização
Palette | Paleta | Paleta
Tuner | Afinador | Afinador
Metronome | Metrónomo | Metrônomo
Sounds | Sonidos | Sons
Library | Biblioteca | Biblioteca
Just now | Ahora | Agora
#m ago | hace # min | há # min
#h ago | hace # h | há # h
#d ago | hace # d | há # d
Today | Hoy | Hoje
Yesterday | Ayer | Ontem
Project Settings | Ajustes del proyecto | Ajustes do projeto
Export Project | Exportar proyecto | Exportar projeto
Project imported | Proyecto importado | Projeto importado
This project file is damaged. Export it again on the other phone | Este archivo de proyecto está dañado. Expórtalo otra vez en el otro teléfono | Este arquivo de projeto está danificado. Exporte de novo no outro celular
This project comes from a newer LabBand. Update LabBand and try again | Este proyecto viene de un LabBand más nuevo. Actualiza LabBand e inténtalo de nuevo | Este projeto vem de um LabBand mais novo. Atualize o LabBand e tente de novo
This project is too large for one file. Delete some tracks first | Este proyecto es demasiado grande para un archivo. Elimina algunas pistas primero | Este projeto é grande demais para um arquivo. Apague algumas faixas primeiro
Project duplicated | Proyecto duplicado | Projeto duplicado
Projects | Proyectos | Projetos
My Projects | Míos | Meus
Deleted Projects | Eliminados | Excluídos
Search... | Buscar... | Buscar...
Search | Buscar | Buscar
Filter | Filtrar | Filtrar
Sort by | Ordenar por | Ordenar por
You | Tú | Você
No results found | Sin resultados | Nada encontrado
Your saved projects show here | Aquí verás tus proyectos guardados | Seus projetos salvos aparecem aqui
Bring songs from BandLab | Traer canciones de BandLab | Trazer músicas do BandLab
My Profile | Mi perfil | Meu perfil
New Folder | Carpeta nueva | Nova pasta
Folder name | Nombre de la carpeta | Nome da pasta
Move to Folder | Mover a una carpeta | Mover para uma pasta
Remove from Folder | Quitar de la carpeta | Tirar da pasta
Add Songs | Agregar canciones | Adicionar músicas
1 song | 1 canción | 1 música
# songs | # canciones | # músicas
Hold a song to move it | Mantén una canción para moverla | Segure uma música para movê-la
This folder has no songs yet | Esta carpeta aún no tiene canciones | Esta pasta ainda não tem músicas
All your songs are in this folder | Todas tus canciones están en esta carpeta | Todas as suas músicas estão nesta pasta
Moved to * | Movida a * | Movida para *
Removed from the folder | Quitada de la carpeta | Tirada da pasta
Delete this folder? | ¿Eliminar esta carpeta? | Excluir esta pasta?
Your songs stay in the Library. | Tus canciones se quedan en la Biblioteca. | Suas músicas ficam na Biblioteca.
Folder deleted | Carpeta eliminada | Pasta excluída
Deleted projects will be stored here for 30 days. | Los proyectos eliminados se quedan aquí 30 días. | Os projetos excluídos ficam aqui por 30 dias.
Deleted * | Eliminado: * | Excluído: *
Description | Descripción | Descrição
Description text | Texto de la descripción | Texto da descrição
Current Version | Versión actual | Versão atual
Download | Descargar | Baixar
Version History | Historial de versiones | Histórico de versões
Generating your mixdown. It might take some time, just wait a bit and do not leave this page in the meantime. | Creando tu mezcla. Puede tardar un poco. Espera un momento y no salgas de esta página. | Criando sua mix. Pode demorar um pouco. Espere um momento e não saia desta página.
Audio saved | Audio guardado | Áudio salvo
Project | Proyecto | Projeto
Name | Nombre | Nome
Date Modified | Fecha de cambio | Data de edição
Date Created | Fecha de creación | Data de criação
Restore | Restaurar | Restaurar
Project restored | Proyecto restaurado | Projeto restaurado
Delete Forever | Eliminar para siempre | Excluir para sempre
Save As | Guardar como | Salvar como
Save as | Guardar como | Salvar como
Video | = | Vídeo
Image | Imagen | Imagem
The image could not be saved | No se pudo guardar la imagen | Não deu para salvar a imagem
Delete this project forever? | ¿Eliminar este proyecto para siempre? | Excluir este projeto para sempre?
Project deleted forever | Proyecto eliminado para siempre | Projeto excluído para sempre
Project deleted | Proyecto eliminado | Projeto excluído
Delete | Eliminar | Excluir
Delete * | Eliminar * | Excluir *
Delete “*”? | ¿Eliminar “*”? | Excluir “*”?
Edit | Editar | Editar
Cover | Portada | Capa
Edit Cover | Editar portada | Editar capa
Reset Rotation | Quitar giro | Tirar rotação
Rotate 90 Degrees | Girar 90 grados | Girar 90 graus
Rotate | Girar | Girar

# Studio
Create Track | Crear pista | Criar faixa
Add Track | Agregar pista | Adicionar faixa
New Track | Pista nueva | Nova faixa
Record with AutoPitch + FX | Graba con AutoPitch + FX | Grave com AutoPitch + FX
Jam with Amps + FX | Toca con amplis + FX | Toque com amps + FX
Find your signature tone | Encuentra tu propio sonido | Encontre seu próprio som
Easily make complete tracks | Arma temas completos fácilmente | Monte faixas completas fácil
Record kits, keys and more | Graba baterías, teclas y más | Grave baterias, teclas e mais
Turn any sound into an instrument | Haz un instrumento de cualquier sonido | Faça de qualquer som um instrumento
Make beats in seconds | Haz beats en segundos | Faça beats em segundos
Find matching loops | Encuentra loops que combinan | Encontre loops que combinam
Virtual Instruments | Instrumentos virtuales | Instrumentos virtuais
Discover | Descubrir | Descobrir
Import | Importar | Importar
Beats | = | =
Track Color | Color de la pista | Cor da faixa
Color # | Color # | Cor #
Time Signature | Compás | Compasso
Beats per bar | Tiempos por compás | Tempos por compasso
Note Value | Valor de la nota | Valor da nota
OK | = | =
Project Key | Tonalidad del proyecto | Tom do projeto
Count In | Cuenta previa | Contagem inicial
Off | Apagado | Desligado
1 bar | 1 compás | 1 compasso
# bars | # compases | # compassos
Loop handle, * | Control de loop, * | Controle de loop, *
Speed handle | Control de velocidad | Controle de velocidade
* handle, * | Borde (*), * | Borda (*), *
Start | Inicio | Início
End | Fin | Fim
Effects Screen | Pantalla de efectos | Tela de efeitos
Midi Roll | Editor MIDI | Editor MIDI
Midi Editor | Editor MIDI | Editor MIDI
Live Effects | Efectos en vivo | Efeitos ao vivo
Edit Pad | Editar pad | Editar pad
Mixer | Mezclador | Mixer
Rewind | Al inicio | Voltar ao início
Undo | Deshacer | Desfazer
Redo | Rehacer | Refazer
Play | Reproducir | Tocar
Pause | Pausa | Pausar
Stop | Detener | Parar
Record | Grabar | Gravar
Cycle | Ciclo | Ciclo
Metronome enabled | Metrónomo activado | Metrônomo ligado
Metronome disabled | Metrónomo desactivado | Metrônomo desligado
You need at least 2 recorded tracks to apply AutoMix. | Necesitas al menos 2 pistas grabadas para usar AutoMix. | Você precisa de pelo menos 2 faixas gravadas para usar o AutoMix.
Select preset | Elegir preset | Escolher preset
Master volume | Volumen general | Volume geral
Cycle start | Inicio del ciclo | Início do ciclo
Cycle end | Fin del ciclo | Fim do ciclo
bar # | compás # | compasso #
bar # beat # | compás #, tiempo # | compasso #, tempo #
Pattern * region on *, from * to * | Región Patrón * en *, de * a * | Região Padrão * em *, de * a *
* region on *, from * to * | Región * en *, de * a * | Região * em *, de * a *
Connect headphones to prevent unwanted audio being recorded from other tracks in your project | Conecta auriculares para no grabar el sonido de las otras pistas del proyecto | Conecte um fone para não gravar o som das outras faixas do projeto
Record something first | Primero graba algo | Grave algo primeiro
About Retune | Sobre Retune | Sobre o Retune
Set revision key to *? | ¿Usar la tonalidad *? | Usar o tom *?
The key can be changed in the Settings | Puedes cambiar la tonalidad en Ajustes | Você pode mudar o tom em Ajustes
Take # | Toma # | Take #
Remove Take | Quitar toma | Remover take
Remove Takes | Quitar tomas | Remover takes
About Takes | Sobre las tomas | Sobre os takes
Takes | Tomas | Takes
Takes are multiple recordings of the same section. Edit and combine your favorite takes for the perfect recording. | Las tomas son varias grabaciones de la misma parte. Edita y combina las que más te gusten hasta lograr la grabación perfecta. | Takes são várias gravações do mesmo trecho. Edite e combine seus preferidos até chegar na gravação perfeita.
Select Takes | Elegir tomas | Escolher takes
The Takes button will show the recorded takes. Select a take to use it. | El botón Tomas muestra las tomas grabadas. Toca una para usarla. | O botão Takes mostra os takes gravados. Toque em um para usar.
Edit Takes | Editar tomas | Editar takes
To slice a take, set the playhead and use the region menu. To move a take, move the region. | Para cortar una toma, pon el cursor en el lugar y usa el menú de la región. Para mover una toma, mueve la región. | Para cortar um take, coloque o cursor no lugar e use o menu da região. Para mover um take, mova a região.
To remove unused takes, press and hold a take or use the region and track menus. Note that takes are lost when reinstalling the app. | Para quitar tomas que no usas, mantén presionada una toma o usa los menús de la región y la pista. Ojo: si reinstalas la app, pierdes las tomas. | Para remover takes que você não usa, segure um take ou use os menus da região e da faixa. Atenção: se você reinstalar o app, perde os takes.
Page # of # | Página # de # | Página # de #
Next | Siguiente | Avançar
Previous | Anterior | Anterior
Back | Atrás | Voltar
Go Back | Atrás | Voltar
Close | Cerrar | Fechar
Done | Listo | Pronto
Open in Studio | Abrir en el Studio | Abrir no Studio
Automation | Automatización | Automação
Open Automation | Abrir automatización | Abrir automação
Center | Centro | Centro
Automation lane, * | Automatización, * | Automação, *
Automation point on *, bar # beat #, #% | Punto de automatización en *, compás #, tiempo #, #% | Ponto de automação em *, compasso #, tempo #, #%
Close automation | Cerrar automatización | Fechar automação
Add lyrics/notes here… | Escribe aquí la letra o tus notas… | Escreva aqui a letra ou suas notas…
Volume | Volumen | Volume
Pan | Paneo | Pan
Mute | Silenciar | Silenciar
Solo | = | =
Mute * | Silenciar * | Silenciar *
Solo * | Solo * | Solo *
Unmute * | Activar * | Ativar *

# Settings
Tempo | = | Andamento
Decrease Tempo | Bajar el tempo | Diminuir andamento
Increase Tempo | Subir el tempo | Aumentar andamento
Tap Tempo | Marcar tempo | Marcar andamento
Tap tempo | Marcar tempo | Marcar andamento
Studio Settings | Ajustes del Studio | Ajustes do Studio
Display Sounds Shortcut | Mostrar acceso a Sonidos | Mostrar atalho de Sons
Metronome Volume | Volumen del metrónomo | Volume do metrônomo
Metronome volume | Volumen del metrónomo | Volume do metrônomo
MIDI Overdub | Overdub MIDI | Overdub MIDI
Enabling this will merge new MIDI recordings with existing regions | Une las grabaciones MIDI nuevas con las regiones que ya existen | Junta as novas gravações MIDI com as regiões que já existem
Quantize MIDI recordings | Cuantizar grabaciones MIDI | Quantizar gravações MIDI
With this enabled, notes in MIDI recordings will be adjusted to the nearest 1/16th | Ajusta las notas de las grabaciones MIDI a la semicorchea (1/16) más cercana | Ajusta as notas das gravações MIDI para a semicolcheia (1/16) mais próxima
Velocity slider | Control de intensidad | Controle de intensidade
A slider above the keys and the pads makes the next notes softer | Un control sobre las teclas y los pads hace más suaves las próximas notas | Um controle acima das teclas e dos pads deixa as próximas notas mais suaves
Tempo of This Sound | Tempo de este sonido | Andamento deste som
Measured | Medido | Medido
Half | La mitad | Metade
Double | El doble | Dobro
Keep # BPM | Dejar # BPM | Manter # BPM
The grid and the metronome take this tempo. The sound does not change. | La cuadrícula y el metrónomo toman este tempo. El sonido no cambia. | A grade e o metrônomo usam este andamento. O som não muda.
Input Device | Dispositivo de entrada | Dispositivo de entrada
Input Channel | Canal de entrada | Canal de entrada
Channel # | Canal # | Canal #
Channel # + # | Canal # + # | Canal # + #
Mono | Mono | Mono
Stereo | Estéreo | Estéreo
Stereo (# + #) | Estéreo (# + #) | Estéreo (# + #)
System Preference | Según el sistema | Padrão do sistema
Connected MIDI Devices | Dispositivos MIDI conectados | Dispositivos MIDI conectados
No MIDI Device | Ningún dispositivo MIDI | Nenhum dispositivo MIDI
Bluetooth MIDI Devices | Dispositivos MIDI Bluetooth | Dispositivos MIDI Bluetooth
Turn on Bluetooth and try again | Activa el Bluetooth e inténtalo de nuevo | Ative o Bluetooth e tente de novo
Allow nearby devices in the phone settings to connect a Bluetooth keyboard | Permite los dispositivos cercanos en los ajustes del teléfono para conectar un teclado Bluetooth | Permita os dispositivos próximos nas configurações do celular para conectar um teclado Bluetooth
Monitoring | Monitoreo | Monitoramento
Hear yourself in your headphones while you record. | Escúchate en los auriculares mientras grabas. | Ouça você mesmo no fone enquanto grava.
Track monitoring has been disabled to prevent audio feedback. Plug in your headphones to enable monitoring. | El monitoreo está desactivado para evitar acoples. Conecta auriculares para activarlo. | O monitoramento está desligado para evitar microfonia. Conecte um fone para ligar.
Latency Fix | Corregir latencia | Corrigir latência
Your recordings will be out of sync. | Tus grabaciones saldrán desfasadas. | Suas gravações vão ficar fora de tempo.
Troubleshooting | Solución de problemas | Solução de problemas
Audio Safe Mode | Modo seguro de audio | Modo seguro de áudio
Toggle on if you‘re having issues with recording quality or screen recording. | Actívalo si tienes problemas con la calidad o al grabar la pantalla. | Ligue se tiver problemas com a qualidade ou ao gravar a tela.
Note: may cause higher latency | Nota: puede aumentar la latencia | Nota: pode aumentar a latência
Shortcuts | Atajos | Atalhos
Help | Ayuda | Ajuda
Welcome to Studio tutorial | Tutorial de bienvenida al Studio | Tutorial de boas-vindas ao Studio
Welcome | Bienvenida | Boas-vindas
Video Tutorials | Videotutoriales | Tutoriais em vídeo
Quick Tips | Consejos rápidos | Dicas rápidas
Report a Problem | Reportar un problema | Relatar um problema
Getting Started | Primeros pasos | Primeiros passos
*: not available yet | *: aún no disponible | *: ainda não disponível
* is not available yet | *: aún no disponible | *: ainda não disponível
This screen is not built yet. | Esta pantalla todavía no está hecha. | Esta tela ainda não foi feita.
Project Actions | Acciones del proyecto | Ações do projeto
Region toolbar | Barra de la región | Barra da região
Add Sample | Agregar sample | Adicionar sample
Voice Cleaner | Limpiador de voz | Limpador de voz
Voice Changer | Cambiador de voz | Modificador de voz
Export | Exportar | Exportar
Set Key | Elegir tonalidad | Escolher tom

# Regions, project, AutoMix, mastering
Drag to adjust speed | Arrastra aquí | Arraste aqui
Gain | Ganancia | Ganho
Semitones | Semitonos | Semitons
Semitone | Semitono | Semitom
Transpose | Transponer | Transpor
Shift | Mover | Mover
Fade | = | =
Loop | = | =
Unloop | Quitar loop | Tirar loop
Loop Until Next | Loop hasta la próxima | Loop até a próxima
Merge | Unir | Unir
Merging... | Uniendo... | Unindo...
This region is silent | Esta región no suena | Esta região não tem som
Slice | Cortar | Cortar
Copy | Copiar | Copiar
Paste | Pegar | Colar
Reverse | Invertir | Inverter
AI Tools | Herramientas IA | Ferramentas IA
Add to Sampler | Al Sampler | Ao Sampler
Removing noise... | Quitando ruido... | Tirando o ruído...
Success | Listo | Pronto
Harmonizer | Armonizador | Harmonizador
Audio-to-MIDI | Audio a MIDI | Áudio para MIDI
Timestretch | Estirar tiempo | Esticar tempo
Denoise | Quitar ruido | Tirar ruído
Less | Menos | Menos
More | Más | Mais
Export the track as audio first | Primero exporta la pista como audio | Primeiro exporte a faixa como áudio
No free pads | No hay pads libres | Nenhum pad livre
Select the sampler track to use region as a pad. | Elige la pista del Sampler para usar la región como pad. | Escolha a faixa do Sampler para usar a região como pad.
Project saved | Proyecto guardado | Projeto salvo
No changes to save | No hay cambios para guardar | Nenhuma alteração para salvar
Stop recording first | Primero detén la grabación | Pare a gravação primeiro
View | Ver | Ver
Learn More | Saber más | Saiba mais
Record Video | Grabar video | Gravar vídeo
Discard all changes? | ¿Descartar todos los cambios? | Descartar todas as mudanças?
All your changes will be lost. | Vas a perder todos los cambios. | Você vai perder todas as mudanças.
Do you want to save all changes before leaving Studio? | ¿Quieres guardar los cambios antes de salir del Studio? | Quer salvar as mudanças antes de sair do Studio?
Discard | Descartar | Descartar
Loading... | Cargando... | Carregando...
Importing... | Importando... | Importando...
Exporting... | Exportando... | Exportando...
Keep your recordings in sync with your project | Mantén tus grabaciones a tiempo con el proyecto | Mantenha suas gravações no tempo do projeto
Latency is the delay between you playing a sound and the Studio recording it. Therefore, even if the timing of your performance is tight, your recordings may be delayed, causing an echo during playback. | La latencia es el tiempo entre que tocas un sonido y el Studio lo graba. Por eso, aunque toques justo a tiempo, la grabación puede quedar atrasada y sonar con eco. | Latência é o tempo entre você tocar um som e o Studio gravar. Por isso, mesmo que você toque bem no tempo, a gravação pode atrasar e soar com eco.
By testing your device’s latency, Studio can correct it automatically. Just keep in mind that using wireless headphones will introduce additional latency that Studio cannot compensate for. It is recommended to only use wired connections when recording in Studio! | Si pruebas la latencia de tu teléfono, el Studio la corrige solo. Ojo: los auriculares inalámbricos agregan un retraso que el Studio no puede corregir. ¡Para grabar, usa siempre cable! | Se você testar a latência do celular, o Studio corrige sozinho. Atenção: fones sem fio criam um atraso que o Studio não consegue corrigir. Para gravar, use sempre fone com fio!
Set Up Latency Test | Preparar la prueba | Preparar o teste
Retake Test | Repetir la prueba | Repetir o teste
Use wired headphones for the best result | Usa auriculares con cable para un mejor resultado | Use fone com fio para um resultado melhor
Learn more about latency | Más sobre la latencia | Mais sobre latência
Advanced Settings | Ajustes avanzados | Ajustes avançados
Testing... | Probando... | Testando...
Keep the phone still and stay quiet. | No muevas el teléfono y no hagas ruido. | Não mexa no celular e fique em silêncio.
Your latency is # ms | Tu latencia es de # ms | Sua latência é de # ms
Studio now moves every new recording by this time, also with wired headphones. Bluetooth headphones need their own number. | Ahora el Studio corre cada grabación nueva este tiempo, también con auriculares con cable. Los auriculares Bluetooth necesitan su propio número. | Agora o Studio ajusta cada nova gravação por esse tempo, também com fone com fio. Fones Bluetooth precisam de um número próprio.
Set the delay by hand when the test does not work. Record a short clap to a beat, then change the number until both are together. A higher number moves new recordings earlier. | Si la prueba no funciona, ajusta el retraso a mano. Graba un aplauso sobre un beat y cambia el número hasta que suenen juntos. Un número más alto adelanta las grabaciones nuevas. | Se o teste não funcionar, ajuste o atraso à mão. Grave uma palma em cima de um beat e mude o número até os dois soarem juntos. Um número maior adianta as novas gravações.
1 ms more | 1 ms más | 1 ms a mais
1 ms less | 1 ms menos | 1 ms a menos
Delay | Retraso | Atraso
Before We Begin | Antes de empezar | Antes de começar
Unplug any headphones | Desconecta los auriculares | Desconecte os fones
Find a quiet location | Busca un lugar tranquilo | Procure um lugar silencioso
A few beeps will be played. | Vas a oír unos pitidos. | Você vai ouvir alguns bipes.
Start Test | Empezar la prueba | Começar o teste
Reference matching applied | Referencia aplicada | Referência aplicada
Importing | Importando | Importando
Analyzing | Analizando | Analisando
Reference Matching | Igualar referencia | Igualar referência
Import and analyze any song to match its sound | Analiza una canción para sonar igual | Analise uma música para soar igual
Import reference | Importar referencia | Importar referência
Reference Track | Tema de referencia | Música de referência
Remove reference | Quitar referencia | Remover referência
Pause reference | Pausar referencia | Pausar referência
Play reference | Reproducir referencia | Tocar referência
Match | Igualar | Igualar
Other | Otro | Outro
Soften the mix | Suaviza la mezcla | Suavize a mix
Louder bass | Sube el bajo | Aumente o baixo
Louder drums | Sube la batería | Aumente a bateria
Make it brighter | Más brillo | Mais brilho
More prominent vocals | La voz más adelante | Voz mais na frente
Less crowded | Menos cargada | Menos carregada
Wider stereo field | Estéreo más amplio | Estéreo mais aberto
Make it more balanced | Más equilibrada | Mais equilibrada
* and * | * y * | * e *
* is pulled back to give * more room. | * está más atrás para darle espacio a *. | * ficou mais atrás para dar espaço a *.
* are pulled back to give * more room. | * están más atrás para darle espacio a *. | * ficaram mais atrás para dar espaço a *.
* is pulled back so the mix has room to breathe. | * está más atrás para que la mezcla respire. | * ficou mais atrás para a mix respirar.
* are pulled back so the mix has room to breathe. | * están más atrás para que la mezcla respire. | * ficaram mais atrás para a mix respirar.
* is brought forward. | * está más adelante. | * veio mais para a frente.
* are brought forward. | * están más adelante. | * vieram mais para a frente.
The levels already fit together. | Los niveles ya combinan bien. | Os níveis já combinam bem.
* is spread outward to clear space in the middle. | * se abre a los lados y deja libre el centro. | * se abriu para os lados e deixou o centro livre.
* are spread outward to clear space in the middle. | * se abren a los lados y dejan libre el centro. | * se abriram para os lados e deixaram o centro livre.
* is spread outward to clear space in the middle, while * remains untouched. | * se abre a los lados y deja libre el centro. * sigue igual. | * se abriu para os lados e deixou o centro livre. * continua igual.
* are spread outward to clear space in the middle, while * remains untouched. | * se abren a los lados y dejan libre el centro. * sigue igual. | * se abriram para os lados e deixaram o centro livre. * continua igual.
* is spread outward to clear space in the middle, while * remain untouched. | * se abre a los lados y deja libre el centro. * siguen igual. | * se abriu para os lados e deixou o centro livre. * continuam iguais.
* are spread outward to clear space in the middle, while * remain untouched. | * se abren a los lados y dejan libre el centro. * siguen igual. | * se abriram para os lados e deixaram o centro livre. * continuam iguais.
* remains untouched. | * sigue igual. | * continua igual.
* remain untouched. | * siguen igual. | * continuam iguais.
AutoMix applied. Skipped muted, silent, or fully automated tracks. | AutoMix aplicado. Sin las pistas en silencio, vacías o ya automatizadas. | AutoMix aplicado. Sem as faixas silenciadas, vazias ou já automatizadas.
AutoMix found no wish that it knows. Try "louder vocals", "less drums" or "wider". | AutoMix no reconoce este pedido. Prueba "voz más fuerte", "menos batería" o "más amplio". | O AutoMix não reconhece esse pedido. Tente "voz mais alta", "menos bateria" ou "mais aberto".
AutoMix applied | AutoMix aplicado | AutoMix aplicado
View changes | Ver cambios | Ver mudanças
Mixing your project... | Mezclando tu proyecto... | Mixando seu projeto...
Instructions | Instrucciones | Instruções
Optional | Opcional | Opcional
Describe the mix you want | Describe la mezcla que quieres | Descreva a mix que você quer
Mix Project | Mezclar proyecto | Mixar projeto
What’s changed | Qué cambió | O que mudou
Intensity | Intensidad | Intensidade
Intensity * | Intensidad * | Intensidade *
Input Gain | Ganancia | Ganho
Mastering on | Masterización activada | Masterização ligada
Reset | Reset | Zerar
EQ on | EQ activado | EQ ligado
Low | Graves | Graves
Mid | Medios | Médios
High | Agudos | Agudos
Light | Suave | Leve
Normal | = | =
Heavy | Fuerte | Forte
Preview position | Posición de la escucha | Posição da prévia
Apply | Aplicar | Aplicar
Reset All | Restablecer todo | Redefinir tudo
What is mastering? | ¿Para qué sirve? | Para que serve?
Mastering makes the final mix loud and clear | La masterización hace que la mezcla final suene fuerte y clara | A masterização deixa a mix final alta e clara
Discard changes without applying? | ¿Descartar los cambios sin aplicarlos? | Descartar as mudanças sem aplicar?
Your Mastering changes won’t be saved. | No se guardarán los cambios de la masterización. | As mudanças da masterização não serão salvas.
Apply Changes | Aplicar cambios | Aplicar mudanças
Discard Changes | Descartar cambios | Descartar mudanças
Eight presets for a finished sound. | Ocho presets para tu canción. | Oito presets para a sua música.
It is the last step of a song. It sets the lows, the highs, the width and the loudness of the whole mix. | Es el último paso de una canción. Ajusta los graves, los agudos, la amplitud y el volumen de toda la mezcla. | É o último passo de uma música. Ajusta os graves, os agudos, a largura e o volume da mix inteira.
A little more highs and a light compression. | Un poco más de agudos y una compresión suave. | Um pouco mais de agudos e uma compressão leve.
Much more deep bass, less mids and a narrower stereo picture. Very loud at Heavy. | Mucho más grave profundo, menos medios y un estéreo más estrecho. Con la intensidad Fuerte suena muy alto. | Muito mais grave profundo, menos médios e um estéreo mais fechado. Com a intensidade Forte, soa muito alto.
Less bass and mids, and more highs. | Menos graves y medios, y más agudos. | Menos graves e médios, e mais agudos.
More mids and highs, with added harmonics. Louder than most presets. | Más medios y agudos, con armónicos. Suena más fuerte que la mayoría. | Mais médios e agudos, com harmônicos. Mais alto que a maioria.
Less mids and highs for a soft tone. The compression keeps the level even. | Menos medios y agudos para un tono suave. La compresión mantiene parejo el nivel. | Menos médios e agudos para um timbre suave. A compressão deixa o nível uniforme.
A wider stereo picture. Less bass and more highs. | Un estéreo más amplio. Menos graves y más agudos. | Um estéreo mais aberto. Menos graves e mais agudos.
The quietest preset. Less bass and mids, and a little more highs. | El preset más bajo. Menos graves y medios, y un poco más de agudos. | O preset mais baixo. Menos graves e médios, e um pouco mais de agudos.
The loudest preset. Very wide, with strong highs and deep bass. | El preset más fuerte. Muy amplio, con agudos marcados y grave profundo. | O preset mais alto. Muito aberto, com agudos fortes e grave profundo.
Intensity and EQ | Intensidad y EQ | Intensidade e EQ
Intensity mainly sets the loudness. With EQ you set Low, Mid and High yourself. | La intensidad cambia sobre todo el volumen. Con el EQ ajustas tú los graves, medios y agudos. | A intensidade muda sobretudo o volume. Com o EQ você mesmo ajusta graves, médios e agudos.
Import Your Track | Importa tu tema | Importe sua música
Select any audio or video file | Elige cualquier archivo de audio o video | Escolha qualquer arquivo de áudio ou vídeo
Import new track | Importar otro tema | Importar outra música
* (Mastered) | = | =

# Bring songs from BandLab
On a Computer | En una computadora | No computador
In the BandLab App | En la app de BandLab | No app do BandLab
Open | Abre | Abra
and log in. Go to your | e inicia sesión. Ve a tu | e faça login. Vá para sua
Click | Haz clic en | Clique em
next to a song, then | junto a una canción y luego en | ao lado de uma música e depois em
Download Stems | Descargar stems | Baixar stems
Download the finished song too. LabBand uses it to check the level of every track. | Descarga también la canción terminada. LabBand la usa para revisar el nivel de cada pista. | Baixe também a música pronta. O LabBand usa ela para conferir o nível de cada faixa.
Send the files to this phone with | Envía los archivos a este teléfono con | Envie os arquivos para este celular com
Send the files to this phone with AirDrop or iCloud Drive. A ZIP is fine. | Envía los archivos a este teléfono con AirDrop o iCloud Drive. También sirve un ZIP. | Envie os arquivos para este celular com AirDrop ou iCloud Drive. Pode ser um ZIP.
Send the files to this phone with Quick Share, Google Drive or a cable. A ZIP is fine. | Envía los archivos a este teléfono con Quick Share, Google Drive o un cable. También sirve un ZIP. | Envie os arquivos para este celular com Quick Share, Google Drive ou um cabo. Pode ser um ZIP.
Tap | Toca | Toque em
Choose Files | Elegir archivos | Escolher arquivos
below and select all files of one song. | abajo y elige todos los archivos de una canción. | abaixo e escolha todos os arquivos de uma música.
Open the song in the BandLab Studio. Tap | Abre la canción en el Studio de BandLab. Toca | Abra a música no Studio do BandLab. Toque em
Mix View | Mezclador | Mixer
at the bottom left. | abajo a la izquierda. | embaixo à esquerda.
on a track, then | en una pista y luego | em uma faixa e depois em
Choose | Elige | Escolha
in the list of apps. The track comes to this page. | en la lista de apps. La pista llega a esta página. | na lista de apps. A faixa chega nesta página.
Go back to BandLab and send the next track, until all tracks are here. | Vuelve a BandLab y envía la siguiente pista, hasta que estén todas aquí. | Volte ao BandLab e envie a próxima faixa, até todas estarem aqui.
Or take all tracks in one step: BandLab also keeps every export in your | O trae todas las pistas de una vez: BandLab también guarda cada exportación en tu carpeta | Ou traga todas as faixas de uma vez: o BandLab também guarda cada exportação na sua pasta
Downloads | Descargas | Downloads
folder. Tap | . Toca | . Toque em
below. | abajo. | abaixo.
Drums and instruments also have | La batería y los instrumentos también tienen | A bateria e os instrumentos também têm
Bring your songs from BandLab | Trae tus canciones de BandLab | Traga suas músicas do BandLab
Every track keeps its place, its level and its sound. Your songs stay on this phone. | Cada pista conserva su lugar, su nivel y su sonido. Tus canciones se quedan en este teléfono. | Cada faixa mantém o lugar, o nível e o som. Suas músicas ficam neste celular.
BandLab says that free accounts cannot open projects in its Studio from January 22, 2027. Songs and stems stay available to download. | BandLab dice que desde el 22 de enero de 2027 las cuentas gratis no pueden abrir proyectos en su Studio. Las canciones y los stems se podrán seguir descargando. | O BandLab diz que a partir de 22 de janeiro de 2027 as contas grátis não abrem mais projetos no Studio dele. As músicas e os stems continuam disponíveis para baixar.
Effects are a part of the exported sound. The song sounds the same, but you cannot switch the old effects off. | Los efectos son parte del sonido exportado. La canción suena igual, pero no puedes apagar los efectos viejos. | Os efeitos fazem parte do som exportado. A música soa igual, mas você não pode desligar os efeitos antigos.
Checked: the tracks add up to your finished song. | Revisado: las pistas juntas suenan como tu canción terminada. | Conferido: as faixas juntas soam como sua música pronta.
Checked: every fader and pan knob is set like in your finished song. | Revisado: cada fader y cada paneo está como en tu canción terminada. | Conferido: cada fader e cada pan está como na sua música pronta.
Your finished song does not match the sum of the tracks, for example because of mastering. It comes along as a muted track, so you can compare. | Tu canción terminada no suena igual que la suma de las pistas, por ejemplo por la masterización. Viene como pista en silencio para que compares. | Sua música pronta não soa igual à soma das faixas, por exemplo por causa da masterização. Ela vem como faixa silenciada para você comparar.
From your MIDI file | De tu archivo MIDI | Do seu arquivo MIDI
From your files | De tus archivos | Dos seus arquivos
From the file name | Del nombre del archivo | Do nome do arquivo
Estimated from the sound. Change it if it is wrong | Calculado por el sonido. Cámbialo si está mal | Calculado pelo som. Mude se estiver errado
Not found. Type the tempo | No se encontró. Escribe el tempo | Não encontrado. Digite o andamento
Not found. Type the tempo from BandLab | No se encontró. Escribe el tempo de BandLab | Não encontrado. Digite o andamento do BandLab
Waiting | En espera | Na espera
Reading | Leyendo | Lendo
Notes | Notas | Notas
Silent. It comes as an empty track | Sin sonido. Llega como pista vacía | Sem som. Chega como faixa vazia
# region | # región | # região
# regions | # regiones | # regiões
Muted | En silencio | Silenciada
. Choose | . Elige | . Escolha
. Send it too, and you can edit the notes here. | . Envíalo también y podrás editar las notas aquí. | . Envie também e você pode editar as notas aqui.
· Muted | · En silencio | · Silenciada
Finished Song | Canción terminada | Música pronta
Leave out * | Dejar fuera * | Deixar fora *
Rename Song | Renombrar canción | Renomear música
MIDI has the notes, not the sound. LabBand plays them with its own instruments. | El MIDI tiene las notas, no el sonido. LabBand las toca con sus propios instrumentos. | O MIDI tem as notas, não o som. O LabBand toca as notas com os instrumentos dele.
MIDI has the notes, not the sound. For the sound of BandLab, add the WAV of this track too. | El MIDI tiene las notas, no el sonido. Para el sonido de BandLab, agrega también el WAV de esta pista. | O MIDI tem as notas, não o som. Para o som do BandLab, adicione também o WAV desta faixa.
Song Name | Nombre de la canción | Nome da música
Song name | Nombre de la canción | Nome da música
The project could not be saved | No se pudo guardar el proyecto | Não deu para salvar o projeto
Skip | Omitir | Pular
Copying your files... | Copiando tus archivos... | Copiando seus arquivos...
Only one track is here. Add the other tracks of this song, or send the next one from BandLab. | Solo hay una pista. Agrega las otras de esta canción o envía la siguiente desde BandLab. | Só há uma faixa. Adicione as outras desta música ou envie a próxima pelo BandLab.
Add Files | Agregar archivos | Adicionar arquivos
Add to Project | Agregar al proyecto | Adicionar ao projeto
Save # Projects | Guardar # proyectos | Salvar # projetos
Save Project | Guardar proyecto | Salvar projeto
Stop the import? | ¿Detener la importación? | Parar a importação?
Nothing is saved yet. Your own files stay where they are. | Todavía no se guardó nada. Tus archivos siguen donde están. | Nada foi salvo ainda. Seus arquivos continuam onde estão.
Continue | Continuar | Continuar
Stop Import | Detener | Parar
* is not a sound, MIDI or ZIP file | * no es un archivo de audio, MIDI ni ZIP | * não é um arquivo de áudio, MIDI ou ZIP
* has no tracks | * no tiene pistas | * não tem faixas
# projects imported | # proyectos importados | # projetos importados

# Tools
Import a song first | Primero importa una canción | Importe uma música primeiro
Import a song | Importa una canción | Importe uma música
Share | Compartir | Compartilhar
Position | Posición | Posição
Marker | Marcador | Marcador
Fast rewind | Retroceder | Voltar rápido
Fast forward | Adelantar | Avançar rápido
Slower | Más lento | Mais lento
Faster | Más rápido | Mais rápido
Flat | Bajar tono | Baixar tom
Sharp | Subir tono | Subir tom
SPEED | VELOCIDAD | VELOCIDADE
PITCH | TONO | TOM
Import new song | Otra canción | Outra música
Reset tooltips | Ver ayudas | Ver dicas
The introduction shows again next time | La introducción se verá la próxima vez | A introdução aparece na próxima vez
What is AudioStretch? | ¿Cómo funciona? | Como funciona?
Transcribe and learn any song with AudioStretch | Saca cualquier canción con AudioStretch | Tire qualquer música com o AudioStretch
Use AudioStretch to speed up or slow down any audio or video file without changing the pitch. Add markers for easy reference. Live-scrub audio or even freeze it at zero speed to work out tricky passages. Identify any note with the spectrum keyboard. | Con AudioStretch aceleras o frenas cualquier audio o video sin cambiar el tono. Pon marcadores para ubicarte. Escucha el audio mientras mueves la onda, o congélalo a velocidad cero, para sacar las partes difíciles. Identifica cualquier nota con el teclado de espectro. | Com o AudioStretch você acelera ou desacelera qualquer áudio ou vídeo sem mudar o tom. Coloque marcadores para se achar. Ouça o áudio enquanto move a onda, ou congele-o em velocidade zero, para tirar as partes difíceis. Identifique qualquer nota com o teclado de espectro.
Don’t show again | No mostrar más | Não mostrar mais
Get Started | Empezar | Começar
Jumpstart your next hit | Arranca tu próximo éxito | Comece seu próximo hit
Generate | Generar | Gerar
Generating your sound... | Creando tu sonido... | Criando seu som...
Genre: | Estilo: | Estilo:
Genre | Género | Gênero
Regenerate | Regenerar | Regenerar
Save as Project | Guardar como proyecto | Salvar como projeto
* Idea | Idea * | Ideia *
Edit in Studio | Editar en el Studio | Editar no Studio
TEMPO | = | ANDAMENTO
KEY | TONALIDAD | TOM
Which of the following best describes your current singing level? | ¿Cuál es tu nivel de canto hoy? | Qual é o seu nível de canto hoje?
I’m a professional vocalist looking to refine my skills | Canto profesionalmente y quiero // pulir mi técnica | Canto profissionalmente e quero // melhorar minha técnica
I’m an aspiring rockstar playing in a band, or seriously considering joining one | Canto en una banda o pienso // en serio entrar en una | Canto em uma banda ou penso // sério em entrar em uma
I’m a regular at the karaoke bar | Voy mucho al karaoke | Vou muito ao karaokê
I sing, but only in the shower | Canto, pero solo en la ducha | Canto, mas só no chuveiro
I don’t usually sing, but want to start | Casi no canto, pero quiero empezar | Não canto, mas quero começar
What do you want to improve first? | ¿Qué quieres mejorar primero? | O que você quer melhorar primeiro?
Pitch accuracy | Afinación | Afinação
Breath control | Control del aire | Controle da respiração
Vocal range | Rango vocal | Extensão vocal
Confidence | Confianza | Confiança
How often do you want to practice? | ¿Cada cuánto quieres practicar? | Com que frequência você quer praticar?
Every day | Todos los días | Todo dia
A few times a week | Varias veces por semana | Algumas vezes por semana
Once a week | Una vez por semana | Uma vez por semana
Now and then | De vez en cuando | De vez em quando
How long is a session for you? | ¿Cuánto dura una sesión para ti? | Quanto dura uma sessão para você?
# minutes | # minutos | # minutos
30 minutes or more | 30 minutos o más | 30 minutos ou mais
What is your voice range? | ¿Cuál es tu registro de voz? | Qual é o registro da sua voz?
Middle | Medio | Médio
I am not sure | No lo sé | Não sei
Ready to take your singing to the next level? | ¿Listo para cantar mejor? | Pronto para cantar melhor?
Whether you’re practicing for a gig, warming up before recording, or out to impress at your next karaoke session, VoiceTrainer is here to help with vocal exercises crafted just for you. | Si te preparas para un show, calientas antes de grabar o quieres lucirte en el karaoke, VoiceTrainer tiene ejercicios de voz para ti. | Para se preparar para um show, aquecer antes de gravar ou arrasar no karaokê, o VoiceTrainer tem exercícios de voz para você.
I’m In | Me apunto | Tô dentro
LabBand needs the microphone to hear you sing. | LabBand necesita el micrófono para oírte cantar. | O LabBand precisa do microfone para ouvir você cantar.
Nothing is recorded, nothing is sent. No question comes? Allow the microphone in the phone settings. | No se graba ni se envía nada. ¿No aparece la pregunta? Permite el micrófono en los ajustes del teléfono. | Nada é gravado nem enviado. A pergunta não aparece? Permita o microfone nos ajustes do celular.
Allow the microphone | Permitir el micrófono | Permitir o microfone
Vocal range test | Test de rango vocal | Teste de extensão vocal
Sing your lowest note and hold it | Canta tu nota más grave y mantenla | Cante sua nota mais grave e segure
Sing your highest note and hold it | Canta tu nota más aguda y mantenla | Cante sua nota mais aguda e segure
This is your range | Este es tu rango | Esta é a sua extensão
Hold it | Mantenla | Segure
Hold it… | Mantenla… | Segure…
Sing “ah” for a second or two | Canta “ah” uno o dos segundos | Cante “ah” por um ou dois segundos
I hear a sound, but no clear note. Sing “ah” a little higher and hold it. | Oigo un sonido, pero no una nota clara. Canta “ah” un poco más agudo y mantén la nota. | Ouço um som, mas não uma nota clara. Cante “ah” um pouco mais agudo e segure.
I hear a sound, but no clear note. Sing “ah” a little lower and hold it. | Oigo un sonido, pero no una nota clara. Canta “ah” un poco más grave y mantén la nota. | Ouço um som, mas não uma nota clara. Cante “ah” um pouco mais grave e segure.
Got it. This is your lowest note. | Listo. Esta es tu nota más grave. | Pronto. Esta é a sua nota mais grave.
This note is lower than your lowest note. Sing it higher, as high as you can. | Esta nota es más grave que tu nota más grave. Canta más agudo, lo más agudo que puedas. | Esta nota é mais grave que a sua nota mais grave. Cante mais agudo, o mais agudo que puder.
These two notes are very close. Sing the low one as low as you can, and the high one as high as you can. | Las dos notas están muy cerca. Canta la grave lo más grave que puedas y la aguda lo más aguda que puedas. | As duas notas estão muito perto. Cante a grave o mais grave que puder e a aguda o mais agudo que puder.
# half steps | # semitonos | # semitons
Start over | Reiniciar | Recomeçar
Try again | Repetir | Repetir
Skip the test | Saltar el test | Pular o teste
Nothing is recorded, nothing is sent. | No se graba ni se envía nada. | Nada é gravado nem enviado.
You can take the test later. Then the exercises fit your own voice. | Puedes hacer el test después. Así los ejercicios se ajustan a tu voz. | Você pode fazer o teste depois. Assim os exercícios se ajustam à sua voz.
Your range | Tu rango | Sua extensão
Take the test | Hacer el test | Fazer o teste
Take the test again | Repetir el test | Refazer o teste
Change my answers | Cambiar mis respuestas | Mudar minhas respostas
Plan of today | Plan de hoy | Plano de hoje
Your plan for today is done. | Terminaste el plan de hoy. | Você terminou o plano de hoje.
Practice days in the last 7: # | Días de práctica en los últimos 7: # | Dias de prática nos últimos 7: #
Practice days in the last 7: # of # | Días de práctica en los últimos 7: # de # | Dias de prática nos últimos 7: # de #
# of # | # de # | # de #
Best #% | Mejor: #% | Melhor: #%
Best # s | Mejor: # s | Melhor: # s
Begin | Empezar | Começar
Again | Otra vez | De novo
Up next | Sigue | A seguir
Warm-Up | Calentamiento | Aquecimento
Breathing | Respiración | Respiração
Conditioning | Entrenamiento | Treino
Humming | Tarareo | Boca fechada
Lip trill slide | Trino de labios | Vibração de lábios
Five-note scale | Escala de cinco notas | Escala de cinco notas
4-4-8 breathing | Respiración 4-4-8 | Respiração 4-4-8
Long “sss” | “Sss” largo | “Sss” longo
Hold a note | Mantener una nota | Segurar uma nota
Major scale | Escala mayor | Escala maior
Octave jumps | Saltos de octava | Saltos de oitava
Copy the tune | Copia la melodía | Copie a melodia
Close your lips and hum “mmm” on these five notes. | Cierra los labios y canta “mmm” en estas cinco notas. | Feche os lábios e cante “mmm” nestas cinco notas.
Let your lips flutter, or sing “oo”. Slide up and down without a step. | Haz vibrar los labios o canta “uu”. Sube y baja sin escalones. | Faça os lábios vibrarem ou cante “uu”. Suba e desça sem degraus.
Sing “ah” up five notes and down again. | Canta “ah” cinco notas hacia arriba y de vuelta. | Cante “ah” subindo cinco notas e descendo.
Breathe in with the circle, hold, and let the air out slowly. | Toma aire con el círculo, aguanta y suelta el aire despacio. | Inspire com o círculo, segure e solte o ar devagar.
Take a deep breath. Tap the circle and hold a long, even “sss”. Tap again when your air is out. | Respira hondo. Toca el círculo y haz un “sss” largo y parejo. Toca otra vez cuando se acabe el aire. | Respire fundo. Toque no círculo e faça um “sss” longo e igual. Toque de novo quando o ar acabar.
Sing “ah” and keep the note steady to its end. | Canta “ah” y mantén la nota firme hasta el final. | Cante “ah” e mantenha a nota firme até o fim.
Sing “la” up the scale and down again. | Canta “la” por la escala hacia arriba y de vuelta. | Cante “lá” subindo a escala e descendo.
Sing “no” and jump to the high note and back. | Canta “no”, salta a la nota aguda y vuelve. | Cante “nô”, pule para a nota aguda e volte.
Listen to the short tune and sing it back on “la”. | Escucha la melodía corta y cántala con “la”. | Ouça a melodia curta e cante com “lá”.
Listen first, then sing | Primero escucha, luego canta | Primeiro ouça, depois cante
Listen | Escucha | Ouça
Sing | Canta | Cante
Get ready | Prepárate | Prepare-se
Paused | En pausa | Pausado
Once more | Una vez más | Mais uma vez
Turn up the volume to hear the notes | Sube el volumen para oír las notas | Aumente o volume para ouvir as notas
I did not hear you. Come closer to the phone. | No te oí. Acércate al teléfono. | Não ouvi você. Chegue mais perto do celular.
Great, in tune | Muy bien, afinado | Muito bem, afinado
Nearly. Keep each note steady. | Casi. Mantén firme cada nota. | Quase. Mantenha cada nota firme.
Right notes, but late. Sing with the line. | Notas correctas, pero tarde. Canta con la línea. | Notas certas, mas atrasadas. Cante com a linha.
Listen again and follow the notes. | Escucha otra vez y sigue las notas. | Ouça de novo e siga as notas.
Too low. Listen again. | Muy grave. Escucha otra vez. | Grave demais. Ouça de novo.
Too high. Listen again. | Muy agudo. Escucha otra vez. | Agudo demais. Ouça de novo.
A little low | Un poco grave | Um pouco grave
A little high | Un poco agudo | Um pouco agudo
in tune | afinado | afinado
Great singing | Cantaste muy bien | Você cantou muito bem
Good work | Buen trabajo | Bom trabalho
Keep going. It gets better each day. | Sigue así. Cada día sale mejor. | Continue. Cada dia fica melhor.
Well done | Bien hecho | Muito bem
Round # of # | Ronda # de # | Rodada # de #
# rounds | # rondas | # rodadas
calm rounds | rondas de calma | rodadas de calma
Sit or stand straight | Siéntate o párate derecho | Sente-se ou fique em pé, reto
Breathe in | Toma aire | Inspire
Hold | Aguanta | Segure
Breathe out | Suelta el aire | Solte o ar
Tap to begin | Toca para empezar | Toque para começar
Tap when your air is out | Toca cuando se acabe el aire | Toque quando o ar acabar
That was very short. Try again. | Fue muy corto. Prueba otra vez. | Foi muito curto. Tente de novo.
with one breath | con una respiración | com uma respiração
Your longest time | Tu mejor tiempo | Seu maior tempo
Video recording is not available yet | Grabar video aún no está disponible | Gravar vídeo ainda não está disponível
Video Mix needs access to your camera to record video. | Video Mix necesita tu cámara // para grabar video. | O Video Mix precisa da sua // câmera para gravar vídeo.
While using the app | Mientras uso la app | Durante o uso do app
Only this time | Solo esta vez | Só desta vez
Don’t allow | No permitir | Não permitir
Welcome to Studio | Bienvenido al Studio | Boas-vindas ao Studio
Would you like to learn the basics of Studio? It only takes a minute. | ¿Quieres ver lo básico del Studio? Es solo un minuto. | Quer ver o básico do Studio? Leva só um minuto.
Learn The Basics | Aprender lo básico | Aprender o básico
Skip Tutorial | Omitir tutorial | Pular tutorial
1. Make a track | 1. Crea una pista | 1. Crie uma faixa
Tap the + on the left. Choose Voice/Audio to sing, or an instrument to play with your fingers. | Toca el + de la izquierda. Elige Voz/Audio para cantar o un instrumento para tocar con los dedos. | Toque no + à esquerda. Escolha Voz/Áudio para cantar ou um instrumento para tocar com os dedos.
2. Record | 2. Graba | 2. Grave
Tap the red button. Tap it again to stop. With Count In in the Settings, one or two bars play first. | Toca el botón rojo. Toca otra vez para parar. Con la Cuenta previa de los Ajustes suenan antes uno o dos compases. | Toque no botão vermelho. Toque de novo para parar. Com a Contagem nos Ajustes, tocam antes um ou dois compassos.
3. Hear it | 3. Escúchalo | 3. Ouça
Tap Play. The arrow button goes back to the place where you tapped Play, then to the start. Drag the ruler to go to another place. | Toca Reproducir. El botón de la flecha vuelve al lugar donde tocaste Reproducir y después al inicio. Arrastra la regla para ir a otro lugar. | Toque em Tocar. O botão da seta volta ao lugar onde você tocou em Tocar e depois ao início. Arraste a régua para ir a outro lugar.
4. Make it sound good | 4. Haz que suene bien | 4. Deixe com um som bom
Tap "+FX" on a track for effects. On a voice track, AutoPitch puts wrong notes in tune. | Toca "+FX" en una pista para poner efectos. En una pista de voz, AutoPitch afina las notas malas. | Toque em "+FX" em uma faixa para pôr efeitos. Em uma faixa de voz, o AutoPitch afina as notas erradas.
5. Move the parts | 5. Mueve las partes | 5. Mova as partes
Tap a region to choose it. Drag it to move it. Drag an end to make it shorter. The small bar has more tools. | Toca una región para elegirla. Arrástrala para moverla. Arrastra un borde para acortarla. La barra pequeña tiene más herramientas. | Toque em uma região para escolher. Arraste para mover. Arraste uma borda para encurtar. A barra pequena tem mais ferramentas.
6. Save and share | 6. Guarda y comparte | 6. Salve e compartilhe
Tap the cloud at the top right. Save keeps the project in your Library. For a sound file, open the project in the Library and tap the download arrow. | Toca la nube de arriba a la derecha. Guardar deja el proyecto en tu Biblioteca. Para un archivo de audio, abre el proyecto en la Biblioteca y toca la flecha de descarga. | Toque na nuvem no alto à direita. Salvar deixa o projeto na sua Biblioteca. Para um arquivo de áudio, abra o projeto na Biblioteca e toque na seta de download.
Use wired headphones | Usa auriculares con cable | Use fone com fio
Then the microphone does not record the other tracks, and you can hear yourself with Monitoring. | Así el micrófono no graba las otras pistas y puedes escucharte con el Monitoreo. | Assim o microfone não grava as outras faixas, e você pode se ouvir com o Monitoramento.
Late recordings? | ¿Grabaciones atrasadas? | Gravações atrasadas?
Do the latency test in Settings, "Latency Fix". Then your recordings start at the right time. | Haz la prueba en Ajustes, "Corregir latencia". Así tus grabaciones empiezan a tiempo. | Faça o teste em Ajustes, "Corrigir latência". Assim suas gravações começam na hora certa.
More than one try | Más de un intento | Mais de uma tentativa
Record again over the same part, or turn the cycle on. All tries stay as takes. Choose the best one. | Graba otra vez sobre la misma parte o activa el ciclo. Todos los intentos quedan como tomas. Elige la mejor. | Grave de novo no mesmo trecho ou ligue o ciclo. Todas as tentativas ficam como takes. Escolha o melhor.
Choose many regions | Elige varias regiones | Escolha várias regiões
Tap a region, then hold other regions. Move, copy or delete them together. | Toca una región y mantén presionadas otras. Muévelas, cópialas o bórralas juntas. | Toque em uma região e segure as outras. Mova, copie ou exclua todas juntas.
Pinch | Pellizca | Pince
Two fingers make the time wider or narrower. | Con dos dedos haces el tiempo más ancho o más angosto. | Com dois dedos você deixa o tempo mais largo ou mais estreito.
Record on a sampler pad | Graba en un pad del Sampler | Grave em um pad do Sampler
Tap an empty pad, then hold the microphone. Pull up to close the lock. | Toca un pad vacío y mantén presionado el micrófono. Desliza hacia arriba para cerrar el candado. | Toque em um pad vazio e segure o microfone. Puxe para cima para fechar o cadeado.
Undo takes back changes of tracks, regions, tempo and key. A wrong tap is no problem. | Deshacer revierte cambios de pistas, regiones, tempo y tonalidad. Un toque equivocado no es problema. | Desfazer reverte mudanças de faixas, regiões, andamento e tom. Um toque errado não é problema.
Switch back to Auto mode here | Vuelve al modo automático aquí | Volte ao modo automático aqui
Change the number of beats here | Cambia aquí los tiempos | Mude os tempos aqui
Scroll to access more presets | Desliza para ver más presets | Deslize para ver mais presets
File saved to Downloads | Archivo guardado en Descargas | Arquivo salvo em Downloads
Drag the handles to adjust the loop region | Arrastra los bordes del loop | Arraste as bordas do loop
Feel free to minimize the app and we‘ll let you know once your tracks are ready | Puedes minimizar la app. Te // avisamos cuando tus pistas // estén listas | Pode minimizar o app. Avisamos // quando suas faixas estiverem // prontas

# Splitter, tuner, metronome
Vocals | Voz | Voz
Others | Otros | Outros
Drums | Batería | Bateria
Lead Vocals | Voz principal | Voz principal
Backing Vocals | Coros | Backing vocals
Toms | = | Tons
Kick | Bombo | Bumbo
Snare | Caja | Caixa
Cymbals | Platillos | Pratos
Other Drums | Otra percusión | Outras peças
Piano | = | =
Strings | Cuerdas | Cordas
# tracks | # pistas | # faixas
# tracks – with * | # pistas, con * | # faixas, com *
# tracks — with * | # pistas, con * | # faixas, com *
6 tracks – Individual Drums | 6 pistas, batería separada | 6 faixas, bateria separada
Less than a minute remaining | Falta menos de un minuto | Falta menos de um minuto
About 1 minute remaining | Falta más o menos 1 minuto | Falta mais ou menos 1 minuto
About # minutes remaining | Faltan unos # minutos | Faltam uns # minutos
This takes a while. Keep LabBand open until it is done. | Esto tarda un poco. No cierres LabBand hasta que termine. | Isso demora um pouco. Não feche o LabBand até terminar.
A voice with a lot of autotune can stay a little in the music. | Una voz con mucho autotune puede quedar un poco en la música. | Uma voz com muito autotune pode ficar um pouco na música.
The split did not work. Try again | La separación no funcionó. Prueba otra vez | A separação não funcionou. Tente de novo
Separating | Separando | Separando
Saving | Guardando | Salvando
Split complete. Delete the original region? | Listo, ya está separado. ¿Eliminar la región original? | Pronto, já está separado. Excluir a região original?
Yes, delete original region | Sí, eliminar la original | Sim, excluir a original
No, keep original region | No, conservar la original | Não, manter a original
Select the number of tracks to split | Elige en cuántas pistas separar | Escolha em quantas faixas separar
Split | Separar | Separar
The longest song is 15 minutes | La canción puede durar hasta 15 minutos | A música pode ter até 15 minutos
What is Splitter? | ¿Qué es Splitter? | O que é o Splitter?
Splitter takes a song apart into voice and instruments | Splitter separa la voz y los instrumentos de una canción | O Splitter separa a voz e os instrumentos de uma música
Recent Songs | Canciones recientes | Músicas recentes
Split any song into high–quality stems. Adjust speed and pitch, loop and more. | Separa cualquier canción en stems. Cambia la velocidad y el tono, haz loops y más. | Separe qualquer música em stems. Mude a velocidade e o tom, faça loops e mais.
Import a Song | Importa una canción | Importe uma música
Select any media file up to 15 minutes | Elige un archivo de hasta 15 minutos | Escolha um arquivo de até 15 minutos
Recently Imported | Importadas hace poco | Importadas há pouco
Splits have no limit and no price. Your song stays on this phone! | Separa sin límite y gratis. ¡Tu canción se queda en este teléfono! | Separe sem limite e de graça. Sua música fica neste celular!
* volume | Volumen de * | Volume de *
Song position | Posición de la canción | Posição da música
Speed | Velocidad | Velocidade
Pitch | Tono | Tom
Whole mix | Mezcla completa | Mix completa
Reset all tracks | Restablecer las pistas | Redefinir as faixas
Change instruments | Cambiar instrumentos | Mudar instrumentos
Chromatic: All Notes | Cromático: todas las notas | Cromático: todas as notas
All Notes | Todas las notas | Todas as notas
Chromatic | Cromático | Cromático
Modes | Modos | Modos
Display detected frequency | Mostrar la frecuencia | Mostrar a frequência
Play sound effect when note is in tune | Sonar cuando la nota está afinada | Avisar quando a nota afinar
Play a note | Toca una nota | Toque uma nota
In tune | Afinado | Afinado
Too low | Muy bajo | Muito baixo
Too high | Muy alto | Muito alto
Auto | = | =
Silence | Silencio | Silêncio
Subdivisions | Subdivisiones | Subdivisões
TAP | = | =
Sound | Sonido | Som

# Instruments, sampler, drum machine
Add to Favorites | Agregar a favoritos | Adicionar aos favoritos
Added to Favorites | Agregado a favoritos | Adicionado aos favoritos
Remove from Favorites | Quitar de favoritos | Tirar dos favoritos
Brass | Metales | Metais
Drum Kits | Baterías | Baterias
Drum Kit | Batería | Bateria
Drum Pads | Pads de batería | Pads de bateria
Synth Basses | Bajos synth | Baixos synth
Synth Leads | Leads synth | Leads synth
Synths | = | =
No instruments found | No hay instrumentos | Nenhum instrumento
View All | Ver todo | Ver tudo
Looper Packs | Packs de Looper | Packs de Looper
Curated | Selección | Seleção
My Kits | Mis kits | Meus kits
Recently used | Usados hace poco | Usados há pouco
Recent | Recientes | Recentes
Favorites | Favoritos | Favoritos
Favorite | Favorito | Favorito
Favorite * | Favorito * | Favorito *
Favorite Packs | Packs favoritos | Packs favoritos
Favorite Samples | Samples favoritos | Samples favoritos
Character | Carácter | Caráter
Key | Tonalidad | Tom
1 pad | = | =
# pads | # pads | # pads
No saved kits yet | Todavía no guardaste kits | Nenhum kit salvo ainda
No packs found | No hay packs | Nenhum pack
Featured | Destacados | Destaques
Essential Keyboards | Teclados básicos | Teclados básicos
Explore | Explorar | Explorar
All Kits | Todos los kits | Todos os kits
* added | Agregado: * | Adicionado: *
Added to Studio | Agregado al Studio | Adicionado ao Studio
Browse | Explorar | Explorar
Packs | = | =
Samples | = | =
Sample | = | =
One Shot | One shot | One shot
One–Shot | One-shot | One-shot
Newest | Nuevos | Novos
Studio Sounds | Sonidos del Studio | Sons do Studio
Search anything | Busca lo que quieras | Busque o que quiser
Made For You | Para ti | Para você
All Packs | Todos los packs | Todos os packs
All Samples | Todos los samples | Todos os samples
Filters | Filtros | Filtros
Most used | Más usados | Mais usados
Random | Al azar | Aleatório
My Sounds | Mis sonidos | Meus sons
Type | Tipo | Tipo
Instruments | Instrumentos | Instrumentos
Show less | Ver menos | Ver menos
# more | # más | mais #
Clear All | Borrar todo | Limpar
Show # results | Ver # resultados | Ver # resultados
Similar Sounds | Sonidos parecidos | Sons parecidos
More Like This | Más como este | Mais como este
Find Similar Sounds | Buscar sonidos parecidos | Buscar sons parecidos
Go to Pack | Ir al pack | Ir para o pack
Add to Collection | Agregar a colección | Adicionar à coleção
Add to Palette | Agregar a Paleta | Adicionar à Paleta
Use * | Usar * | Usar *
View More, * | Ver más, * | Ver mais, *
View More | Ver más | Ver mais
Added to * | Agregado a * | Adicionado a *
New Collection | Colección nueva | Nova coleção
Remove from Collection | Quitar de la colección | Tirar da coleção
You don’t have favorites yet. | Todavía no tienes favoritos. | Você ainda não tem favoritos.
Sounds that you use show here. | Aquí verás los sonidos que uses. | Aqui aparecem os sons que você usar.
You don’t have uploads yet. | Todavía no subiste sonidos. | Você ainda não enviou sons.
This collection is empty. | Esta colección está vacía. | Esta coleção está vazia.
You don’t have collections yet. | Todavía no tienes colecciones. | Você ainda não tem coleções.
Uploads | Subidos | Enviados
Collections | Colecciones | Coleções
1 collection | 1 colección | 1 coleção
# collections | # colecciones | # coleções
1 sample | = | =
# samples | # samples | # samples
1 sound | 1 sonido | 1 som
# sounds | # sonidos | # sons
Upload | Subir | Enviar
No sounds found | No hay sonidos | Nenhum som
Latest Packs | Últimos packs | Últimos packs
New | Nuevo | Novo
# free sounds | # sonidos gratis | # sons grátis
Try samples, use them in Studio, and upload your own sounds. | Prueba samples, úsalos en el Studio y sube tus propios sonidos. | Teste samples, use no Studio e envie seus próprios sons.
Browse Samples | Explorar samples | Explorar samples
Find Similar | Buscar parecidos | Buscar parecidos
Quickly search for loops and samples in a similar style. | Encuentra rápido loops y samples de un estilo parecido. | Ache rápido loops e samples de um estilo parecido.
Tap ⋮ on a sound, then Find Similar Sounds | Toca ⋮ en un sonido y luego Buscar sonidos parecidos | Toque em ⋮ em um som e depois em Buscar sons parecidos
Generate matching loops in your genre for quick inspiration. | Crea loops que combinan en tu género para inspirarte rápido. | Crie loops que combinam no seu gênero para se inspirar rápido.
Try Now | Probar ahora | Testar agora
All Beats | Todos | Todos
My Beats | Mis beats | Meus beats
Use | Usar | Usar
Latest Beats | Beats nuevos | Beats novos
My Top 10 | Mi top 10 | Meu top 10
# beats | = | =
LabBand • * • * BPM | = | =
Genres | Géneros | Gêneros
No beats found | No hay beats | Nenhum beat
No favorites yet | Todavía no hay favoritos | Ainda não há favoritos
Browse Beats | Explorar beats | Explorar beats
Beats you have favorited will show up here | Aquí verás tus beats favoritos | Seus beats favoritos aparecem aqui
Beats that you use show here. | Aquí verás los beats que uses. | Aqui aparecem os beats que você usar.
Browse Presets | Explorar presets | Explorar presets
Find matching loops on Studio | Loops que combinan | Loops que combinam
Sounds for inspiration | Sonidos para inspirarte | Sons para se inspirar
Pick a genre to discover sounds: | Elige un género para descubrir sonidos: | Escolha um gênero para descobrir sons:
Remove * | Quitar * | Remover *
Add Instrument | Agregar instrumento | Adicionar instrumento
Sliders | Controles | Controles
Add to Studio | Agregar al Studio | Adicionar ao Studio
*, row # | *, fila # | *, linha #
Pattern overview | Vista del patrón | Visão do padrão
Swing: * | = | =
No Swing | Sin swing | Sem swing
Velocity | Intensidad | Intensidade
Stop pattern | Detener patrón | Parar padrão
Play pattern | Reproducir patrón | Tocar padrão
Swing | = | =
Copied to clipboard | Copiado | Copiado
Access sound library here | Biblioteca de sonidos | Biblioteca de sons
Beat Starters | Beats para empezar | Beats para começar
Select pre–made patterns to kick off your beat. | Elige patrones listos para arrancar tu beat. | Escolha padrões prontos para começar seu beat.
Recommended tempo included. | Con el tempo recomendado. | Com o andamento recomendado.
Empty | Vacío | Vazio
Start from scratch | Empieza de cero | Comece do zero
Default | Predeterminado | Padrão
Pattern * | Patrón * | Padrão *
Choose Pattern | Elegir patrón | Escolher padrão
Insert Pattern | Insertar patrón | Inserir padrão
New Pattern | Patrón nuevo | Novo padrão
Pattern * added to arrangement | Patrón * agregado al arreglo | Padrão * adicionado ao arranjo
All 8 patterns are in use | Ya usas los 8 patrones | Os 8 padrões já estão em uso
Quantize | Cuantizar | Quantizar
Select All | Elegir todo | Selecionar tudo
Zoom to Selection | Ampliar la selección | Ampliar a seleção
Recommended settings for this audio pack are * BPM and *. | Este pack suena mejor con * BPM y *. | Este pack soa melhor com * BPM e *.
No, thanks | No, gracias | Não, obrigado
Set tempo and key | Usar tempo y tonalidad | Usar andamento e tom
Hold the microphone to record | Mantén presionado el micrófono para grabar | Segure o microfone para gravar
Recording * | Grabando * | Gravando *
Stop recording on pad # | Detener la grabación en el pad # | Parar a gravação no pad #
Add a sound to pad # | Agregar un sonido al pad # | Adicionar um som ao pad #
Hold to record on pad # | Mantén presionado para grabar en el pad # | Segure para gravar no pad #
Lock closed | Candado cerrado | Cadeado fechado
Pull up to lock | Desliza hacia arriba para bloquear | Puxe para cima para travar
Automatically slice the sample and assign to other pads in the Sampler. | Corta el sample solo y reparte las partes en otros pads del Sampler. | Corta o sample sozinho e distribui as partes em outros pads do Sampler.
Slice Now | Cortar ahora | Cortar agora
Overwrite Existing Pads? | ¿Reemplazar los pads? | Substituir os pads?
There are more slices than empty pads in the Sampler. Would you like to fill in only empty pads or overwrite? | Hay más partes que pads vacíos en el Sampler. ¿Quieres llenar solo los vacíos o reemplazar? | Há mais partes do que pads vazios no Sampler. Quer preencher só os vazios ou substituir?
Overwrite Existing Kit? | ¿Reemplazar el kit? | Substituir o kit?
You already have a kit with this name. | Ya tienes un kit con este nombre. | Você já tem um kit com este nome.
Fill In Pads | Llenar vacíos | Preencher vazios
Overwrite | Reemplazar | Substituir
Gate | = | =
Start recording | Empezar a grabar | Começar a gravar
Drag here to delete | Arrastra aquí para eliminar | Arraste aqui para excluir
Release to delete | Suelta para eliminar | Solte para excluir
Pitch (Fine) | Tono (fino) | Tom (fino)
Copy value to other pads | Copiar valor a los otros pads | Copiar valor para os outros pads
Sample start | Inicio del sample | Início do sample
Sample end | Fin del sample | Fim do sample
Normalize | Normalizar | Normalizar
Crop | Recortar | Recortar
Attack | Ataque | Ataque
Release | = | =
Tone | Timbre | Timbre
None | Ninguno | Nenhum
One sample per group can be heard at a time. | Solo suena un sample por grupo a la vez. | Só toca um sample por grupo de cada vez.
The sound plays while you hold the pad. | El sonido suena mientras mantienes el pad. | O som toca enquanto você segura o pad.
One tap plays the sound to its end. | Un toque reproduce el sonido hasta el final. | Um toque toca o som até o fim.
The sound repeats while you hold the pad. | El sonido se repite mientras mantienes el pad. | O som se repete enquanto você segura o pad.
Organize your sampler with colors. | Organiza tu Sampler con colores. | Organize seu Sampler com cores.
Group and color | Grupo y color | Grupo e cor
Browse Sampler Kits | Explorar kits | Explorar kits
Sampler Starter | Para empezar el Sampler | Para começar o Sampler
Start with a pre–made kit or create your own. | Empieza con un kit listo o crea el tuyo. | Comece com um kit pronto ou crie o seu.
Choose from hundreds of | Elige entre cientos de | Veja centenas de
pre–made sampler kits | kits listos para usar | kits prontos para usar
Build From Scratch | Crear desde cero | Criar do zero
Craft your own custom | Arma tu propio | Monte seu próprio
sampler | Sampler | Sampler
My Kit | Mi kit | Meu kit
Kit saved | Kit guardado | Kit salvo
Lock * | Bloquear * | Travar *
* field | Panel * | Painel *
Repeat | Repetir | Repetir
Repeat * | Repetir * | Repetir *
Stop the loops | Detener los loops | Parar os loops
Cutoff | = | =
Resonance | Resonancia | Ressonância
Detune | = | =
Sine | Seno | Seno
Triangle | Triángulo | Triângulo
Square | Cuadrada | Quadrada
Saw | Sierra | Serra
Depth | Profundidad | Profundidade
Rate | Velocidad | Velocidade
Keyboard | Teclado | Teclado
Smart Grid | Cuadrícula | Grade
Smart Keys | Teclas fáciles | Teclas fáceis
Knobs | Perillas | Knobs
Keys Layout | Tipo de teclado | Tipo de teclado
Previous Octave | Octava anterior | Oitava anterior
Next Octave | Octava siguiente | Próxima oitava
Oct | = | Oit
Key * | Tonalidad * | Tom *

# Voice tools, AutoPitch, effects
Record or import a voice first | Primero graba o importa una voz | Grave ou importe uma voz primeiro
Voice Cleaner applied. Your vocals have been cleaned. | Listo: tu voz está limpia. | Pronto: sua voz está limpa.
There is no sound to clean here | Aquí no hay sonido para limpiar | Não há som para limpar aqui
There is no sound to change here | Aquí no hay sonido para cambiar | Não há som para mudar aqui
Noise Remover | Sin ruido | Sem ruído
Removes background noise | Quita el ruido de fondo | Tira o ruído de fundo
Reduces echoes | Reduce el eco | Reduz o eco
Makes vocals balanced | Equilibra la voz | Equilibra a voz
Clean all regions in this track | Limpiar todas las regiones de la pista | Limpar todas as regiões da faixa
Voice Changer applied. Your vocals have been transformed. | Listo: tu voz ya cambió. | Pronto: sua voz já mudou.
Choose Voice | Elige una voz | Escolha uma voz
Adjust Pitch | Ajusta el tono | Ajuste o tom
Deeper | Más grave | Mais grave
Higher | Más agudo | Mais agudo
Slide to adjust the pitch of the voice. | Desliza para cambiar el tono de la voz. | Deslize para mudar o tom da voz.
Change voice for the entire track | Cambiar la voz en toda la pista | Mudar a voz na faixa inteira
Preview | Escuchar | Ouvir
* detected and converted to MIDI. | *: detectado y convertido a MIDI. | *: detectado e convertido em MIDI.
Voice | Voz | Voz
Vocal | Voz | Voz
Essentials | Básicos | Básicos
Lightest | Mínimo | Mínimo
Medium | Medio | Médio
Heaviest | Máximo | Máximo
Custom | Propio | Próprio
Classic | Clásico | Clássico
Fast tuning with a strong, artificial sound. | Afinación rápida con un sonido fuerte y artificial. | Afinação rápida com um som forte e artificial.
Low-Latency | Baja latencia | Baixa latência
Fast tuning with the shortest delay. Good for monitoring. | Afinación rápida con el menor retraso. Ideal para el monitoreo. | Afinação rápida com o menor atraso. Bom para o monitoramento.
Formant-Preserving (Beta) | Conserva los formantes (Beta) | Preserva os formantes (Beta)
Changes the pitch and keeps the natural color of the voice. | Cambia el tono y conserva el color natural de la voz. | Muda o tom e mantém a cor natural da voz.
Customize the scale: | Personaliza la escala: | Personalize a escala:
No key found on this track | No se encontró la tonalidad de esta pista | Não achamos o tom desta faixa
There is no sound on this track yet | Todavía no hay sonido en esta pista | Ainda não há som nesta faixa
AutoPitch settings | Ajustes de AutoPitch | Ajustes do AutoPitch
AutoPitch Settings | Ajustes de AutoPitch | Ajustes do AutoPitch
Detecting the key... | Buscando la tonalidad... | Buscando o tom...
AutoDetect Key | Detectar tonalidad | Detectar tom
Info | = | =
Scale | Escala | Escala
Harmony Mix | Mezcla de armonía | Mix da harmonia
Adjusts the amount of harmony in the mix. | Ajusta cuánta armonía hay en la mezcla. | Ajusta quanta harmonia há na mix.
Algorithm | Algoritmo | Algoritmo
Selects the pitch-shifting algorithm. | Elige el algoritmo de afinación. | Escolhe o algoritmo de afinação.
Blend | Mezcla | Mistura
How much of the whole chain you hear | Cuánto oyes de toda la cadena | Quanto você ouve da cadeia toda
My Presets | Mis presets | Meus presets
Refine | Refinar | Refinar
Add effect | Agregar efecto | Adicionar efeito
Add your first effect | Agrega tu primer efecto | Adicione seu primeiro efeito
Reverbs, EQs, Distortion, and more to customize your sound. | Reverbs, EQ, distorsión y más para darle forma a tu sonido. | Reverbs, EQ, distorção e mais para moldar seu som.
Refine With Prompt | Refinar con texto | Refinar com texto
Preset saved | Preset guardado | Preset salvo
Edit Details | Editar detalles | Editar detalhes
Select Multiple… | Elegir varios… | Selecionar vários…
1 preset selected | 1 preset elegido | 1 selecionado
# presets selected | # presets elegidos | # selecionados
Delete this preset? | ¿Eliminar este preset? | Excluir este preset?
Delete # presets? | ¿Eliminar # presets? | Excluir # presets?
You won’t be able to undo this action. | No podrás deshacer esta acción. | Não dá para desfazer esta ação.
* enabled | * activado | * ligado
Effect info | Sobre el efecto | Sobre o efeito
Delete effect | Eliminar efecto | Excluir efeito
Band # | Banda # | Banda #
* value | Valor de * | Valor de *
Input | Entrada | Entrada
Output | Salida | Saída
In | Entrada | Entrada
Out | Salida | Saída
Frequency | Frecuencia | Frequência
Threshold | Umbral | Limiar
Amount | Cantidad | Quantidade
Mix | Mezcla | Mix
Size | Tamaño | Tamanho
Modulation | Modulación | Modulação
Width | Ancho | Largura
Mode | Modo | Modo
Level | Nivel | Nível
Time | Tiempo | Tempo
Treble | Agudos | Agudos
Presence | Presencia | Presença
Cabinet | Gabinete | Gabinete
Model | Modelo | Modelo
Mic | Micrófono | Microfone
Mic Placement | Posición del mic | Posição do mic
Input Type | Tipo de entrada | Tipo de entrada
Phase | Fase | Fase
Sensitivity | Sensibilidad | Sensibilidade
Filter Mode | Modo de filtro | Modo do filtro
LFO Depth | Prof. LFO | Prof. LFO
LFO Rate | Velocidad LFO | Velocidade LFO
Fidelity | Fidelidad | Fidelidade
Smoothing | Suavizado | Suavização
Harmonics | Armónicos | Harmônicos
Tune | Afinación | Afinação
Diffusion | Difusión | Difusão
Dampening | Amortiguación | Abafamento
Reflect | Reflejos | Reflexos
Tail | Cola | Cauda
Spread | Apertura | Abertura
Makeup Gain | Ganancia final | Ganho final
Dry Level | Nivel seco | Nível seco
Wet Level | Nivel húmedo | Nível molhado
Dry | Seco | Seco
Wet | Húmedo | Molhado
Left Delay | Delay izq. | Delay esq.
Right Delay | Delay der. | Delay dir.
Limit | Límite | Limite
Polarity | Polaridad | Polaridade
Positive | Positiva | Positiva
Negative | Negativa | Negativa
On | = | =
Fast | Rápido | Rápido
Slow | Lento | Lento
Low Octave | Octava baja | Oitava baixa
Sub Octave | Suboctava | Suboitava
Octave Up | Octava arriba | Oitava acima
Fifth Up | Quinta arriba | Quinta acima
Fourth Up | Cuarta arriba | Quarta acima
Fourth Down | Cuarta abajo | Quarta abaixo
Fifth Down | Quinta abajo | Quinta abaixo
Octave Down | Octava abajo | Oitava abaixo
High Pass | Paso alto | Passa-alta
Low Pass | Paso bajo | Passa-baixa
Mid Sweep | Barrido medio | Varredura média
On Axis | De frente | De frente
Off Axis | De lado | De lado
Far | Lejos | Longe
#: * | #: * | #: *
* Hz | = | =
No favorite presets | No hay presets favoritos | Nenhum preset favorito
Presets that you have marked as “Favorite” will appear here | Aquí verás los presets que marques como favoritos | Os presets que você marcar como favoritos aparecem aqui
Select again to unselect the preset | Toca otra vez para quitar el preset | Toque de novo para tirar o preset
Unsaved Preset | Preset sin guardar | Preset não salvo
Would you like to save it before continuing? | ¿Quieres guardarlo antes de seguir? | Quer salvar antes de continuar?
Saved | Guardado | Salvo
Version * | Versión * | Versão *
By you | Tuyo | Seu
by @studio | de @studio | de @studio
Edit FX Chain | Editar cadena FX | Editar cadeia FX
Edit the preset here | Edita el preset aquí | Edite o preset aqui
This preset comes with the app. | Este preset viene con la app. | Este preset vem com o app.
Show all | Ver todo | Ver tudo
No results | Sin resultados | Nada encontrado
Results | Resultados | Resultados
Recommended | Recomendados | Recomendados
From LabBand | De LabBand | Do LabBand
You can add up to # effects | Puedes agregar hasta # efectos | Você pode adicionar até # efeitos
This picture does not open | Esta imagen no se abre | Esta imagem não abre
Preset Details | Detalles del preset | Detalhes do preset
Describe your preset in a few words… | Describe tu preset en pocas palabras… | Descreva seu preset em poucas palavras…
Photo | Foto | Foto
Tile # | Diseño # | Desenho #
Make my vocals sound crisp, balanced, and ready for a high–quality release | Haz que mi voz suene nítida, equilibrada y lista para publicar | Deixe minha voz nítida, equilibrada e pronta para lançar
Deep, punchy vocal tone that cuts through a hard trap or hip hop track | Voz profunda y con pegada que se destaque en un trap o hip hop duro | Voz profunda e com punch que se destaque em um trap ou hip hop pesado
Dreamy, wide voice with a long echo | Voz amplia y soñadora con un eco largo | Voz aberta e sonhadora com um eco longo
Old radio voice for an intro | Voz de radio vieja para una intro | Voz de rádio antigo para uma intro
More spacious and atmospheric, push the depth and room around it | Más espacioso y atmosférico, con más profundidad y ambiente | Mais espaçoso e atmosférico, com mais profundidade e ambiente
Brighter and more open, bring out the airy top end | Más brillante, con mucho más aire arriba | Mais brilhante, com bem mais ar em cima
Punchier and more upfront, increase perceived loudness and presence | Más pegada y más adelante, con más volumen y presencia | Mais punch e mais na frente, com mais volume e presença
No known sound in this text. Try "bright", "deep", "echo" or "robot". | No hay un sonido conocido en este texto. Prueba "brillante", "grave", "eco" o "robot". | Nenhum som conhecido neste texto. Tente "brilhante", "grave", "eco" ou "robô".
Nothing changed. Try "brighter", "less echo" or "more room". | Nada cambió. Prueba "más brillante", "menos eco" o "más espacio". | Nada mudou. Tente "mais brilhante", "menos eco" ou "mais espaço".
FX Preset Generator | Generador de presets FX | Gerador de presets FX
Prompt | Texto | Texto
Describe the changes you want to make | Describe los cambios que quieres | Descreva as mudanças que você quer
Describe the sound you want to get | Describe el sonido que buscas | Descreva o som que você busca
used as reference | usado como referencia | usado como referência
New Preset | Preset nuevo | Novo preset
My preset | Mi preset | Meu preset
My preset (#) | Mi preset (#) | Meu preset (#)
* Copy | Copia de * | Cópia de *
Unison | Unísono | Uníssono
Full Choir | Coro completo | Coro completo
Take The 5th | Quintas | Quintas
Up & Down | Arriba y abajo | Acima e abaixo
Add a voice | Agregar una voz | Adicionar uma voz
Interval | Intervalo | Intervalo
Adds harmony vocal tracks based on your vocal | Crea pistas de armonía a partir de tu voz | Cria faixas de harmonia a partir da sua voz
Create Harmony Tracks | Crear armonías | Criar harmonias
Create 1 Harmony Track | Crear 1 pista de armonía | Criar 1 faixa de harmonia
Create # Harmony Tracks | Crear # pistas de armonía | Criar # faixas de harmonia
* is in action... | *: trabajando... | *: trabalhando...
Snap to Grid | Ajustar a la cuadrícula | Ajustar à grade
Snap to Grid is On | Ajuste a la cuadrícula activado | Ajuste à grade ligado
Snap to Grid is Off | Ajuste a la cuadrícula desactivado | Ajuste à grade desligado
Segment #, * | Segmento #, * | Segmento #, *
Reset Edits | Deshacer todo | Desfazer tudo
Play Note | Oír la nota | Ouvir a nota
No clear note | Sin nota clara | Sem nota clara
To Key | A la tonalidad | Para o tom
To Semitone | Al semitono | Para o semitom
# notes | # notas | # notas
Cents | = | =
* ct | = | =
Semitone Down | Bajar un semitono | Descer um semitom
Semitone Up | Subir un semitono | Subir um semitom
Cent Down | Bajar un cent | Descer um cent
Cent Up | Subir un cent | Subir um cent
Introducing Retune | Conoce Retune | Conheça o Retune
Correct your voice and audio recordings by hand. Choose a part of the sound and move its pitch up or down until the take is right. | Corrige a mano tu voz y tus grabaciones. Elige una parte del sonido y sube o baja el tono hasta que la toma quede bien. | Corrija à mão sua voz e suas gravações. Escolha uma parte do som e suba ou desça o tom até o take ficar certo.
See How It Works | Ver cómo funciona | Ver como funciona
How it works | Cómo funciona | Como funciona
Open the editor and drag a segment up or down. Small moves correct a note, big moves change the melody. Hold a segment to choose more than one. | Abre el editor y arrastra un segmento hacia arriba o abajo. Un movimiento pequeño corrige la nota; uno grande cambia la melodía. Mantén presionado un segmento para elegir más de uno. | Abra o editor e arraste um segmento para cima ou para baixo. Um movimento pequeno corrige a nota; um grande muda a melodia. Segure um segmento para escolher mais de um.
Make your own segments | Crea tus propios segmentos | Crie seus próprios segmentos
The app finds the start and the end of each segment. Use the slice tool to cut your own. | La app busca el inicio y el fin de cada segmento. Con la herramienta de corte haces los tuyos. | O app acha o início e o fim de cada segmento. Com a ferramenta de corte você faz os seus.
Hear the change | Escucha el cambio | Ouça a mudança
Use Solo to hear only this track. Undo takes back one step, Reset Edits takes back all of them. | Usa Solo para oír solo esta pista. Deshacer quita un paso; Deshacer todo los quita todos. | Use Solo para ouvir só esta faixa. Desfazer tira um passo; Desfazer tudo tira todos.

# Effects from screenshots
From Screenshots | Desde capturas | De capturas de tela
Do you have a preset in another music app with the same effects? Open it there and take one screenshot of each effect. | ¿Tienes un preset en otra app de música con los mismos efectos? Ábrelo ahí y haz una captura de pantalla de cada efecto. | Você tem um preset em outro app de música com os mesmos efeitos? Abra ele lá e faça uma captura de tela de cada efeito.
Does an effect have more settings below? Move its page up and take one more. | ¿Un efecto tiene más ajustes abajo? Sube su página y haz otra captura. | Um efeito tem mais ajustes embaixo? Suba a página dele e faça mais uma captura.
Choose up to # pictures here, in the order of the effects. They stay on your phone, and LabBand does not keep them. | Elige aquí hasta # imágenes, en el orden de los efectos. Se quedan en tu teléfono y LabBand no las guarda. | Escolha aqui até # imagens, na ordem dos efeitos. Elas ficam no seu celular e o LabBand não as guarda.
Choose Screenshots | Elegir capturas | Escolher capturas
Choose Other Screenshots | Elegir otras capturas | Escolher outras capturas
Reading picture # of # | Leyendo la imagen # de # | Lendo a imagem # de #
There is no effect in this picture. | No hay ningún efecto en esta imagen. | Não há nenhum efeito nesta imagem.
This picture is too dark to read. | Esta imagen es muy oscura para leerla. | Esta imagem é escura demais para ler.
This picture is too small to read. | Esta imagen es muy pequeña para leerla. | Esta imagem é pequena demais para ler.
This picture does not open. | Esta imagen no se abre. | Esta imagem não abre.
The pictures did not open. Try again | Las imágenes no se abrieron. Prueba otra vez | As imagens não abriram. Tente de novo
This effect is in another language. Set the other app to English and take the picture again. | Este efecto está en otro idioma. Pon la otra app en inglés y repite la captura. | Este efeito está em outro idioma. Coloque o outro app em inglês e refaça a captura.
One side of this picture is cut off. Take the whole screen. | A esta imagen le falta un lado. Captura toda la pantalla. | Falta um lado desta imagem. Capture a tela inteira.
The name of the effect is missing. Choose the picture with the name first, and this one after it. | Falta el nombre del efecto. Elige primero la imagen con el nombre y después esta. | Falta o nome do efeito. Escolha primeiro a imagem com o nome e depois esta.
LabBand does not have this effect. | LabBand no tiene este efecto. | O LabBand não tem este efeito.
The other app locks this effect. Check all its values. | La otra app bloquea este efecto. Revisa todos sus valores. | O outro app bloqueia este efeito. Confira todos os valores dele.
LabBand cannot see if this effect was on or off. | LabBand no ve si este efecto estaba activado o no. | O LabBand não vê se este efeito estava ligado ou não.
Two pictures show the same values. LabBand takes them as one effect. | Dos imágenes muestran los mismos valores. LabBand las toma como un solo efecto. | Duas imagens mostram os mesmos valores. O LabBand entende como um só efeito.
The pictures show a setting that LabBand does not have. | Las imágenes muestran un ajuste que LabBand no tiene. | As imagens mostram um ajuste que o LabBand não tem.
All values are set | Todos los valores están listos | Todos os valores estão prontos
1 value needs a look | Revisa 1 valor | Confira 1 valor
# values need a look | Revisa # valores | Confira # valores
LabBand is not sure about it. You can also change it later. | LabBand no está seguro de este valor. También puedes cambiarlo después. | O LabBand não tem certeza deste valor. Você também pode mudar depois.
LabBand is not sure about them. You can also change them later. | LabBand no está seguro de ellos. También puedes cambiarlos después. | O LabBand não tem certeza deles. Você também pode mudar depois.
Blend was #% there. A preset does not keep it. | La mezcla estaba en #% ahí. Un preset no la guarda. | A mistura estava em #% lá. Um preset não guarda isso.
Check this value | Revisa este valor | Confira este valor
Not in the pictures | No está en las imágenes | Não está nas imagens
* is right | * está bien | * está certo
1 setting is not in the pictures | 1 ajuste no está en las imágenes | 1 ajuste não está nas imagens
# settings are not in the pictures | # ajustes no están en las imágenes | # ajustes não estão nas imagens
Show picture | Ver la imagen | Ver a imagem
# What each effect does
Clean reverb for an uncolored ambiance. | Reverb limpia que no colorea el ambiente. | Reverb limpa que não colore o ambiente.
Ethereal reverb with modulation and smooth decay. | Reverb etérea con modulación y caída suave. | Reverb etérea com modulação e queda suave.
EQ with real-time spectrum visualizer. | EQ con espectro en tiempo real. | EQ com espectro em tempo real.
Precise control over specific frequency ranges. | Control preciso por rangos de frecuencia. | Controle preciso por faixas de frequência.
Transparent limiter for studio-grade sound. | Limitador transparente con calidad de estudio. | Limitador transparente com qualidade de estúdio.
Equalizer with adjustable lows, mid and highs. | Ecualizador de graves, medios y agudos. | Equalizador de graves, médios e agudos.
Delays audio signal in musical time. | Repite el sonido a tempo. | Repete o som no andamento.
Adjusts signal by cutting or boosting frequencies. | Corta o realza frecuencias. | Corta ou realça frequências.
Create rhythmic, stutter-like patterns. | Crea cortes rítmicos. | Cria cortes rítmicos.
Standard chorus for rich shimmer effect. | Chorus clásico, amplio y brillante. | Chorus clássico, aberto e brilhante.
Algorithmic reverb recreating a studio space. | Reverb algorítmica que recrea un estudio. | Reverb algorítmica que recria um estúdio.
Emulation of a famous optical compressor. | Emula un famoso compresor óptico. | Emula um famoso compressor óptico.
Add brightness and clarity to your vocals instantly. | Da brillo y claridad a tu voz al instante. | Dá brilho e clareza à sua voz na hora.
Adds richness and depth. | Da riqueza y profundidad. | Dá riqueza e profundidade.
Balanced, natural enhancement. | Mejora natural y equilibrada. | Melhora natural e equilibrada.
Crisp highs, punchy lows. | Agudos nítidos, graves con pegada. | Agudos nítidos, graves com punch.
Control transients, sustain, and gain for dynamic shaping. | Controla transitorios, sustain y ganancia. | Controla transientes, sustain e ganho.
Boosts highs, preserves natural tone. | Realza los agudos y conserva el tono natural. | Realça os agudos e mantém o timbre natural.
Clean delay for space and presence. | Delay limpio que da espacio y presencia. | Delay limpo que dá espaço e presença.
Tight, energized sound with clarity. | Sonido firme, claro y con energía. | Som firme, claro e com energia.
Natural reverb for space and clarity. | Reverb natural que da espacio y claridad. | Reverb natural que dá espaço e clareza.
Boosts lows, keeps tone full and warm. | Realza los graves con un tono lleno y cálido. | Realça os graves com um timbre cheio e quente.
Balanced compression, natural sound. | Compresión equilibrada, sonido natural. | Compressão equilibrada, som natural.
Overdriven sound with gritty character. | Sonido saturado y áspero. | Som saturado e áspero.
Tape-style warmth and saturation. | Calidez y saturación de cinta. | Calor e saturação de fita.
Detects any loud feedback and suppresses it. | Detecta los acoples y los elimina. | Detecta a microfonia e elimina.
Helps eliminate excess sibilance (“ess”) sounds. | Reduce el exceso de “eses”. | Reduz o excesso de “esses”.
Allows signal above a threshold to pass through. | Solo deja pasar lo que supera el umbral. | Só deixa passar o que supera o limiar.
Guitar amplifier with 4 basic amp types. | Ampli de guitarra con 4 tipos básicos. | Amp de guitarra com 4 tipos básicos.
Aggressive, punchy with strong midrange. | Agresivo, con pegada y medios fuertes. | Agressivo, com punch e médios fortes.
High-gain, tight and punchy with clarity. | Mucha ganancia, firme, claro y con pegada. | Muito ganho, firme, claro e com punch.
Punchy, warm with balanced response. | Cálido, con pegada y equilibrado. | Quente, com punch e equilibrado.
Models of popular guitar cabinets. | Modelos de gabinetes de guitarra populares. | Modelos de gabinetes de guitarra populares.
Low end heavy, with a warm, thick sound. | Muchos graves, cálido y grueso. | Muitos graves, quente e encorpado.
Chimey, midrange-focused with British sound. | Sonido británico, brillante y con medios. | Som britânico, brilhante e com médios.
Vintage, warm sound with a focused, punchy response. | Vintage y cálido, con foco y pegada. | Vintage e quente, com foco e punch.
Smooth, vintage tones with rich dynamics. | Tonos vintage suaves con mucha dinámica. | Timbres vintage suaves com muita dinâmica.
Clean, full-range with excellent clarity. | Limpio, completo y muy claro. | Limpo, completo e muito claro.
Dirty, dynamic sound with strong mids and low-end. | Sucio y dinámico, con medios y graves fuertes. | Sujo e dinâmico, com médios e graves fortes.
Guitar amplifier with 29 different amp types. | Ampli de guitarra con 29 tipos. | Amp de guitarra com 29 tipos.
Warm, punchy tones with a strong low-end presence. | Cálido, con pegada y graves fuertes. | Quente, com punch e graves fortes.
Aggressive high-gain with tight low end. | Ganancia agresiva y graves firmes. | Ganho agressivo e graves firmes.
Refined high-gain with smoother distortion. | Ganancia alta con distorsión más suave. | Ganho alto com distorção mais suave.
Extreme gain and saturation with a thick sound. | Ganancia extrema, sonido grueso. | Ganho extremo, som encorpado.
Clean, clear tones with lots of headroom. | Tonos limpios y claros con mucho margen. | Timbres limpos e claros com muita folga.
Bright, crisp clean tones with cutting edge. | Limpio, brillante y con filo. | Limpo, brilhante e com corte.
Aggressive high-gain with a cutting edge. | Ganancia agresiva y con filo. | Ganho agressivo e com corte.
Powerful clean tones with pronounced midrange. | Limpio y potente, con medios marcados. | Limpo e potente, com médios marcados.
Punchy distortion with strong midrange. | Distorsión con pegada y medios fuertes. | Distorção com punch e médios fortes.
High-gain with balanced midrange and extended highs. | Ganancia alta, medios equilibrados, más agudos. | Ganho alto, médios equilibrados, mais agudos.
Aggressive distortion with tight low end. | Distorsión agresiva y graves firmes. | Distorção agressiva e graves firmes.
Vintage bluesy overdrive with warm response. | Overdrive vintage de blues, cálido. | Overdrive vintage de blues, quente.
Guitar cabinet with 14 cab types. | Gabinete de guitarra con 14 tipos. | Gabinete de guitarra com 14 tipos.
Balanced, bright tones with a touch of warmth. | Equilibrado y brillante, algo cálido. | Equilibrado e brilhante, um pouco quente.
Heavy, high-gain with thick low end. | Pesado, con ganancia y graves gruesos. | Pesado, com ganho e graves encorpados.
Bright, clear with focused midrange. | Brillante y claro, con medios enfocados. | Brilhante e claro, com médios focados.
Clear, balanced tones with good midrange. | Claro y equilibrado, con buenos medios. | Claro e equilibrado, com bons médios.
High-gain, tight with powerful sound. | Ganancia alta, firme y potente. | Ganho alto, firme e potente.
Dynamic high-gain with punchy, rich tones. | Ganancia dinámica, rica y con pegada. | Ganho dinâmico, rico e com punch.
Classic, warm with punchy midrange. | Clásico y cálido, medios con pegada. | Clássico e quente, médios com punch.
Deep, powerful bass with broad range. | Graves profundos y potentes. | Graves profundos e potentes.
Full range tone capture of the cabinet. | Capta todo el rango del gabinete. | Capta toda a faixa do gabinete.
Focused midrange with dynamic response. | Medios enfocados y dinámicos. | Médios focados e dinâmicos.
Aggressive, detailed cabinet tones. | Agresivo y detallado. | Agressivo e detalhado.
Detailed, complex cabinet tones. | Detallado y complejo. | Detalhado e complexo.
More high frequencies. | Más agudos. | Mais agudos.
Less high frequencies. | Menos agudos. | Menos agudos.
Mix multiple pitch-shifted versions of a signal. | Mezcla varias copias con otro tono. | Mistura várias cópias em outro tom.
Simple pitch shifting effect. | Cambia el tono de forma simple. | Muda o tom de forma simples.
Two octavers to increase or decrease frequency. | Dos octavadores, arriba o abajo. | Dois oitavadores, acima ou abaixo.
Combination of a compressor and expander effect. | Compresor y expansor en uno. | Compressor e expansor em um.
Mimics the sound of a broken speaker. | Imita un parlante roto. | Imita um alto-falante quebrado.
Light compression effect. | Compresión ligera. | Compressão leve.
Fast, responsive compression. | Compresión rápida. | Compressão rápida.
Feed-forward compressor to reduce dynamics. | Compresor feed-forward para la dinámica. | Compressor feed-forward para a dinâmica.
Customizable feedback compressor to reduce dynamics. | Compresor feedback ajustable para la dinámica. | Compressor feedback ajustável para a dinâmica.
Modelled after the Ross Compressor pedal. | Basado en el pedal Ross Compressor. | Baseado no pedal Ross Compressor.
Classic limiting amplifier using FET compression. | Limitador clásico con compresión FET. | Limitador clássico com compressão FET.
Limits dynamic range and boosts track level. | Limita la dinámica y sube el nivel. | Limita a dinâmica e aumenta o nível.
Simulated side-chain compression. | Simula una compresión side-chain. | Simula uma compressão side-chain.
Low and high-pass, plus a peaking band for mids. | Pasa bajo y alto, más una banda de medios. | Passa-baixa e alta, mais uma banda de médios.
Provides 8 filter modes for signal modulation. | 8 modos de filtro para modular. | 8 modos de filtro para modular.
Removes frequencies above set frequency. | Quita lo que está arriba de la frecuencia. | Tira o que está acima da frequência.
Removes frequencies below set frequency. | Quita lo que está abajo de la frecuencia. | Tira o que está abaixo da frequência.
Keeps only frequencies in a set range. | Deja solo un rango de frecuencias. | Deixa só uma faixa de frequências.
Boosts or cuts below set frequency. | Realza o corta abajo de la frecuencia. | Realça ou corta abaixo da frequência.
Boosts or cuts above set frequency. | Realza o corta arriba de la frecuencia. | Realça ou corta acima da frequência.
Boosts or cuts around set frequency. | Realza o corta alrededor de la frecuencia. | Realça ou corta em volta da frequência.
Cuts narrow range at set frequency. | Corta un rango angosto en la frecuencia. | Corta uma faixa estreita na frequência.
Create atmospheric and syncopated delay patterns. | Crea delays atmosféricos y sincopados. | Cria delays atmosféricos e sincopados.
Delays audio in musical time, ping-pong style. | Delay a tempo, de lado a lado. | Delay no andamento, de lado a lado.
Creates moving filter effects. | Filtro en movimiento. | Filtro em movimento.
Passes low frequencies, attenuates high ones. | Deja pasar los graves, baja los agudos. | Deixa passar os graves, abaixa os agudos.
Passes only frequencies in a set band. | Deja pasar solo una banda. | Deixa passar só uma banda.
Passes high frequencies, attenuates low ones. | Deja pasar los agudos, baja los graves. | Deixa passar os agudos, abaixa os graves.
Auto panning between left and right channels. | Paneo automático de izquierda a derecha. | Pan automático da esquerda para a direita.
Alters the audio signal to create a wah sound. | Crea un sonido wah. | Cria um som de wah.
Chorus effect with high and low cut filters. | Chorus con filtros de graves y agudos. | Chorus com filtros de graves e agudos.
Chorus modulation and stereo spread of a signal. | Chorus con apertura estéreo. | Chorus com abertura estéreo.
Classic 70s phaser effect. | Phaser clásico de los 70. | Phaser clássico dos anos 70.
Filters a signal by an adjustable series of peaks. | Filtra el sonido con una serie de picos. | Filtra o som com uma série de picos.
Vintage guitar phaser popularised in the 70s. | Phaser de guitarra famoso en los 70. | Phaser de guitarra famoso nos anos 70.
Volume-based modulation. | Modulación del volumen. | Modulação do volume.
Pitches signal up and down for a vibrato effect. | Sube y baja el tono para crear vibrato. | Sobe e desce o tom para criar vibrato.
Emulate doubling of vocals. | Simula una voz doblada. | Simula uma voz dobrada.
Emulate vintage sampler and synth tones for classic sound. | Sonido clásico de samplers y synths viejos. | Som clássico de samplers e synths antigos.
Downsample signals with customisable bit-depth. | Baja la calidad en bits a tu gusto. | Baixa a qualidade em bits do seu jeito.
Enhances or adds grit to clean signal. | Realza o ensucia un sonido limpio. | Realça ou suja um som limpo.
Classic fuzz sound popularised in the 60s and 70s. | Fuzz clásico de los 60 y 70. | Fuzz clássico dos anos 60 e 70.
Creamy crunchy sound associated with blues guitar. | Sonido cremoso de guitarra de blues. | Som cremoso de guitarra de blues.
Imitation of classic 70s guitar distortion sound. | Imita la distorsión de guitarra de los 70. | Imita a distorção de guitarra dos anos 70.
Classic warm tube overdrive with pronounced mids. | Overdrive de válvulas, cálido y con medios. | Overdrive valvulado, quente e com médios.
Distortion specific to hard rock and heavy metal. | Distorsión para hard rock y heavy metal. | Distorção para hard rock e heavy metal.
Distortion that is widely used from the 80s until now. | Distorsión muy usada desde los 80. | Distorção muito usada desde os anos 80.
Classic fat fuzz sound. | Fuzz clásico y gordo. | Fuzz clássico e gordo.
Sound created by overdriving a tube amplifier. | El sonido de un ampli de válvulas saturado. | O som de um amp valvulado saturado.
Enhance a signal using subtle harmonic distortion. | Realza con una distorsión armónica sutil. | Realça com uma distorção harmônica sutil.
Digital emulation of analog tape machines. | Emula máquinas de cinta analógica. | Emula gravadores de fita analógica.
Hybrid of impulse response and algorithmic decay. | Mezcla de espacios reales y algoritmo. | Mistura de espaços reais e algoritmo.
Simple, clean reverb with minimal reflection. | Reverb simple y limpia, con pocos reflejos. | Reverb simples e limpa, com poucos reflexos.
Small, intimate reverb with short reflections. | Reverb pequeña e íntima, reflejos cortos. | Reverb pequena e íntima, reflexos curtos.
Warm, resonant reverb with smooth decay. | Reverb cálida y resonante, caída suave. | Reverb quente e ressonante, queda suave.
Light, airy reverb with subtle depth. | Reverb ligera y aérea, poca profundidad. | Reverb leve e aérea, pouca profundidade.
Balanced reverb with moderate space. | Reverb equilibrada, espacio moderado. | Reverb equilibrada, espaço moderado.
Expansive reverb with long, lush echoes. | Reverb amplia con ecos largos y ricos. | Reverb ampla com ecos longos e ricos.
Spacious reverb with controlled reflections. | Reverb espaciosa con reflejos controlados. | Reverb espaçosa com reflexos controlados.
Deep, ethereal reverb with extended decay. | Reverb profunda y etérea, caída larga. | Reverb profunda e etérea, queda longa.
Reverb emulated by putting signal through springs. | Reverb de resortes. | Reverb de molas.
Authentic ambiance of real-world environments. | Ambientes de lugares reales. | Ambientes de lugares reais.
Open, airy reverb with reflective space. | Reverb abierta y aérea, con reflejos. | Reverb aberta e aérea, com reflexos.
Crisp, focused reverb with short echoes. | Reverb nítida y enfocada, ecos cortos. | Reverb nítida e focada, ecos curtos.
Open, outdoor reverb with scattered reflections. | Reverb al aire libre, reflejos dispersos. | Reverb ao ar livre, reflexos espalhados.
Tight, rhythmic reverb with clear definition. | Reverb firme, rítmica y definida. | Reverb firme, rítmica e definida.
Spacious, modern reverb with smooth decay. | Reverb espaciosa y moderna, caída suave. | Reverb espaçosa e moderna, queda suave.
Narrow, echoey reverb with lively reflections. | Reverb angosta con eco y reflejos vivos. | Reverb estreita com eco e reflexos vivos.
Resonant, stairwell reverb with natural echoes. | Reverb de escalera con ecos naturales. | Reverb de escada com ecos naturais.
Warm, gentle reverb with soft reflections. | Reverb cálida y suave, reflejos blandos. | Reverb quente e suave, reflexos macios.
Controls the gain of the audio signal. | Controla la ganancia del sonido. | Controla o ganho do som.
Innovative sound shaping with adjustable reverse. | Invierte el sonido a tu gusto. | Inverte o som do seu jeito.
Increases the perception of stereo width. | Hace el estéreo más amplio. | Deixa o estéreo mais aberto.
More customisable delay with extra options. | Delay con más opciones. | Delay com mais opções.
Clean and fast. | Limpio y rápido. | Limpo e rápido.
Slow and soft. | Lento y suave. | Lento e suave.
More level, more color. | Más nivel, más color. | Mais nível, mais cor.
Disables side-chain filtering. | Sin filtro en el side-chain. | Sem filtro no side-chain.
Applies a high-pass filter to the side chain. | Aplica un filtro pasa altos al side-chain. | Aplica um filtro passa-altas ao side-chain.
Applies a low-pass filter to the side chain. | Aplica un filtro pasa bajos al side-chain. | Aplica um filtro passa-baixas ao side-chain.
Heavy, pumping compression. | Compresión fuerte que bombea. | Compressão forte que bombeia.
One big knob, a finished sound. Fast and easy. | Una sola perilla y listo. Rápido y fácil. | Um só knob e pronto. Rápido e fácil.
Take hiss, hum and sharp sounds away. | Quitan soplidos, zumbidos y sonidos duros. | Tiram chiados, zumbidos e sons ásperos.
Play through a guitar amp or a speaker. | Toca por un ampli de guitarra o un parlante. | Toque por um amp de guitarra ou alto-falante.
Move a sound up or down, or add voices. | Sube o baja un sonido, o agrega voces. | Suba ou desça um som, ou adicione vozes.
Keep loud and soft parts close together. | Acercan las partes fuertes y las suaves. | Aproximam as partes fortes e as suaves.
Stop sudden peaks. | Frenan los picos. | Seguram os picos.
Movement that follows the tempo. | Movimiento que sigue el tempo. | Movimento que segue o andamento.
Make low, middle and high tones louder or softer. | Suben o bajan graves, medios y agudos. | Aumentam ou abaixam graves, médios e agudos.
Echoes in time with the song. | Ecos a tiempo con la canción. | Ecos no tempo da música.
Slow or fast movement: chorus, phaser, tremolo. | Movimiento lento o rápido: chorus, phaser, tremolo. | Movimento lento ou rápido: chorus, phaser, tremolo.
Dirt and power for any sound. | Suciedad y fuerza para cualquier sonido. | Sujeira e força para qualquer som.
Soft warmth and extra harmonics. | Calidez suave y más armónicos. | Calor suave e mais harmônicos.
Put the sound in a room. | Pon el sonido en un espacio. | Coloque o som em um espaço.
Small tools for level and width. | Herramientas para el nivel y el ancho. | Ferramentas para o nível e a largura.
Older effects for older projects. | Efectos viejos para proyectos viejos. | Efeitos antigos para projetos antigos.
How much of the effect you hear. | Cuánto oyes del efecto. | Quanto você ouve do efeito.
How strong the effect is. | Qué tan fuerte es el efecto. | A força do efeito.
Level after the effect. | Nivel después del efecto. | Nível depois do efeito.
Level before the effect. | Nivel antes del efecto. | Nível antes do efeito.
The level where the effect starts. | El nivel donde empieza el efecto. | O nível em que o efeito começa.
How hard the effect pushes loud parts down. | Cuánto baja las partes fuertes. | Quanto abaixa as partes fortes.
How fast the effect starts. | Qué tan rápido empieza el efecto. | A rapidez com que o efeito começa.
How fast the effect stops. | Qué tan rápido termina el efecto. | A rapidez com que o efeito termina.
Brings the lost level back. | Recupera el nivel perdido. | Recupera o nível perdido.
Time between two repeats. | Tiempo entre dos repeticiones. | Tempo entre duas repetições.
Time on the left side. | Tiempo del lado izquierdo. | Tempo do lado esquerdo.
Time on the right side. | Tiempo del lado derecho. | Tempo do lado direito.
How many repeats you hear. | Cuántas repeticiones oyes. | Quantas repetições você ouve.
Speed of the movement. | Velocidad del movimiento. | Velocidade do movimento.
Size of the movement. | Tamaño del movimiento. | Tamanho do movimento.
Size of the room. | Tamaño del espacio. | Tamanho do espaço.
Dark or bright sound. | Sonido oscuro o brillante. | Som escuro ou brilhante.
Takes high tones out of the room. | Quita agudos del espacio. | Tira agudos do espaço.
How wide the effect is. | Qué tan amplio es el efecto. | A largura do efeito.
Distance between left and right. | Distancia entre izquierda y derecha. | Distância entre esquerda e direita.
Level of the first reflections. | Nivel de los primeros reflejos. | Nível dos primeiros reflexos.
Length of the end of the sound. | Duración del final del sonido. | Duração do fim do som.
How soft the reflections are. | Qué tan suaves son los reflejos. | A suavidade dos reflexos.
How much distortion you add. | Cuánta distorsión agregas. | Quanta distorção você adiciona.
How much fuzz you add. | Cuánto fuzz agregas. | Quanto fuzz você adiciona.
How long the sound stays. | Cuánto dura el sonido. | Quanto tempo o som dura.
The tone that the effect works on. | El tono donde actúa el efecto. | O tom em que o efeito age.
Makes the tone at the filter louder. | Realza el tono en el filtro. | Realça o tom no filtro.
Tones above this value go away. | Quita los tonos arriba de este valor. | Tira os tons acima deste valor.
Tones below this value go away. | Quita los tonos abajo de este valor. | Tira os tons abaixo deste valor.
Level of the low tones. | Nivel de los graves. | Nível dos graves.
Level of the middle tones. | Nivel de los medios. | Nível dos médios.
Level of the high tones. | Nivel de los agudos. | Nível dos agudos.
The tone that Mid works on. | El tono donde actúa Medios. | O tom em que Médios age.
Level of the highest tones. | Nivel de lo más agudo. | Nível do mais agudo.
Steps up or down. | Pasos hacia arriba o abajo. | Passos para cima ou para baixo.
Fewer bits, more noise. | Menos bits, más ruido. | Menos bits, mais ruído.
How strong the compression is. | Qué tan fuerte es la compresión. | A força da compressão.
How the effect follows your level. | Cómo sigue el efecto tu nivel. | Como o efeito segue seu nível.
The kind of sound. | El tipo de sonido. | O tipo de som.
How the effect works. | Cómo funciona el efecto. | Como o efeito funciona.
The speaker. | El parlante. | O alto-falante.
The amp. | El ampli. | O amp.
Level of the sound without effect. | Nivel del sonido sin efecto. | Nível do som sem efeito.
Level of the effect. | Nivel del efecto. | Nível do efeito.
The first moment of each note. | El primer momento de cada nota. | O primeiro momento de cada nota.
Start of the movement in the beat. | Inicio del movimiento en el beat. | Início do movimento no beat.
Slow pitch movement of a tape. | Vaivén lento del tono de una cinta. | Vai e vem lento do tom de uma fita.
Level of this tone. | Nivel de este tono. | Nível deste tom.
Changes the color of the sound. | Cambia el color del sonido. | Muda a cor do som.

# What each preset sounds like
Bright lead with a tight slap. | Voz brillante con un slap corto. | Voz brilhante com um slap curto.
Dark, close lead vocal. | Voz oscura y cercana. | Voz escura e próxima.
Warm voice with a short room. | Voz cálida en un espacio corto. | Voz quente em um espaço curto.
Finished vocal sound in one step. | Voz terminada en un paso. | Voz pronta em um passo.
Wide, wet and dark. | Amplio, húmedo y oscuro. | Aberto, molhado e escuro.
Small phone microphone. | Micrófono de teléfono. | Microfone de celular.
Raw and loud. | Crudo y fuerte. | Cru e alto.
Slow wash behind the voice. | Una ola lenta detrás de la voz. | Uma onda lenta atrás da voz.
Echo from side to side. | Eco de lado a lado. | Eco de lado a lado.
Thin, shiny chorus voice. | Voz fina y brillante con chorus. | Voz fina e brilhante com chorus.
Deep double under the voice. | Un doble grave bajo la voz. | Uma dobra grave embaixo da voz.
A soft group from one voice. | Un grupo suave con una sola voz. | Um grupo suave com uma só voz.
Dry, loud and in front. | Seco, fuerte y al frente. | Seco, alto e na frente.
Smooth voice with a warm hall. | Voz suave en una sala cálida. | Voz suave em uma sala quente.
A low voice behind yours. | Una voz grave detrás de la tuya. | Uma voz grave atrás da sua.
Long hall for slow songs. | Sala larga para temas lentos. | Sala longa para músicas lentas.
Loud and shiny. | Fuerte y brillante. | Alto e brilhante.
More low end for bass and kicks. | Más graves para bajos y bombos. | Mais graves para baixos e bumbos.
Two takes left and right. | Dos tomas, izquierda y derecha. | Dois takes, esquerda e direita.
Light compression and room. | Compresión ligera y ambiente. | Compressão leve e ambiente.
Holds a drum loop together. | Une un loop de batería. | Une um loop de bateria.
Soft, wide and tuned feeling. | Suave, amplio y afinado. | Suave, aberto e afinado.
Rough room and tape. | Ambiente áspero y cinta. | Ambiente áspero e fita.
Hard and wide. | Duro y amplio. | Pesado e aberto.
Very close, very soft. | Muy cerca, muy suave. | Muito perto, muito suave.
Phone voice for an intro. | Voz de teléfono para una intro. | Voz de telefone para uma intro.
Echo that goes away slowly. | Eco que se va despacio. | Eco que some devagar.
High voices above you. | Voces agudas sobre la tuya. | Vozes agudas acima da sua.
Heavy low end. | Graves pesados. | Graves pesados.
Slow vibrato and tape. | Vibrato lento y cinta. | Vibrato lento e fita.
The sound for a verse. | El sonido para un verso. | O som para um verso.
The sound for a chorus. | El sonido para un coro. | O som para um refrão.
Far away words between lines. | Palabras lejanas entre líneas. | Palavras distantes entre as linhas.
Filtered voice for a break. | Voz filtrada para un break. | Voz filtrada para um break.
Moves with your voice. | Se mueve con tu voz. | Se move com a sua voz.
Big, long and wide. | Grande, largo y amplio. | Grande, longo e aberto.
Clean limiting for an even level. | Límite limpio para un nivel parejo. | Limite limpo para um nível igual.
Bright, shimmering voice. | Voz brillante y con destellos. | Voz brilhante e cintilante.
Deep and dark. | Grave y oscuro. | Grave e escuro.
A little movement and reverb. | Algo de movimiento y reverb. | Um pouco de movimento e reverb.
Every breath is in front. | Cada respiro al frente. | Cada respiro na frente.
Clear speech. | Voz hablada clara. | Fala clara.
Loud street speaker. | Altavoz de la calle. | Alto-falante de rua.
A voice in a stone church. | Una voz en una iglesia de piedra. | Uma voz em uma igreja de pedra.
Metal voice. | Voz metálica. | Voz metálica.
More breath and light. | Más aire y luz. | Mais ar e luz.
Level for a finished song. | Nivel para un tema terminado. | Nível para uma música pronta.
More attack. | Más ataque. | Mais ataque.
Takes noise and boom away. | Quita el ruido y el retumbe. | Tira o ruído e o ronco.
Bigger from side to side. | Más grande de lado a lado. | Maior de lado a lado.
Brings a sound to the front. | Trae el sonido al frente. | Traz o som para a frente.
Round and brown. | Redondo y cálido. | Redondo e quente.
Hard and bright. | Duro y brillante. | Duro e brilhante.
The middle goes away. | Sin medios. | Sem médios.
Only the middle. | Solo medios. | Só médios.
Only the low part. | Solo graves. | Só graves.
Takes the sharp part away. | Quita lo más filoso. | Tira a parte áspera.
A very long hall. | Una sala muy larga. | Uma sala muito longa.
Turns notes into a carpet. | Convierte notas en un colchón. | Transforma notas em um colchão.
Echo and dark hall. | Eco y sala oscura. | Eco e sala escura.
Cold and wide. | Frío y amplio. | Frio e aberto.
A real room, no more. | Un cuarto real, nada más. | Uma sala real, nada mais.
The sound turns around. | El sonido va al revés. | O som vai ao contrário.
Wide and lazy. | Amplio y perezoso. | Aberto e preguiçoso.
A phaser that you hear. | Un phaser que se nota. | Um phaser que aparece.
On and off, softly. | Aparece y se va, suave. | Vai e vem, suave.
Goes around your head. | Gira alrededor de tu cabeza. | Gira em volta da sua cabeça.
The filter follows the level. | El filtro sigue el nivel. | O filtro segue o nível.
Moves with the beat. | Se mueve con el beat. | Se move com o beat.
Tape at its limit. | Cinta al límite. | Fita no limite.
Dirt on the words. | Suciedad en las palabras. | Sujeira nas palavras.
An old game. | Un juego viejo. | Um jogo antigo.
It almost works. | Casi funciona. | Quase funciona.
Thick and rude. | Grueso y rudo. | Encorpado e bruto.
Drums through a wall. | Batería tras una pared. | Bateria atrás da parede.
Clear amp with spring reverb. | Ampli claro con reverb de resortes. | Amp claro com reverb de molas.
Half dirty chords. | Acordes medio sucios. | Acordes meio sujos.
Long notes with echo. | Notas largas con eco. | Notas longas com eco.
Tight and heavy. | Firme y pesado. | Firme e pesado.
A bass amp with grip. | Un ampli de bajo con agarre. | Um amp de baixo com pegada.
Wet and shaking. | Húmedo y tembloroso. | Molhado e trêmulo.
Bass from a tape machine. | Bajo de una máquina de cinta. | Baixo de um gravador de fita.
Small club, late. | Club pequeño, de madrugada. | Clube pequeno, de madrugada.
One microphone, one garage. | Un micrófono, un garaje. | Um microfone, uma garagem.
An organ speaker that turns. | Un parlante de órgano que gira. | Um alto-falante de órgão que gira.
Soft glow of worn tape saturation for guitars. | Brillo suave de cinta gastada para guitarras. | Brilho suave de fita gasta para guitarras.
Dark plate and tape. | Plate oscuro y cinta. | Plate escuro e fita.
Slow chorus and tape. | Chorus lento y cinta. | Chorus lento e fita.
Candy-coated beats. | Beats con caramelo. | Beats com caramelo.
Mini dub reggae sounds. | Sonidos mini de dub y reggae. | Sons mini de dub e reggae.
Ready for the drop. | Listo para el drop. | Pronto para o drop.
Big room energy. | Energía de pista grande. | Energia de pista grande.
Dusty and warm. | Con polvo y calidez. | Empoeirado e quente.
Soft drums and old keys. | Batería suave y teclas viejas. | Bateria suave e teclas antigas.
Cold and heavy. | Frío y pesado. | Frio e pesado.
beat # | tiempo # | tempo #
* Packs | Packs de * | Packs de *
* unit | Unidad de * | Unidade de *
Instrument | Instrumento | Instrumento
Noise | Ruido | Ruído
Air | Aire | Ar
Mod Amount | Cant. mod | Qtd. mod
Mod Speed | Vel. mod | Vel. mod
Dirt | Suciedad | Sujeira
* Semitones | * semitonos | * semitons
* Semitone | * semitono | * semitom
Oct # | Oct # | Oit #
Under # | Menos de # | Menos de #
Amps & Cabs | Amplis y gabinetes | Amps e gabinetes
Polish | Acabado | Acabamento
Rhythmic | Rítmicos | Rítmicos
Legacy | Anteriores | Antigos
Enhanced | Realzados | Realçados
Tones | Tonos | Timbres
Modulated | Modulados | Modulados
Pushed | Saturados | Saturados
# and more | # o más | # ou mais
step # # | paso # # | passo # #
note * | nota * | nota *
1 track | 1 pista | 1 faixa
beat | tiempo | tempo
voice | voz | voz
drums | batería | bateria
instrument | instrumento | instrumento
guitar | guitarra | guitarra
bass | bajo | baixo
looper | = | =
genre | género | gênero
pkey | tonalidad | tom
The microphone gives no sound. Turn on microphone access in the phone settings, or close other apps that use it | El micrófono no da sonido. Activa el acceso al micrófono en los ajustes del teléfono o cierra otras apps que lo usen | O microfone está sem som. Ative o acesso ao microfone nos ajustes do celular ou feche outros apps que o usam
Your headphones changed. Try again | Cambiaron tus auriculares. Prueba otra vez | Seu fone mudou. Tente de novo
A sound file of this song is missing, so its part is silent | Falta un archivo de audio de esta canción, así que su parte no suena | Falta um arquivo de áudio desta música, então essa parte fica sem som
Your phone’s media volume is 0 | El volumen multimedia de tu teléfono está en 0 | O volume de mídia do seu celular está em 0
The camera did not start. Close other apps that use it and try again | La cámara no arrancó. Cierra otras apps que la usen y prueba otra vez | A câmera não iniciou. Feche outros apps que a usam e tente de novo
This phone has no other camera | Este teléfono no tiene otra cámara | Este celular não tem outra câmera
Allow storage in the phone settings to save files to Downloads | Permite el almacenamiento en los ajustes del teléfono para guardar archivos en Descargas | Permita o armazenamento nos ajustes do celular para salvar arquivos em Downloads
Allow photos in the phone settings to save the video | Permite el acceso a las fotos en los ajustes del teléfono para guardar el video | Permita o acesso às fotos nos ajustes do celular para salvar o vídeo
The phone is too hot, so the recording stopped | El teléfono está muy caliente y la grabación se detuvo | O celular está muito quente e a gravação parou
The video did not work. Record it again | El video no salió bien. Grábalo otra vez | O vídeo não deu certo. Grave de novo
A recording needs at least 1 second | Una grabación necesita al menos 1 segundo | Uma gravação precisa de pelo menos 1 segundo
Video saved to your photos | Video guardado en tus fotos | Vídeo salvo nas suas fotos
Close Video Mix to import your files | Cierra Video Mix para importar tus archivos | Feche o Video Mix para importar seus arquivos
Open FX | Abrir FX | Abrir FX
Video Mix needs access to your microphone to record audio. | Video Mix necesita tu micrófono para grabar audio. | O Video Mix precisa do seu microfone para gravar áudio.
Turn off Flash | Apagar el flash | Desligar o flash
Turn on Flash | Encender el flash | Ligar o flash
Change Camera | Cambiar de cámara | Trocar de câmera
Change Volume | Cambiar el volumen | Mudar o volume
Creating video... | Creando video... | Criando vídeo...
Adding track... | Agregando pista... | Adicionando faixa...
Discard your recording? | ¿Descartar tu grabación? | Descartar sua gravação?
Sound Effects | Efectos de sonido | Efeitos sonoros
Volume Level | Nivel de volumen | Nível de volume
Pick a Track | Elige una pista | Escolha uma faixa
Choose a File | Elegir un archivo | Escolher um arquivo
A sound file from your phone | Un archivo de audio de tu teléfono | Um arquivo de áudio do seu celular
Your saved projects show here. | Tus proyectos guardados aparecen aquí. | Seus projetos salvos aparecem aqui.
Your track | Tu canción | Sua música
Make your music more discoverable | Haz que descubran más tu música | Faça sua música ser mais descoberta
Add your track to videos and share them, so listeners can explore it. | Agrega tu canción a videos y compártelos para que más gente la escuche. | Adicione sua música a vídeos e compartilhe para mais gente ouvir.
Use Headphones | Usar auriculares | Usar fones
Remove Track | Quitar pista | Remover faixa
A video needs at least 1 second | Un video necesita al menos 1 segundo | Um vídeo precisa de pelo menos 1 segundo
The video is longer than 3 minutes. LabBand uses its start | El video dura más de 3 minutos. LabBand usa el inicio | O vídeo tem mais de 3 minutos. O LabBand usa o começo
Add Text | Agregar texto | Adicionar texto
Text | Texto | Texto
Stickers | = | Figurinhas
Remove this sticker? | ¿Quitar este sticker? | Remover esta figurinha?
Trim track section | Recortar la pista | Cortar a faixa
Start of the track | Inicio de la pista | Início da faixa
Start earlier | Empezar antes | Começar antes
Start later | Empezar después | Começar depois
White | Blanco | Branco
Black | Negro | Preto
Orange | Naranja | Laranja
Red | Rojo | Vermelho
Pink | Rosa | Rosa
Violet | Violeta | Violeta
Blue | Azul | Azul
Cyan | Cian | Ciano
Green | Verde | Verde
Yellow | Amarillo | Amarelo
Note | Nota | Nota
Headphones | Auriculares | Fones
Microphone | Micrófono | Microfone
Drum | Tambor | Tambor
Vinyl | Vinilo | Vinil
Speaker | Parlante | Alto-falante
Cassette | Casete | Fita cassete
Sound Wave | Onda de sonido | Onda sonora
Flame | Llama | Chama
Piano Keys | Teclas de piano | Teclas de piano
Heart | Corazón | Coração
Star | Estrella | Estrela
Lightning | Rayo | Raio
Crown | Corona | Coroa
Eyes | Ojos | Olhos
Arrow | Flecha | Seta
# Packs | # packs | # packs
Real Instruments | Instrumentos reales | Instrumentos reais
Loading real instruments | Cargando instrumentos reales | Carregando instrumentos reais
The phone is nearly full, so some tracks have a simpler sound. Free some space and import again | El teléfono está casi lleno, así que algunas pistas tienen un sonido más simple. Libera espacio e importa de nuevo | O celular está quase cheio, então algumas faixas têm um som mais simples. Libere espaço e importe de novo
A real instrument did not load, so it is silent. Try again, or update LabBand | Un instrumento real no cargó y no suena. Inténtalo de nuevo o actualiza LabBand | Um instrumento real não carregou e está sem som. Tente de novo ou atualize o LabBand
The phone is too full to load a real instrument. Free some space and try again | El teléfono está demasiado lleno para cargar un instrumento real. Libera espacio e inténtalo de nuevo | O celular está cheio demais para carregar um instrumento real. Libere espaço e tente de novo
The licenses of these recordings ask for the names of their makers. | Las licencias de estas grabaciones piden los nombres de sus autores. | As licenças destas gravações pedem os nomes dos autores.
All other recordings are from Versilian Studios and the FreePats project (CC0). | Todas las demás grabaciones son de Versilian Studios y del proyecto FreePats (CC0). | Todas as outras gravações são da Versilian Studios e do projeto FreePats (CC0).
Licenses | Licencias | Licenças
Woodwinds | Viento madera | Madeiras
Organ | Órgano | Órgão
Choir | Coro | Coral
Real Grand Piano | Piano de cola | Piano de cauda
Real Upright Piano | Piano vertical | Piano vertical
Real Electric Piano | Piano eléctrico | Piano elétrico
Real Organ | Órgano | Órgão
Real Electric Bass | Bajo eléctrico | Baixo elétrico
Real Nylon Guitar | Guitarra de nailon | Violão de nylon
Real Steel Guitar | Guitarra acústica | Violão de aço
Real Electric Guitar | Guitarra eléctrica | Guitarra elétrica
Real Violins | Violines | Violinos
Real Cellos | Violonchelos | Violoncelos
Real Solo Violin | Violín solista | Violino solo
Real Pizzicato | Violines pizzicato | Violinos pizzicato
Real Harp | Arpa | Harpa
Real Trumpet | Trompeta | Trompete
Real French Horn | Corno francés | Trompa
Real Trombone | Trombón | Trombone
Real Flute | Flauta | Flauta
Real Saxophone | Saxofón | Saxofone
Real Choir | Coro | Coral
Real Drum Kit | Batería acústica | Bateria acústica
`
