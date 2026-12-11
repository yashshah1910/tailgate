import { Hono } from 'hono'
import { rateLimit } from '../rate-limit'
import { weekRange } from '../scoring'
import type { AppEnv } from '../session'

/** The Android app's package, for the intent link that opens it. */
const ANDROID_PACKAGE = 'app.tailgate.seeker'
const CODE = /^[A-Z0-9]{6}$/

export const invite = new Hono<AppEnv>()
// Its own allowance: a group chat opening the same invite shouldn't use up sign-in's.
invite.use('*', rateLimit('PAGE_LIMITER', { by: 'ip' }))

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)
}

// The app's gameday look: a ticket on grey, the code on a scoreboard.
const STYLE = `body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#E6E8EC;color:#1A1C22;font:16px/1.5 system-ui,sans-serif}
main{width:min(22rem,calc(100% - 2rem));background:#fff;border-radius:16px;border-left:8px solid #2D2AE0;padding:1.75rem;box-sizing:border-box}
h1{font-size:.95rem;color:#2D2AE0;margin:0 0 1rem;font-weight:800}
.crew{font-size:2.2rem;font-weight:900;line-height:1.1;margin:0 0 .5rem;color:#1A1C22}p{color:#5E6472;margin:.5rem 0}
.btn{display:block;margin:1.5rem 0 1rem;padding:1rem;border-radius:12px;background:#2D2AE0;color:#fff;font-weight:800;text-align:center;text-decoration:none}
.code{display:block;margin:.5rem 0 0;padding:.6rem;border-radius:10px;background:#15171D;color:#FFB020;font-size:1.6rem;font-weight:900;letter-spacing:.3em;text-align:center}
.small{font-size:.85rem}
.brag{margin:0 0 1.25rem;padding:1rem;border-radius:12px;background:#15171D;color:#F2F3F5}
.brag b{display:block;font-size:2.4rem;line-height:1.1;font-weight:900}.up{color:#3DDC97}.down{color:#FF6B5E}
.brag span{color:#8B91A0;font-size:.9rem}`

const ID = /^[a-f0-9]{12}$/

function weekOf(start: number) {
  return new Date(start).toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

function ordinal(n: number) {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

function pct(v: number) {
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`
}

/**
 * A plain https page for a crew invite, because chat apps only make https links tappable.
 * It names the crew and opens the app with the code filled in. No sign-in, no tracking.
 */
invite.get('/:code', async (c) => {
  const code = c.req.param('code').toUpperCase()
  const crew = CODE.test(code)
    ? await c.env.DB.prepare(
        `SELECT c.id, c.name, (SELECT COUNT(*) FROM crew_members WHERE crew_id = c.id AND scouted_by IS NULL) AS members
         FROM crews c WHERE c.invite_code = ? AND c.is_demo = 0`,
      )
        .bind(code)
        .first<{ id: string; name: string; members: number }>()
    : null
  // A week someone in this crew chose to share: only their own snapshot, never anyone else's.
  const bragId = c.req.query('s') ?? ''
  const brag =
    crew && ID.test(bragId)
      ? await c.env.DB.prepare(
          'SELECT name, roi_pct, rank, of_n, best_symbol, best_pct, week_start FROM brags WHERE id = ? AND crew_id = ?',
        )
          .bind(bragId, crew.id)
          .first<{
            name: string
            roi_pct: number
            rank: number | null
            of_n: number
            best_symbol: string | null
            best_pct: number | null
            week_start: number
          }>()
      : null
  const place = brag?.rank ? `${ordinal(brag.rank)} of ${brag.of_n}` : null
  // A link shared last week still says which week it was about.
  const when = brag ? (brag.week_start === weekRange(Date.now()).start ? 'this week' : `the week of ${weekOf(brag.week_start)}`) : ''
  const headline = brag
    ? `${brag.name} ${when === 'this week' ? 'is' : 'was'} ${pct(brag.roi_pct)} ${when}${place ? `, ${place} in ${crew!.name}` : ''}`
    : null

  const title = crew ? `Join ${escapeHtml(crew.name)} on Tailgate` : 'Tailgate invite'
  const appLink = `intent://crews?code=${code}#Intent;scheme=tailgate;package=${ANDROID_PACKAGE};end`
  // Only a web link: anything else set here would be a script on the page.
  const install = (c.env.INSTALL_URL ?? '').trim()
  const installUrl = /^https:\/\//.test(install) ? install : null
  const bragBlock = brag
    ? `<div class="brag"><span>${escapeHtml(brag.name)}, ${when}</span>
       <b class="${brag.roi_pct >= 0 ? 'up' : 'down'}">${pct(brag.roi_pct)}</b>
       <span>${[place, brag.best_symbol && brag.best_pct != null ? `best call ${escapeHtml(brag.best_symbol)} ${pct(brag.best_pct)}` : null].filter(Boolean).join(', ')}. Real on-chain trades, priced by CoinGecko.</span></div>`
    : ''
  const body = crew
    ? `${bragBlock}<p class="crew">${escapeHtml(crew.name)}</p>
       <p>${crew.members} ${crew.members === 1 ? 'athlete' : 'athletes'} trading together. Their real trades, straight from the chain.</p>
       <a class="btn" href="${appLink}">Open in Tailgate</a>
       <p class="small">No app yet? ${
         installUrl
           ? `<a href="${escapeHtml(installUrl)}">Install Tailgate</a>`
           : 'Tailgate is for Seeker and Android phones: ask whoever sent this for the app'
       }, then enter this code in Crews:</p>
       <span class="code">${code}</span>`
    : `<p>This invite code isn't valid any more. Ask your friend for a new one.</p>`

  c.header('Cache-Control', 'no-store')
  c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
  return c.html(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<meta property="og:site_name" content="Tailgate"><meta property="og:title" content="${headline ? escapeHtml(headline) : title}">
<meta property="og:description" content="${crew ? `Think you can beat them? Join ${escapeHtml(crew.name)} on Tailgate with code ${code}: real trades, straight from the chain.` : 'Social trading for Solana Seeker phones.'}">
<meta name="twitter:card" content="summary"><style>${STYLE}</style></head>
<body><main><h1>Tailgate</h1>${body}</main></body></html>`,
    crew ? 200 : 404,
  )
})
