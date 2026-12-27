# Security

## Report a problem

Please report it privately: open the **Security** tab of this repository and choose **Report a vulnerability**. Do not open a public issue for it. Say what you did, what happened and what you expected. Do not include a real wallet key, seed phrase or agent key. Test on your own copy, not on other people's funds or keys.

## What is at stake

The server never holds money or a wallet key. But a person signs orders that this server prepared, and those move real money, so they are checked the hardest. A person's funds, agent keys, session and the honesty of the receipts need protection too.

## What protects it

| Risk | Protection | Where | Test |
|---|---|---|---|
| The database leaks | Session cookies and agent keys are random 256-bit values. Only their SHA-256 digests are stored | `server/store.mjs` | `security.test.mjs` |
| An agent goes too far | Permissions per key, a list of stocks chosen by the owner, limits checked by the server | `server/mcp.mjs`, `server/engine.mjs` | `mcp.test.mjs`, `engine.test.mjs` |
| An agent changes its own limits | It can only tighten them. It cannot drop a stop loss, resume or close a fund | `loosened` in `server/config.mjs` | `mcp.test.mjs` |
| A retry writes two orders | `requestId` is stored in the same transaction as the order, and a repeat returns the first answer | `server/runner.mjs` | `mcp.test.mjs` |
| Someone edits the history | Each receipt hashes the previous one. A script without the server's code recomputes the chain | `examples/verify-chain.mjs` | `api.test.mjs` |
| Another site acts for the visitor | Every POST to the API needs our own `Origin`. The cookie is `HttpOnly`, `SameSite=Strict`, and `Secure` on https | `server.mjs` | `hosted.test.mjs` |
| Script injection | Text from people is escaped. The content policy blocks outside code, inline `<script>` blocks and framing | `server.mjs` | `security.test.mjs` |
| Funds are guessed | A foreign fund and a missing one give the same 404 | `server/api.mjs` | `api.test.mjs` |
| A stolen wallet signature is reused | The message names the site and holds a one-time code that lives five minutes | `server.mjs` | `hosted.test.mjs` |
| Key guessing and overload | Rate limits per key, account and address, and 32 KB per request | `server/api.mjs`, `server/mcp.mjs` | `security.test.mjs` |
| Instructions hidden in a fund name | Agents are told to treat names and reasons as data. Hidden characters are rejected | `server/mcp.mjs` | `skill.test.mjs` |
| A prepared order is wrong or tampered with | The browser compares contract, tokens, amount, receiver and minimum with what the person chose, and the allowance too. The server accepts only the owner's signature under the exact text it wrote | `public/orders.js`, `server/desk.mjs` | `desk.test.mjs` |
| An order is sent twice | Written down before it is sent, and looked up by its number if the answer is lost | `server/desk.mjs` | `desk.test.mjs` |
| An order from a closed country | The country comes from Cloudflare. An unknown one is closed. Cancelling always works | `access` in `server/desk.mjs` | `desk.test.mjs` |
| A token trade goes to a wrong contract | The router, Permit2 and the network are fixed in the page, the pool comes from the server. The allowance covers the exact amount, and a trade below the minimum does not happen | `public/coin.js` | `coin.test.mjs` |
| Buying the token from a closed country | The country comes from Cloudflare. An unknown one is closed. Selling and burning always work | `coinAccess` in `server/coin.mjs` | `coin.test.mjs` |
| A copycat token | Name, decimals and proxy beacon are checked on chain | `server/swap.mjs` | `swap.test.mjs` |
| An order at an absurd price | Refused when the price or the limit is more than 5% worse than fair | `server/swap.mjs`, `server/desk.mjs` | `swap.test.mjs`, `desk.test.mjs` |
| An agent spends real money | It can only write a proposal. Signing, sending and cancelling take the owner's wallet, and agent keys do not open those routes | `server/mcp.mjs`, `server.mjs` | `desk.test.mjs`, `swap.test.mjs` |
| The chat goes too far or costs too much | It has the tools of an agent and no others, so it cannot sign. A key keeps its permissions there. Messages per wallet and dollars per day are capped, and the API key never leaves the server | `server/chat.mjs` | `chat.test.mjs` |
| A person pastes a private key into the chat | A message with 64 hex characters in a row is refused before it is sent. A seed phrase is not recognised | `server/chat.mjs` | `chat.test.mjs` |
| A dependency turns bad | Locked versions, install scripts off, `npm audit` on every change | `.github/` | CI |

SQL always uses bound parameters. Unexpected errors return a short message without internal details.

## What it does not protect from

- **The operator of a server.** Whoever runs the database could rebuild a whole chain from the first receipt. You notice only if you saved an earlier hash, which is why `verify-chain.mjs` accepts one.
- **A careless agent inside its limits.** Limits bound the damage, not the quality of decisions. The advice about hidden instructions is a request to the model, not a barrier.
- **An order you signed.** Once filled it cannot be undone. The checks cover its terms, not the future price or the token's issuer.
- **A bad idea from an agent.** Its reason may be wrong or influenced by something it read. Read the order, not only the reason.
- **A stop loss you did not sign.** Rules only write orders. If you do not look, nothing is sold.
- **Tokens moved by hand.** A fund knows only its own filled orders.
- **A hidden country.** A VPN can hide where a visitor is.
- **A dishonest operator.** On someone else's copy, read what your wallet shows before you sign.
- **A shared key.** Anyone who holds a key can use it until it expires or you revoke it.
- **Inline handlers.** The markup still uses `onclick` attributes, so the content policy allows them. Escaping is what stops an injected attribute.
- **Wrong quotes.** Prices come from one source, Yahoo Finance. Rules write no orders on quotes that are saved or older than 20 minutes, and a price far from the last close is ignored. A smaller error in a fresh price is not detected.

Smart contract wallets (ERC-1271) cannot sign in yet. The code has not had an external audit.
