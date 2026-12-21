# Spillis: doppiare e cantare sopra i video, a più tracce

Progetto di Emmanuel Surace (Garadron), nato il 19 dicembre 2026 nella chat di Archivista. L'idea, con le sue parole e la
data, è in [docs/IDEA.md](docs/IDEA.md). Si parla e si scrive in italiano semplice; il codice e i suoi commenti in inglese.

## Di che tipo è

- **tutti** e **programma** (le Regole Mondiali di questi due tipi valgono tutte: icona, tutorial, giorno e notte,
  Condividi, aggiornamenti, collaudo prima di pubblicare, il programma per gli altri nasce vergine).
- **account** (dal 19 dicembre 2026, richiesta di Emmanuel): gli account sono come dice la Regola Mondiale degli account,
  età minima 14 anni. **Eccezione scritta**: chi apre il link, il codice o la password di una stanza entra in quella
  stanza solo con un nickname, senza account, e vede solo quella stanza. Il perché: alle live di Twitch chi guarda deve
  poter partecipare in un attimo; la registrazione lo fermerebbe. Il piano completo è in [docs/PIANO.md](docs/PIANO.md).
- La repository è **pubblica** (sì di Emmanuel, 19 dicembre 2026): mai segreti, percorsi del PC o dati personali nei file.
- L'icona è **Spillo Pio**, il gatto di Emmanuel, con i suoi occhi diversi: vedi [docs/STORIA.md](docs/STORIA.md).
  Si rifà con `spillis/fai_icona.py` e `spillis/collegamento.py`.

## Com'è fatto

- `spillis/server.py`: il server sul PC (solo `127.0.0.1:8740`, Python senza librerie in più). Tiene i progetti in
  `dati/progetti/<id>/` (il video, le riprese in `riprese/*.wav`, `progetto.json`), scarica i link di YouTube con
  `yt-dlp` ed esporta il video finito con `ffmpeg` in `dati/esportati/`. `dati/` non va su GitHub.
- YouTube: yt-dlp si chiama dallo stesso Python del server (`python -I -m yt_dlp`: il `yt-dlp` del PATH può essere una
  copia vecchia), con Deno per i controlli JavaScript di YouTube (Node.js se Deno manca). Se un download fallisce per
  un errore che una versione nuova sistema (403, nsig…), il server aggiorna `yt-dlp[default]` con pip (al massimo ogni
  6 ore, `ytdlp_aggiornato` in `dati/spillis.json`) e riprova una volta. I messaggi per la persona sono in italiano
  (`why_youtube`); il dettaglio tecnico va in `dati/registro.txt`.
- `spillis/static/`: la pagina (`index.html`, `style.css`, `app.js`). L'audio è Web Audio: le riprese si registrano
  con un AudioWorklet, si mettono in fila con il loro tempo, e una ripresa nuova copre quella sotto senza cancellarla
  (Annulla la riporta).
- Microfono e cuffie: la scelta sta in `dati/spillis.json` (`microfono`, `uscita`: `{id, nome}`, oppure niente per
  quello di Windows); se l'id cambia, si ritrova dal nome. Le cuffie passano da `AudioContext.setSinkId`.
- «Trova il microfono giusto» (`trovaMicrofono` in `app.js`): apre tutti gli ingressi insieme con la loro barra; si
  apre da solo quando il microfono è occupato (`NotReadableError`, «Device in use»: un altro programma tiene
  quell'ingresso, come «System (RØDECaster)» sul PC di Emmanuel). Riconosce la voce confrontando il picco di ogni
  ingresso in 2 secondi di silenzio e in 3 di voce (almeno 12 dB di salto), non il livello: una scheda di acquisizione
  con un gioco acceso suona sempre.
- Gli aggiornamenti: il server guarda i suoi `.py`; quando cambiano (e si compilano), ne parte uno nuovo che chiede al
  vecchio `POST /api/lascia` e prende il suo posto quando non c'è niente da scrivere. La pagina confronta la `firma` di
  `/api/ping` e si ricarica da sola se non si sta facendo niente, altrimenti mostra «Riavvia adesso».
- Il server risponde solo alla pagina di Spillis (`Host` e `Origin` controllati).
- L'IA facoltativa (`spillis/ia.py`): una coda di lavori pesanti, uno alla volta, a bassa priorità, scritta in
  `dati/lavori.json`. Il primo lavoro di ogni parte (`separa`: Demucs 4.0.1; `battute`: openai-whisper 20250625)
  scarica quello che manca in `dati/ia` (un Python suo con PyTorch 2.7.1, cu128 con una scheda NVIDIA; i modelli in
  `dati/ia/modelli`; `separa.json` e `battute.json` dicono che una parte è pronta), solo dopo il sì nella pagina. `spillis/ia_lavoro.py` fa il
  lavoro dentro quel Python e risponde a righe JSON. La separazione usa il modello per la voce di htdemucs_ft
  (`04573f0d`); la musica è l'originale meno la voce. Il risultato è in `separazione/` e `separazione.json` del
  progetto, legato alla firma del video: la pagina non lo scrive mai.
- Le battute: Whisper (`turbo` con una scheda NVIDIA, `small` con il processore) ascolta la voce separata (se Demucs
  c'è, prima separa) e scrive `battute.json` del progetto, che la pagina riceve come `trascrizione`. La pagina le copia
  nelle sue `battute` (correggibili; `battute_da` dice da quale trascrizione vengono) e non le riscrive finché non ne
  arriva una nuova. «REC battuta» parte 2 secondi prima della battuta e si ferma 0,35 secondi dopo la sua fine.
- **Le dirette**: un lavoro non parte (e si ferma, per riprendere dopo) se OBS è aperto e il suo registro più recente
  dice «Streaming Start» dopo l'ultimo «Streaming Stop». Vale per tutti, senza account né password. «Fallo adesso lo
  stesso» lo fa partire comunque.
- Le prove usano `SPILLIS_IA_FINTA=1` (gli stessi lavori senza IA), `SPILLIS_IA_ATTESA` (ogni quanto guarda OBS) e
  `SPILLIS_OBS_LOG` (una cartella di registri finti).
- `spillis/collegamento.py`: i collegamenti con l'icona (cartella, menu Start, Desktop), con l'AppUserModel.ID
  `Garadron.Spillis`.
- `tests/prova_spillis.py`: la prova automatica (video e microfono finti). Deve passare prima di ogni versione: percorre
  anche tutto il tutorial e controlla che non riparta da solo.

## Regole del progetto

- Niente si perde: ogni ripresa si salva subito sul disco; togliere una ripresa o una traccia si annulla con «Annulla».
- Il tutorial (`PASSI` in `app.js`) si aggiorna nella stessa versione di ogni cosa che si vede; ogni passo ha la sua
  versione. Lo stato «visto» sta in `dati/spillis.json`.
- I colori di giorno seguono la skill `app-di-garadron` (fondo ≤ 0,70, riquadri ≤ 0,78, testo ≥ 4,5).
- **Il diritto d'autore**: Spillis serve per doppiaggi, parodie e cover fatte con la propria voce. Il programma non
  promette che un video esportato sia libero da diritti: lo dice anche a chi lo usa, quando arriverà il momento.
- Le parti pesanti (Demucs, Whisper) girano a bassa priorità e mai durante una live di Emmanuel (il registro di OBS).
- L'IA è facoltativa: prima di scaricarla, la pagina dice che cos'è, che lavora sul PC e quanto pesa, e aspetta il sì.
  Ogni IA nuova passa da `ia.py`, nella stessa cartella `dati/ia`.
