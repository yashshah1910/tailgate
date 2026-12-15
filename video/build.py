"""Writes the Tailgate demo film: index.html plus one scene per beat in compositions/.

Run `python3 build.py`, then `npx hyperframes check` and `npx hyperframes render`.
The phone footage in assets/clips is the release APK on an Android emulator against the
live API, with the Fake Wallet (recorded 15 Dec 2026); it is not committed.
"""

import html
import json
from pathlib import Path

ROOT = Path(__file__).parent
W, H = 1920, 1080

BOARD = '#15171D'
TEXT = '#F2F3F5'
DIM = '#9AA0AE'
LAMP = '#FFB020'
ACCENT = '#2D2AE0'
UP = '#3DDC97'
DOWN = '#FF6B5E'

FONT_FACE = """
    @font-face { font-family: 'BSD'; src: url('assets/fonts/BigShouldersDisplay_900Black.ttf'); font-weight: 900; }
    @font-face { font-family: 'BSD XB'; src: url('assets/fonts/BigShouldersDisplay_800ExtraBold.ttf'); font-weight: 800; }
"""

# Phone geometry: the recordings are 1080x2424.
SCREEN_H = 930
SCREEN_W = round(SCREEN_H * 1080 / 2424)  # 414
BEZEL = 13
PHONE_LEFT, PHONE_TOP = 1250, (H - SCREEN_H - 2 * BEZEL) // 2

COMMON_CSS = f"""
    #root {{ position: absolute; inset: 0; font-family: 'Inter', sans-serif; color: {TEXT}; }}
    .num {{ position: absolute; right: 40px; top: -70px; font-family: 'BSD'; font-size: 560px; line-height: 1;
      color: #fff; opacity: 0.035; }}
    .txt {{ position: absolute; left: 130px; top: 0; width: 690px; height: {H}px; display: flex;
      flex-direction: column; justify-content: center; gap: 30px; }}
    .kicker {{ font-family: 'BSD XB'; font-size: 34px; letter-spacing: 0.04em; color: {LAMP}; }}
    .title {{ font-family: 'BSD'; font-size: 100px; line-height: 0.94; letter-spacing: -0.005em; }}
    .title .w {{ display: inline-block; margin-right: 0.22em; }}
    .lines {{ display: flex; flex-direction: column; gap: 22px; margin-top: 10px; }}
    .line {{ display: flex; gap: 20px; align-items: flex-start; font-size: 31px; line-height: 1.34; color: {DIM}; }}
    .line b {{ color: {TEXT}; font-weight: 700; }}
    .bar {{ flex: none; width: 6px; height: 34px; margin-top: 5px; border-radius: 3px; background: {ACCENT}; }}
    .phone {{ position: absolute; left: {PHONE_LEFT}px; top: {PHONE_TOP}px; width: {SCREEN_W + 2 * BEZEL}px;
      height: {SCREEN_H + 2 * BEZEL}px; padding: {BEZEL}px; border-radius: 58px; background: #06070A;
      box-shadow: 0 0 0 2px #2E3340, 0 50px 120px rgba(0, 0, 0, 0.55); }}
    .screen {{ position: relative; width: {SCREEN_W}px; height: {SCREEN_H}px; border-radius: 46px;
      overflow: hidden; background: #E6E8EC; }}
    .screen video {{ position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: cover; }}
    .callout {{ position: absolute; right: {W - PHONE_LEFT + 14}px; display: flex; align-items: center; gap: 0; }}
    .pill {{ display: flex; align-items: center; gap: 0; }}
    .pill span {{ background: {ACCENT}; color: #fff; font-weight: 700; font-size: 28px; padding: 12px 20px;
      border-radius: 14px; white-space: nowrap; box-shadow: 0 12px 30px rgba(45, 42, 224, 0.35); }}
    .pill i {{ display: block; width: 22px; height: 3px; background: {ACCENT}; }}
    .pill em {{ display: block; width: 14px; height: 14px; border-radius: 7px; background: {ACCENT};
      box-shadow: 0 0 0 5px rgba(45, 42, 224, 0.3); }}
"""


