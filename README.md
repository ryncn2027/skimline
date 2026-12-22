# News Skimmer

A Chrome side panel that skims the news for you. **Any site** gives you the main points of every story on a news site, or of the article you have open. **Portfolio** and **Market** do the same for TipRanks, with tone, movers and what is going for or against your holdings. It is free, needs no account or key, and reads everything on your own computer.

![Any site](docs/any-site.webp)
![Portfolio](docs/portfolio.webp)

(Screenshots use made-up stories.)

## Install

1. Download this project (**Code**, then **Download ZIP**) and unzip it somewhere it can stay, such as your Documents folder.
2. Open `chrome://extensions` and switch on **Developer mode** (top right). Leave it on.
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. Pin the icon. Click it, or press Alt+Shift+K, to open the panel.

To update, put the new files in the same folder. The panel offers **Update now**, or applies it when you close the panel.

## Your portfolio

The extension comes empty. The first time you open **Portfolio** it asks what you own. Type your tickers, or let it find them on your TipRanks portfolio page.

It remembers them in your own Chrome profile, on your own computer. They are never written into the extension's files, so the folder holds nothing about you.

- **Settings, Memory** shows what is remembered. **Forget everything** wipes it.
- Chrome ties this memory to the folder's location. If you move the folder, press **Copy my tickers** first and paste them back in afterwards.

## Any site

1. Open a news site and choose **Any site** in the panel.
2. Press **Allow and skim**. Chrome asks once per site. Its wording is "read and change your data", but the extension only reads.
3. You get the top story, every other story in a line, topics, and key points when you click a story. Open an article and its summary appears by itself.

Summaries are sentences picked from the article and trimmed, with the figures in bold. Nothing is rewritten, so nothing is invented, but a summary can miss a point.

- It does not get around paywalls. In an article you have open it uses what the site shows you. From paid articles it reads behind the scenes it uses the free preview only.
- On subscription sites (WSJ, Barron's, The New York Times and others listed in `lib/site.js`) it starts with headlines and previews only. The switch is in Settings.
- It reads up to 15 articles per site, three at a time with pauses, and stops when a site refuses.

## Portfolio and Market

Sign in to TipRanks in the same window and press the scan button. Articles are read in the background without opening tabs. Tone runs from −100 to +100 and comes from a word list for finance news. Price moves come from what the articles say, not from live quotes.

## Privacy and security

- **Nothing is collected.** There is no server, no analytics and no AI service. The panel's security policy blocks it from contacting any outside address.
- **What is stored, in your Chrome profile only:** tickers, settings, the last results, story addresses you have seen (45 days), article text from TipRanks (12 hours) and your last eight site skims. It is not encrypted, so anyone who can use your computer account could read it.
- **What websites see:** pages are read from the site's own tab with your login, so the site sees the requests as coming from you. TipRanks can tell which tickers you scan.
- **No remote code.** Everything it runs is in this folder. Text from web pages is treated as plain text, in the panel and in notes saved to Obsidian.

| Permission | Why |
|---|---|
| `www.tipranks.com` | Read TipRanks news pages |
| Other sites | Only the ones you allow, one at a time. Remove them in Settings |
| `tabs` | Know which site is open next to the panel. Chrome describes this as "read your browsing history" |
| `scripting` | Put the reader into the page you skim |
| `storage`, `sidePanel` | Remember your data, show the panel |

Only download it from [this page](https://github.com/ryncn2027/universal-news-skimmer). A copy that someone has changed could read the sites you allow.

## Website rules

This project is not connected to or approved by TipRanks, Dow Jones, The New York Times or any other site. Many sites restrict automatic reading, and whether you may use it on a site is up to you to check.

**TipRanks** [says](https://www.tipranks.com/legal/block) it may block accounts that open one type of page more than 80 times in 24 hours, or that use bots, crawlers or scraping tools. The extension stops at 60 articles and 60 news pages in 24 hours. That lowers the risk of a block but does not make automatic reading allowed. **Headlines only** in Settings reads far fewer pages.

It is for personal research and is not financial advice.

## Keys

`1` `2` `3` switch view, `S` scan or stop, `/` filter, `N` new only, `J` `K` move between stories, `Enter` open one in place, `O` open the article, `Esc` clear.

## Save to Obsidian

Sends the skim, or one article, to the vault and folder set in Settings. The text goes through the clipboard, so it is also there to paste.

## Files

| File | What it does |
|---|---|
| `panel.html` `panel.css` `panel.js` | The panel, Portfolio and Market |
| `sites.js` | The Any site view |
| `reader.js` | Reads a news page (any site you allow) |
| `content.js` | Reads TipRanks pages |
| `lib/summarize.js` | Picks the key sentences |
| `lib/site.js` | Site names, headlines, what counts as an article, topics |
| `lib/sentiment.js` `insights.js` `analyze.js` `charts.js` | Tone, repeats, dashboard numbers, drawings |
| `lib/Readability.js` | Mozilla's article finder |
| `fonts/` | Plus Jakarta Sans |

## Tests

```bash
node test/sentiment.test.js && node test/insights.test.js
node test/e2e.js
node test/any-site.test.js
node test/update.test.js
```

The last three need Playwright. They run on made-up pages, offline.

## Licence

Free for personal use, all rights reserved. You may download News Skimmer and use it as it is. You may not copy it into another project, change it, publish it again or sell it without written permission. The full terms are in `LICENSE`.

Two parts made by others keep their own licences: Readability is Apache 2.0 (`lib/Readability.LICENSE.md`) and the font is under the SIL Open Font License (`fonts/OFL.txt`).
