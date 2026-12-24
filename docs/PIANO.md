# Il piano di Spillis (Claude, 19 dicembre 2026, dalle richieste di Emmanuel)

Le parole di Emmanuel, 19 dicembre 2026: «abbiamo anche il sito, quindi [...] fai tutte le cose degli account [...] che la
gente può fare il suo account [...] Oppure che può entrare anche come ospite senza registrarsi e mettere solo un nickname,
se si vuole. Decidi tu qual è meglio.» e «visto che uno deve registrare col microfono, deve poter scegliere la periferica
[...] il microfono». Repository pubblica: sì di Emmanuel, stesso messaggio («repo pubblica»).

## La decisione sugli account (presa da Claude, come chiesto)

**Tutte e due, ognuna al suo posto:**
- **Con l'account** (la Regola Mondiale degli account, uguale alle altre app): chi crea le stanze e chi vuole i progetti
  salvati online. Il login è la prima pagina di Spillis online. Registrazione con nome utente, email e password, la spunta
  delle condizioni, password dimenticata con il codice di 6 cifre per email (Gmail «Posta di Spillis» con il programmino
  di Google: lo crea Emmanuel quando serve, con la spiegazione completa), esci, elimina l'account, /privacy, /condizioni,
  il Supporto. Età: 14 anni.
- **Da ospite, solo con il nickname**: chi riceve il link, il codice o la password di una stanza entra in quella stanza
  scrivendo solo un nickname (e la spunta «ho almeno 14 anni e accetto le condizioni»). Vede solo quella stanza, registra
  la sua parte, e quando la stanza si chiude il suo nickname e le sue riprese restano solo nel progetto di chi l'ha
  creata. È la cosa giusta per le live: chi guarda su Twitch entra in un attimo, senza registrarsi.
- **L'eccezione alla regola** «il login è la prima pagina» vale solo per il link di una stanza, ed è scritta in
  `CLAUDE.md` con il perché.

## La posta: dal dominio, non da un Gmail (19 dicembre 2026)

Le parole di Emmanuel: «Per la mail. Non posso fare altre gmail. Quindi possiamo farla con i domini presi?». Sì, ed è
anche meglio: le email di Spillis (il codice della password dimenticata, le risposte del Supporto) partono da un
indirizzo del dominio, per esempio `spillis@garadron.it`, invece che dal Gmail «Posta di Spillis», che non serve più.
- **Ricevere** (il Supporto): Cloudflare Email Routing, gratis. Le email che arrivano a `spillis@garadron.it` finiscono
  nel Gmail che Emmanuel ha già.
- **Mandare** (i codici di 6 cifre): Brevo, gratis fino a 300 email al giorno, senza carta di credito, un'azienda
  europea. L'invio di Cloudflare a chiunque costerebbe (il piano Workers a pagamento), quindi solo con il sì di Emmanuel,
  se un giorno 300 al giorno non bastano.
- Si fa al punto 4, quando Spillis va online: allora Emmanuel apre l'account Brevo con la spiegazione completa, passo
  per passo. Prima non serve niente. La regola per tutte le app è nelle Regole Mondiali (account).

## L'ordine dei lavori

1. ✅ **Scegliere il microfono** (e le cuffie): un menu con le periferiche, come nei programmi veri, ricordato; il livello
   del microfono che si muove mentre parli; la prova («registra 3 secondi e riascolta»). Tutorial aggiornato. Fatto
   nella v0.3.0.
2. ✅ **Voce e musica separate** (Demucs, sul PC, a bassa priorità, mai durante una live: Spillis guarda il registro di
   OBS). Il permesso prima di scaricare, la barra, «Ferma», «Fallo adesso lo stesso». Fatto nella v0.4.0.
3. ✅ **Le battute scritte** sotto il video (Whisper, come Pog Studio e Pog Forge), da scegliere e registrare una alla
   volta: il copione sotto il video, la corsia «Battute», «REC battuta» che si ferma da solo. Fatto nella v0.5.0.
4. **Spillis online** su `spillis.garadron.it` (Cloudflare, gratis: Workers, Durable Objects per le stanze, D1 per gli
   account, R2 per le riprese). Il programma sul PC resta, e si collega alle stanze. Cantare tutti nello stesso istante
   su internet non viene bene (il ritardo della rete): ognuno registra la sua parte a turno sulla stessa base, e la
   ripresa arriva nella timeline di tutti. La prima pubblicazione aspetta il sì di Emmanuel; il sottodominio si dice a
   Sito_Garadron in una riga.
5. La vista per OBS e gli spettatori della live che entrano con il codice.
6. Il collaudo della Regola Mondiale prima di farlo provare agli altri. Con lui nasce l'installer: ogni versione esce
   insieme dappertutto e Spillis cerca da solo gli aggiornamenti (Regola Mondiale del 22 dicembre 2026; il modello è
   Archivista).
