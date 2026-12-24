// Contracts on Ethereum mainnet. An address here is a claim, not a proof: swap.mjs checks each token on chain before the first quote.
export const CHAIN=1
export const USDC='0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
// KyberSwap router. Every prepared transaction must go here and nowhere else.
export const ROUTER='0x6131b5fae19ea4f9d964eac0408e4408b66337b5'
// All Ondo stock tokens are proxies that point at this one beacon. A copycat token with the same name does not.
// CoW Protocol: the exchange contract, and the only contract a wallet is ever asked to give an allowance to.
export const SETTLEMENT='0x9008D19f58AAbD9eD0D60971565AA8510560ab41',RELAYER='0xC92E8bdf79f0507f65a392b0ab4667716BFE0110'
export const MULTICALL='0xcA11bde05977b3631167028862bE2a173976CA11'
export const BEACON='0x985462c9aa4d6c3ad59ae6e1e9c0c11347ed1598'
// Ondo posts the price of every token here. Its own mint contract uses it as a sanity check.
export const POSTED='0x914d5cb27cb30e80bde8215ff577ed63eb986b79'
// Ondo stock tokens for the stocks on our wall. Morgan Stanley has none.
export const TOKENS={
 NVDA:'0x2d1f7226bd1f780af6b9a49dcc0ae00e8df4bdee', AAPL:'0x14c3abf95cb9c93a8b82c1cdcb76d72cb87b2d4c',
 MSFT:'0xb812837b81a3a6b81d7cd74cfb19a7f2784555e5', AVGO:'0x0d54d4279b9e8c54cd8547c2c75a8ee81a0bcae8',
 ORCL:'0x8a23c6baadb88512b30475c83df6a63881e33e1e', AMD:'0x0c1f3412a44ff99e40bf14e06e5ea321ae7b3938',
 CRM:'0x55720ef5b023fd043ae5f8d2e526030207978950', PLTR:'0x0c666485b02f7a87d21add7aeb9f5e64975aa490',
 INTC:'0xfda09936dbd717368de0835ba441d9e62069d36f', IBM:'0x25d3f236b2d61656eebdea86ac6d42168e340011',
 AMZN:'0xbb8774fb97436d23d74c1b882e8e9a69322cfd31', GOOGL:'0xba47214edd2bb43099611b208f75e4b42fdcfedc',
 META:'0x59644165402b611b350645555b50afb581c71eb2', NFLX:'0x032dec3372f25c41ea8054b4987a7c4832cdb338',
 UBER:'0x5bcd8195e3ef58f677aef9ebc276b5087c027050', SHOP:'0x908266c1192628371cff7ad2f5eba4de061a0ac5',
 JPM:'0x03c1ec4ca9dbb168e6db0def827c085999cbffaf', BAC:'0x576e9ca70e3a040c00d8139b0665a2b7b7b64844',
 GS:'0xdb57d9c14e357fc01e49035a808779df41e9b4e2', V:'0xac37c20c1d0e5285035e056101a64e263ff94a41',
 MA:'0xa29dc2102dfc2a0a4a5dcb84af984315567c9858', BLK:'0x7a0f89c1606f71499950aa2590d547c3975b728e',
 COIN:'0xf042cfa86cf1d598a75bdb55c3507a1f39f9493b', TSLA:'0xf6b1117ec07684d3958cad8beb1b302bfd21103f',
 WMT:'0x82106347ddbb23ce44cf4ce4053ef1adf8b9323b', COST:'0x0c8276e4fec072cf7854be69c70f7773d1610857',
 KO:'0x74a03d741226f738098c35da8188e57aca50d146', MCD:'0x4c82c8cd9a218612dce60b156b73a36705645e3b',
 NKE:'0xd8e26fcc879b30cb0a0b543925a2b3500f074d81', DIS:'0xc3d93b45249e8e06cfeb01d25a96337e8893265d',
 LLY:'0xf192957ae52db3eb088654403cc2eded014ae556', JNJ:'0xdd0e1e6162666a210905ffe8d368661b313c00e9',
 UNH:'0x075756f3b6381a79633438faa8964946bf40163d', PFE:'0x06954faa913fa14c28eb1b2e459594f22f33f3de',
 XOM:'0xf05ad9840924ea6f977ebccb3b1da87e31dcd0b4', CVX:'0x8f3e41b378ae010c46d255f36bfc1d303b52dceb',
 CAT:'0xf719b02079e0faa5450392da2d3e11a1e5b0eadb', BA:'0x57270d35a840bc5c094da6fbeca033fb71ea6ab0',
 GE:'0xd904bcf89b7cedf5c89f9df7e829191d695f847e'
}
