# Memento Knives · V85

Questa versione aggiorna il configuratore della V84 mantenendo l’interfaccia, i prezzi, le selezioni memorizzate, le viste e i sei set di illuminazione. Lo ZIP contiene il progetto Next.js completo con gli asset pronti all’uso. Il sito pubblico resta invariato.

## Avvio

La radice del progetto contiene `package.json` e `vercel.json`. Usa Node.js 24 e il preset Next.js di Vercel. Il progetto genera un export statico in `out`. Per una verifica locale, dalla cartella estratta esegui i comandi seguenti.

```sh
npm ci
npm run check
npm test
npm run build
npm start
```

Per lo sviluppo è disponibile `npm run dev`. I master in `tools/source` rimangono fuori dalla build pubblica. Il progetto è autosufficiente e può essere importato da una cartella pulita. Sovrapponendolo a una versione precedente, i file obsoleti delle vecchie finiture potrebbero rimanere sul server.

## Correzioni visive

- **Hyper**. La correzione delle normali sui piani ampi separa i riflessi degli smussi. Il materiale stonewash usa una grana più fine.
- **Vertex**. I triangoli quasi complanari condividono la direzione del riflesso. La satinatura ha un solo verso. La risposta iridescente varia con l’angolo della luce.
- **Edge**. Le normali dei due piani interni sono allineate attorno alle aperture. I raccordi curvi preservano la propria riflessione. La finitura fresata ora ha righe sottili parallele.
- **Tris e Quad**. Il legno, la resina e le finiture stratificate usano campi continui. Le superfici curve suddivise di Tris mantengono le normali interpolate.

Il renderer legge colore, microrilievo e rugosità in coordinate locali fisse. I GLB pubblici contengono posizioni e normali, senza UV, decalcomanie o immagini incorporate. I 15 campi scalari sono condivisi fra i modelli. Le venature del legno, le fibre di carbonio e le linee del damasco fanno parte delle finiture selezionabili. I 180 campioni del menu sono renderizzati con gli stessi shader. L’occlusione di contatto è massima nella vista assemblata e sfuma a zero entro il primo 14% della separazione. Restano disponibili MSAA fino a 4× e supersampling adattivo secondo le capacità grafiche.

L’audit copre 166 mesh e 314.075 triangoli. Nei GLB decodificati i conteggi di triangoli degeneri, facce duplicate, normali invertite, basi tangenti invalide e spigoli non manifold sono tutti a zero. I bordi aperti già presenti nei master sono conservati, soprattutto nei pannelli separati di Tris. Le superfici sono ottimizzate per il rendering web. Le statistiche per singolo elemento sono in `tools/assets/v85/quality.json` e `tools/assets/v85/mesh-audit.json`.

## Cambio modello

Il caricamento iniziale prepara i cinque GLB compressi, le texture condivise, le sei mappe HDR e le varianti shader. I buffer temporanei vengono rilasciati. In scena rimane un solo modello per volta. Le selezioni rapide ricevute prima del punto centrale della transizione convergono sull’ultima destinazione scelta. La durata nominale dell’animazione rimane di 780 ms, con cambio immediato in modalità movimento ridotto.

| Asset 3D richiesti prima dell’interazione | V84 | V85 | Riduzione |
| --- | ---: | ---: | ---: |
| Profilo mobile compatto | 12,29 MB | 6,26 MB | 49,1% |
| Profilo desktop completo | 27,68 MB | 7,81 MB | 71,8% |

Somma delle dimensioni dei file richiesti a cache vuota, in MB decimali. Sono inclusi manifest, modelli, finiture, mappe HDR e, per la V84, il decoder Basis. Il conteggio esclude codice della pagina, font, interfaccia e compressione HTTP. La V84 preparava Hyper all’avvio e acquisiva altri dati durante la navigazione. La V85 prepara tutta la collezione con 13 richieste.

I test locali React e WebGL 2 su EGL con DOM simulato hanno verificato cambi avanti e indietro, selezioni rapide, materiali e sei set di luci. Dopo l’avvio non sono emerse nuove richieste 3D, creazioni di shader o caricamenti di buffer durante il cambio modello. La riduzione indica il volume dei file. Il tempo di avvio e gli FPS dipendono dal dispositivo e dalla rete. Mancano misure su iPhone e Android fisici.

Il profilo compatto usa mappe HDR più piccole e una trasmissione approssimata per la resina. In assenza di WebGL 2 o se fallisce la preparazione iniziale, è disponibile una galleria navigabile con cinque WebP e un pulsante per riprovare il 3D.

## Verifiche facoltative

- `npm run models` ricostruisce modelli, profili di inquadratura e audit dagli originali inclusi.
- `python tools/assets/v85/relief.py` rigenera il microrilievo con NumPy e SciPy.
- `tools/assets/v85/samples.mjs` rigenera l’atlante del menu. `tools/assets/v84/capture.mjs` ricattura i sei set HDR conservati dalla V84. Questi strumenti offline usano Linux EGL, webgl-node 1.7.1 e, per l’atlante, sharp 0.34.5.
- `scripts/check-switch.mjs` prova i pulsanti dell’app in locale e controlla i contatori di rete e GPU. Richiede Linux EGL con webgl-node 1.7.1, esbuild 0.25.12 e jsdom 27.3.0 disponibili nell’ambiente di test. Le dipendenze opzionali sono escluse dalla build Vercel.

```sh
EGL_PLATFORM=surfaceless ALL=1 node scripts/check-switch.mjs
EGL_PLATFORM=surfaceless MOB=1 ALL=1 node scripts/check-switch.mjs
EGL_PLATFORM=surfaceless MOB=1 MOTION=1 node scripts/check-switch.mjs
```
