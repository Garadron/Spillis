# Registro delle versioni di Spillis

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
