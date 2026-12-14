# Memento Knives · V84

Revisione del configuratore V83 per Hyper, Vertex, Edge, Tris e Quad. Restano invariati l’ordine dei modelli, i prezzi, i nomi delle finiture, le preferenze salvate e i comandi della versione precedente. Questa consegna contiene il progetto Next.js completo per Vercel. Il sito pubblico resta invariato.

## Avvio

La radice del progetto contiene `package.json`, `app`, `public` e `vercel.json`. Usa questa directory come root in Vercel con il preset Next.js e Node 24. La build esegue `npm run build` ed esporta il sito statico in `out`. Non occorrono variabili d’ambiente o servizi esterni.

Per verificare la copia locale da una cartella pulita esegui nell’ordine

```sh
npm ci
npm run check
npm test
npm run build
npm start
```

La preview locale risponde su [127.0.0.1](http://127.0.0.1:3000). Per lo sviluppo usa `npm run dev`. Per una preview Vercel usa un branch dedicato con il contenuto dello ZIP alla radice. Prima di promuoverla controlla le viste su Safari iOS e Chrome Android reali, in particolare la rotazione dello schermo, la memoria dopo più cambi e la fluidità durante lo zoom.

## Direzione visiva

Il set iniziale Studio conserva le scelte salvate. Per ritrovare il look scuro dei riferimenti su Hyper, seleziona Feather Damascus e Carbon fiber. Passa da Studio a Penumbra e poi a Rim light in Inspect mantenendo la stessa vista. Il modello si muove sullo stage esistente. I riferimenti fotografici hanno guidato i riflessi e il contrasto.

| Luce | Resa |
| --- | --- |
| Studio light | Softbox neutrali, riflesso argento e bandiera scura per leggere le superfici lucide |
| Penumbra | Fascio blu tenue e ombre profonde |
| Rim light | Controluce ciano dal basso, legato all’anello dello stage |
| Spotlight | Fascio caldo concentrato e caduta ai lati |
| Point light | Luce rame laterale e riflesso freddo sul lato opposto |
| Dome | Cielo diffuso, contrasto più morbido e rimbalzo inferiore caldo |

| Modello | Materiali e risposta alla luce |
| --- | --- |
| Hyper | Satinatura direzionale, rivestimenti scuri, fibra intrecciata e disegno Feather Damascus |
| Vertex | Film iridescente, Timascus e riflessi che variano con l’angolo di osservazione |
| Edge | Contrasto fra superfici fresate, sabbiate, spazzolate e lucidate |
| Tris | Resina, venature e inclusioni con risposta alla luce in trasmissione |
| Quad | Legno a poro aperto, oliato, cerato o stabilizzato, con riflessi caldi sui dettagli |

Il progetto riutilizza le UV e le mappe del catalogo. Alle mappe KTX2 si aggiungono 15 campi di microstruttura con mipmap, letti nel sistema di coordinate del modello assemblato. I 90 profili sono distribuiti su 5 modelli × 3 zone × 6 finiture. I sei colori di ciascuna zona portano a 540 coppie colore e finitura. Rugosità, direzione del riflesso, rivestimenti, microrilievo e iridescenza variano in base al materiale.

I riferimenti visivi per titanio, carbonio, acciaio damascato e legno stabilizzato provengono dal [catalogo lionSTEEL](https://www.lionsteel.it/pdf/it/lionsteel_2024_catalogue.pdf#page=19), dalla [raccolta William Henry](https://extranet.williamhenry.com/pages/materials) e dalle [finiture Shun](https://shun.kaiusa.com/handle-materials). I parametri grafici sono interpretazioni per il rendering in tempo reale.

## Geometria

L’esportazione conserva i nodi, le animazioni e gli orientamenti delle superfici. Il processo ricostruisce le normali per gruppi di smussatura, separa le discontinuità nette, blocca le superfici piane di riferimento e ricostruisce le tangenti sulle isole UV. Le superfici aperte dei master restano aperte. Le verifiche riguardano mesh da visualizzazione.

| Modello | Mesh | Triangoli Stage | Triangoli Inspect | Scarto campionato a 1.024 px |
| --- | ---: | ---: | ---: | ---: |
| Hyper | 52 | 136.506 | 155.864 | 0,356 px |
| Vertex | 13 | 16.813 | 17.909 | 0,374 px |
| Edge | 15 | 56.228 | 58.514 | 0,339 px |
| Tris | 65 | 46.196 | 60.500 | 0,363 px |
| Quad | 21 | 15.382 | 21.288 | 0,363 px |

Le due versioni di ciascun modello sono confrontate mediante campionamento delle superfici in entrambe le direzioni, normalizzato rispetto alla lunghezza del modello. Lo scarto è una stima geometrica. Il passaggio di livello dipende da ingrandimento, inquadratura e densità di pixel.

Nell’intera collezione Inspect si passa da 307.007 a 314.075 triangoli per rifinire le curve e da 341.913 a 291.042 vertici indicizzati. Viene disegnato un solo modello alla volta. L’audit sui due livelli ha rilevato zero triangoli degeneri o duplicati, zero normali orientate contro la faccia e zero basi normali/tangenti fuori tolleranza. Il controllo dei pannelli di Edge registra uno scarto angolare massimo di 0,036° arrotondato per eccesso.

## Occlusione e antialiasing

- Il parametro di assemblaggio regola insieme l’occlusione delle mappe ORM e quella calcolata dalla profondità. Il peso passa da 1 a 0 nel primo 14% della separazione. Rimane nullo per il resto della vista esplosa. Le ombre proprie delle luci restano indipendenti.
- La profondità usa 8 campioni sul profilo compatto e 12 sul profilo completo. Il controllo è limitato ai pixel coperti dal prodotto.
- Il renderer sceglie MSAA 4× o 2× solo se entrambi i formati di colore e profondità lo supportano. Un filtro direzionale resta attivo anche sulle GPU prive di multisampling utilizzabile. Il supersampling arriva a 1,26× per asse sul profilo completo e 1,12× su quello compatto, entro il budget di pixel.
- La vista d’insieme arretra gradualmente nell’esploso per lasciare margine alle parti. Le inquadrature macro conservano il fuoco.

## Caricamento e compatibilità

| Dati 3D per la prima apertura a cache vuota | V83 | V84 | Riduzione |
| --- | ---: | ---: | ---: |
| Compatto | 34,0 MB | 12,3 MB | 63,8% |
| Completo | 89,1 MB | 27,7 MB | 68,9% |

Somma delle dimensioni dei file richiesti dal percorso iniziale, in MB decimali. Sono inclusi manifest, modelli e livelli di dettaglio, finiture, luci e decoder Basis. Sono esclusi il codice della pagina, i font, la UI, le intestazioni HTTP e la compressione di trasporto. I dati confrontano il volume di asset da acquisire prima dell’interazione. Il tempo effettivo varia in base alla connessione e alla GPU.

La prima apertura prepara Hyper. Il precaricamento del modello seguente parte dal primo intervallo di inattività dello Stage dopo l’abilitazione dell’interfaccia. Con risparmio dati o rete 2G restano disponibili le selezioni manuali. Dopo il caricamento di un prodotto le varianti sono residenti. Il limite è di due modelli decodificati sul profilo compatto e tre sul completo. Tornare a un prodotto espulso può richiedere una nuova decodifica.

Il profilo compatto usa riflessi HDR precalcolati a risoluzione ridotta e approssima la trasmissione della resina. Il profilo completo aggiunge le sorgenti in tempo reale. Per l’interazione serve WebGL 2. In assenza del contesto grafico o se il caricamento 3D iniziale fallisce, il sito presenta una galleria WebP navigabile con tutti i modelli.

## Verifiche e sorgenti

- `npm test` controlla inquadrature e animazioni, cambi di finitura, preset luce, geometrie, normali e tangenti, profili di antialiasing, curva AO e asset della galleria.
- `tools/assets/v84/quality.json` contiene l’audit sui GLB decodificati. `tools/assets/v84/mesh-audit.json` registra conteggi e scarti per elemento.
- `tools/source` conserva i master di questa pipeline fuori dalle directory pubbliche. I GLB e le texture pronti per il runtime sono già presenti in `public`. I bundle KTX2 conservano il percorso v78 per riutilizzare la cache dei file invariati.
- `npm run models` ricostruisce GLB e profili di inquadratura. Per rigenerare il microrilievo usa `python tools/assets/v84/relief.py` con NumPy e SciPy. Per rigenerare i bundle dai WebP usa `python tools/assets/pack-finishes.py` con Pillow e Basis Universal.
- Per ricatturare i riflessi dopo una modifica dei set HDR usa `tools/assets/v84/capture.mjs` in un ambiente Linux EGL con `webgl-node@1.7.1` disponibile a parte e `EGL_PLATFORM=surfaceless`. Queste dipendenze di authoring sono facoltative per la build.
- Le verifiche grafiche sono state eseguite fuori schermo con rendering GLES, due profili simulati e controlli dell’interfaccia in ambiente DOM. La tavola HTML separata contiene fotogrammi del renderer con pannelli nascosti. I test su dispositivi fisici e le misurazioni FPS in browser reali restano da effettuare.