def esc(s):
    return html.escape(s, quote=False)


def words(s, cls='w'):
    return ''.join(f'<span class="{cls}">{esc(w)}</span>' for w in s.split())


def scene_file(sid, dur, body, script, extra_css=''):
    return f"""<template>
  <style>
{FONT_FACE}
{COMMON_CSS}
{extra_css}
  </style>
  <div id="root" data-composition-id="{sid}" data-width="{W}" data-height="{H}">
{body}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
{script}
    window.__timelines["{sid}"] = tl;
  </script>
</template>
"""


def text_in(prefix, n_lines, line_times, dur):
    """Kicker, per-word title and lines in; all out just before the scene ends."""
    out = dur - 0.42
    js = f"""
    tl.fromTo("#{prefix}-kicker", {{ opacity: 0, filter: "blur(8px)" }}, {{ opacity: 1, filter: "blur(0px)", duration: 0.2, ease: "power4.out" }}, 0.15);
    tl.fromTo("#{prefix}-title .w", {{ opacity: 0, filter: "blur(6px)" }}, {{ opacity: 1, filter: "blur(0px)", duration: 0.14, ease: "power4.out", stagger: 0.067 }}, 0.3);
"""
    for i, t in enumerate(line_times[:n_lines]):
        js += f"""    tl.fromTo("#{prefix}-l{i}", {{ opacity: 0, x: -18, filter: "blur(6px)" }}, {{ opacity: 1, x: 0, filter: "blur(0px)", duration: 0.5, ease: "expo.out" }}, {t});
    tl.fromTo("#{prefix}-l{i} .bar", {{ scaleY: 0 }}, {{ scaleY: 1, duration: 0.35, ease: "expo.out" }}, {t + 0.05});
"""
    js += f"""    tl.to("#{prefix}-txt > *", {{ opacity: 0, filter: "blur(8px)", duration: 0.22, ease: "power3.in", stagger: 0.03 }}, {out});
"""
    return js


def phone_scene(sid, num, kicker, title, lines, line_times, clips, callouts, enter=False, leave=False):
    dur = round(sum(c[1] for c in clips) + 0.4, 2)
    lines_html = '\n'.join(
        f'          <div class="line" id="{sid}-l{i}"><div class="bar"></div><div>{ln}</div></div>' for i, ln in enumerate(lines)
    )
    vids, t = [], 0.0
    for name, d, *rest in clips:
        media_start = rest[0] if rest else 0
        vids.append(
            f'        <video id="{sid}-v-{name}" class="clip" src="assets/clips/{name}.mp4" data-start="{t:.2f}" '
            f'data-duration="{d}" data-media-start="{media_start}" data-track-index="1" muted playsinline></video>'
        )
        t += d
    # The last clip holds to the scene's end.
    last = vids[-1]
    vids[-1] = last.replace(f'data-duration="{clips[-1][1]}"', f'data-duration="{round(clips[-1][1] + 0.4, 2)}"')
    co_html, co_js = [], ''
    for i, (text, start, d, y) in enumerate(callouts):
        co_html.append(
            f'    <div id="{sid}-c{i}" class="clip callout" data-start="{start}" data-duration="{d}" data-track-index="2" '
            f'style="top: {PHONE_TOP + BEZEL + y - 24}px"><div class="pill"><span>{esc(text)}</span><i></i><em></em></div></div>'
        )
        co_js += f"""    tl.fromTo("#{sid}-c{i} .pill", {{ opacity: 0, x: -30, filter: "blur(6px)" }}, {{ opacity: 1, x: 0, filter: "blur(0px)", duration: 0.45, ease: "expo.out" }}, {start + 0.02});
    tl.to("#{sid}-c{i} .pill", {{ opacity: 0, filter: "blur(6px)", duration: 0.18, ease: "power3.in" }}, {start + d - 0.24});
"""
    body = f"""    <div class="num" data-layout-ignore>{num}</div>
    <div id="{sid}-layer" class="clip" data-start="0" data-duration="{dur}" data-track-index="0" style="position:absolute; inset:0">
      <div class="txt" id="{sid}-txt">
        <div class="kicker" id="{sid}-kicker">{esc(kicker)}</div>
        <div class="title" id="{sid}-title">{words(title)}</div>
        <div class="lines">
{lines_html}
        </div>
      </div>
    </div>
    <div class="phone" id="{sid}-phone">
      <div class="screen">
{chr(10).join(vids)}
      </div>
    </div>
{chr(10).join(co_html)}"""
    js = text_in(sid, len(lines), line_times, dur) + co_js
    if enter:
        js += f"""    tl.fromTo("#{sid}-phone", {{ y: 140, opacity: 0, filter: "blur(10px)" }}, {{ y: 0, opacity: 1, filter: "blur(0px)", duration: 0.9, ease: "expo.out" }}, 0);
"""
    if leave:
        js += f"""    tl.to("#{sid}-phone", {{ y: 90, opacity: 0, filter: "blur(10px)", duration: 0.4, ease: "power3.in" }}, {dur - 0.45});
"""
    return sid, dur, scene_file(sid, dur, body, js)


