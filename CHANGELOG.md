# Registro delle versioni di Spillis

## v0.7.0 · 21 dicembre 2026 · Il microfono giusto, YouTube senza 403, la linea gialla che si trascina

Dalla prima prova di Emmanuel (21 dicembre 2026, con due screenshot).

- **Il microfono «occupato»** (Emmanuel: «se io sono su Discord e voglio far vedere questa cosa in streaming [...] Non
  si può fare usare il microfono lo stesso prendendo l'audio dalla periferica della scheda audio»).
  - Il perché, trovato sul PC di Emmanuel: per Windows il microfono predefinito è «System (RØDECaster)», e proprio quel
    ingresso (come «Main Multitrack») lo tiene un altro programma, che non lo divide. Gli altri ingressi del
    RØDECaster (Fader 1–9, Chat) e quello della Elgato funzionano anche con Discord aperto. Il messaggio di prima
    («occupato da un altro programma») non diceva quale, e non aiutava a sceglierne un altro.
  - **«Trova il microfono giusto»**: un tasto nel riquadro del microfono; la finestra si apre anche da sola quando il
    microfono è occupato, e dice quale. Accende tutti gli ingressi insieme, ognuno con la sua barra, in ordine di nome;
    quelli occupati lo dicono e stanno in fondo.
  - Poi chiede un attimo di silenzio e di parlare, e riconosce l'ingresso dove la voce sale: non quello più forte (la
    scheda di acquisizione con un gioco acceso suona sempre, ma non è la voce). L'ingresso trovato va in cima; «Usa
    questo» lo sceglie e Spillis se lo ricorda. «Riprova» rifà la prova.
  - Sotto la barra del livello, quando l'ingresso scelto è occupato, c'è scritto quale e che cosa toccare.
- **YouTube: l'errore 403** («HTTP Error 403: Forbidden»).
  - Il perché: sul PC c'erano due copie di yt-dlp e Spillis usava quella vecchia; in più mancava il motore JavaScript
    che YouTube adesso vuole per i suoi controlli. Ora Spillis usa yt-dlp dal suo stesso Python (aggiornato alla
    versione del 12 dicembre 2026) con Deno; se Deno manca, usa Node.js.
  - Se YouTube rifiuta di nuovo, Spillis aggiorna lo scaricatore da solo (al massimo ogni 6 ore) e riprova una volta.
  - I messaggi sono in italiano semplice (video privato, limite di età, solo per abbonati, internet che manca…); il
    dettaglio tecnico va sul PC in `dati/registro.txt`.
- **I messaggi non restano più sullo schermo** (Emmanuel: «E rimane anche il messaggio di errore se succede
  qualcosa»): ogni messaggio ha la ✕ per chiuderlo e se ne va da solo (gli errori dopo 12–15 secondi; mentre ci passi
  sopra con il mouse aspetta). Restano finché non li chiudi solo quelli da non perdere: una ripresa non salvata, il
  programma che non risponde, e l'aggiornamento con «Riavvia adesso».
