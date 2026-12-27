# MCP server

An AI agent talks to Merovant through this server. It gets tools with plain names, and every tool goes through the same checks as the site.

```mermaid
flowchart TB
  C[Claude, Cursor, VS Code or your own code] -->|"POST /mcp, Bearer key"| G[Gate: key, rate, origin]
  G --> T[Tools this key may use]
  T -->|market_overview, get_quotes| W[wall.mjs, markets.mjs]
  T -->|token_quote| S[swap.mjs, read only]
  T -->|my_stocks, my_orders, propose_order| K[desk.mjs: waits for your signature]
  T -->|propose_order with a fund| N[runner.mjs, engine.mjs: limits]
  T -->|create_fund, change_rules, pause_fund| D[store.mjs]
  N --> K
```

A key only sees the tools it may use, so an agent without the propose permission is never offered `propose_order`. No tool can sign, send, cancel or approve anything on a blockchain.

Address: `https://merovant.sbs/mcp`, or `http://127.0.0.1:48163/mcp` on your computer. Transport: Streamable HTTP. Without a key you get the tools with an empty "Needs" column. The key goes in the header `Authorization: Bearer mrv_...`.

## Permissions

You connect a wallet and create a key on the MCP page. It lasts 7, 30 or 90 days, can be tied to one fund and can be revoked at any time. The site calls `propose` "Orders".

| Tool | Needs | What it does |
|---|---|---|
| `start_here` | | What this connection may do, market hours, funds, next steps |
| `market_overview` | | Indexes, sectors and all 40 stocks |
| `find_stock` | | Finds a stock by company, ticker or token name |
| `get_quotes` | | Prices of up to 12 stocks, with daily closes if asked |
| `token_quote` | | A tokenized stock on Ethereum: price now, fair price, public pools, verdict, and all of it in one sentence. Cannot buy |
| `compare_tokens` | | 2 to 4 tokens for the same amount, closest to the fair price first |
| `token_radar` | | All 39 tokens by distance from their fair price, from memory: one is measured each minute |
| `price_by_size` | | One token at 2 to 5 order sizes, and the largest one still close to the fair price |
| `round_trip` | | What comes back if you buy a token and sell it straight away. Two quotes, not a trade |
| `tradable_now` | | Tokens that recently cost close to their fair price, from the radar's memory |
| `suggest_limit` | | A limit price from the percent you accept |
| `basket_quote` | | The cost of a mix of 2 to 5 tokens |
| `stock_stats` | | The past month of a stock: change, usual day, deepest fall |
| `moves_together` | | How closely 2 to 8 stocks moved together over the past month |
| `check_basket` | | How a mix of stocks did over the past month |
| `sector_view` | | Six sectors over the day, week and month |
| `market_calendar` | | Trading days, short days and holidays ahead |
| `token_contract` | | Contract addresses of the stock tokens |
| `preview_order` | | The twelve lines of an order, each explained. Cannot be signed |
| `check_rules` | | Checks the rules of a fund without starting one |
| `check_mrvt` | | The official address of MRVT, the project's own token, or whether another address is it |
| `mrvt_ledger` | | MRVT burned, in the pool and in wallets, holders, trades and volume |
| `mrvt_activity` | | The latest MRVT trades and burns |
| `mrvt_curve` | | The MRVT price at a given share bought. Arithmetic, not a forecast |
| `mrvt_sell_quote` | | What selling MRVT would return in ETH |
| `check_burn` | | Whether a transaction really burned MRVT |
| `burn_preview` | | What burning an amount of MRVT would change. Arithmetic, nothing is sent |
| `buy_check` | | Price, way back, opening hours and usual daily move before buying, in one answer |
| `server_pulse` | | Which tools are called on this server, by name and number only |
| `trading_day` | | Every stock on one day of the past month |
| `fund_rules` | | How rules and limits work, templates |
| `my_access` | | The permissions of this key |
| `my_funds` | read | Your funds |
| `get_fund` | read | Rules, limits, positions, waiting orders, what is left of today's limits |
| `fund_receipts` | read | What a fund did and why |
| `verify_receipts` | read | Recomputes the hash chain |
| `morning_brief` | read | What your funds did, which limit is close, which orders wait for you |
| `my_watches` | read | Your price watches, reached ones first |
| `watch_price` | manage | Notes when a stock reaches a price. Never trades and sends no messages |
| `remove_watch` | manage | Removes a price watch |
| `create_fund` | manage | Starts a fund over a part of your USDC. Its rules then write orders by themselves, each waits for your signature. Not for keys tied to one fund |
| `change_rules` | manage | Changes rules, can only tighten limits |
| `pause_fund` | manage | Stops the rules and takes back unsigned purchases. Only the owner can resume |
| `my_stocks` | propose | The tokenized stocks, USDC and ETH in your wallet. Not for keys tied to one fund |
| `my_orders` | propose | Your orders and their state |
| `propose_order` | propose | Writes an order that waits for your signature, for the wallet or for a fund |
| `withdraw_order` | propose | Takes back an unsigned order, or suggests cancelling an open one |