def intro():
    sid, dur = 'intro', 11.6
    css = f"""
    .stage {{ position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }}
    .q {{ position: absolute; left: 0; right: 0; top: 400px; text-align: center; font-size: 64px; font-weight: 700; letter-spacing: -0.02em; }}
    .q .w {{ display: inline-block; margin-right: 0.26em; }}
    .q2 {{ top: 360px; }}
    .q2 .red {{ color: {DOWN}; }}
    .mark {{ font-family: 'BSD'; font-size: 300px; line-height: 0.9; letter-spacing: -0.01em; }}
    .mark span {{ display: inline-block; }}
    .tag {{ margin-top: 34px; font-size: 40px; color: {DIM}; }}
    .tag b {{ color: {TEXT}; }}
    .rule {{ width: 140px; height: 8px; border-radius: 4px; background: {LAMP}; margin-bottom: 40px; }}
"""
    body = f"""    <div id="intro-bug" class="clip" data-start="0" data-duration="6.7" data-track-index="1" style="position:absolute; left:0; right:0; top:250px; text-align:center; font-family:'BSD'; font-size:56px; color:{LAMP}">TAILGATE</div>
    <div id="intro-a" class="clip" data-start="0" data-duration="3.4" data-track-index="0" style="position:absolute; inset:0">
      <div class="q" id="intro-q1">{words("Friends who trade together share PnL screenshots.")}</div>
    </div>
    <div id="intro-b" class="clip" data-start="3.4" data-duration="3.3" data-track-index="0" style="position:absolute; inset:0">
      <div class="q q2" id="intro-q2">{words("Screenshots get edited.")}<br/><span class="red">{words("Losses quietly disappear.")}</span></div>
    </div>
    <div id="intro-c" class="clip" data-start="6.7" data-duration="4.9" data-track-index="0" style="position:absolute; inset:0">
      <div class="stage">
        <div class="rule" id="intro-rule"></div>
        <div class="mark" id="intro-mark">{''.join(f'<span>{c}</span>' for c in 'TAILGATE')}</div>
        <div class="tag" id="intro-tag"><b>Your crew's real trades,</b> read from the chain. Copy a move in one tap.</div>
      </div>
    </div>"""
    js = """
    tl.to("#intro-bug", { opacity: 0, duration: 0.25, ease: "power3.in" }, 6.4);
    tl.fromTo("#intro-q1 .w", { opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.14, ease: "power4.out", stagger: 0.07 }, 0.3);
    tl.to("#intro-q1", { opacity: 0, filter: "blur(10px)", duration: 0.2, ease: "power3.in" }, 3.12);
    tl.fromTo("#intro-q2 .w", { opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.14, ease: "power4.out", stagger: 0.09 }, 3.55);
    tl.to("#intro-q2", { opacity: 0, filter: "blur(10px)", duration: 0.2, ease: "power3.in" }, 6.42);
    tl.fromTo("#intro-rule", { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: "expo.out" }, 6.75);
    tl.fromTo("#intro-mark span", { opacity: 0.0, y: 60, filter: "blur(10px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.5, ease: "expo.out", stagger: 0.06 }, 6.8);
    tl.fromTo("#intro-tag", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.25, ease: "power4.out" }, 7.75);
    tl.fromTo("#intro-mark", { scale: 1 }, { scale: 1.04, duration: 4.4, ease: "none" }, 6.8);
    tl.to("#intro-c .stage", { opacity: 0, filter: "blur(10px)", duration: 0.25, ease: "power3.in" }, 11.3);
"""
    return sid, dur, scene_file(sid, dur, body, js, css)


