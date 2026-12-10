// A stand-in Solana RPC for local smoke tests: every wallet holds no tokens and no .skr name.
// Usage: node scripts/mock-rpc.mjs  (listens on :8899), then run `wrangler dev` with
// --var SOLANA_RPC_URL:http://localhost:8899
import { createServer } from 'node:http'

createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const { id, method } = JSON.parse(body || '{}')
    const value = method === 'getTokenAccountsByOwner' || method === 'getMultipleAccounts' ? [] : null
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value } }))
  })
}).listen(8899, () => console.log('mock RPC on http://localhost:8899'))
