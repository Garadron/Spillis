# Promemoria di Spillis

## Dove sono (24 dicembre 2026)

- La v0.7.0 è pubblicata e nel codice non c'è niente a metà. Emmanuel non l'ha ancora provata (nessuna ripresa dal 21).
- **Misurato** (`python tests/misura_tempo.py`, con Edge, senza suono): mentre suona, l'immagine sta 55-80 ms indietro
  rispetto alla timeline. Quasi tutto è il tempo che il suono ci mette a uscire (40-60 ms), che Spillis conta già quando
  mette a posto una ripresa (`latenza()`); il resto è 5-17 ms. Non è ancora la prova che le riprese cadano a tempo.
- **Viene dopo**: la v0.8.0 «A tempo al primo colpo» (punto 2), che comincia dalla misura vera; poi la v0.9.0 «Più
  comodo» (punto 3).

## Prossimi passi (in ordine)

Il piano aggiornato è in [docs/PIANO.md](docs/PIANO.md). Fatti: microfono e cuffie (v0.3.0), voce e musica separate
(v0.4.0), le battute scritte (v0.5.0), tagliare le riprese (v0.6.0).

1. **Emmanuel prova la bozza** (ha cominciato il 21 dicembre 2026: il microfono occupato, YouTube, i messaggi e la
   linea gialla sono sistemati nella v0.7.0). Adesso: «Trova il microfono giusto» (un attimo di silenzio, poi parla,
   poi «Usa questo»), la prova dei 3 secondi, «Separa voce e musica» e «Scrivi le battute» sul video di Goku, qualche
   battuta con «REC battuta», due o tre voci con le cuffie, esporta. Quello che non è comodo si corregge subito. Gli
   aggiornamenti arrivano da soli, anche con Spillis aperto.
2. **A tempo al primo colpo** (v0.8.0), perché le riprese non si debbano spostare a mano:
   - prima la misura vera: registrare insieme l'audio del video e i tic della timeline, così come escono, e vedere di
     quanto sono lontani. Sotto i 20 ms l'audio del video resta com'è. Se sono di più: lo suona Web Audio insieme alle
     riprese, con il video muto (il buffer c'è già, lo decodifica `ondaOriginale`; fino a 15 minuti), e l'immagine segue
     la timeline cambiando di poco la velocità (`playbackRate`), non a salti di 120 ms come adesso in `giro()`;
   - «Misura il ritardo»: le cuffie vicino al microfono, Spillis fa dei tic, li riascolta e regola da solo il cursore
     «Ritardo del microfono»;
   - il microfono si registra da tutti e due i canali. Adesso si prende solo il sinistro: chi ha il microfono sul secondo
     ingresso della scheda audio vede la barra muoversi, ma registra silenzio.
3. **Più comodo** (v0.9.0): ~~tagliare una ripresa~~ (fatto nella v0.6.0).
   - Un tasto «Suono» su ogni traccia: volume, sinistra/destra, riverbero (uno solo per tutte le voci: stanza, sala o
     chiesa, creato da Spillis senza scaricare niente).
   - «Mix a cappella» con un clic: la prima voce al centro, le altre ai lati, i volumi pareggiati, un riverbero leggero.
   - Un limitatore alla fine, nell'ascolto e nel video esportato: adesso, se la somma delle voci supera il massimo, il
     suono si rompe.
   - «Sentimi in cuffia», solo mentre si registra (chi ha le cuffie nella scheda audio si sente già).
4. **Le stanze con gli amici**: link, codice o password. Ognuno registra la sua parte dal suo computer o telefono, a
   turno, e la ripresa arriva nella timeline di tutti. Cantare tutti insieme nello stesso istante su internet non si
   può fare bene (il ritardo della rete), quindi si registra a turno sulla stessa base. Serve un server online
   (Cloudflare, gratis): la prima pubblicazione aspetta il sì di Emmanuel.
5. **In live su Twitch**: una vista pulita per OBS (solo il video e chi sta registrando), e gli spettatori che entrano
   nella stanza con il codice.

Aspetta il sì di Emmanuel, dopo che ha visto Kairos (skill `app-di-garadron`, 23 dicembre 2026):
- **L'aspetto di Spillis**: una cabina di doppiaggio di notte. Legno scuro e velluto, la lancetta del volume illuminata
  d'ambra, la lampada rossa «IN ONDA» accesa solo mentre si registra, e il verde dell'occhio di Spillo Pio quando ti sente.

## Da sapere

- **L'IA sul PC** (20 dicembre 2026): Demucs e Whisper stanno in `dati/ia` (7,4 GB: PyTorch con la scheda video,
  Demucs, Whisper e i loro modelli). Si toglie tutta cancellando quella cartella; Spillis la riscarica solo se si tocca
  di nuovo «Separa voce e musica» o «Scrivi le battute», chiedendo prima.
- **La posta** (19 dicembre 2026): niente Gmail «Posta di Spillis», perché Emmanuel non può farne altri. Le email
  partono dal dominio (`spillis@garadron.it`), con Brevo (gratis) e Cloudflare Email Routing (gratis): vedi
  [docs/PIANO.md](docs/PIANO.md). Si prepara insieme alle stanze online.
- Il diritto d'autore (spiegato a Emmanuel il 19 dicembre 2026): una cover a cappella resta un'opera di chi ha scritto
  la canzone (melodia e testo), anche cantata male. Instagram ha la licenza per la musica nei Reel; su YouTube le
  cover di solito non vengono tolte, ma i soldi della pubblicità vanno a chi ha i diritti. Lo stesso vale per i video
  presi da YouTube e doppiati.