ENDPOINTS = [
    ('Crew feed: every swap, captured', '/onchain/networks/solana/wallets/{address}/trades'),
    ('Trader card: lifetime PnL, best and worst calls', '/onchain/wallets/{address}/pnl'),
    ('Trader card: what they hold now', '/onchain/wallets/{address}/balances'),
    ('"Now +x%" and the league\'s live marks', '/onchain/simple/networks/solana/token_price/{addresses}'),
    ('Token names, symbols and logos', '/onchain/networks/solana/tokens/multi/{addresses}'),
    ('7-day chart on every token', '/onchain/networks/solana/tokens/{address}/ohlcv/hour'),
    ('Safety strip: trust score, authorities, holders', '/onchain/networks/solana/tokens/{address}/info'),
    ('Deepest pool and price-impact estimate', '/onchain/networks/solana/tokens/{address}/pools'),
    ('Pulse: trending on Solana', '/onchain/networks/solana/trending_pools'),
    ('Scout ideas: who is net buying today', '/onchain/networks/solana/pools/{pool}/trades'),
]


def coingecko():
    sid, dur = 'coingecko', 12.5
    css = f"""
    .head {{ position: absolute; left: 150px; top: 110px; width: 1620px; }}
    .head .kicker {{ margin-bottom: 18px; }}
    .head .title {{ font-size: 96px; }}
    .sub {{ margin-top: 18px; font-size: 31px; color: {DIM}; }}
    .grid {{ position: absolute; left: 150px; top: 430px; width: 1620px; display: grid;
      grid-template-columns: 1fr 1fr; column-gap: 40px; row-gap: 18px; }}
    .card {{ background: #1E2129; border: 1px solid #2A2E38; border-radius: 16px; padding: 18px 24px; }}
    .card .f {{ font-size: 27px; font-weight: 700; color: {TEXT}; }}
    .card .e {{ margin-top: 6px; font-family: 'JetBrains Mono', monospace; font-size: 21px; color: {UP}; }}
"""
    cards = '\n'.join(
        f'        <div class="card" id="cg-k{i}"><div class="f">{esc(f)}</div><div class="e">GET {esc(e)}</div></div>'
        for i, (f, e) in enumerate(ENDPOINTS)
    )
    body = f"""    <div class="num" data-layout-ignore>08</div>
    <div id="cg-layer" class="clip" data-start="0" data-duration="{dur}" data-track-index="0" style="position:absolute; inset:0">
      <div class="head" id="cg-head">
        <div class="kicker" id="cg-kicker">CoinGecko API</div>
        <div class="title" id="cg-title">{words("Every number is CoinGecko's")}</div>
        <div class="sub" id="cg-sub">Ten on-chain endpoints drive the app, called from a Cloudflare Worker: the key never ships in the APK.</div>
      </div>
      <div class="grid" id="cg-grid">
{cards}
      </div>
    </div>"""
    js = """
    tl.fromTo("#cg-kicker", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.2, ease: "power4.out" }, 0.15);
    tl.fromTo("#cg-title .w", { opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.14, ease: "power4.out", stagger: 0.067 }, 0.3);
    tl.fromTo("#cg-sub", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.25, ease: "power4.out" }, 1.1);
    tl.fromTo("#cg-grid .card", { opacity: 0, y: 26, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.5, ease: "expo.out", stagger: 0.42 }, 1.8);
    tl.fromTo("#cg-grid", { scale: 1 }, { scale: 1.025, transformOrigin: "50% 0%", duration: 10.5, ease: "none" }, 1.8);
    tl.to("#cg-layer > *", { opacity: 0, filter: "blur(10px)", duration: 0.25, ease: "power3.in" }, 12.15);
"""
    return sid, dur, scene_file(sid, dur, body, js, css)


