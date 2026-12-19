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

## L'ordine dei lavori

1. **Scegliere il microfono** (e le cuffie): un menu con le periferiche, come nei programmi veri, ricordato; il livello
   del microfono che si muove mentre parli; la prova («registra 3 secondi e riascolta»). Tutorial aggiornato.
2. Voce e musica separate da sole (Demucs, sul PC, a bassa priorità, mai durante una live).
3. Le battute scritte sotto il video (Whisper, come Pog Studio e Pog Forge), da scegliere e registrare una alla volta.
4. **Spillis online** su `spillis.garadron.it` (Cloudflare, gratis: Workers, Durable Objects per le stanze, D1 per gli
   account, R2 per le riprese). Il programma sul PC resta, e si collega alle stanze. Cantare tutti nello stesso istante
   su internet non viene bene (il ritardo della rete): ognuno registra la sua parte a turno sulla stessa base, e la
   ripresa arriva nella timeline di tutti. La prima pubblicazione aspetta il sì di Emmanuel; il sottodominio si dice a
   Sito_Garadron in una riga.
5. La vista per OBS e gli spettatori della live che entrano con il codice.
6. Il collaudo della Regola Mondiale prima di farlo provare agli altri.
