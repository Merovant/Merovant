![Merovant. Your AI writes the order. You sign it.](docs/images/cover.jpg)

**Merovant is an open MCP server and site for tokenized US stocks. An AI agent or your own rules write an order, and you sign it in your own wallet.** The agent connects over [MCP](https://modelcontextprotocol.io/), checks the price and explains its reason. The server holds it to your limits and saves a receipt.

Orders are about real money. They go to [CoW Protocol](https://docs.cow.fi/) on Ethereum and move USDC and stock tokens by [Ondo](https://docs.ondo.finance/) in your wallet. The server never holds a wallet key, and nothing is bought or sold without your signature. Orders are off until the operator of a server turns them on.

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml) [![Live proof](../../actions/workflows/live.yml/badge.svg)](../../actions/workflows/live.yml) [![CodeQL](../../actions/workflows/codeql.yml/badge.svg)](../../actions/workflows/codeql.yml)

[Open merovant.sbs](https://merovant.sbs) · [Proof that it works](docs/PROOF.md) · [Run it yourself](#run-it-yourself) · [MCP guide](docs/MCP.md) · [Tokens and orders](docs/QUOTES.md) · [Security](SECURITY.md) · [Architecture](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md)

## How it fits together

```mermaid
flowchart LR
  A[Your AI agent] -->|key over MCP| M[MCP server]
  R[Your rules, once a minute] --> E[Engine: rules and limits]
  M -->|order for a fund| E
  M -->|order for the wallet| K[Order desk]
  E -->|order to sign| K
  P[You, in a browser] -->|signature from your wallet| K
  K -->|signed orders only| C[CoW Protocol]
  C -->|what was really exchanged| D[(SQLite: books and receipts)]
```

Your agent does the thinking, and the server checks and records. If you have no agent, an operator can switch on a [chat with Claude](#or-just-talk-to-it) that uses the same tools and meets the same limits.

| Part | Job | Called by |
|---|---|---|
| [`mcp.mjs`](server/mcp.mjs) | Tools for agents, permissions, call journal | Your AI client, `POST /mcp` |
| [`api.mjs`](server/api.mjs) | Funds and keys for the site | The browser, `/api/v1` |
| [`chat.mjs`](server/chat.mjs) | Optional chat with Claude over the tools of `mcp.mjs` | The MCP page, `node cli/merovant.mjs chat` |
| [`runner.mjs`](server/runner.mjs) | Wakes funds once a minute, takes agent orders for a fund | A timer, `mcp.mjs` |
| [`engine.mjs`](server/engine.mjs) | Decides what a rule wants, and holds the limits | `runner.mjs` |
| [`desk.mjs`](server/desk.mjs) | Orders from proposal to fill | `mcp.mjs`, `runner.mjs`, Trade and Portfolio |
| [`cow.mjs`](server/cow.mjs) | The order text, signatures and CoW Protocol | `swap.mjs`, `desk.mjs` |
| [`swap.mjs`](server/swap.mjs) | Token quotes and fair prices | `mcp.mjs`, `desk.mjs`, Trade |
| [`coin.mjs`](server/coin.mjs) | Price and curve of the project's own token, from Robinhood Chain | The token block |
| [`store.mjs`](server/store.mjs) | Funds, orders, keys, chained receipts | Everything that writes |
| [`story.mjs`](server/story.mjs), [`watches.mjs`](server/watches.mjs), [`radar.mjs`](server/radar.mjs) | Morning brief, price watches, the token radar | `mcp.mjs`, a timer |

Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## An agent's order, step by step

![Seven checks an agent's order passes: key, permission, repeat, market, allow list, limits, signature](docs/images/order-path.jpg)

This is the path of an order for a fund. An order straight for your wallet skips the market, list and limit steps, because it has no fund. It still needs the permission, a reason and your signature.

## You sign, nobody else

![Portfolio with two orders written by a rule, their reasons and Review buttons](docs/images/orders.jpg)

An order waits in Portfolio for up to 24 hours with the reason it was written. You see a fresh price, sign it or decline. The signed text names the tokens, the amount, the least you accept and your own address as the receiver, so nobody can change it later. The picture comes from a local test stand.

A stop loss is an order too. It protects you only once you sign it.

## Is this token price fair?

![The share, the fair price, the price you would get and the public pools for IBMon on one ruler](docs/images/quote.jpg)

The tool `token_quote` compares the price you would get now with what the token is worth, and tells the agent when to stop. On 23 December 2026 the public pools asked almost twice the fair price for 100 USDC of IBMon. Solvers on CoW Protocol offered the same token close to fair.

| Trade | The same question in the console |
|---|---|
| ![Trade page with a live quote](docs/images/trade.jpg) | ![Console answering token NVDA 100](docs/images/terminal-token.jpg) |

[How the quote works](docs/QUOTES.md).

## A fund is rules, limits and receipts

| Build it | Read what it did |
|---|---|
| ![The fund builder with a rule and limits](docs/images/build.jpg) | ![A fund with waiting orders, limits and receipts](docs/images/receipts.jpg) |

Both pictures come from the local test stand.

A fund counts on a part of the USDC in your wallet. Its rules look at the market once a minute while the US exchange is open and write orders within the limits. Its books change only when CoW Protocol reports a filled order. Each receipt contains the hash of the one before it, so an edited or missing entry breaks the chain. On your own server you can recompute it without our code:

```sh
node examples/verify-chain.mjs data/merovant.db FUND_ID
```

## The token block

The home page has a block for MRVT, the project's own token. It launched on 27 December 2026 through [Pons](https://ponsfamily.com/) v3 on Robinhood Chain, a different network from the stocks. You do not need it for anything else here.

`0xc8a35799AC1d97de0cDbd4712E465d77707d21E6`

[`server/coin.mjs`](server/coin.mjs) reads the price and the curve from the chain. [`public/coin.js`](public/coin.js) builds each purchase, sale and burn in the browser, and your wallet sends it. Every trade pays 4%: 1% to Pons and the creator, and a 3% creator tax. Burned tokens are gone and you get nothing for them. Buying on merovant.sbs is closed where the Pons terms close it, the EU and the UK included. Pons has published no audit of its contracts, and the token can lose all its value.

## In numbers

| | | Check it |
|---|---|---|
| Tests | 285, all passing | `npm test` |
| Server code covered by tests | 99% of lines, 91% of branches | `npm run coverage` |
| Known vulnerabilities in dependencies | 0 on 24 December 2026 | `npm audit --omit=dev` |
| Direct dependencies | 5: Express, ethers, MCP SDK, Zod, Claude SDK | [`package.json`](package.json) |
| Server code | about 3,000 lines, no build step | [`server/`](server) |
| A whole sale on a copy of Ethereum | 9 of 9 steps on 24 December 2026 | [docs/PROOF.md](docs/PROOF.md#a-whole-sale) |
| Live site against Ethereum and CoW Protocol | 9 of 9 checks on 24 December 2026 | [docs/PROOF.md](docs/PROOF.md) |
| MCP tools | 32 without a key, 47 with every permission | [docs/MCP.md](docs/MCP.md) |
| Rules and limits | 6 kinds of rules, 5 limits | [`server/config.mjs`](server/config.mjs) |
| Stocks | 40 large US companies, 39 of them as tokens | [`server/wall.mjs`](server/wall.mjs), [`server/tokens.mjs`](server/tokens.mjs) |

**What has not been done yet.** We have no confirmed real purchase made with this code. The transactions of the token block were built in a browser with a stand-in wallet and simulated on the live network, not sent. A whole sale ran on a local copy of Ethereum with made-up money. The chat was tested with a stand-in for the model, not with Claude itself. Real orders on merovant.sbs have been open to every wallet since 25 December 2026, except in countries where the issuer does not allow these tokens. Signatures were checked against CoW Protocol's test network and its contract on Ethereum, quotes against the live service. There has been no external audit.

## Run it yourself

You need [Node.js 24](https://nodejs.org/) or newer and [Git](https://git-scm.com/).

```sh
git clone https://github.com/Merovant/Merovant.git
cd Merovant
npm ci --ignore-scripts
npm start
```

Open http://127.0.0.1:48163. Type the number, not `localhost`: the server answers only to this exact address. The first start downloads recent quotes from Yahoo Finance. Without a connection it starts anyway, shows no saved quotes and tries again on the next start. On Windows you can double-click `Start.cmd` instead. It still needs Node.js.

Prices work at once. Orders stay off until you set `TOKEN_TRADING`. Read [who may hold these tokens](docs/QUOTES.md#before-you-switch-real-orders-on) first, and start with your own wallet only. To put it on your own domain, read [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md).

## Connect an agent

1. Connect your wallet, open the MCP page, create a key and choose what it may do: read, manage, orders.
2. Connect your client. For Claude Code:

   ```sh
   claude mcp add --transport http merovant https://merovant.sbs/mcp --header "Authorization: Bearer YOUR_KEY"
   ```

3. Give it the [skill](public/skill/merovant/SKILL.md), a short handbook on limits, refusals and when to ask you first.
4. Say: *Use Merovant. Start with start_here and tell me what you can do.*

The folder [`cli/`](cli) holds a small command-line package that writes these settings for Claude Code, Cursor, VS Code and Codex, and shows quotes in the terminal: `node cli/merovant.mjs --help`. It is not published on npm yet, so run it from your clone.

An agent can write orders for a fund only if its owner added the rule "Let your AI agent write orders". Settings for other clients are on the MCP page and in [docs/MCP.md](docs/MCP.md).

## Or just talk to it

![The chat after an order was written, with a link to sign it](docs/images/chat.jpg)

With an `ANTHROPIC_API_KEY` on the server, the MCP page has a chat with Claude. It reads prices, your wallet and your funds through the same tools and writes orders for you to sign. `node cli/merovant.mjs chat` is the same in a terminal, with your own agent key and its permissions. The operator pays for the answers and caps them per person and per day. In this picture a stand-in answers instead of the model.

## Security

- Only your wallet can sign, send or cancel an order. The browser compares the order text with what you chose before your wallet sees it. The allowance covers the exact amount.
- An agent cannot resume or close a fund, loosen a limit or drop a stop loss.
- Agent keys and session cookies are stored only as SHA-256 digests. A key is shown once.
- Wallet sign-in is a text message with a one-time code and moves nothing.
- The browser is told to load nothing from other sites.

The full list, the known limits and how to report a problem are in [SECURITY.md](SECURITY.md).

## License

The code is under the [MIT license](LICENSE). Fonts, market data and company names have their own terms, listed in [THIRD-PARTY.md](THIRD-PARTY.md). Tokens can lose all their value. Nothing here is investment advice.