SOLANA = [
    ('Mobile Wallet Adapter', 'Connect and Sign-in-with-Solana in one prompt; every tail signed in your wallet.'),
    ('Jupiter swaps', 'A live quote, signAndSendTransaction, then the server checks the swap on chain.'),
    ('Seeker Genesis Token', 'Verified on the server: one Seeker, one athlete, so the Seeker League can\'t be farmed.'),
    ('SKR kudos', 'Tip a crewmate 1 SKR for a good call: a real transfer with a memo, checked on chain.'),
    ('.skr names', 'Shown instead of addresses, and you can scout a trader by name.'),
    ('Built to be installed', 'Native Expo app from the Solana Mobile template, with background exit checks.'),
]


def solana():
    sid, dur = 'solana', 11
    css = f"""
    .head {{ position: absolute; left: 150px; top: 120px; }}
    .head .kicker {{ margin-bottom: 18px; color: {UP}; }}
    .grid {{ position: absolute; left: 150px; top: 380px; width: 1620px; display: grid;
      grid-template-columns: 1fr 1fr 1fr; gap: 28px; }}
    .card {{ background: #1E2129; border: 1px solid #2A2E38; border-radius: 18px; padding: 28px 30px; min-height: 250px; }}
    .card .f {{ font-family: 'BSD XB'; font-size: 46px; color: {TEXT}; }}
    .card .d {{ margin-top: 12px; font-size: 28px; line-height: 1.38; color: {DIM}; }}
    .card .tick {{ width: 48px; height: 6px; border-radius: 3px; background: {UP}; margin-bottom: 20px; }}
"""
    cards = '\n'.join(
        f'        <div class="card" id="sol-k{i}"><div class="tick"></div><div class="f">{esc(f)}</div><div class="d">{esc(d)}</div></div>'
        for i, (f, d) in enumerate(SOLANA)
    )
    body = f"""    <div class="num" data-layout-ignore>09</div>
    <div id="sol-layer" class="clip" data-start="0" data-duration="{dur}" data-track-index="0" style="position:absolute; inset:0">
      <div class="head">
        <div class="kicker" id="sol-kicker">Solana Mobile</div>
        <div class="title" id="sol-title">{words("Solana, end to end")}</div>
      </div>
      <div class="grid" id="sol-grid">
{cards}
      </div>
    </div>"""
    js = """
    tl.fromTo("#sol-kicker", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.2, ease: "power4.out" }, 0.15);
    tl.fromTo("#sol-title .w", { opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.14, ease: "power4.out", stagger: 0.067 }, 0.3);
    tl.fromTo("#sol-grid .card", { opacity: 0, y: 30, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.55, ease: "expo.out", stagger: 0.7 }, 1.0);
    tl.fromTo("#sol-grid .tick", { scaleX: 0 }, { scaleX: 1, duration: 0.4, ease: "expo.out", stagger: 0.7 }, 1.15);
    tl.fromTo("#sol-grid", { scale: 1 }, { scale: 1.025, duration: 9.6, ease: "none" }, 1.0);
    tl.to("#sol-layer > *", { opacity: 0, filter: "blur(10px)", duration: 0.25, ease: "power3.in" }, 10.65);
"""
    return sid, dur, scene_file(sid, dur, body, js, css)


