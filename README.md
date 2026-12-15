# Tailgate

**Strava for your wallet.** Your crew's real trades show up on their own, read from the chain by CoinGecko. Only real Seeker owners can rank, and you can tail any move in one tap.

Built for the Seeker Mobile Apps track of _Long Tail: a CoinGecko API Hackathon on Solana_.

<p>
  <img src="docs/demo.gif" width="230" alt="40 seconds in the app: the Feed with a trader's exit banner, a fresh buy's token page with its chart, safety checks and Jupiter quote, the League podium, then Me with Did tailing pay and practice tails scored against the trader" />
  <img src="docs/screenshots/feed.jpg" width="200" alt="Feed: a crew's real buys and sells, each with its move since the trade and a Tail this buy button" />
  <img src="docs/screenshots/token.jpg" width="200" alt="Token page: price chart with the crew's buys marked, and the safety checks before you tail" />
  <img src="docs/screenshots/league.jpg" width="200" alt="League: the week's podium and your place on the table" />
  <img src="docs/screenshots/me.jpg" width="200" alt="Me: the Did tailing pay scoreboard and a practice tail scored against the trader" />
</p>

_The demo is the release build on an Android emulator against the live API, recorded on 11 Dec 2026: real trades, nothing mocked. Wallet names are Tailgate's generated nicknames._

## Install

