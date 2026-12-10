import { Hono } from 'hono'
import { rateLimit } from '../rate-limit'
import type { AppEnv } from '../session'

/** The Android app's package, for the intent link that opens it. */
const ANDROID_PACKAGE = 'app.tailgate.seeker'
const CODE = /^[A-Z0-9]{6}$/

export const invite = new Hono<AppEnv>()
invite.use('*', rateLimit('AUTH_LIMITER'))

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
.small{font-size:.85rem}`

/**
 * A plain https page for a crew invite, because chat apps only make https links tappable.
 * It names the crew and opens the app with the code filled in. No sign-in, no tracking.
 */
invite.get('/:code', async (c) => {
  const code = c.req.param('code').toUpperCase()
  const crew = CODE.test(code)
    ? await c.env.DB.prepare(
        `SELECT c.name, (SELECT COUNT(*) FROM crew_members WHERE crew_id = c.id) AS members
         FROM crews c WHERE c.invite_code = ? AND c.is_demo = 0`,
      )
        .bind(code)
        .first<{ name: string; members: number }>()
    : null

  const title = crew ? `Join ${escapeHtml(crew.name)} on Tailgate` : 'Tailgate invite'
  const appLink = `intent://crews?code=${code}#Intent;scheme=tailgate;package=${ANDROID_PACKAGE};end`
  const body = crew
    ? `<p class="crew">${escapeHtml(crew.name)}</p>
       <p>${crew.members} ${crew.members === 1 ? 'athlete' : 'athletes'} trading together. Their real trades, straight from the chain.</p>
       <a class="btn" href="${appLink}">Open in Tailgate</a>
       <p class="small">No app yet? Install Tailgate, then enter this code in Crews:</p>
       <span class="code">${code}</span>`
    : `<p>This invite code isn't valid any more. Ask your friend for a new one.</p>`

  c.header('Cache-Control', 'no-store')
  c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
  return c.html(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title><style>${STYLE}</style></head>
<body><main><h1>Tailgate</h1>${body}</main></body></html>`,
    crew ? 200 : 404,
  )
})