def endcard():
    sid, dur = 'endcard', 8.5
    css = f"""
    .stage {{ position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }}
    .mark {{ font-family: 'BSD'; font-size: 230px; line-height: 0.9; }}
    .mark span {{ display: inline-block; }}
    .tag {{ margin-top: 22px; font-size: 38px; color: {DIM}; }}
    .cta {{ margin-top: 60px; display: flex; flex-direction: column; align-items: center; gap: 16px; }}
    .btn {{ background: {ACCENT}; color: #fff; font-family: 'BSD XB'; font-size: 48px; padding: 18px 46px; border-radius: 18px; }}
    .url {{ font-family: 'JetBrains Mono', monospace; font-size: 30px; color: {TEXT}; }}
    .credit {{ position: absolute; bottom: 70px; left: 0; right: 0; text-align: center; font-size: 30px; color: {DIM}; }}
"""
    body = f"""    <div id="end-layer" class="clip" data-start="0" data-duration="{dur}" data-track-index="0" style="position:absolute; inset:0">
      <div class="stage">
        <div class="mark" id="end-mark">{''.join(f'<span>{c}</span>' for c in 'TAILGATE')}</div>
        <div class="tag" id="end-tag">Copy your crew's trades. With receipts.</div>
        <div class="cta" id="end-cta">
          <div class="btn">Download the APK</div>
          <div class="url">github.com/yashshah1910/tailgate</div>
        </div>
      </div>
      <div class="credit" id="end-credit">Market data by CoinGecko API · Built for Solana Seeker</div>
    </div>"""
    js = """
    tl.fromTo("#end-mark span", { opacity: 0, y: 50, filter: "blur(10px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.5, ease: "expo.out", stagger: 0.06 }, 0.2);
    tl.fromTo("#end-tag", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.25, ease: "power4.out" }, 1.0);
    tl.fromTo("#end-cta", { opacity: 0, y: 20, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.5, ease: "expo.out" }, 1.6);
    tl.fromTo("#end-credit", { opacity: 0 }, { opacity: 1, duration: 0.4, ease: "power2.out" }, 2.2);
    tl.fromTo("#end-mark", { scale: 1 }, { scale: 1.035, duration: 8.3, ease: "none" }, 0.2);
"""
    return sid, dur, scene_file(sid, dur, body, js, css)


