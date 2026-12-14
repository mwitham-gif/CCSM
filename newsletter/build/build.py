#!/usr/bin/env python3
"""Build the weekly "What's Happening in Santa Monica" email from one JSON file.

Usage:  python3 newsletter/build/build.py newsletter/build/weeks/2026-12-14.json [outdir]

Reads the week's items, writes the tracked email (whats_happening_sm_email.html),
adds that week's entries to newsletter/links.json (add only, never removes or
changes an entry), then runs the checks. Exit code 1 means a check failed.
"""
import json, re, html, sys, os

BASE = "https://mwitham-gif.github.io/CCSM/newsletter/"
H = "font-family:Montserrat,Arial,Helvetica,sans-serif;"
A = "font-family:Arial,Helvetica,sans-serif;"
FREE = '<span style="display:inline-block;background:#E8F2DC;color:#3B7D2A;font-family:Arial,Helvetica,sans-serif;font-size:11.5px;font-weight:bold;padding:1px 7px;border-radius:6px;">Free</span>'
CATS = {"food","music_culture","kids_family","health_wellness","adults_meetups","art","resident_resources"}

def tracked(campaign,sec_cat,slug):
    return f"{BASE}?c={campaign}&amp;cat={sec_cat}&amp;item={slug}"
def a(href,text,style,ext=True):
    attrs=' target="_blank" rel="noopener noreferrer"' if ext else ''
    return f'<a href="{href}"{attrs} style="{style}">{text}</a>'
def build(week, track):
    CAMPAIGN=week['campaign']
    out=[]
    for sec in week['sections']:
        name,cat,items,food=sec['name'],sec['category'],sec['items'],sec['food_note']
        n=len(items)
        rows=[]
        for i,it in enumerate(items):
            href=tracked(CAMPAIGN,cat,it["slug"]) if track else it["url"]
            bg=' bgcolor="#F5F7EF" style="background:#F5F7EF;padding:14px 12px;border-bottom:1px solid #E7EAE1;"' if i%2==1 else ' bgcolor="#FFFFFF" style="padding:14px 12px;border-bottom:1px solid #E7EAE1;"'
            rows.append(f'''<tr><td{bg}>
<div style="margin:0 0 6px 0;"><span style="display:inline-block;background:#EDF3D6;border:1px solid #D7E4AF;border-radius:8px;padding:4px 9px;{H}font-weight:700;font-size:11px;color:#3C7A2C;white-space:nowrap;">{it["pill"]}</span></div>
<div style="margin:0 0 4px 0;">{a(href,it["title"],H+"font-weight:600;font-size:15px;color:#33413E;text-decoration:none;")}</div>
<div style="margin:0 0 6px 0;{A}font-size:12.5px;color:#8A948E;">{it["meta"].replace("{FREE}",FREE)}</div>
<div style="margin:0 0 8px 0;{A}font-size:13.5px;line-height:1.5;color:#586460;">{it["desc"]}</div>
<div>{a(href,it["link"],H+"font-weight:600;font-size:11.5px;color:#3C7A2C;text-decoration:none;")}</div>
</td></tr>''')
        note=''
        if food:
            note='''<tr><td style="padding:14px 0 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#EDF3D6" style="background:#EDF3D6;border:1px solid #D7E4AF;border-radius:8px;padding:14px 16px;@@Afont-size:13.5px;line-height:1.5;color:#4B5A34;"><b>More help:</b> Meals on Wheels West delivers to homebound seniors at (310) 394-5133. The WISE Diner serves weekday senior lunches at the Ken Edwards Center at (310) 394-9871.</td></tr></table></td></tr>'''.replace('@@A',A)
            # link WISE Diner page? keep text exact; no link
        out.append(f'''<tr><td style="padding:28px 24px 0 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="border-bottom:2px solid #4F9A3B;padding:0 0 8px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="62%" style="{H}font-weight:700;font-size:15px;text-transform:uppercase;color:#3C7A2C;">{name.replace("&","&amp;")}</td><td width="38%" align="right" style="{H}font-size:10.5px;color:#8A948E;text-align:right;">{n} event{"s" if n!=1 else ""}</td></tr></table></td></tr>
<tr><td style="padding:0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
{"".join(rows)}
</table></td></tr>
{note}
</table></td></tr>''')
    body="\n".join(out)
    RES="https://mwitham-gif.github.io/CCSM/"
    ext='target="_blank" rel="noopener noreferrer"'
    unsub="mailto:help@communitycorp.org?subject=Unsubscribe%20from%20What%27s%20Happening%20in%20Santa%20Monica&amp;body=Please%20unsubscribe%20me%20from%20the%20What%27s%20Happening%20in%20Santa%20Monica%20newsletter."
    return f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>What&#39;s Happening in Santa Monica</title></head>