**[Download tailgate.apk](https://github.com/yashshah1910/tailgate/releases/latest/download/tailgate.apk)** (48 MB, Android 7.0 or later) from the [latest release](https://github.com/yashshah1910/tailgate/releases/latest).

1. Open the link on the phone and allow your browser to install apps when Android asks.
2. Open Tailgate and tap _Connect with Seeker_. Any wallet with Mobile Wallet Adapter works: Seed Vault on a Seeker, Phantom or Solflare on other Android phones. On an emulator, install the test wallet first: `npx solana-mobile@latest device install fakewallet`.
3. No Seeker Genesis Token? You sign in as a guest: the feed, scouts, tails and crews all work; only the Seeker League needs the token.

The APK talks to the live API. It isn't on the dApp Store yet and is signed with a development key, so Android may warn on install.

## Demo video

[![Watch the 2½-minute demo on YouTube](docs/video-thumbnail.jpg)](https://youtu.be/rNFf8uImcTI)

**[Watch the demo on YouTube](https://youtu.be/rNFf8uImcTI)** (2:39): sign-in with Phantom over Mobile Wallet Adapter on mainnet, scouting traders, a tail with its safety checks and Jupiter quote, exit alerts, the league, and the CoinGecko endpoints behind it. Recorded on an Android emulator against the live API. The video's source is in [`video/`](video).

## The problem

Friends who trade together live in group chats full of PnL screenshots. Screenshots get edited, losing trades disappear, side wallets fake a track record, and copying a friend's move starts with "what's the CA?" and ends with guessing the slippage.

## Try it in three minutes

1. **Connect and sign** with your Seeker wallet (Mobile Wallet Adapter, one prompt). No crew yet? The Feed opens on _Open Market_, a demo crew of public wallets making real trades. _Start your feed_ first offers traders to scout; once you've picked or skipped, _Your first three plays_ take its place: tail a buy, see if it paid, check the league. Each play ticks itself when you've done it.
2. **Tail a fresh buy**: tap _Tail this buy_ on a demo trader's card, check the safety strip, review the Jupiter quote and sign. No funds on this wallet? _Practise instead, no money_ records the same tail without a swap, scored on Me in its own section, never mixed with real tails. Buys that ran 30% past their price, or that the trader already got out of, say so instead of offering a tail.
3. **See it scored on Me** under _Did tailing pay?_: your result against the trader's own, and your record copying each trader.
4. **Get told when they're out.** When that trader sells at least half, a red banner opens the Feed: _The Closer sold SCAT_. With Tailgate closed, the phone tells you itself: about every 15 minutes Android runs a background check and posts a notification, no push server needed (Android may space checks out further while the phone sleeps) (builds with Expo push set up get it from the server at once). A practised buy gets the same alert, with how your copy did. Tap it to sell too (scored as a tail of their sell) or _Keep holding_.
5. **Sign a real transaction for free.** Me → Network → _Devnet_, then _Kudos_ on any trade in the Feed: a memo transaction naming the trade, signed in your wallet and checked on chain by the server, kept as practice (on mainnet a kudos also sends the trader 1 SKR, crewmates only). It needs a little devnet SOL for the fee, free at [faucet.solana.com](https://faucet.solana.com).

## What Tailgate does

- **Did tailing pay?** Every copy you make is scored: a round trip at your own sale, an open position at CoinGecko's live price, always next to the trader's own result. Each trader you've copied gets a record ("You've tailed them 4 times: 3 paid, +11% on average"), on Me and on their card. Copying becomes a choice with a track record, not a reflex.
- **Told when they're out.** A trader is out of a buy once they've sold at least half of what they held, that buy included; a trim isn't an exit. A bag from before the week Tailgate reads counts too: before calling an exit, the server checks the trader's live balance on chain. Then whoever tailed that buy gets one alert (per tail, however many chunks they sell in): an Expo push where it's set up, otherwise a notification the phone posts from its own background check, plus the Feed's banner. Buys already exited show "They sold 5 min later" and the trader's round trip instead of a Tail button.
- **Round trips, told once.** When a trader sells their way out of a buy, the buy and the sale become one card: in at one price, out at another, and what they made. Who tailed the buy carries over.
- **Automatic feed.** Every swap your crewmates make on Solana appears in the crew feed within minutes, priced by CoinGecko. Nobody posts anything, so nobody can pick only their wins.
- **Scouts: useful on day one, alone.** Follow any Solana wallet or `.skr` name you rate, no invite needed, or a verified athlete straight from the Seeker League. Their swaps land in your feed and weekly table like a crewmate's, so you can tail them before a single friend joins. The form suggests winning traders buying today's trending tokens: net buyers from CoinGecko's pool trades, kept only if their wallet PnL shows realized profit. Tap one to see their card (profit, best and worst calls, holdings) before you scout them. Someone with no crew yet sees the top three on the Feed itself: one tap scouts all three into a crew of their own, and the feed fills with their real trades. A crew scouts up to 10 wallets. Scouted Seekers on the public board show in percentages only. Other Tailgate athletes can't be followed: a scout row for one stays on the roster but never shows their trades, notes, name or badge, and looks like any public wallet that hasn't traded, so scouting can't be used to find out who uses Tailgate.
- **One Seeker, one athlete.** Sign-in checks the wallet for a Seeker Genesis Token on the server. The token's mint is the athlete's identity, so the Seeker League can't be farmed with side wallets. Wallets without one join crews as guests.
- **Weekly crew table.** Return on the money each athlete put in this week, with open positions marked to CoinGecko's live price. Anomalous trades (as flagged by CoinGecko) don't count.
- **Token sheet before you tail.** A 7-day chart with the crew's entries and exits on it, plus a safety strip: GeckoTerminal trust score, mint and freeze authority, top-10 holder share, the deepest pool and an impact estimate.
- **Tail in one tap.** A live Jupiter quote, then you review and sign in your wallet through Mobile Wallet Adapter. Tailgate never trades for you.
- **Why notes.** A trader can say in 140 characters why they made a move, right on the ticket their crews see. A bot can copy a trade; only a crewmate can tell you why.
- **Kudos in SKR.** A real transaction: a memo naming the trade plus 1 SKR to the trader on mainnet. The API counts it only after checking it on chain.
- **Seeker League and Pulse.** A global table of verified athletes. Pulse shows what verified Seeker owners bought and sold in the last 24 hours (counts of people, never amounts, and only once three or more traded a token), plus what's trending across Solana.
- **Tokenized stocks done right.** xStocks tokens are recognised from the chain (Token-2022 mint whose mint and freeze authorities are both the issuer's), so the issuer's normal controls aren't shown as rug flags. Token-2022 extensions that can move, block or tax tokens are flagged on every other token.
- **Share my scoreboard.** Your tail record goes out as a message, in percentages only ("3 of my 4 tails paid, +12.5% on average; the traders I copied made +9%"), with an invite to your crew.
- **Share my week.** One tap sends your place and return (never dollars) with your crew's invite link. The link's page and preview show that snapshot, so the brag is the invite.
- **Works through an outage.** The last crew list and feed you saw are kept on the phone (never your session token), so a cold start with the server unreachable still opens on your feed, marked with how old it is.
- **Privacy.** Crews are private and invite-only. A %-only mode hides your dollar amounts from crewmates.

## How the CoinGecko API is used

All calls go through the API worker, which holds the key; the app never sees it.

| Feature                                                                                 | Endpoint                                                                  |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Crew feed (auto-captured trades, DEX, anomaly flag)                                     | `GET /onchain/networks/solana/wallets/{address}/trades`                   |
| Athlete card: lifetime PnL, best and worst calls                                        | `GET /onchain/wallets/{address}/pnl`                                      |
| Athlete card: current holdings                                                          | `GET /onchain/wallets/{address}/balances`                                 |
| "Now +x%" on every trade, league mark-to-market                                         | `GET /onchain/simple/networks/solana/token_price/{addresses}`             |
| Token names, symbols and logos                                                          | `GET /onchain/networks/solana/tokens/multi/{addresses}`                   |
| Token sheet chart                                                                       | `GET /onchain/networks/solana/tokens/{address}/ohlcv/hour`                |
| Safety strip                                                                            | `GET /onchain/networks/solana/tokens/{address}/info`                      |
| Liquidity and impact estimate                                                           | `GET /onchain/networks/solana/tokens/{address}/pools`                     |
| Pulse: trending on Solana                                                               | `GET /onchain/networks/solana/trending_pools?include=base_token`          |
| Scout ideas: net buyers in trending pools; small-trade sample to spot bots              | `GET /onchain/networks/solana/pools/{pool}/trades` (≥ $1k, and all sizes) |
| Scout ideas: each candidate's realized profit and hit rate; routers and losers left out | `GET /onchain/wallets/{wallet}/pnl`                                       |

Measured on 10 Dec 2026: for very active wallets the newest indexed trade was 1–2 minutes old, so a 5-minute sync keeps the feed close to real time. Each run reads up to 30 of the stalest watched wallets: crews with a verified Seeker (and the demo crew) first, then guest-only crews, crewmates with pushes ahead within each. It keeps going while a wallet's worst case still fits the Workers Free plan's 50 outbound calls a run, so quiet runs cover about 30 wallets and busy ones fewer. Opening a feed also syncs its 4 stalest wallets on the spot. On the Paid plan, `CRON_SYNC_WALLETS` raises it.

## How Solana Mobile is used

- **Mobile Wallet Adapter** (`@wallet-ui/react-native-kit`): connect and Sign-in-with-Solana in a single prompt, `signAndSendTransaction` for Jupiter tails, and kudos transactions.
- **Seeker Genesis Token** (`@solana-mobile/skr-genesis-token`): checked on the server after the sign-in signature is verified, following Solana Mobile's anti-Sybil recipe (server-issued payload, single-use nonce, key derived from the address).
- **SKR**: kudos are paid in SKR (`SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3`).
- **.skr names** (`@solana-mobile/skr-domain`): shown instead of addresses, and resolved on the server when you scout a trader by name.
- Started from `npx solana-mobile@latest create --template expo-kit-wallet`.

## Architecture

```
app/      Expo / React Native (Android). Sign-in gate, Feed, Token sheet + Tail, League, Crews, Me.
worker/   Cloudflare Worker (Hono) + D1. Holds the CoinGecko key and the mainnet RPC key, verifies
          sign-in and kudos, syncs crew wallets every 5 minutes and sends Expo push notifications.
          The app's mainnet reads (balances, blockhash, signature status) go through its /rpc,
          which passes on only those calls, so no key ships in the APK.
```

Scoring and trade parsing are pure functions with unit tests (`worker/test`, 157 tests; `app` has 124 more).

```
video/    The demo film, made with HyperFrames: `python3 build.py` writes the scenes, `npm run render`
          renders it. The phone footage is the release APK on an emulator and isn't committed.
```

## Run it yourself

### API

```bash
cd worker
npm install
cp .dev.vars.example .dev.vars   # add COINGECKO_API_KEY (Analyst plan) and a mainnet SOLANA_RPC_URL
npm run db:migrate:local
npm run dev                      # http://localhost:8787
npm test
npm run smoke                    # end-to-end check against the running API
```

Deploy: `npx wrangler d1 create tailgate`, put the id in `wrangler.jsonc`, then `npm run db:migrate:remote`, `npx wrangler secret bulk .dev.vars` and `npm run deploy`. `seed/demo-crew.sql` adds a labelled demo crew of public wallets. Once the APK has a public home, set `INSTALL_URL` (an `https://` link) and invite pages link to it.

A mainnet RPC from a provider (for example Helius) is required: Solana's public RPC rejects requests from Cloudflare Workers.

### App

```bash
cd app
npm install
cp .env.example .env             # EXPO_PUBLIC_API_URL = your API (10.0.2.2:8787 for a local one)
npm run android                  # builds the dev client on a device or emulator
```

On an emulator, install the Mobile Wallet Adapter test wallet first: `npx solana-mobile@latest device install fakewallet`. Emulator wallets have no Genesis Token, so you sign in as a guest; the demo crew shows live data right away.

## Demo crew

"Open Market" is a read-only crew of six active public Solana wallets, nicknamed like a team sheet (The Closer, Sixth Man, Night Shift, Fast Break, Overtime, Long Shot), so the app shows real, live trades before your friends join. Nothing in it is mocked.

## Credits

Market data by the [CoinGecko API](https://www.coingecko.com/en/api); the app shows "Data by CoinGecko API" wherever its numbers appear. Swaps are routed by [Jupiter](https://jup.ag). Built on the Solana Mobile Expo template.

## License

Apache-2.0