def build():
    scenes = [intro()]
    scenes.append(phone_scene(
        'signin', '01', 'Connect', 'Sign in with your wallet',
        ['<b>Mobile Wallet Adapter:</b> connect and Sign-in-with-Solana, one prompt.',
         'The server checks for a <b>Seeker Genesis Token</b>: one Seeker, one athlete.',
         'Recorded on an Android emulator with the Fake Wallet.'],
        [1.2, 3.4, 9.5],
        [('welcome', 4.6), ('wallet', 9), ('privacy', 5)],
        [('Sign in with Solana', 5.0, 4.4, 120), ('Tap Sign in', 8.4, 2.2, 300),
         ('Amounts or % only', 14.0, 4.4, 760)],
        enter=True))
    scenes.append(phone_scene(
        'scout', '02', 'Day one', 'Useful before your friends join',
        ['Scout traders who are <b>winning right now</b>, in one tap.',
         '<b>CoinGecko trending pools and pool trades</b> find today\'s net buyers.',
         '<b>Wallet PnL</b> keeps only the ones with real realized profit.'],
        [1.0, 3.6, 6.6],
        [('scout', 13), ('feed', 6)],
        [('From CoinGecko data', 1.4, 5.0, 330), ('Scout these 3', 2.4, 2.0, 430),
         ('Their real swaps', 13.4, 5.0, 520)]))
    scenes.append(phone_scene(
        'tail', '03', 'Tail', 'Copy a move with eyes open',
        ['<b>7-day chart</b> from CoinGecko OHLCV, the crew\'s entries marked.',
         '<b>Safety strip:</b> GeckoTerminal trust score, mint and freeze authority, holders.',
         'A <b>live Jupiter quote</b> you sign in your own wallet. No funds? Practise free.'],
        [1.0, 6.5, 12.0],
        [('token', 15), ('practise', 6.5)],
        [('CoinGecko OHLCV', 0.9, 4.6, 240), ('Safety checks', 8.0, 4.0, 420),
         ('Live Jupiter quote', 12.3, 3.0, 560), ('No money moved', 15.4, 5.6, 700)]))
    scenes.append(phone_scene(
        'paid', '04', 'Score', 'Did tailing pay?',
        ['Every copy scored <b>against the trader\'s own result</b>.',
         'Open positions marked to <b>CoinGecko\'s live price</b>.'],
        [0.9, 2.4],
        [('me', 6)],
        [('Yours vs. theirs', 1.2, 4.4, 640)]))
    scenes.append(phone_scene(
        'exit', '05', 'Exit', "Told when they're out",
        ['Sold half or more? That\'s an <b>exit</b>, checked against their balance on chain.',
         'With the app closed, Android <b>checks every 15 minutes</b> and notifies you.',
         'The buy and the sale become <b>one round trip</b>: in at one price, out at another.'],
        [1.0, 8.0, 14.0],
        [('whistle', 6), ('roundtrips', 9), ('alerts', 8.5)],
        [('The trader is out', 0.6, 5.0, 210), ('One round trip', 7.4, 5.4, 560),
         ('Exit alerts: on', 16.6, 6.2, 640)]))
    scenes.append(phone_scene(
        'league', '06', 'League', 'A table that resets every Monday',
        ['<b>Return on what each athlete put in</b> this week, CoinGecko-priced.',
         'The <b>Seeker League</b> ranks only Genesis Token holders: no side wallets.',
         '<b>Pulse:</b> what\'s trending on Solana right now.'],
        [1.0, 6.5, 12.4],
        [('league', 6), ('seekers', 6), ('pulse', 8)],
        [('This week', 0.8, 4.6, 300), ('Seeker League', 6.6, 4.8, 200), ('Trending now', 12.6, 6.6, 260)],
        leave=True))
    scenes.append(coingecko())
    scenes.append(solana())
    scenes.append(endcard())

    t = 0.0
    hosts = []
    for sid, dur, content in scenes:
        (ROOT / 'compositions' / f'{sid}.html').write_text(content)
        hosts.append(
            f'      <div id="{sid}" data-composition-id="{sid}" data-composition-src="compositions/{sid}.html" '
            f'data-start="{t:.2f}" data-duration="{dur}" data-track-index="0" data-track-kind="graphics" '
            f'data-width="{W}" data-height="{H}"></div>'
        )
        t += dur
    total = round(t, 2)
    index = f"""<!doctype html>
<html lang="en" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width={W}, height={H}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ margin: 0; width: {W}px; height: {H}px; overflow: hidden; background: {BOARD}; }}
      #ground {{ position: absolute; inset: 0; background:
        radial-gradient(900px 700px at 1460px 540px, rgba(45, 42, 224, 0.22), rgba(45, 42, 224, 0) 70%),
        repeating-linear-gradient(-58deg, rgba(255,255,255,0.022) 0 26px, rgba(255,255,255,0) 26px 70px),
        {BOARD}; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{total}" data-width="{W}" data-height="{H}">
      <div id="ground"></div>
{chr(10).join(hosts)}
      <audio id="bed" class="clip" src="assets/bgm/bed.mp3" data-start="0" data-duration="{total}" data-track-index="2"
        data-volume="0.8" data-fade-in="0.6" data-fade-out="3.5"></audio>
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      window.__timelines["main"] = gsap.timeline({{ paused: true }});
    </script>
  </body>
</html>
"""
    (ROOT / 'index.html').write_text(index)
    print('scenes', [(s[0], s[1]) for s in scenes], 'total', total)


if __name__ == '__main__':
    build()
