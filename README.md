# Spillis

Doppiare e cantare sopra i video, a più tracce: un po' Cubase, un po' Premiere, ma semplice.

- Il video in alto (dal PC o da un link di YouTube), sotto la timeline con le tracce.
- **REC** registra la tua voce sopra il video, una traccia per ogni voce (anche a cappella).
- Il microfono e le cuffie si scelgono da un menu (la scelta resta), il livello si muove mentre parli, e la prova
  «registra 3 secondi e riascolta» dice se ti sente bene. «Trova il microfono giusto» accende tutti gli ingressi della
  scheda audio insieme e riconosce quello con la tua voce (utile con schede come il RØDECaster, e quando un ingresso
  lo tiene un altro programma).
- «Separa voce e musica»: un'IA gratuita (Demucs) che lavora sul PC toglie la voce dal video e lascia la base. Si
  scarica la prima volta, solo se dici di sì; mentre OBS è in diretta aspetta.
- «Scrivi le battute»: un'altra IA gratuita sul PC (Whisper) scrive le frasi del video con il loro tempo. Le leggi sotto
  il video come un copione; tocchi una battuta e «REC battuta» registra solo quella, e si ferma da solo.
- Il metronomo con i battiti al minuto, il conto prima di registrare.
- «Esporta il video»: il video con le vostre voci, pronto per i social.

## Come si apre

Doppio clic su **Spillis** (Desktop o menu Start). Serve Python 3.12 con `yt-dlp` e `ffmpeg`; per YouTube anche
Deno (`python -m pip install -U "yt-dlp[default]" deno`).
Usa le cuffie quando registri. Gli aggiornamenti arrivano da soli: non serve chiudere niente.

La prova automatica: `python -I tests\prova_spillis.py`.

© 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi [LICENSE](LICENSE) e [LICENZA.md](LICENZA.md).
