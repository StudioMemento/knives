# Memento Knives V83

La radice dell’archivio è il progetto Next.js. Per Vercel usa il preset Next.js con Node 24. La build genera un sito statico in `out/`.

```bash
npm ci
npm test
npm run build
```

## Showroom

Hyper, Vertex, Edge, Tris e Quad hanno ciascuno tre sezioni con sei finiture e sei colori. Ogni zona consente 36 abbinamenti. Feather Damascus occupa lo slot S06 di Hyper Blade. Una configurazione V71 salvata con il damasco S07 viene letta come S06.

Dall’alto verso il basso compaiono le azioni modello precedente, lama, esploso, Sparkle e modello successivo, il pannello della sezione e infine la navbar. In Home lo spazio del pannello resta riservato. I due gruppi di modifica sono centrati fra la riga dei comandi e la navbar. Il reel sul bordo inferiore ha cinque segmenti da 2 px di altezza e conserva l’avanzamento durante la modifica. Sparkle estrae colori e finiture per lama, manico e metalli e un nuovo preset luce. La vista, il punto di fuoco, la rotazione manuale e lo zoom conservano i valori scelti. Il prezzo e il riepilogo seguono la configurazione. In Inspect compaiono le sei camere e i sei set luce. Il puntatore, i tasti freccia e i gesti sul modello permettono di navigare, ruotare e modificare lo zoom. Il pannello rispetta la safe area del dispositivo.

## Asset e rendering

Lo showroom presenta un solo modello. In apertura la distanza proiettata fra le due estremità del coltello aperto occupa il 90% della diagonale effettiva del viewport. La composizione si adatta a orientamento e proporzioni dello schermo. Il cambio usa un movimento laterale e una maschera direzionale sincronizzati con nome e prezzo. Il display passa al nuovo modello al centro del movimento. In Details la vista iniziale è diagonale ed esplosa. In Camera / Light la vista iniziale è laterale, con un margine orizzontale del 5% per lato. Le viste macro restano selezionabili.

La rotella e il pinch variano il campo visivo di una sola camera. Ring e piano seguono lo zoom ottico attorno al centro apparente del ring. Durante il drag la camera mantiene la sua posizione. Nei menu il modello ruota attorno alla parte inquadrata, con distanza e perno stabili. Un doppio clic in Inspect permette di scegliere un altro punto sulla superficie.

L’idle ha ampiezza ±5° su ogni asse. I tre cicli durano 60, 72 e 84 secondi. Il trascinamento sospende l’avanzamento dell’idle e al rilascio l’animazione riprende dalla stessa posa. La preferenza di movimento ridotto lo disattiva. Il nome, il prezzo e il riepilogo delle finiture occupano il livello 0. Il modello occupa il livello 1 e occlude i testi lungo la sua sagoma. Le fasce di sfocatura occupano il livello 2. Il logo e i controlli si trovano sopra le fasce al livello 3.

Il manifest attivo è `public/models/v75/manifest.json`. Edge usa i nuovi GLB Stage e Inspect della V75. Le due facce piane di ciascuna guancetta hanno una normale comune fino al raccordo dei fori. Gli altri quattro modelli usano gli asset V74. Le superfici principali e i bordi dei fori usano normali pesate sulla geometria. Le tangenti conservano l’orientamento delle UV. I quindici atlanti delle finiture usano le UV0 della V72. Il secondo canale UV è stato rimosso dagli asset web della V73. La microtrama procedurale desktop segue la posa aperta di ogni componente. Su mobile la grana e la venatura provengono dalle mappe con mipmap.

`public/pbr/` contiene i master WebP. Lo showroom carica i pacchetti KTX2 in `public/finishes/v78/`. I 15 pacchetti di ciascun profilo coprono le 336 mappe condivise dai 540 abbinamenti selezionabili delle singole superfici. Il profilo compatto conserva le mipmap fino a 512 px. Il profilo completo conserva le due mappe da 2048 px della lama damasco di Hyper. Dopo una modifica ai master o agli override, eseguire `python tools/assets/pack-finishes.py --encoder basisu` con Pillow e il CLI Basis Universal installati. La normale build usa i pacchetti già inclusi.

Il loader prepara i cinque modelli, i due livelli geometrici, le finiture, le varianti shader e i sei ambienti HDR. Questi ultimi sono acquisizioni filtrate degli studi luce. Per aggiornare le acquisizioni dopo una modifica ai preset, eseguire `node tools/assets/bake-studio.mjs` in un ambiente con esbuild, Playwright e Chromium. BaseColor usa sRGB. Le altre mappe conservano i valori lineari. Gli asset restano disponibili per tutta la sessione. La selezione collega nello stesso fotogramma le texture già residenti. Il banco prepara i riferimenti di tutti i 36 abbinamenti per superficie durante il caricamento.

Le due fasce di gradual blur sono a tutta larghezza. Sotto il logo una maschera progressiva accompagna la sfocatura di 8 px fino alla scena nitida. La fascia inferiore occupa la stessa area in Home e nei menu, dal bordo del viewport fino a sopra i chevron. Il raggio massimo è di 12 px. In Home l’intensità passa al 35% e nei menu torna al 100%, con una transizione di 320 ms. La preferenza di movimento ridotto rende immediato il cambio di intensità.

