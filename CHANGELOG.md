# Registro delle versioni di Spillis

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