- **La linea gialla si trascina** (Emmanuel: «la lineetta gialla non si può trascinare lungo la timeline, ma va
  cliccato solo sul posto ed è fastidioso. Neanche nella zona dove c'è il tempo»): si trascina sul righello del tempo,
  prendendo la linea stessa (in cima ha una maniglia a triangolo) o in un punto vuoto di una corsia. Il video la segue;
  se stava suonando, riparte da dove la lasci.
- Il **tutorial**: «Microfono e cuffie» e «Ascolta e sistema» (v0.7.0) spiegano la finestra nuova e la linea che si
  trascina; chi l'aveva già visto trova «2 novità» sul tasto.
- **Provato davvero** sul PC di Emmanuel, con i microfoni veri: «System» e «Main Multitrack» occupati, gli altri 11
  ingressi aperti insieme; senza nessuno che parla Spillis non indica niente (la prima idea indicava la Elgato, ed è
  stata cambiata). YouTube: scaricato un video vero passando dal server di Spillis.
- La **prova automatica**: il microfono occupato e la finestra che si apre da sola, l'ingresso occupato, quello che
  suona sempre uguale e quello con la voce riconosciuto, «Usa questo» ricordato; i messaggi con la ✕ e che se ne vanno;
  la linea gialla trascinata sul righello, da sola, in una traccia e mentre suona; i messaggi di YouTube. 109
  controlli, tutti a posto. Screenshot di giorno e di notte guardati prima di consegnare.
- File: `spillis/server.py`, `spillis/static/app.js`, `spillis/static/index.html`, `spillis/static/style.css`,
  `tests/prova_spillis.py`, `PROMEMORIA.md`, `README.md`, `CLAUDE.md`.

## v0.6.0 · 20 dicembre 2026 · Le riprese si tagliano trascinando i bordi

- **Nuovo**: trascinando il bordo sinistro o destro di una ripresa si taglia l'inizio o la fine, senza toccare il
  resto. La voce resta al suo tempo, e la parte tagliata resta nel file: trascinando indietro, o con Annulla, torna
  tutta.
- Il **tutorial**: il passo «Ascolta» diventa «Ascolta e sistema» (v0.6.0) e spiega anche il taglio; chi l'aveva già
  visto trova «1 novità» sul tasto.
- La **prova automatica** controlla il taglio (destro, sinistro, il limite della registrazione, il salvataggio e
  Annulla). 91 controlli, tutti a posto.
- File: `spillis/static/app.js`, `spillis/static/style.css`, `spillis/server.py` (il numero della versione),
  `tests/prova_spillis.py`.

## v0.5.1 · 20 dicembre 2026 · La finestra stretta non esce più dallo schermo

- **Sistemato**: in una finestra stretta (come quella di un telefono, o mezzo schermo di un portatile) la fila dei tasti
  sotto il video (play, REC, il tempo, lo zoom) non andava a capo e allargava tutta la pagina oltre lo schermo: il video
  si vedeva spostato, il copione e lo zoom tagliati a destra. Ora la pagina resta larga quanto la finestra e lo zoom va
  sulla riga sotto.
- La **prova automatica** controlla anche questo: nella finestra stretta niente esce dallo schermo. 86 controlli, tutti a
  posto.
- File: `spillis/static/style.css`, `spillis/server.py`, `spillis/static/app.js` (il numero della versione),
  `tests/prova_spillis.py`.

## v0.5.0 · 20 dicembre 2026 · Le battute scritte, con Whisper sul PC

- **Scrivi le battute** (il punto 3 del piano; richiesta di Emmanuel, girata da Archivista il 20 dicembre 2026): un
  tasto nel riquadro del video. Spillis ascolta il video con **Whisper**, l'IA gratuita di OpenAI, che lavora sul PC, e
  scrive le frasi con il loro tempo. Il video non va su internet.
  - Se sul PC c'è anche Demucs, prima separa la voce e Whisper ascolta solo quella: capisce meglio e non si inventa
    parole quando suona solo la musica. Le frasi inventate tipiche (come «Sottotitoli a cura di…») si tolgono.
  - Le frasi diventano battute che si dicono in un fiato: si dividono alla fine di una frase, a una pausa, o quando una
    battuta diventa troppo lunga. La lingua la riconosce da solo.
  - Con una scheda video NVIDIA usa il modello più preciso (turbo); senza, quello piccolo (small), che va bene anche con
    il processore.
- **Il copione sotto il video**: la battuta del momento, grande, e sotto la prossima («poi: …»). Mentre registri una
  battuta si accende di rosso.
- **La corsia «Battute»** nella timeline. Tocchi una battuta e REC diventa **«REC battuta»**: parte due secondi prima per
  prendere il tempo (senza conto) e **si ferma da solo** quando la battuta finisce. La ripresa copre solo quella battuta;
  se non va bene la rifai (quella nuova copre la vecchia, Annulla la riporta).
  - Le frecce **← →** passano alla battuta dopo o a quella prima.
  - Il **doppio clic** su una battuta la corregge (anche questo si annulla).
  - Le correzioni restano tue: sono salvate nel progetto e Whisper non le riscrive. Un video nuovo toglie le battute di
    quello vecchio.
- **L'IA chiede il permesso** anche per Whisper: la finestra dice che cos'è e quanto pesa (circa 1,7 GB in più se Demucs
  c'è già; da zero circa 5,1 GB con una scheda NVIDIA, 800 MB senza). Tutto nella stessa cartella `dati/ia`. Come per
  Demucs: a bassa priorità, un lavoro alla volta, mai durante una live (aspetta la fine della diretta di OBS), con
  «Ferma» e «Fallo adesso lo stesso».
- **Provato davvero** sul PC di Emmanuel (scheda RTX 4070), con la clip di prova (una voce italiana sopra una musica):
  Demucs separa la voce e Whisper scrive le 5 battute **giuste parola per parola** («Buongiorno a tutti. Oggi proviamo a
  doppiare questo video. …»), con il tempo di ognuna e l'italiano riconosciuto da solo: 16 secondi per 16,5 secondi di
  video. Whisper è già scaricato sul PC di Emmanuel (la cartella `dati/ia` ora pesa 7,4 GB).
- Il **tutorial** ha il passo nuovo «Le battute» (v0.5.0): chi aveva già visto quello della v0.4.0 trova «1 novità» sul
  tasto.
- La **prova automatica** fa tutto il giro con un'IA finta: il permesso per Whisper con il peso, le battute scritte
  dalla voce separata, la corsia, il copione al tempo giusto, «REC battuta» che si ferma da solo alla fine della
  battuta, Annulla, la correzione con il doppio clic, le frecce. 85 controlli, tutti a posto. Screenshot di giorno e di
  notte guardati prima di consegnare.
- File: `spillis/ia.py`, `spillis/ia_lavoro.py`, `spillis/server.py`, `spillis/static/index.html`,
  `spillis/static/app.js`, `spillis/static/style.css`, `tests/prova_spillis.py`, `docs/PIANO.md`, `PROMEMORIA.md`,
  `README.md`, `CLAUDE.md`.

## v0.4.0 · 20 dicembre 2026 · Voce e musica separate, con l'IA sul PC

- **Separa voce e musica** (il punto 2 del piano; richiesta di Emmanuel, girata da Archivista il 20 dicembre 2026): un
  tasto nel riquadro del video. Spillis separa la voce del video dalla sua musica con **Demucs**, l'IA gratuita di Meta,
  che lavora sul PC: il video non va su internet.
  - Nella timeline la corsia «Video originale» diventa due: **«Voci originali»** e **«Musica»**, ognuna con M e volume.
    Appena separate, la voce originale è già tolta, così senti solo la base: per riaverla tocchi M. La corsia spenta si
    vede più chiara.
  - La musica suona con lo stesso orologio delle vostre riprese, quindi resta a tempo con la voce mentre registri.
    L'esportazione mette nel video quello che senti: le voci, la musica e la voce originale solo se è accesa.
  - Voce e musica rimesse insieme danno l'originale, senza perdere niente. Sono salvate nel progetto, e un video nuovo
    toglie quelle del video vecchio.
- **L'IA è facoltativa e chiede il permesso** (Regola Mondiale «Il programma per gli altri nasce vergine»): la prima volta
  una finestra spiega che cos'è, che lavora sul PC e quanto pesa: circa 3,4 GB con una scheda video NVIDIA (5,8 GB sul
  disco), circa 300 MB senza. Si scarica solo con «Scarica e separa», tutta in una cartella sola (`dati/ia`).
  - Mentre scarica e lavora la barra dice a che punto è («Scarico PyTorch, il motore dell'IA: 1,2 GB di 3,3 GB»), e
    intanto Spillis si usa. «Ferma» la ferma; si ricomincia quando si vuole.
  - Di Demucs si usa la versione più precisa (htdemucs_ft), ma solo il suo modello per la voce: stessa qualità, un
    quarto del tempo e del download. Se la scheda video non ha abbastanza memoria, continua con il processore.
- **Mai durante una live** (regola del progetto): Spillis guarda il registro di OBS. Se OBS è in diretta, il lavoro
  aspetta («Sei in diretta: comincio da solo quando la diretta finisce») e parte da solo quando la diretta finisce; se una
  diretta comincia a metà, si ferma e riprende dopo. Chi vuole lo fa partire lo stesso con «Fallo adesso lo stesso». I
  lavori girano a bassa priorità e uno alla volta, e restano scritti (`dati/lavori.json`): un aggiornamento di Spillis o
  un riavvio del PC li riprende. Il server nuovo aspetta che finisca il lavoro in corso prima di prendere il posto del
  vecchio.
- **Provato davvero** sul PC di Emmanuel (scheda RTX 4070): una clip di prova con una voce italiana e una musica, separata
  in 5 secondi per 16 secondi di video. La voce separata è pulita: 13,2 dB contro i −10,9 dB della voce dentro il mix
  (più alto è meglio). Sul PC di Emmanuel l'IA è già scaricata.
- Il **tutorial** ha il passo nuovo «Voce e musica» (v0.4.0): chi l'aveva già visto trova «1 novità» sul tasto.
- La **prova automatica** fa tutto il giro con un'IA finta (gli stessi lavori, senza scaricare niente): la finestra del
  permesso con il peso, l'attesa mentre OBS è in diretta, la partenza da sola a diretta finita, le due corsie con la voce
  già tolta, il play con la musica separata, il video nuovo che toglie quelle vecchie, «Ferma» e «Fallo adesso lo
  stesso». 72 controlli, tutti a posto. Screenshot di giorno e di notte guardati prima di consegnare.
- File: `spillis/ia.py` e `spillis/ia_lavoro.py` (nuovi), `spillis/server.py`, `spillis/static/index.html`,
  `spillis/static/app.js`, `spillis/static/style.css`, `tests/prova_spillis.py`, `docs/PIANO.md`, `PROMEMORIA.md`,
  `README.md`, `CLAUDE.md`.

## v0.3.0 · 19 dicembre 2026 · Microfono e cuffie, e gli aggiornamenti che arrivano da soli

- **Microfono e cuffie** (il punto 1 del piano, richiesta di Emmanuel del 19 dicembre 2026): un riquadro nuovo a destra.
  - Il menu del **microfono** con le periferiche del PC, come nei programmi veri. La prima voce è «Quello di Windows»
    (con il nome del microfono che Windows usa in quel momento).
  - La scelta **resta**, anche dopo aver chiuso Spillis: è scritta sul PC in `dati/spillis.json`. Se Windows cambia il
    codice della periferica, Spillis la ritrova dal nome.
  - Se il microfono scelto è staccato, Spillis usa per un po' quello di Windows e lo dice; quando lo ricolleghi, torna a
    usarlo da solo. Se si stacca mentre registri, la registrazione si ferma e la parte già registrata resta.
  - **Il livello si muove** mentre parli: verde, arancione quando sei forte, rosso con la scritta «Troppo forte» quando
    la voce si rompe.
  - Il menu delle **cuffie**: il video, le voci e il metronomo escono da quelle scelte. Quando le cambi senti un «tic»,
    così sai che sono quelle giuste. Anche questa scelta resta.
  - **La prova**: «Prova: registra 3 secondi e riascolta». Conta i secondi mentre parli, poi ti fa riascoltare nelle
    cuffie e ti dice se ti sente bene, se sei troppo piano o troppo forte. «Riascolta» la ripete.
  - Mentre registri, microfono e cuffie non si cambiano (i menu si bloccano). Il microfono si spegne quando Spillis è
    ridotto a icona e si riaccende quando torni, così Windows non lo segna acceso per niente.
  - Se il microfono non risponde, la finestra spiega il perché giusto: il permesso, nessun microfono collegato, oppure
    un altro programma che lo tiene tutto per sé.
- **Gli aggiornamenti arrivano da soli** (Regola Mondiale «Gli aggiornamenti senza riavvio»; mancava dalla v0.1.0): il
  server di Spillis resta acceso anche dopo aver chiuso la finestra, quindi prima le novità arrivavano solo riavviando
  il PC.
  - Quando il programma cambia, il server nuovo prende il posto di quello vecchio da solo, ma solo quando non c'è niente
    da scrivere (una ripresa, un video, un'esportazione). Se il codice nuovo avesse un errore, resta acceso il vecchio.
  - La pagina si ricarica da sola quando non stai facendo niente; se stai registrando, suonando o scrivendo, compare
    l'avviso «C'è un aggiornamento» con il tasto «Riavvia adesso», che prima chiude e salva la ripresa.
  - I salvataggi e le riprese riprovano da soli per qualche secondo se il server sta cambiando versione.
- **Sistemato**: due salvataggi nello stesso momento potevano scontrarsi su Windows e uno andava perso (il file del
  progetto e quello delle scelte). Ora si mettono in fila.
- **Più sicuro**: il server risponde solo alla pagina di Spillis. Un altro sito aperto nel browser non può mandargli
  comandi, nemmeno con un indirizzo truccato che porta al PC.
- Il **tutorial** ha due passi nuovi, «Microfono e cuffie» e «La prova» (v0.3.0): chi l'aveva già visto trova «2 novità»
  sul tasto.
- La **prova automatica** controlla anche il menu dei microfoni, il livello che si muove, la scelta che resta (anche con
  il codice della periferica cambiato), le cuffie, la prova di 3 secondi, i menu bloccati durante la registrazione e gli
  aggiornamenti: la pagina che si ricarica da sola, l'avviso durante una ripresa, il server nuovo che prende il posto
  del vecchio. 56 controlli, tutti a posto. Screenshot di giorno e di notte (anche del riquadro e del risultato della
  prova) guardati prima di consegnare.
- File: `spillis/server.py`, `spillis/static/index.html`, `spillis/static/app.js`, `spillis/static/style.css`,
  `tests/prova_spillis.py`, `docs/PIANO.md`, `PROMEMORIA.md`, `README.md`, `CLAUDE.md`.

## v0.2.0 · 19 dicembre 2026 · Spillo Pio: l'icona, il cameo e la storia

- **L'icona è Spillo Pio**, il gatto di Emmanuel, con i suoi occhi così come sono (uno tutto nero, uno verde): il
  ritratto dipinto scelto da Emmanuel («buona la prima») tra le bozze fatte sul PC. Nelle misure piccole il disegno si
  stringe sul muso, così gli occhi si riconoscono anche nella barra. Desktop, menu Start e cartella aggiornati.
- **La storia di Spillis**: si apre toccando «Spillis» in alto a sinistra, con il disegno, la foto e le parole di Emmanuel
  («Così rimarrà sempre nella mia vita e nel mio cuore anche nel programma»). `docs/STORIA.md` la racconta nel progetto.
- **Il cameo**: Spillo Pio ti accoglie in ogni progetto nuovo, prima di caricare il video.
- Il tutorial ha il passo «Spillo Pio» (v0.2.0): chi aveva già visto il tutorial vede «1 novità» sul tasto.
- **Il piano** (`docs/PIANO.md`): account come nelle altre app e ingresso da ospite con il solo nickname per chi entra
  in una stanza (decisione di Claude, come chiesto da Emmanuel); per prima cosa la scelta del microfono.
- La prova automatica controlla anche il cameo, la storia e le novità dopo l'aggiornamento: 34 controlli, tutti a posto.
- File: `spillis/fai_icona.py`, `spillis.ico`, `spillis.png`, `spillis/static/*`, `docs/STORIA.md`, `docs/PIANO.md`,
  `docs/storia/*`, `CLAUDE.md`, `tests/prova_spillis.py`.

## v0.1.0 · 19 dicembre 2026 · La prima bozza: video, tracce, rec e metronomo

- Nasce il progetto (idea di Emmanuel con la data in `docs/IDEA.md`, `CLAUDE.md`, `PROMEMORIA.md`, `README.md`,
  `LICENSE` PolyForm Noncommercial e `LICENZA.md`).
- Il programma: il video in alto (dal PC o da un link di YouTube), sotto la timeline con l'onda dell'audio originale e
  le tracce. **REC** registra sulla traccia scelta dal punto dove sei, con il conto di 4 battiti; una ripresa nuova copre
  quella sotto senza cancellarla. Tracce con nome, muto, solo e volume; le riprese si trascinano per metterle a tempo.
- Il metronomo: battiti al minuto con − e +, «Batti il tempo», il righello con le battute.
- Il ritardo del microfono si corregge con un cursore. Annulla (Ctrl+Z) per ogni modifica. Tasti: spazio, R, Esc, Home,
  Canc.
- «Esporta il video»: video e voci insieme in un mp4 (con l'audio originale al volume scelto); senza video, solo l'audio.
- I progetti si salvano da soli sul PC e si riaprono da «Progetti».
- Giorno e notte (automatico, con il tasto sole e luna), l'icona (Desktop, menu Start, cartella), il tutorial di 8
  passi che parte una volta sola, il tasto Condividi (per ora spiega che Spillis sta solo sul PC).
- La prova automatica `tests/prova_spillis.py`: 28 controlli, tutti a posto.
- File: `spillis/server.py`, `spillis/static/*`, `spillis/collegamento.py`, `spillis.ico`, `tests/prova_spillis.py`.