Le cinque icone della navbar determinano la posizione di entrambe le griglie a ogni breakpoint. La prima va dal bordo della prima icona al centro dello spazio fra la seconda e la terza. La seconda parte dal centro dello spazio fra la terza e la quarta e termina al bordo della quinta icona. Entrambe sono centrate verticalmente tra i comandi modello e la navbar. Il focus da tastiera varia il tono del simbolo.

Il filtro finale segue la direzione del profilo e attenua i salti di copertura fra pixel, anche lungo i fori del modello. Riutilizza il buffer del prodotto e i campioni del filtro spaziale. Sui materiali con spazzolatura assiale o trama intrecciata, la riflessione direzionale delle facce sfuma sui fianchi del pezzo. Le mappe di direzione tengono conto della coerenza dei campioni filtrati. Guardando il metallo lungo la venatura, il riflesso torna gradualmente alla normale della superficie. I colori del prodotto e del fondale sono convertiti separatamente per il display.

Il ring ha un nucleo incandescente e un alone che illumina entrambi i lati della grafite. La foschia sopra la sorgente si allarga con la quota. Nucleo, luce e foschia condividono la superficie di due triangoli del fondale. I due strati di grana del pavimento hanno una frequenza quattro volte maggiore della V81 e usano la stessa texture monocanale da 128 × 128 texel con mipmap. Il renderer conserva il fondale e lo aggiorna al variare della camera, del colore del ring, del preset luce o della risoluzione.

Il gradiente scuro dello studio è una WebP lossless con dithering precalcolato, caricata insieme agli elementi grafici della UI. Il pavimento e la foschia applicano un dithering fisso alle coordinate del pixel prima di scrivere il colore premoltiplicato e l’opacità nella cache RGBA8. Il render riusa questa cache durante l’idle. Per rigenerare il gradiente eseguire `python tools/assets/bake-backdrop.py` con NumPy e Pillow.

Il profilo compatto illumina il modello con sei acquisizioni HDR a 128 px per faccia. Le mappe in `public/studio/v80/128/` integrano luce principale, rim e riempimento durante la preparazione. Le sorgenti più intense occupano una superficie più ampia nella cattura dello studio per attenuare i picchi riflessi sui bordi dei fori. Le ombre di cavità usano la mappa ORM, le iridescenze usano la maschera ottica e gli inserti di TRIS campionano l’ambiente attraverso la normale della resina. Ogni lato del manico di TRIS condivide una mesh di disegno anche in esploso. I nodi originali restano disponibili per selezione e animazione. In Home il livello geometrico segue l’errore proiettato della mesh sul display. Il profilo compatto usa il dettaglio superiore quando la stima supera mezzo pixel CSS o 0,9 pixel del buffer. Le viste di modifica e le macro usano il dettaglio completo. Le finiture Raindrop e Ladder di TRIS usano la trama già presente nella mappa di rugosità per conservare il contrasto delle incisioni nelle zone scure. Su un formato privo di multisampling il filtro spaziale tratta anche la copertura dei bordi nello stesso passaggio finale.

Il desktop usa le luci di scena, i riflessi degli studi HDR a 256 px e la trasmissione della resina di TRIS. La V80 rimuove i riflessi e l’occlusione ambientale ricostruiti dallo schermo. La mappa ORM modula le cavità del materiale e le ombre dinamiche vengono ricalcolate al cambio di posa o di luce. Il colore del ring segue il campione Handle C01 di ciascun modello.

## Ottimizzazione delle mesh V73

| Modello | Triangoli V72 | Triangoli Stage V73 | GLB V72 | GLB Stage V73 | Dati aggiuntivi per il primo piano | Draw call del prodotto aperto e assemblato, V72 → V73 |
|---|---:|---:|---:|---:|---:|---:|
| Hyper | 154.710 | 127.628 | 6,98 MB | 4,08 MB | 0,84 MB | 52 → 4 |
| Vertex | 16.609 | 14.175 | 0,63 MB | 0,38 MB | 0,07 MB | 13 → 4 |
| Edge | 55.428 | 49.188 | 2,14 MB | 1,39 MB | 0,18 MB | 15 → 4 |
| Tris | 59.348 | 24.514 | 1,56 MB | 0,76 MB | 0,49 MB | 65 → 43 |
| Quad | 20.912 | 16.084 | 0,97 MB | 0,51 MB | 0,10 MB | 21 → 4 |
| **Collezione** | **307.007** | **231.589** | **12,28 MB** | **7,12 MB** | **1,69 MB** | |

I pesi sono in MB decimali e riguardano la sola geometria. Le cinque mesh con tutti i dettagli richiedono complessivamente 8,81 MB. Questi valori si riferiscono alla V73. Nella V75 lo stage disegna il solo modello attivo. Quando si entra in una sezione di configurazione o in Inspect, si aumenta lo zoom o si cambia posa, il modello in primo piano richiede solo i vertici mancanti e gli indici del dettaglio. Il visualizzatore conserva il livello già visibile durante il caricamento e riutilizza il dettaglio nelle visite successive.

