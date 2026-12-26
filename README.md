# price-scraper

<img src=".github/stores.webp" alt="The list of stores in the terminal: nine turned on and four turned off, each of those with the reason" width="100%" />

Watches the price of what I want to buy in nine Brazilian stores: KaBuM!, Fast Shop, WAZ, Guerra Digital, GK Infostore, Amazon, Terabyte, Mercado Livre and Magazine Luiza. It measures and hands over the numbers. Deciding if a price is good is the job of who reads them.

- **It searches instead of following a link.** Each item has a search term, so a new listing with a better price shows up by itself.
- **It drops what is not the item.** Searching for a processor also brings kits, whole computers and an empty box for R$ 19. A list of words and a range of plausible prices take them out.
- **It never fails in silence.** A store that answers with an empty page counts as an error, and the ones that block robots are turned off with the reason written down. It does not try to get around a block.

## Using it

With Node 20 or newer and Google Chrome:

```bash
npm install
npm start -- doctor      # tries every store and shows the best price it finds
npm start -- precos      # collects the whole list, as JSON
```

To watch something new, give it the link of any store:

```bash
npm start -- seguir "https://www.amazon.com.br/dp/B0C3T4MFMM"
```

It takes the model from the title, searches the nine stores and suggests a target price. Add `--salvar` to keep it in [`items.json`](items.json).

`npm start -- serve` opens a local API with the last prices, for a button, a widget or a script.

## How it was made

TypeScript, and Playwright for the four stores that only answer a real browser. The other five answer a plain request. Each store is a file in `src/stores`, and `src/match.ts` decides if a listing is the item.

The commands and the messages are in Portuguese, and so are the [notes](docs/notas.md): how each store answers and what each measurement taught.
