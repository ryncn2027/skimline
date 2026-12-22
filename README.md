# Skimline

A Chrome side panel that skims the news for you, on the news sites you choose. No site is built in.

- **News** gives you the main points of every story on a site, or of the article you have open.
- **Portfolio** picks out the stories about the stocks you own, from every site you skim, and shows what is going for and against them.
- **Market** does the same for all companies in the news: rising, falling, and stocks with potential.

It is free, needs no account or key, and reads everything on your own computer.

![News](docs/news.webp)
![Portfolio](docs/portfolio.webp)

(Screenshots use made-up stories.)

## Install

1. Download this project (**Code**, then **Download ZIP**) and unzip it somewhere it can stay, such as your Documents folder.
2. Open `chrome://extensions` and switch on **Developer mode** (top right). Leave it on.
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. Pin the icon. Click it, or press Alt+Shift+K, to open the panel.

To update, put the new files in the same folder. The panel offers **Update now**, or applies it when you close the panel.

## Skim a site

1. Open a news site in Chrome and choose **News** in the panel.
2. Press **Allow and skim**. Chrome asks once per site. Its wording is "read and change your data", but the extension only reads.
3. You get the top story, every other story in a line, topics, and key points when you click a story. Open an article and its summary appears by itself.

Summaries are sentences picked from the article and trimmed, with the figures in bold. Nothing is rewritten, so nothing is invented, but a summary can miss a point.

- It does not get around paywalls. In an article you have open it uses what the site shows you. From paid articles it reads behind the scenes it uses the free preview only.
- On subscription sites and others that may not want automatic reading (listed in `lib/site.js`) it starts with headlines and previews only. The switch is in Settings.
- It reads up to 15 articles per site each time, three at a time with pauses, and at most 60 per site in 24 hours. It stops when a site refuses.

## Your portfolio

The extension comes empty. The first time you open **Portfolio** it asks what you own. Type tickers or company names, or let it find them in the table on the page you have open, at your broker or on any finance site. It looks at that page once and gives the permission back.

Most news sites print "Coca-Cola", not KO, so Skimline knows the names of about 500 large companies. For any other, tell it the name: `ABCD = Some Company`. Names that are also everyday words (Apple, Target, Gap) only count when the words around them show that the company is meant, so now and then it misses one.

Your holdings are remembered in your own Chrome profile, on your own computer. They are never written into the extension's files, so the folder holds nothing about you.

- **Settings, Memory** shows what is remembered. **Forget everything** wipes it.
- Chrome ties this memory to the folder's location. If you move the folder, press **Copy my tickers** first and paste them back in afterwards.

## Portfolio and Market

Both use the stories from all the sites you skimmed in the last two weeks, and each story names its site. The same story on two sites is counted once.

- The skim button (`S`) reads the sites that are open in a tab again.
- **Refresh all** also covers your sites that are not open. It uses one background tab for all of them and closes it at the end.
- A site that is blocked or empty never removes the stories you already have.

Tone runs from −100 to +100 and comes from a word list for finance news. Price moves come from what the articles say, not from live quotes.

## Privacy and security

- **Nothing is collected.** There is no server, no analytics and no AI service. The panel's security policy blocks it from contacting any outside address.
- **What is stored, in your Chrome profile only:** your tickers and any company names you added, settings, your last twelve site skims, and headlines, key points and tone of the stories from the last two weeks. It is not encrypted, so anyone who can use your computer account could read it.
- **What websites see:** pages are read from the site's own tab with your login, so the site sees the requests as coming from you. It cannot see your holdings, but stories about them are read first.
- **No remote code.** Everything it runs is in this folder. Text from web pages is treated as plain text, in the panel and in notes saved to Obsidian.

| Permission | Why |
|---|---|
| Websites | None to start with. Only the ones you allow, one at a time. Remove them in Settings |
| `tabs` | Know which site is open next to the panel. Chrome describes this as "read your browsing history" |
| `scripting` | Put the reader into the page you skim |
| `storage`, `sidePanel` | Remember your data, show the panel |

Only download it from [this page](https://github.com/ryncn2027/skimline). A copy that someone has changed could read the sites you allow.

## Website rules

This project is not connected to or approved by any news site. Many sites restrict automatic reading, and some pause accounts that open a lot of pages in a short time. The limits above lower that risk but do not make automatic reading allowed. Whether you may use it on a site is up to you to check.

It is for personal research and is not financial advice.

## Keys

`1` `2` `3` switch view, `S` skim or stop, `/` filter, `N` new only, `J` `K` move between stories, `Enter` open one in place, `O` open the article, `Esc` clear.

## Save to Obsidian

Sends the skim, or one article, to the vault and folder set in Settings. The text goes through the clipboard, so it is also there to paste.

## Files

| File | What it does |
|---|---|
| `panel.html` `panel.css` `panel.js` | The panel, Portfolio and Market |
| `sites.js` | Skims the sites, and draws News |
| `memory.js` | Keeps the stories of all sites in one place |
| `reader.js` | Reads a page of a site you allowed |
| `lib/tickers.js` | Which companies a story is about |
| `lib/summarize.js` | Picks the key sentences |
| `lib/site.js` | Site names, headlines, what counts as an article, topics |
| `lib/sentiment.js` `insights.js` `analyze.js` `charts.js` | Tone, repeats, dashboard numbers, drawings |
| `lib/Readability.js` | Mozilla's article finder |
| `fonts/` | Plus Jakarta Sans |

## Tests

```bash
node test/sentiment.test.js && node test/insights.test.js && node test/tickers.test.js
node test/news.test.js
node test/portfolio.test.js
node test/update.test.js
```

The last three need Playwright. They run on made-up pages, offline.

## Licence

Free for personal use, all rights reserved. You may download Skimline and use it as it is. You may not copy it into another project, change it, publish it again or sell it without written permission. The full terms are in `LICENSE`.

Two parts made by others keep their own licences: Readability is Apache 2.0 (`lib/Readability.LICENSE.md`) and the font is under the SIL Open Font License (`fonts/OFL.txt`).
