/*
 * Skimline: which companies is a story about? Finance sites print tickers ("NASDAQ: NVDA"), most
 * news sites only print names ("Nvidia"), so this knows the names of a few hundred big companies.
 * A name that is also an everyday word (Apple, Target, Gap) only counts when the words around it
 * show that a company is meant. You can add the name of any other company in the panel.
 */
(function (root) {
  'use strict';

  // TICKER name/other name, "~" = also an everyday word, "=" = only in exactly this spelling
  const LIST = `NVDA Nvidia|AAPL ~Apple|MSFT Microsoft|GOOGL Alphabet Inc/=Google|AMZN ~Amazon/Amazon.com|META ~Meta/Meta Platforms/~Facebook|TSLA Tesla|AVGO Broadcom|BRK.B Berkshire Hathaway
AMD =AMD/Advanced Micro Devices|INTC =Intel|MU ~Micron/Micron Technology|MRVL Marvell/Marvell Technology|QCOM Qualcomm|TXN Texas Instruments|ADI Analog Devices|AMAT Applied Materials|LRCX Lam Research|KLAC =KLA|ASML =ASML|TSM =TSMC/Taiwan Semiconductor|ARM ~Arm/Arm Holdings|SMCI Super Micro/Supermicro|ON Onsemi/ON Semiconductor|NXPI =NXP|MCHP Microchip Technology|MPWR Monolithic Power|SNDK Sandisk|WDC Western Digital|STX Seagate|TER Teradyne|GFS GlobalFoundries
ORCL ~Oracle|CRM Salesforce|ADBE ~Adobe|IBM =IBM|CSCO =Cisco|NOW ServiceNow|INTU =Intuit|PANW Palo Alto Networks|CRWD CrowdStrike|FTNT Fortinet|ZS Zscaler|NET Cloudflare|DDOG Datadog|SNOW =Snowflake Inc/~Snowflake|MDB MongoDB|PLTR Palantir|TEAM Atlassian|WDAY ~Workday|HUBS HubSpot|SHOP Shopify|TWLO Twilio|OKTA =Okta|DOCU DocuSign|ZM ~Zoom/Zoom Communications|U ~Unity/Unity Software|APP AppLovin|DELL =Dell|HPQ =HP|HPE =HPE/Hewlett Packard Enterprise|ANET Arista Networks|NTAP NetApp|GDDY GoDaddy|AKAM Akamai|CDNS Cadence Design|SNPS Synopsys|ADSK Autodesk|ACN Accenture|CTSH Cognizant|SAP =SAP|MSTR MicroStrategy|CRWV CoreWeave|NBIS Nebius|SOUN SoundHound|AI =C3.ai|IONQ =IonQ|RGTI Rigetti|QBTS D-Wave|PATH =UiPath|S SentinelOne
NFLX Netflix|DIS =Disney/Walt Disney|SKYD =Skydance|CMCSA Comcast|SPOT Spotify|RBLX Roblox|TTWO Take-Two|PINS Pinterest|SNAP ~Snap/=Snapchat|RDDT ~Reddit|MTCH =Match Group/=Tinder|ROKU =Roku|SONY =Sony|NTDOY Nintendo|LYV =Live Nation|SIRI SiriusXM|FOXA Fox Corp|NWSA News Corp|NYT New York Times Co|TTD =The Trade Desk|DUOL Duolingo
T =AT&T|VZ Verizon|TMUS T-Mobile|CHTR Charter Communications|ECHO EchoStar|ASTS AST SpaceMobile|RKLB Rocket Lab|LUNR Intuitive Machines
JPM JPMorgan/JP Morgan/J.P. Morgan|BAC Bank of America/BofA|WFC Wells Fargo|C Citigroup/=Citi|GS Goldman Sachs/=Goldman|MS Morgan Stanley|SCHW Charles Schwab/=Schwab|BLK BlackRock|BX =Blackstone|KKR =KKR|APO Apollo Global|CG Carlyle Group|AXP American Express/Amex|V ~Visa|MA =Mastercard/=MasterCard|PYPL PayPal|XYZ Block Inc/=Cash App|COIN Coinbase|HOOD Robinhood Markets/~Robinhood|SOFI =SoFi|AFRM ~Affirm|COF Capital One|USB U.S. Bancorp/US Bancorp|PNC PNC Financial/PNC Bank|TFC =Truist|BNY BNY Mellon|STT =State Street|NTRS Northern Trust|FITB Fifth Third|KEY KeyCorp/KeyBank|RF Regions Financial|HBAN Huntington Bancshares|ALLY Ally Financial|SPGI S&P Global|MCO =Moody's|MSCI =MSCI|ICE Intercontinental Exchange|CME CME Group|NDAQ Nasdaq Inc|CBOE Cboe Global|PGR ~Progressive/Progressive Corp|ALL =Allstate|TRV Travelers Cos|CB =Chubb|MET MetLife|PRU Prudential Financial|AIG =AIG/American International Group|AFL =Aflac|HSBC =HSBC|BCS =Barclays|DB Deutsche Bank|UBS =UBS|NU Nubank/Nu Holdings|UPST =Upstart Holdings|LMND ~Lemonade|MARA MARA Holdings|RIOT Riot Platforms|CRCL Circle Internet
WMT Walmart|COST =Costco|TGT ~Target|HD Home Depot|LOW =Lowe's|KR =Kroger|DG Dollar General|DLTR Dollar Tree|BBY ~Best Buy|M =Macy's|KSS =Kohl's|GAP ~Gap|TJX =TJX/TJ Maxx|ROST Ross Stores|BURL Burlington Stores|ULTA Ulta Beauty|EBAY eBay|ETSY =Etsy|W =Wayfair|CHWY ~Chewy|CVNA =Carvana|KMX =CarMax|AZO AutoZone|ORLY O'Reilly Automotive|TSCO Tractor Supply|DKS Dick's Sporting|GME GameStop|BABA =Alibaba|JD JD.com|PDD PDD Holdings/=Temu|BIDU =Baidu|MELI MercadoLibre|SE Sea Ltd/=Shopee|CPNG =Coupang
MCD =McDonald's|SBUX =Starbucks|CMG =Chipotle|YUM Yum Brands/=KFC/Taco Bell/Pizza Hut|DPZ =Domino's|DRI Darden Restaurants/Olive Garden|WEN =Wendy's|QSR Restaurant Brands/Burger King|CAVA Cava Group|BROS Dutch Bros|SHAK Shake Shack
KO Coca-Cola/=Coke|PEP PepsiCo/=Pepsi|KDP Keurig Dr Pepper/Dr Pepper|MNST Monster Beverage|STZ Constellation Brands|BUD Anheuser-Busch/AB InBev|TAP Molson Coors|DEO =Diageo|PG Procter & Gamble/=P&G|CL Colgate-Palmolive/=Colgate|KMB Kimberly-Clark|CLX =Clorox|EL Estee Lauder|KHC Kraft Heinz|MDLZ =Mondelez|GIS General Mills|HSY =Hershey/=Hershey's|CPB =Campbell's/Campbell Soup|CAG Conagra|SJM J.M. Smucker/=Smucker|TSN Tyson Foods|HRL Hormel|BYND Beyond Meat|MO =Altria|PM Philip Morris|SYY =Sysco
NKE =Nike|LULU =Lululemon|UAA Under Armour|DECK Deckers Outdoor/=Hoka|CROX =Crocs|VFC VF Corp|RL Ralph Lauren|TPR Tapestry Inc|LEVI =Levi's/Levi Strauss|ONON =On Holding AG/=On Running|BIRK =Birkenstock|MAT =Mattel|HAS =Hasbro|PTON =Peloton|WHR =Whirlpool|HOG Harley-Davidson
F ~Ford/Ford Motor|GM =GM/General Motors|STLA =Stellantis|TM =Toyota|HMC =Honda|RACE =Ferrari|RIVN =Rivian|LCID ~Lucid/Lucid Motors/Lucid Group|NIO =NIO|LI Li Auto|XPEV =XPeng|QS QuantumScape|APTV =Aptiv|GT =Goodyear
UBER =Uber|LYFT =Lyft|DASH DoorDash|ABNB Airbnb|BKNG Booking Holdings/=Booking.com|EXPE =Expedia|CART =Instacart|MAR =Marriott|HLT =Hilton|H =Hyatt|DAL Delta Air Lines/=Delta Airlines|UAL United Airlines|AAL American Airlines|LUV Southwest Airlines|JBLU JetBlue|ALK Alaska Air|RCL Royal Caribbean|CCL Carnival Corp/Carnival Cruise|NCLH Norwegian Cruise Line|LVS Las Vegas Sands|MGM MGM Resorts|WYNN Wynn Resorts|CZR Caesars Entertainment|DKNG DraftKings|FLUT Flutter Entertainment/FanDuel|JOBY Joby Aviation|ACHR Archer Aviation
LLY Eli Lilly/=Lilly|NVO Novo Nordisk|JNJ Johnson & Johnson/=J&J|PFE =Pfizer|MRK =Merck|ABBV AbbVie|BMY Bristol Myers Squibb/Bristol-Myers Squibb/=Bristol Myers|AMGN =Amgen|GILD Gilead|REGN =Regeneron|VRTX Vertex Pharmaceuticals|MRNA =Moderna|BIIB =Biogen|AZN AstraZeneca|GSK =GSK|NVS =Novartis|SNY =Sanofi|BNTX BioNTech|ABT Abbott Laboratories/Abbott Labs|TMO Thermo Fisher|DHR =Danaher|ISRG Intuitive Surgical|MDT =Medtronic|SYK =Stryker|BSX Boston Scientific|BDX Becton Dickinson|EW Edwards Lifesciences|DXCM =Dexcom/=DexCom|ILMN =Illumina|UNH UnitedHealth|CVS =CVS|CI =Cigna|ELV Elevance Health|HUM =Humana|CNC =Centene|MOH Molina Healthcare|OSCR Oscar Health|HCA HCA Healthcare|MCK =McKesson|COR =Cencora|CAH Cardinal Health|HIMS Hims & Hers|TDOC =Teladoc|ZTS =Zoetis|TEVA =Teva
XOM Exxon/ExxonMobil|CVX =Chevron|COP ConocoPhillips|SHEL ~Shell|BP =BP|TTE TotalEnergies|OXY Occidental Petroleum|EOG EOG Resources|DVN Devon Energy|FANG Diamondback Energy|SLB =SLB/Schlumberger|HAL =Halliburton|BKR Baker Hughes|KMI Kinder Morgan|WMB Williams Cos|OKE =Oneok/=ONEOK|MPC Marathon Petroleum|PSX Phillips 66|VLO Valero|LNG Cheniere|EQT EQT Corp
NEE NextEra|DUK Duke Energy|SO =Southern Company/=Southern Co|D Dominion Energy|AEP American Electric Power|EXC =Exelon|ED Con Edison/Consolidated Edison|PCG =PG&E|XEL Xcel Energy|EIX Edison International|CEG Constellation Energy|VST =Vistra|NRG NRG Energy|FSLR First Solar|ENPH Enphase|SEDG SolarEdge|RUN =Sunrun|PLUG Plug Power|BE Bloom Energy|FCEL FuelCell Energy|OKLO =Oklo|SMR NuScale|CCJ =Cameco|GEV GE Vernova
BA =Boeing|LMT Lockheed Martin/=Lockheed|RTX =RTX/=Raytheon|NOC Northrop Grumman|GD General Dynamics|LHX L3Harris|GE GE Aerospace|HON =Honeywell|CAT =Caterpillar Inc/~Caterpillar|DE John Deere/=Deere|MMM =3M|EMR Emerson Electric|ETN Eaton Corp|PH Parker-Hannifin|ITW Illinois Tool Works|ROK Rockwell Automation|CARR Carrier Global|OTIS Otis Worldwide|TT Trane Technologies|JCI Johnson Controls|CMI =Cummins|PCAR =Paccar|AXON Axon Enterprise|AVAV AeroVironment|KTOS Kratos|UPS =UPS/United Parcel Service|FDX =FedEx|UNP Union Pacific|CSX =CSX|NSC Norfolk Southern|WM Waste Management|RSG Republic Services|VRT =Vertiv|PWR Quanta Services|SHW Sherwin-Williams|LIN =Linde|DOW ~Dow Inc|DD =DuPont|NEM =Newmont|FCX Freeport-McMoRan/=Freeport|B Barrick|AA =Alcoa|NUE =Nucor|CLF Cleveland-Cliffs|STLD Steel Dynamics|RIO Rio Tinto|BHP =BHP|VALE =Vale SA|ALB =Albemarle|MP MP Materials|LAC Lithium Americas
AMT American Tower|PLD =Prologis|EQIX =Equinix|DLR Digital Realty|SPG Simon Property|O =Realty Income|PSA =Public Storage|WELL =Welltower|Z =Zillow|OPEN Opendoor|RKT Rocket Companies|DHI D.R. Horton|LEN =Lennar|PHM PulteGroup|TOL Toll Brothers|CSGP CoStar Group|CBRE =CBRE
NOK =Nokia|ERIC =Ericsson|SPCE Virgin Galactic|AMC AMC Entertainment|FICO =FICO/Fair Isaac|EFX =Equifax|ADP =ADP/Automatic Data Processing|PAYX =Paychex|VRSK =Verisk|BAH Booz Allen|LDOS =Leidos
FISV =Fiserv|GLW Corning Inc/=Corning|MSI Motorola Solutions|GRMN =Garmin|GEHC GE HealthCare|IBKR Interactive Brokers|RJF Raymond James|TROW T. Rowe Price|SYF Synchrony Financial|MTB M&T Bank|CFG Citizens Financial|SWK Stanley Black & Decker|WSM Williams-Sonoma|IRM Iron Mountain Inc|ADM Archer Daniels Midland/Archer-Daniels-Midland
ECL =Ecolab|APD Air Products|PPG PPG Industries|MRSH Marsh McLennan|VEEV Veeva|VTRS =Viatris|DGX Quest Diagnostics|LH =Labcorp|BAX Baxter International|RMD =ResMed|JBHT J.B. Hunt|URI United Rentals|WY Weyerhaeuser|CCI Crown Castle|SRE =Sempra|CIEN =Ciena|LITE =Lumentum|COHR Coherent Corp|APH =Amphenol
ALGN Align Technology|GPN =Global Payments|HII Huntington Ingalls|SN SharkNinja|TKO TKO Group|TXT =Textron|IP =International Paper|OMC =Omnicom|CHD Church & Dwight|MKC =McCormick|CASY =Casey's|AON =Aon|ARES Ares Management|TDG =TransDigm|HWM Howmet|CTAS =Cintas|FAST =Fastenal|GWW =Grainger|KEYS =Keysight`;

  const EXCH = /\b(?:NASDAQ|Nasdaq|NYSE(?:\s?(?:AMERICAN|American|ARCA|Arca|MKT))?|AMEX|OTC(?:MKTS)?|TSXV?|TSE|LSE|ASX|BATS|CBOE)\s*:\s*([A-Z][A-Z0-9]{0,5}(?:\.[A-Z]{1,2})?)\b/g;
  const CASHTAG = /(?:^|[\s(])\$([A-Z]{1,5}(?:\.[A-Z])?)(?![\w$])/g;
  const PAREN = /\(\$?([A-Z]{3,5}(?:\.[A-Z])?)\)/g;
  const BARE = /(?<![\w$.&'/-])[A-Z]{3,5}(?:\.[A-Z])?(?![\w&'/-])/g;
  // Tickers that are also words or other abbreviations: these need more than capital letters.
  const WORDS = new Set(('ALL ALLY APP ARES BCS BROS CART DAL ECHO EMR KEYS LNG PSA RIO TSN VALE ARE ARM BEN CAT COIN COP COST CPB DAY DASH DECK DOC DOW EAT EPA FAST FOX GAP GOLD HAS HOG HOOD HUM ICE KEY LAC LEVI LIN LOW LUV MAR MAT MET MOD NET NEW NOW ONE OPEN OUT PATH PEG PLUG ' +
    'POOL PRU RACE REAL RIOT ROCK ROK RUN SAN SEE SNAP SNOW SPOT TAP TEAM TECH TER TGT TWO UBER USB WELL WM CEO CFO COO CTO AI EPS FDA SEC IPO ETF ETFS GDP CPI PPI PCE FOMC FED USD EUR GBP JPY CNY USA EVS YOY YTD ARR ESG DOJ FTC ' +
    'IRS NATO OPEC WTI API GPU CPU LLM ROI NYSE AMEX OTC TSX LSE ASX TOP BUY SELL HOLD THE AND FOR III FBI CIA NASA NBA NFL MLB NHL UN EU UK US WHO CDC HBO CNN BBC NBC ABC CBS PBS NPR').split(' '));

  // What follows or comes before a name when a company is meant.
  const AFTER = new RegExp("^(?:'s)?\\s+(?:inc|corp|co|group|holdings|plc|stock|shares?|ceo|cfo|chief|earnings|revenues?|sales|profits?|quarter(?:ly)?|results|guidance|investors|executives?|spokes\\w+|said|says|report(?:s|ed)|" +
    'rais(?:es|ed)|jump(?:s|ed)?|f[ae]lls?|ris(?:es|en)|rose|slid(?:es)?|surge[sd]?|soar(?:s|ed)?|drop(?:s|ped)?|gain(?:s|ed)|tumble[sd]?|plunge[sd]?|unveil(?:s|ed)?|launch(?:es|ed)|announce[sd]?|agree[sd]|acquire[sd]?|' +
    'avoid(?:s|ed)|faces|(?:is |was |gets )?hit (?:by|with)|(?:is |was |gets )?sued|sues|settle[sd]|recalls|denies|warn(?:s|ed)|(?:wins?|won|loses?|lost) (?:dismissal|approval|(?:an |the )?appeal|(?:a |the )?(?:contract|order|lawsuit|case|ruling|court|patent|bid|deal))|' +
    'beats?|misse[sd]|to (?:buy|acquire|sell|launch|invest|open|close|hire|lay|build|pay|cut)|cuts? (?:jobs|prices|its|\\d))\\b', 'i');
  const BEFORE = /\b(?:shares (?:of|in)|stock (?:of|in)|stakes? in|giant|maker|retailer|automaker|carmaker|chipmaker|company|parent|rivals?|bank|insurer|lender|investors in)\s+$/i;
  // "Target raises pay" yes, "Wage Gap Falls" no: the word before must not be part of the same phrase
  const LEAD = /(?:[.,:;?!\u2013\u2014"\u201c(-]\s*|\b(?:[a-z]+|Says?|As|After|And|But|While|When|Why|How|If|With|Is|Because|Before)\s)$/;

  const known = new Map();                    // ticker -> the name to show
  const called = new Map();                   // ticker -> all of its names
  const strong = new Map(), exact = new Map(), weak = new Map(); // name -> ticker
  const straight = s => String(s || '').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/\s+/g, ' ');
  const quote = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const row of LIST.split(/[|\n]/)) {
    const i = row.indexOf(' '), t = row.slice(0, i);
    for (const raw of row.slice(i + 1).split('/')) {
      const name = raw.replace(/^[~=]/, '');
      if (!known.has(t)) { known.set(t, name); called.set(t, []); }
      called.get(t).push(name);
      if (raw[0] === '~') weak.set(name, t); else if (raw[0] === '=') exact.set(name, t); else strong.set(name.toLowerCase(), t);
    }
  }
  const any = keys => [...keys].sort((a, b) => b.length - a.length).map(quote).join('|');
  const STRONG = new RegExp(`(?<!\\w)(${any(strong.keys())})(?!\\w)`, 'gi');
  const EXACT = new RegExp(`(?<!\\w)(${any(exact.keys())})(?!\\w)`, 'g');
  const WEAK = new RegExp(`(?<!\\w)(${any(weak.keys())})(?!\\w)`, 'g');

  const valid = t => /^[A-Z][A-Z0-9]{0,5}(?:[.-][A-Z]{1,2})?$/.test(t || '');

  /**
   * The tickers a text is about, in the order they appear, with how often each one does.
   * @param {string} text
   * @param {{holdings?: string[], names?: Object<string,string>}} [mine] your tickers, and names you gave them
   * @returns {Map<string, number>}
   */
  function tally(text, mine) {
    const s = straight(text), hits = [], out = new Map();
    if (!s) return out;
    const add = (t, at) => { if (t) hits.push([at, t]); };
    const own = new Set((mine && mine.holdings) || []), names = (mine && mine.names) || {};
    for (const m of s.matchAll(EXCH)) add(m[1], m.index);
    for (const m of s.matchAll(CASHTAG)) if (!/^(?:US|USD|CAD|AUD|NZD|HKD|SGD)$/.test(m[1])) add(m[1], m.index);
    const listed = t => (known.has(t) || own.has(t)) && !WORDS.has(t);
    for (const m of s.matchAll(PAREN)) if (listed(m[1])) add(m[1], m.index);
    if (/[a-z]/.test(s)) for (const m of s.matchAll(BARE)) if (listed(m[0])) add(m[0], m.index); // not in a line that is all capitals
    for (const m of s.matchAll(STRONG)) add(strong.get(m[1].toLowerCase()), m.index);
    for (const m of s.matchAll(EXACT)) add(exact.get(m[1]), m.index);
    for (const m of s.matchAll(WEAK)) {
      const before = s.slice(Math.max(0, m.index - 40), m.index), at = m.index + m[1].length;
      if (BEFORE.test(before) || ((!m.index || LEAD.test(before)) && AFTER.test(s.slice(at, at + 40)))) add(weak.get(m[1]), m.index);
    }
    for (const [t, name] of Object.entries(names)) {
      const re = new RegExp(`(?<!\\w)${quote(straight(name))}(?!\\w)`, 'g');
      for (const m of s.matchAll(re)) add(t, m.index);
    }
    for (const [, t] of hits.sort((a, b) => a[0] - b[0])) out.set(t, (out.get(t) || 0) + 1);
    return out;
  }
  const find = (text, mine) => [...tally(text, mine).keys()];

  // Quote links: /stocks/nvda, /quote/NVDA, /symbols/NASDAQ-NVDA, /market-data/quotes/NVDA
  const PATH = /\/(?:stocks?|etfs?|quotes?|symbols?|tickers?|equities|companies|market-activity\/stocks|investing\/stock)\/(?:(?:us|xnas|xnys|nasdaq|nyse)[/:-])?([a-z][a-z0-9]{0,5}(?:[.-][a-z]{1,2})?)(?:[:.](?:us|nasdaq|nyse|nas|nys|nsq|un|uw))?(?=\/|$|\?|#)/i;
  const NOT_TICKER = /^(?:news|top|trending|compare|screener|sectors?|insiders?|list|all|new|popular|most|active|gainers|losers|market|markets|index|us|world|etf|etfs|stock|stocks|funds?|bonds?|crypto|earnings|ideas|today|sp|dow|nasdaq|search|quote|about|tech|banks?|energy|health|media|retail)$/i;
  function fromHref(href) {
    const m = PATH.exec(href || '');
    if (!m || NOT_TICKER.test(m[1])) return '';
    const t = m[1].toUpperCase().replace('-', '.');
    return valid(t) ? t : '';
  }

  // What someone types in the box: "NVDA, brk.b", "Nvidia", "ABCD = Some Company"
  function parse(text) {
    const tickers = [], names = {};
    for (const part of straight(text).split(/[,;\n]+/).map(x => x.trim()).filter(Boolean)) {
      const eq = /^\$?([A-Za-z][A-Za-z0-9.:-]{0,9})\s*=\s*(.{2,60})$/.exec(part);
      if (eq) { const t = eq[1].toUpperCase(); tickers.push(t); names[t] = eq[2].trim(); continue; }
      const byName = named(part);
      if (byName && !known.has(part.toUpperCase())) { tickers.push(byName); continue; }
      for (const w of part.split(' ')) {
        const t = w.replace(/^\$/, '').toUpperCase();
        if (/^[A-Z][A-Z0-9]{0,5}(?:[.:-][A-Z0-9]{1,6})?$/.test(t)) tickers.push((!known.has(t) && named(w)) || t);
      }
    }
    return { tickers: [...new Set(tickers)], names };
  }
  function named(name) {
    const k = name.toLowerCase().replace(/[.,]?\s+(?:inc|corp|co|plc|ltd)\.?$/, '');
    if (strong.has(k)) return strong.get(k);
    for (const m of [exact, weak]) for (const [n, t] of m) if (n.toLowerCase() === k) return t;
    return '';
  }

  // Holdings on a page: one ticker per table row, from its quote link, its symbol or its name.
  function fromRows(rows) {
    const out = [];
    for (const { links = [], texts = [] } of rows || []) {
      const names = texts.map(named);
      const t = links.map(fromHref).find(Boolean) ||
        texts.find((x, i) => /^[A-Z]{1,5}(?:\.[A-Z])?$/.test(x) && known.has(x) && (x.length > 1 || names.includes(x))) || names.find(Boolean);
      if (t && !out.includes(t)) out.push(t);
    }
    return out.slice(0, 150);
  }

  const nameOf = t => known.get(t) || '';
  // "Alphabet Inc (also called Google)": a headline uses whichever name it likes
  const fullName = t => { const [first = '', ...more] = called.get(t) || []; return first + (more.length ? ` (also called ${more.join(' or ')})` : ''); };
  const api = { find, tally, fromHref, fromRows, parse, nameOf, fullName, SIZE: known.size, LIST };
  root.SKTickers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
