# Promemoria di Spillis

## Prossimi passi (in ordine)

Il piano aggiornato è in [docs/PIANO.md](docs/PIANO.md). Fatti: microfono e cuffie (v0.3.0), voce e musica separate
(v0.4.0).

1. **Emmanuel prova la bozza** (dal 19 dicembre 2026): sceglie il microfono e le cuffie, fa la prova dei 3 secondi,
   carica un video dal PC o da YouTube, tocca «Separa voce e musica», registra due o tre voci con le cuffie, esporta.
   Quello che non è comodo si corregge subito. Gli aggiornamenti arrivano da soli, anche con Spillis aperto.
2. **Le battute scritte** (Whisper, come in Pog Studio e Pog Forge): le frasi sotto il video, al tempo giusto, come un
   copione per chi doppia; si sceglie una battuta e si registra solo quella.
3. **Più comodo**: tagliare una ripresa, sentire la propria voce in cuffia mentre si registra, il volume e il pan per
   ogni traccia, il riverbero leggero per l'a cappella.
4. **Le stanze con gli amici**: link, codice o password. Ognuno registra la sua parte dal suo computer o telefono, a
   turno, e la ripresa arriva nella timeline di tutti. Cantare tutti insieme nello stesso istante su internet non si
   può fare bene (il ritardo della rete), quindi si registra a turno sulla stessa base. Serve un server online
   (Cloudflare, gratis): la prima pubblicazione aspetta il sì di Emmanuel.
5. **In live su Twitch**: una vista pulita per OBS (solo il video e chi sta registrando), e gli spettatori che entrano
   nella stanza con il codice.

## Da sapere

- **L'IA sul PC** (20 dicembre 2026): Demucs sta in `dati/ia` (5,8 GB: PyTorch con la scheda video, Demucs, il
  modello). Si toglie tutta cancellando quella cartella; Spillis la riscarica solo se si tocca di nuovo «Separa voce e
  musica», chiedendo prima.
- **La posta** (19 dicembre 2026): niente Gmail «Posta di Spillis», perché Emmanuel non può farne altri. Le email
  partono dal dominio (`spillis@garadron.it`), con Brevo (gratis) e Cloudflare Email Routing (gratis): vedi
  [docs/PIANO.md](docs/PIANO.md). Si prepara al punto 4 (le stanze online).

- Il diritto d'autore (spiegato a Emmanuel il 19 dicembre 2026): una cover a cappella resta un'opera di chi ha scritto
  la canzone (melodia e testo), anche cantata male. Instagram ha la licenza per la musica nei Reel; su YouTube le
  cover di solito non vengono tolte, ma i soldi della pubblicità vanno a chi ha i diritti. Lo stesso vale per i video
  presi da YouTube e doppiati.
