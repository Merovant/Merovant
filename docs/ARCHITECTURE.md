# Architecture

One Node.js process serves the site, the API and the MCP server. The data is in one SQLite file. The front end is plain HTML, CSS and JavaScript without a build step.

| File | What it does |
|---|---|
| `server.mjs` | HTTP, security headers, sign-in, static files |
| `server/config.mjs` | What a rule or limit may be, fund templates, what an agent may not loosen |
| `server/engine.mjs` | Decisions. No clock, network or database inside |
| `server/runner.mjs` | Runs active funds once a minute, takes agent orders for a fund, books filled orders |
| `server/store.mjs` | SQLite: funds, revisions, receipts, orders, keys, sessions |
| `server/api.mjs` | `/api/v1` for the site |
| `server/mcp.mjs` | `/mcp` for agents |
| `server/chat.mjs` | The optional chat with Claude. It calls the tools of `mcp.mjs` inside the process, with the rights of the person or of their key |
| `server/swap.mjs`, `server/tokens.mjs` | Token quotes and fair prices. See [QUOTES.md](QUOTES.md) |
| `server/desk.mjs`, `server/cow.mjs` | Orders that the owner signs, and CoW Protocol |
| `server/lab.mjs`, `server/mrvt.mjs` | MCP tools for studying stocks, for developers and about the project's own token. They only read |
| `server/ledger.mjs`, `public/hearth.js` | Trades, burns and holders of the project's token, counted from chain events and kept in memory. Totals only, no wallet is named |
| `server/coin.mjs`, `public/coin.js` | The project's own token on Robinhood Chain. The server only reads the chain and quotes, the browser builds the transaction, the wallet sends it |
| `server/feed.mjs`, `markets.mjs`, `candles.mjs`, `server/wall.mjs` | Quotes from Yahoo Finance and the market page |
| `public/` | The site and the agent skill |

## One minute of a fund

```mermaid
sequenceDiagram
  participant R as Runner
  participant Q as Quotes
  participant E as Engine
  participant D as SQLite
  R->>R: Is New York open?
  R->>Q: Latest prices of shares and tokens
  R->>R: Skip funds with quotes older than 20 minutes
  R->>D: Begin transaction, read fund
  D->>E: State, rules, limits
  E->>E: Drawdown, then stop losses, then other rules
  E->>D: Orders to sign, receipts with reasons and hashes
  D->>D: Commit
```

A crash between these steps leaves either the whole decision or none of it.

Nothing is bought or sold here. The order waits up to 24 hours for the owner. Cash and positions of a fund change only in `settle`, from the amounts CoW Protocol reports for a filled order. What waits is reserved, so two orders never count on the same dollar.

## Rules

| Rule | What it does |
|---|---|
| `rebalance` | Keeps a fixed mix, writes an order when a weight drifts too far |
| `dca` | Buys a set amount on a schedule |
| `trigger` | Buys or sells once at a price |
| `momentum` | Moves part of the fund to the stronger stock |
| `exit` | Sells the whole position at a loss or a gain you set |
| `agent` | Lets your AI agent write orders for the listed stocks |

## Limits

Largest order, largest weight per stock, cash that stays untouched, orders per day, and a drawdown that pauses the fund. Rules and agents share one path in `engine.mjs`, so both meet the same limits. An `exit` ignores the order size and the daily count: a stop loss should not wait for tomorrow. It still needs a signature.

## Money

Cash and prices are whole cents. Holdings are whole millionths of a token. Rounding goes against the fund. Tokens that the owner moves out of the wallet by hand are not noticed by the fund.

## Receipts

`hash = SHA-256(canonical({body, prev}))`, where `canonical` is JSON with sorted keys and no spaces, and the first `prev` is 64 zeros. Every written order, filled order, rule change, pause and refusal by a limit has a receipt. A rule that keeps saying the same thing writes it once. Orders stopped before the limits, for example a stock outside the allow list or a closed market, appear in the key's call journal instead.
