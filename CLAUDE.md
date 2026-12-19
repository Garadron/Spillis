# Spillis: doppiare e cantare sopra i video, a più tracce

Progetto di Emmanuel Surace (Garadron), nato il 19 dicembre 2026 nella chat di Archivista. L'idea, con le sue parole e la
data, è in [docs/IDEA.md](docs/IDEA.md). Si parla e si scrive in italiano semplice; il codice e i suoi commenti in inglese.

## Di che tipo è

- **tutti** e **programma** (le Regole Mondiali di questi due tipi valgono tutte: icona, tutorial, giorno e notte,
  Condividi, aggiornamenti, collaudo prima di pubblicare, il programma per gli altri nasce vergine).
- **account**: non ancora. Le stanze (punto 7 dell'idea) all'inizio entrano con link, codice o password della stanza,
  senza account. Se un giorno servono gli account, si fanno come dice la Regola Mondiale degli account.

## Com'è fatto

- `spillis/server.py`: il server sul PC (solo `127.0.0.1:8740`, Python senza librerie in più). Tiene i progetti in
  `dati/progetti/<id>/` (il video, le riprese in `riprese/*.wav`, `progetto.json`), scarica i link di YouTube con
  `yt-dlp` ed esporta il video finito con `ffmpeg` in `dati/esportati/`. `dati/` non va su GitHub.
- `spillis/static/`: la pagina (`index.html`, `style.css`, `app.js`). L'audio è Web Audio: le riprese si registrano
  con un AudioWorklet, si mettono in fila con il loro tempo, e una ripresa nuova copre quella sotto senza cancellarla
  (Annulla la riporta).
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
- Le parti pesanti (Demucs, Whisper) girano a bassa priorità e mai durante una live di Emmanuel.
