# Run your own copy

You need a server with Docker and a domain that points to it.

```sh
cd deploy
PUBLIC_ORIGIN=https://your.domain docker compose up -d --build
```

Caddy gets the certificate and is the only container with open ports. The app runs as an ordinary user with a read-only file system and no extra privileges. The data is in the `data` volume, so include it in your backups.

Without Docker, set these variables and run `npm start` behind your own proxy:

| Variable | Default | Meaning |
|---|---|---|
| `PUBLIC_ORIGIN` | none | Your https address. Turns on secure cookies and trust in the proxy |
| `HOST` | `127.0.0.1` | Address to listen on |
| `PORT` | `48163` | Port |
| `DB_FILE` | `data/merovant.db` | Database file |
| `TOKEN_TRADING` | off | Orders for tokenized stocks. Without it the site only shows prices. Wallet addresses separated by commas open them to those wallets only, so you can try your own first. `1` opens them to everyone. A mistyped value leaves them off, and the log says so at the start. Behind any proxy but Cloudflare no order is accepted, because the country is unknown. The `Caddyfile` here removes the country header, since a visitor could write it. If Cloudflare stands in front, keep the header for its addresses only. Read [QUOTES.md](QUOTES.md#before-you-switch-real-orders-on) first |
| `ETH_RPC` | five public nodes | Your Ethereum nodes, separated by commas. An address with a key in it is a secret: keep it in the environment, not in the code |
| `KYBER_KEY` | none | A KyberSwap API key. Without it the server asks the public service, at most 12 requests in 10 seconds for everyone together. A secret: environment only |
| `ANTHROPIC_API_KEY` | none | Turns on the chat with Claude. You pay Anthropic for every answer. A secret: environment only |
| `CHAT_MODEL` | `claude-opus-5-6` | The model of the chat. `claude-sonnet-5-6` and `claude-haiku-5-5` cost less |
| `CHAT_DAILY_USD` | `5` | The chat stops for the day when its answers have cost this much, by list prices. Answers already on their way are finished, so the bill can end slightly higher. Set a spend limit in the Claude Console as well |
| `CHAT_DAILY_MESSAGES` | `30` | Messages per wallet and day |

The proxy must overwrite `X-Forwarded-For` with the visitor's real address, because rate limits depend on it. It must also pass the `Host` header unchanged.

Before you open it to others:

- Replace the legal pages in `public/docs.js`. They are Italian drafts for merovant.sbs.
- Read the terms of Yahoo Finance for your use of its quotes.

## Backups

Once a day the server writes a checked copy of its database to `data/backups` and keeps the last seven. They sit on the same disk, so they help after a mistake, not after a lost server. Copy that folder somewhere else as well.

To go back: stop the app, keep the current `merovant.db` aside, delete `merovant.db-wal` and `merovant.db-shm`, put the chosen copy in place as `merovant.db`, start the app.

## Watching the site

`GET /healthz` answers 200 while the server can read its database and 503 when it can't. `rules` says whether the once-a-minute check of the funds is on time, `backup` whether there is a copy from the last two days.

`node scripts/uptime.mjs https://your.domain` checks the page, the server and a token quote. `.github/workflows/uptime.yml` runs it about every 15 minutes, and GitHub emails the owner when it fails. In a fork, set the repository variable `SITE_URL` to your address. GitHub may start scheduled runs late, and pauses them after 60 days without activity in a public repository.