<body style="margin:0;padding:0;background:#E9ECE4;">
<button id="copybtn" type="button" onclick="copyNewsletter()" style="position:fixed;bottom:16px;right:16px;z-index:9999;background:#4F9A3B;color:#FFFFFF;border:0;border-radius:24px;padding:12px 18px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;cursor:pointer;">Copy for email</button>
<script>
function copyNewsletter(){{var el=document.getElementById('nl');var r=document.createRange();r.selectNode(el);var s=window.getSelection();s.removeAllRanges();s.addRange(r);try{{document.execCommand('copy');}}catch(e){{}}s.removeAllRanges();document.getElementById('copybtn').textContent='Copied! Now paste into Gmail';}}
</script>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#E9ECE4" style="background:#E9ECE4;"><tr><td align="center" style="padding:16px 8px;">
<div id="nl">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:100%;max-width:720px;background:#FFFFFF;border-top:4px solid #4F9A3B;">
<tr><td style="padding:22px 24px;{H}font-weight:800;font-size:22px;"><span style="color:#4F9A3B;">Community Corp.</span> <span style="color:#33413E;">of Santa Monica</span></td></tr>
<tr><td bgcolor="#AFCB4E" style="background:#AFCB4E;padding:30px 24px;"><div style="{H}font-weight:800;font-size:36px;line-height:1.1;text-transform:uppercase;color:#33413E;">What&#39;s Happening in Santa Monica</div><div style="margin-top:10px;{A}font-size:14px;font-weight:bold;color:#46543C;">Free &amp; low-cost things to do this week &middot; {week['date_range']}</div></td></tr>
<tr><td style="padding:24px 24px 0 24px;"><div style="{H}font-weight:700;font-size:18px;color:#3C7A2C;">Hello Neighbors,</div><div style="margin-top:8px;{A}font-size:15px;line-height:1.55;color:#586460;">{week['intro']}</div></td></tr>
<tr><td style="padding:20px 24px 0 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#EDF3D6" style="background:#EDF3D6;border:1px solid #D7E4AF;border-left:5px solid #4F9A3B;border-radius:10px;padding:16px 18px;"><div style="{H}font-weight:700;font-size:16px;color:#33413E;">Need a hand? We&#39;re here to help.</div><div style="margin-top:6px;{A}font-size:14px;line-height:1.5;color:#586460;">Browse our resident resource directory for <a href="{RES}" {ext} style="color:#3C7A2C;font-weight:bold;">food, medical, housing, or legal resources</a>, all in one place.</div><div style="margin-top:12px;"><a href="{RES}" {ext} style="display:inline-block;background:#4F9A3B;color:#FFFFFF;{H}font-weight:700;font-size:13px;text-decoration:none;padding:10px 18px;border-radius:8px;">Find resources &rsaquo;</a></div></td></tr></table></td></tr>
{body}
<tr><td style="padding:28px 24px 24px 24px;"><div style="{A}font-size:15px;line-height:1.55;color:#586460;">{week['signoff']}</div><div style="margin-top:14px;{A}font-size:15px;color:#586460;">Take good care,</div><div style="{H}font-weight:700;font-size:16px;color:#3C7A2C;">Resident Services</div></td></tr>
<tr><td bgcolor="#33413E" style="background:#33413E;padding:26px 24px;text-align:left;"><div style="{H}font-weight:700;font-size:17px;color:#FFFFFF;">Community Corporation of Santa Monica</div><div style="margin-top:4px;{A}font-size:13.5px;color:#AFCB4E;">Living our values. Building our community.</div><div style="margin-top:10px;{A}font-size:12.5px;line-height:1.5;color:#B6C0AF;">A nonprofit developing and managing affordable housing to keep Santa Monica inclusive, caring, and sustainable.</div><div style="margin-top:10px;{A}font-size:12.5px;line-height:1.5;color:#B6C0AF;">1410 2nd Street, Suite 200, Santa Monica, CA 90401 &middot; (310) 394-8487 &middot; <a href="https://communitycorp.org" {ext} style="color:#AFCB4E;">communitycorp.org</a></div><div style="margin-top:10px;{A}font-size:12px;line-height:1.5;color:#B6C0AF;">Equal Housing Opportunity | Dates, times, and hours can change, so please confirm using the links above before you go.</div><div style="margin-top:10px;{A}font-size:12px;line-height:1.5;color:#B6C0AF;">You are receiving this because you are part of the CCSM community. To stop receiving it, <a href="{unsub}" style="color:#AFCB4E;">unsubscribe here</a>, or email <a href="mailto:help@communitycorp.org" style="color:#AFCB4E;">help@communitycorp.org</a>.</div></td></tr>
</table>
</div>
</td></tr></table>
</body></html>
'''

def add_links(week, links_path):
    d = json.load(open(links_path))
    camp = d.setdefault(week["campaign"], {})
    for sec in week["sections"]:
        for it in sec["items"]:
            assert re.match(r"^[a-z0-9][a-z0-9_-]{0,63}$", it["slug"]), it["slug"]
            assert sec["category"] in CATS
            assert it["url"].startswith("https://") and "@" not in it["url"].split("/")[2], it["url"]
            new = {"category": sec["category"], "url": it["url"]}
            if it["slug"] in camp and camp[it["slug"]] != new:
                raise SystemExit("slug already used with a different URL: " + it["slug"])
            camp[it["slug"]] = new
    open(links_path, "w").write(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
    return d

def check(week, tracked_html, links):
    camp = links[week["campaign"]]
    problems = []
    used = set()
    for h, rest in re.findall(r'<a href="([^"]+)"([^>]*)>', tracked_html):
        h2 = html.unescape(h)
        if "test=1" in h2: problems.append("test=1 in link")
        if h2.startswith("mailto:"):
            if "target" in rest or "rel=" in rest: problems.append("mailto has target/rel")
            continue
        if 'target="_blank" rel="noopener noreferrer"' not in rest: problems.append("link attrs: " + h2)
        m = re.match(r"https://mwitham-gif\.github\.io/CCSM/newsletter/\?c=([^&]+)&cat=([^&]+)&item=(.+)$", h2)
        if m:
            if m[1] != week["campaign"] or m[3] not in camp or camp[m[3]]["category"] != m[2]:
                problems.append("tracking link has no matching entry: " + h2)
            used.add(m[3])
        elif h2 not in ("https://mwitham-gif.github.io/CCSM/", "https://communitycorp.org"):
            problems.append("untracked external link: " + h2)
    expected = {it["slug"] for s in week["sections"] for it in s["items"]}
    if used != expected: problems.append("items without tracking link: %s" % (expected - used))
    for tag in ("table", "tr", "td", "div", "a"):
        if len(re.findall(r"<%s[\s>]" % tag, tracked_html)) != len(re.findall(r"</%s>" % tag, tracked_html)):
            problems.append("unbalanced <%s>" % tag)
    if "—" in tracked_html or "&mdash;" in tracked_html: problems.append("em dash")
    if camp.get("westside_food_bank") is not None and camp["westside_food_bank"] != {"category": "food", "url": "https://www.wsfb.org"}:
        problems.append("westside_food_bank test entry changed")
    for s in week["sections"]:
        n = len(s["items"])
        if n > 5: problems.append("section %s has %d items (max 5)" % (s["name"], n))
        if n < 3 and s["category"] != "food": print("NOTE: section %s has only %d items (target 3 to 5), tell Michael" % (s["name"], n))
    return problems

if __name__ == "__main__":
    week_path = sys.argv[1]
    outdir = sys.argv[2] if len(sys.argv) > 2 else "."
    here = os.path.dirname(os.path.abspath(__file__))
    links_path = os.path.join(here, "..", "links.json")
    week = json.load(open(week_path))
    links = add_links(week, links_path)
    out = build(week, True)
    open(os.path.join(outdir, "whats_happening_sm_email.html"), "w").write(out)
    probs = check(week, out, links)
    print("\n".join(probs) if probs else "all checks passed")
    sys.exit(1 if probs else 0)
