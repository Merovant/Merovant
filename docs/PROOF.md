# Does it work? Check it yourself

This page lists what was checked, how, and what was not. Every check here can be repeated by anyone.

| What | Result | Repeat it |
|---|---|---|
| Tests, no network needed | 246 of 246 pass | `npm test` |
| Server code covered by tests | 99% of lines, 91% of branches | `npm run coverage` |
| A whole sale between two wallets on a copy of Ethereum | 9 of 9 steps, below | `npm ci --ignore-scripts`, then `cd proof && npm ci --ignore-scripts && npm run sale` |
| Known vulnerabilities in dependencies | 0 | `npm audit --omit=dev` |
| The live site against Ethereum and CoW Protocol | 9 of 9, below | `npm run prove -- https://merovant.sbs` |
| Tokens with a live price | 39 of 39 on 24 December 2026, 33 of them within 1% of the fair price, median gap 0.54% | `curl https://merovant.sbs/api/v1/tokens/radar` |

GitHub runs all but the last itself. [CI](../../../actions/workflows/ci.yml) tests every change on Linux and Windows. [Live proof](../../../actions/workflows/live.yml) asks the running site and repeats the sale on every change and every Monday, and prints fresh copies of the tables below on its run page.

## A whole sale

One person buys and another sells, from the first word of an agent to tokens in the wallet. It runs on a local copy of Ethereum, taken from the real network minutes before. 2026-12-24 18:23 UTC, 9 of 9 steps passed.

| | Step | What happened |
|---|---|---|
| ✅ | Two people sign in with their own wallets | Copy of Ethereum at block 26701992. The buyer holds 1000.00 USDC, the seller 2.000000 NVDAon |
| ✅ | The agent of the buyer writes an order over MCP | buy NVDAon for 100 USDC. Status: proposed. Nothing was sent |
| ✅ | Nobody else can touch that order | A stranger gets 404 |
| ✅ | The buyer checks the price, allows the exact amount and signs | Allowance 100.00 USDC, not a cent more. A signature of another wallet was refused. Status: open |
| ✅ | The seller offers the same stock on the site and signs | sell 0.708265 NVDAon for at least 97.82 USDC. Status: open |
| ✅ | The contract refuses to cheat either side | Half the tokens for the same money: "GPv2: limit price not respected". With another receiver the signature is no longer that of the buyer: "ERC20: transfer amount exceeds allowance" |
| ✅ | The contract swaps the tokens | One transaction to 0x9008D19f58AAbD9eD0D60971565AA8510560ab41. Sent a second time: "GPv2: order filled" |
| ✅ | Both wallets hold exactly what was signed | Buyer: 900.00 USDC and 0.708265 NVDAon. Seller: 100.00 USDC and 1.291735 NVDAon. The server and the solver kept nothing |
| ✅ | The site and the agent report the sale | Status: filled, bought 0.708265 NVDAon. The portfolio shows NVDAon |

What is real here: the site and its server, the signatures, the quote from CoW Protocol, and the contracts of CoW Protocol, USDC and Ondo with their real code. What is not: the money, which the copy hands out for free, and the solver. On the real network a professional trader matches the orders. Here [`proof/chain.mjs`](../proof/chain.mjs) does it, after adding itself to the list of allowed solvers on the copy. So this proves the orders, the signatures and the settlement. It does not prove that a real solver would take the order at that moment.

## The live site, asked from outside

2026-12-24 12:00 UTC. 9 of 9 checks passed. Nothing was bought, signed for a trade or sent.

| | Check | Answer |
|---|---|---|
| ✅ | The site opens and the server is healthy | Rule check on time |
| ✅ | An AI client connects without a key and gets reading tools only | Version 4.0.0, 10 tools |
| ✅ | The market answers for all 40 stocks | 40 stocks, session of 2026-12-23 |
| ✅ | The token contract on Ethereum is the one the site names | 39 tokens listed. 0x2D1F7226Bd1F780AF6B9A49DCC0aE00E8Df4bDEE calls itself NVDAon |
| ✅ | A token price arrives with a fair price and a verdict | 100 USDC buys 0.70644 NVDAon at $141.56, fair $139.93, verdict warn |
| ✅ | CoW Protocol, asked directly, names nearly the same price | $141.23 there, $141.56 here, 0.23% apart |
| ✅ | The text a wallet signs is the one the CoW contract expects | Signing domain and spender match 0x9008D19f58AAbD9eD0D60971565AA8510560ab41 |
| ✅ | A wallet signs in, and its signature works only once | With a throwaway wallet that holds nothing |
| ✅ | Nobody without a wallet can start a fund, and a wrong agent key is refused | Both answered 401 |

The price check does not trust the server: [`scripts/prove.mjs`](../scripts/prove.mjs) asks CoW Protocol for the same amount itself and compares. The signing check reads the domain and the spender from the settlement contract on Ethereum, so the text your wallet shows is one CoW Protocol accepts.

## From a rule to your signature

These pictures come from a local test stand with live prices and a throwaway wallet. The stand can't send an order.

| 1. Write rules and limits | 2. The rule writes orders with reasons |
|---|---|
| ![Fund builder](images/build.jpg) | ![Fund with orders that wait](images/receipts.jpg) |
| **3. They wait for you in Portfolio** | **4. You see a fresh price before the wallet opens** |
| ![Portfolio with waiting orders](images/orders.jpg) | ![Order check with amount, minimum, fair price and the Continue in the wallet button](images/sign.jpg) |

## Where to look for a promise

| Promise | Test |
|---|---|
| An agent can't sign, send or cancel | `test/desk.test.mjs`, `test/swap.test.mjs` |
| An agent can't loosen a limit or drop a stop loss | `test/mcp.test.mjs` |
| A fund's books change only after a filled order | `test/engine.test.mjs`, `test/desk.test.mjs` |
| A retry never writes a second order | `test/desk.test.mjs` |
| A changed order text is refused | `test/desk.test.mjs` |
| Nobody sees another person's fund | `test/api.test.mjs` |
| The chat has only the rights of the person or key, and its limits hold | `test/chat.test.mjs` |
| An edited receipt is found | `test/api.test.mjs`, `examples/verify-chain.mjs` |

## What is not proven

- **No real purchase has been made with this code.** The sale above ran on a copy of Ethereum with made-up money.
- The chat was tested with a stand-in for the model. Rights, limits and orders are the real code, the quality of Claude's answers was not measured.
- Orders on merovant.sbs have been open to every wallet since 25 December 2026, except in countries where the issuer does not allow these tokens. No order has been filled there at the time of writing.
- There has been no external audit.
- Phone wallets, Safari and Firefox were not tested.
