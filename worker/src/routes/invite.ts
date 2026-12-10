import { Hono } from "hono";
import { rateLimit } from "../rate-limit";
import type { AppEnv } from "../session";

/** The Android app's package, for the intent link that opens it. */
const ANDROID_PACKAGE = "app.tailgate.seeker";
const CODE = /^[A-Z0-9]{6}$/;

export const invite = new Hono<AppEnv>();
invite.use("*", rateLimit("AUTH_LIMITER"));

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/**
 * A plain https page for a crew invite, because chat apps only make https links tappable.
 * It names the crew and opens the app with the code filled in. No sign-in, no tracking.
 */
invite.get("/:code", async (c) => {
  const code = c.req.param("code").toUpperCase();
  const crew = CODE.test(code)
    ? await c.env.DB.prepare(
        `SELECT c.name, (SELECT COUNT(*) FROM crew_members WHERE crew_id = c.id) AS members
         FROM crews c WHERE c.invite_code = ? AND c.is_demo = 0`,
      )
        .bind(code)
        .first<{ name: string; members: number }>()
    : null;

  const title = crew
    ? `Join ${escapeHtml(crew.name)} on Tailgate`
    : "Tailgate invite";
  const appLink = `intent://crews?code=${code}#Intent;scheme=tailgate;package=${ANDROID_PACKAGE};end`;
  const body = crew
    ? `<p class="crew">${escapeHtml(crew.name)}</p>
       <p>${crew.members} ${crew.members === 1 ? "athlete" : "athletes"} trading together. Their real trades, straight from the chain.</p>
       <a class="btn" href="${appLink}">Open in Tailgate</a>
       <p class="small">No app yet? Install Tailgate, then enter code <b>${code}</b> in Crews.</p>`
    : `<p>This invite code isn't valid any more. Ask your friend for a new one.</p>`;

  c.header("Cache-Control", "no-store");
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'",
  );
  return c.html(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0A0F1E;color:#EEF1F7;font:16px/1.5 system-ui,sans-serif}
main{max-width:22rem;padding:2rem;text-align:center}h1{font-size:1rem;color:#FFC93C;letter-spacing:.04em;margin:0 0 1rem}
.crew{font-size:2.2rem;font-weight:800;margin:.2rem 0}p{color:#8A93AB}.btn{display:block;margin:1.5rem 0;padding:1rem;border-radius:999px;background:#FFC93C;color:#0A0F1E;font-weight:700;text-decoration:none}
.small{font-size:.85rem}b{color:#EEF1F7;letter-spacing:.2em}</style></head>
<body><main><h1>Tailgate</h1>${body}</main></body></html>`,
    crew ? 200 : 404,
  );
});