La pulizia ha eliminato 13.277 vertici ridondanti. La saldatura confronta posizione, UV0, normale, tangente e segno della tangente. La semplificazione blocca i contorni delle isole UV e conserva le aperture di ciascuna parte. Lama, clip e liner forati mantengono la triangolazione di partenza. Le posizioni e le UV0 dei vertici conservati mantengono i valori originali a 32 bit. Le direzioni di normale e tangente usano una codifica a 16 bit. Nel collaudo la deviazione angolare massima misurata sui vertici rispetto alla V72 è 0,00460°.

Con il prodotto aperto e assemblato, la minuteria opaca dello stesso materiale viene disegnata in un unico gruppo. Il contatore della tabella riguarda un passaggio sul solo prodotto dopo la preparazione del gruppo. Ombre, riflesso e postproduzione comportano passaggi aggiuntivi. Durante chiusura ed esploso il viewer usa i nodi animati originali. Se un download di dettaglio si interrompe, la mesh Stage rimane disponibile e il viewer ritenta la richiesta.

### Collaudo

`npm test` verifica i due livelli con il loader dello showroom, le chiusure, gli esplosi, le inquadrature e le 540 combinazioni del catalogo. Confronta i fotogrammi chiave, il verso e l'insieme dei triangoli di dettaglio, le coordinate di campionamento e il ritorno allo Stage. Comprende un cambio di vista durante il caricamento e il recupero da una richiesta interrotta.

Il confronto visivo locale usa cinque inquadrature per modello a 1024 × 576, comprendenti i due lati, la chiusura, l’esploso e la macro della vite isolata. Sono stati confrontati materiale neutro, normali in spazio mondo, normal map e resa con BaseColor e ORM. Le quattro viste dell’intero modello hanno una sovrapposizione di sagoma di almeno il 99,98% tra V72 e Stage V73. In tutte le 25 viste di dettaglio le maschere di sagoma coincidono. La prova include una coppia Hyper Blade C02/S06 importata con lo strumento Painter. Le misure riguardano la resa della geometria con luce e camera bloccate. Il frame rate della scena completa su PC e telefono richiede una misura sul dispositivo di riferimento.

`tools/assets/v73/mesh-audit.json` contiene i risultati per singola parte. `tools/assets/v73/visual-checks.json` riporta le misure di ogni inquadratura. Per rigenerare gli asset dalla copia V72 inclusa nel progetto, esegui questi comandi dalla radice dopo `npm ci`.

```bash
npm ci --prefix tools/assets
node tools/assets/v73/optimize.mjs
node tools/assets/v73/optimize.mjs --shading-v74
node tools/assets/v73/optimize.mjs --edge-v75
npm test
```

## Verifica delle superfici nella base V72

Il controllo geometrico in posa aperta copre tutte le parti animate. I quindici atlanti principali passano il controllo delle intersezioni fra triangoli UV. I campioni di cucitura confrontano le normali dopo la ricostruzione nello spazio 3D del pezzo.

| Modello | Intervento verificato |
| --- | --- |
| Hyper | Rimosse facce coincidenti e ricalcolati i raccordi su manico, pivot e minuteria. La mesh assemblata è chiusa. |
| Vertex | Ripuliti lembi sovrapposti sulle superfici, risolte le giunzioni non manifold e chiusi quattro fondi di minuteria. |
| Edge | Chiuse due fessure sulla lama e corretti i raccordi di viti, guancette e liner. La mesh assemblata è chiusa. |
| Tris | Raccordate le triangolazioni delle due guancette. Entrambe risultano chiuse quando i pannelli sono assemblati. Chiusi dieci fondi di minuteria. |
| Quad | Chiusi undici fondi di minuteria visibili nella vista esplosa. Calcolato il rilievo per ogni essenza. |

Le interfacce aperte ancora presenti riguardano il fissaggio della clip e la sede interna di Vertex, i supporti e i distanziali di Quad e alcuni componenti del pivot e dei distanziali di Tris. Le sedi e i passaggi tra componenti sono conservati. I risultati numerici sono in `tools/assets/v72-surface-audit.json`.

## Override da Substance 3D Painter

I cinque kit Painter contengono le mesh OBJ nella posa aperta, i master PNG e le maschere. Per appiattire una combinazione e reimportarla, segui `LEGGIMI.md` del kit. Dopo l’importazione, rigenera i pacchetti KTX2 con il comando indicato sopra. Il loader prepara anche gli override e il configuratore li applica alle coppie corrispondenti.

```bash
python tools/pbr/import_painter.py --source Export/HYPER_C02_S06 --model HYPER --zone blade --color C02 --style S06
python tools/assets/pack-finishes.py --encoder basisu
npm run build
```

L’importatore usa NumPy e Pillow e accetta BaseColor, NormalGL e ORM, oppure i tre canali AO, Roughness e Metallic separati. Accetta anche le mappe Optics e Anisotropy. La copia a qualità web e l’anteprima vengono esportate insieme.
