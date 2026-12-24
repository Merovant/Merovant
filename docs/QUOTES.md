# Token quotes and orders

![The share, the fair price, the price you would get and the public pools for IBMon on one ruler](images/quote.jpg)

Some US stocks exist as tokens on Ethereum. NVDAon by [Ondo](https://docs.ondo.finance/) follows NVIDIA, TSLAon follows Tesla. Merovant shows what such a token costs right now, whether that price is fair, and lets you buy or sell it with a signature if the operator allows it.

| File | Job |
|---|---|
| [`server/swap.mjs`](../server/swap.mjs) | Quotes and fair prices |
| [`server/desk.mjs`](../server/desk.mjs) | Orders from proposal to fill |
| [`server/cow.mjs`](../server/cow.mjs) | The order text and CoW Protocol |
| [`server/tokens.mjs`](../server/tokens.mjs) | Contract addresses |
| [`public/orders.js`](../public/orders.js) | Review, wallet, portfolio |

## The prices

| Price | Where it comes from |
|---|---|
| **The share** | Last one-minute price from Yahoo Finance, before and after hours included |
| **The fair token price** | Share price × shares inside one token |
| **Your price** | What solvers on [CoW Protocol](https://docs.cow.fi/) offer for your exact amount |
| **The public pools** | The best route found by the KyberSwap router, for comparison |

If no solver answers, the pool price takes the first place. You can read it, but not order until a solver answers.

Dividends are not paid out. They stay inside the token, so one token slowly stands for more than one share. On 23 December 2026 one NVDAon held 1.0027 shares and one IBMon 1.0266.

We work that number out ourselves. Ondo posts prices to a contract on Ethereum at any hour. The server takes the newest post that came while the share traded and divides it by the share price of that minute:

```text
shares per token = price posted by Ondo ÷ share price in that minute
fair price       = share price now × shares per token
```

If no post from the last three days fits a trading minute, the middle of at least three posts that agree within 3% gives an **estimate**. The page calls it that, and the verdict is never better than a warning. If that fails too, Ondo's own last price is used and marked with its age. When an older number does not fit the newest post, for example after a split, it is thrown away.

## The gap decides

| You lose against the fair price | Verdict | What happens |
|---|---|---|
| Up to 1% | `ok` | Close to fair |
| 1% to 5% | `warn` | You see how much you lose |
| Over 5% | `stop` | The server refuses to prepare an order at the market price |

A price more than 5% *too good* is refused as well, because one of the prices is probably wrong.

## From a quote to an order

```mermaid
sequenceDiagram
  participant A as Your agent
  participant S as Merovant server
  participant W as You and your wallet
  participant C as CoW Protocol
  A->>S: propose_order, with a reason
  Note over A,S: Or a rule of your fund, or you on the Trade page
  W->>S: Review the order
  S->>C: Price for this amount
  S-->>W: Price, verdict, the least you get
  W->>W: Allow the exact amount, once, for a small fee in ETH
  W->>S: Signed order
  S->>S: Is this the owner's signature under this exact text?
  S->>C: Signed order
  C-->>S: Open, filled, expired or cancelled
```

**You sign the terms.** An order is an EIP-712 text: which token goes out, which comes in, how much, the least you accept, until when, and your own address as the receiver. CoW Protocol fills it on those terms or not at all. Neither the server nor an agent can change it.

**Checked twice.** The server compares the signature with the text it wrote. Before that, the browser compares the text with what you chose: contract, tokens, amount, receiver, minimum. If anything differs, the wallet is not asked.

**Exact allowance.** The wallet allows what your open orders need together, never an unlimited sum. These tokens do not support free permits, so this step is a normal transaction.

**Now or at my price.** An order at the price of the moment lives 20 minutes and accepts 0.5% less than the quote. A limit order waits 1, 7 or 30 days. A limit more than 5% worse than fair is refused as a likely typing mistake.

**Lost answers.** An order is written to the database before it is sent. If the answer gets lost, the server looks the order up by its number. It never sends it a second time.

**Cancelling** takes a free signature, works from every country, and works while real orders are off.

**Real token.** The name, the decimals and the proxy beacon must match Ondo's. A copy with the same name points elsewhere and is refused.

## What an agent can do

With the `propose` permission it can read your holdings and orders, write an order, take back what it wrote and suggest cancelling an open order. Up to five proposals wait at once, each for 24 hours. Orders for a fund are counted by the limits of that fund instead. It cannot sign, send or cancel. The tools are listed in [MCP.md](MCP.md#permissions).

## Switches

Quotes are always on. Real orders are **off** until the operator starts the server with `TOKEN_TRADING=1`. No API key is needed: the server uses public Ethereum nodes and tries the next one when one is down. Put your own nodes in `ETH_RPC`, separated by commas.

## API

| Request | Answer |
|---|---|
| `GET /api/v1/tokens` | The 39 tokens, whether orders are on, and the rule for the visitor's country |
| `POST /api/v1/tokens/quote` `{symbol, side, amount}` | Prices and verdict |
| `GET /api/v1/tokens/radar` | The last measured price of each token next to its fair price |
| `GET /api/v1/desk` | Your orders |
| `GET /api/v1/desk/holdings` | Tokenized stocks, USDC and ETH in your wallet |
| `GET /api/v1/desk/orders/:id` | One order, freshly looked up |
| `POST /api/v1/desk/prepare` | The allowance if one is needed, and the text to sign |
| `POST /api/v1/desk/sign` `{id, signature}` | Sends the signed order |
| `POST /api/v1/desk/decline` `{id}` | Drops an order that was not signed |
| `POST /api/v1/desk/cancel` `{id, signature?}` | Without a signature the text to sign, with it the cancellation |

`amount` is a string: USDC when you buy, tokens when you sell. Everything under `desk` needs a signed-in wallet. Agent keys do not work there.

## Before you switch real orders on

- **Who may hold these tokens.** Ondo excludes US persons, Canada, Russia, Belarus and other places. In the EEA, the United Kingdom and some more countries only professional or qualified investors may hold them. Read [its rules](https://docs.ondo.finance/ondo-stocks/eligibility). Behind Cloudflare the server reads the visitor's country from `CF-IPCountry` and applies these rules. A public server without that header accepts no orders. A VPN can hide a country, so the site also asks for a confirmation.
- **Whether you need a licence.** Offering such orders to the public may be regulated where you are. Ask a lawyer.
- **CoW Protocol counts requests.** The free interface answers one quote at a time and about 1,000 requests an hour for the whole server. For many users, talk to CoW Protocol first.
- **Start with your own wallet.** Put its address in `TOKEN_TRADING`. Everyone else keeps seeing quotes and no way to buy.
- **What is not covered.** Your minimum protects you from a worse fill, not from a falling price. Smart contract wallets cannot sign yet. The code has not had an external audit, and no real purchase has been made with it yet.

## When many people ask at once

The same question within fifteen seconds is answered from memory, so a crowd on one stock costs one request. If the services are busy, a quote under a minute old is shown again and marked `late`. A late quote can be read, but an order always needs a fresh one, and a person about to sign goes to the front of the line. The server counts its requests to CoW Protocol: ordinary quotes stop first and then show the pool price, which cannot be signed, news about orders stops next, and sending or cancelling an order never stops. A `KYBER_KEY` raises the limit for pool prices.

## Nights and weekends

The exchange closes and the token keeps trading. The fair price is then the newest one known: the last share trade, or Ondo's own price if that is newer. An old price is marked as old and the verdict is never better than a warning.