How orders work is in [QUOTES.md](QUOTES.md#from-a-quote-to-an-order). Watches are not offered to keys tied to one fund.

The prompts `start`, `design_fund`, `before_i_buy` and `test_a_mix` are for everyone. With a key come `review_fund` and `morning` (read) and `review_stocks` (propose). The guide for agents is the resource `merovant://skill`.

## Cards

`token_quote`, `round_trip`, `buy_check`, `compare_tokens`, `token_radar`, `moves_together`, `mrvt_ledger` and `burn_preview` carry `_meta.ui.resourceUri`, a `ui://merovant/…` page of type `text/html;profile=mcp-app`. A client that supports MCP Apps shows it next to the answer. The page gets the answer by message, loads fonts from this server and calls no address by itself. Its buttons ask the client to run another reading tool or to open the site. The code is [`server/cards.mjs`](../server/cards.mjs), [`public/cards.js`](../public/cards.js) and [`public/card-bridge.js`](../public/card-bridge.js).

Each key gets 120 requests, 20 changes and 15 token quotes a minute. You see the last 40 calls of your agents on the MCP page. The journal is kept for 30 days.

`get_quotes` and `token_quote` declare an output schema and return `structuredContent` next to the text. Every tool has a title and says whether it only reads. `start_here` tells when the market closes today or opens next, short days and holidays included. The site also serves `/llms.txt` for AI models that arrive without MCP.

## Calls and answers

The public tools need no key on your own computer. Start the server and try them with `curl`. The commands are for bash or zsh. On Windows use Git Bash.

### List the tools

```sh
curl -s http://127.0.0.1:48163/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### Read a token price

```sh
curl -s http://127.0.0.1:48163/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"token_quote","arguments":{"symbol":"IBM","side":"buy","amount":100}}}'
```

The text of the answer, shortened. The prices are real ones from 23 December 2026, `summary` was added in version 3.1:

```json
{
  "realMarket": true,
  "canTrade": false,
  "summary": "100 USDC buys 0.34752 IBMon, $287.75 per token. Fair price $286.93, so this is 0.28% worse than fair.",
  "quote": {
    "token": "IBMon",
    "pay": {"amount": 100, "unit": "USDC"},
    "stock": {"priceUsd": 279.5},
    "sharesPerToken": 1.0266,
    "fair": {"priceUsd": 286.93, "basis": "stock"},
    "pool": {"priceUsd": 287.75, "venues": ["CoW Protocol"]},
    "compared": {"name": "KyberSwap pools", "priceUsd": 546.88},
    "lossPct": 0.28,
    "verdict": "ok",
    "note": "Close to the fair price."
  }
}
```

`pool` is the price you would get, wherever it comes from. `canTrade` is always false: this tool only reads.

How the prices are made is in [QUOTES.md](QUOTES.md).

### Write an order

```json
{"name": "propose_order", "arguments": {
  "symbol": "NVDA", "side": "sell", "amount": 1, "limitPriceUsd": 150, "validDays": 7,
  "reason": "NVDA is 45% of your stocks and you asked to stay under 40%.",
  "requestId": "trim-0001"
}}
```

The answer has `"status": "proposed"` and `"done": false`. Nothing happens until the owner signs it on the Portfolio page.

### Write an order for a fund

The owner must have added the rule "Let your AI agent write orders" with this stock.

```json
{"name": "propose_order", "arguments": {
  "fund": "0123456789abcdef", "symbol": "NVDA", "side": "buy", "amount": 80,
  "reason": "First small position. The order is under every limit.",
  "requestId": "morning-0001"
}}
```

An order for a fund is a market order. It is trimmed to the limits of the fund, or refused with a `refused` field that says why in plain words. It is written only while the US exchange is open. The same `requestId` sent again returns the first answer and does not write a second order.

## Clients

Claude Code, without a key, to look around:

```sh
claude mcp add --transport http merovant https://merovant.sbs/mcp
```

Claude Code with a key:

```sh
claude mcp add --transport http merovant https://merovant.sbs/mcp --header "Authorization: Bearer YOUR_KEY"
```

Cursor, in `.cursor/mcp.json`:

```json
{"mcpServers": {"merovant": {"url": "https://merovant.sbs/mcp", "headers": {"Authorization": "Bearer YOUR_KEY"}}}}
```

VS Code, in `.vscode/mcp.json`. It asks for the key once and keeps it out of the file:

```json
{
  "inputs": [{"type": "promptString", "id": "merovant-key", "description": "Merovant agent key", "password": true}],
  "servers": {"merovant": {"type": "http", "url": "https://merovant.sbs/mcp", "headers": {"Authorization": "Bearer ${input:merovant-key}"}}}
}
```

Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.merovant]
url = "https://merovant.sbs/mcp"
http_headers = { Authorization = "Bearer YOUR_KEY" }
```

Do not commit a file with a key in it.

[`server.json`](../server.json) describes the server for the MCP Registry.

## Talk to it without a client

Where the operator set an API key for Claude, the MCP page has a chat. The same chat answers in a terminal, with your agent key and exactly its permissions:

```sh
node cli/merovant.mjs chat
```

The key is read from `MEROVANT_KEY` or typed hidden. Over HTTP it is `POST /api/v1/chat` with `Authorization: Bearer YOUR_KEY` and `{"text": "..."}`. The answer is one JSON object per line: `start` with the id of the chat, `tool`, `text`, `order`, and `end` or `error`. Send the id back as `chat` to continue. `GET /api/v1/chat` says whether the chat is on.

## Try it from code

[`examples/agent.mjs`](../examples/agent.mjs) checks a price, writes an order and takes it back. Nothing is signed. Start the server, create a key with the Orders permission on the MCP page, then run:

```sh
MCP_KEY=mrv_... node examples/agent.mjs                      # bash or zsh
```

```powershell
$env:MCP_KEY = Read-Host "Agent key"; node examples/agent.mjs
```

The server writes the order only if real orders are on (`TOKEN_TRADING`) and the wallet of the key holds enough USDC. Otherwise the answer to `propose_order` says why it was refused, and the rest still works.
