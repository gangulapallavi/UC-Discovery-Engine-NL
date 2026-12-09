"""Collect news headlines about Urban Company from the GDELT 2.0 DOC API (free, public, no key).
News is business context, not customer feedback, so it goes to private/context and never into the feedback counts."""
import json, time, urllib.request, urllib.parse
from common import PRIVATE, write_json, now_iso

def main():
    out = []
    for q in ['"Urban Company"', '"UrbanClap"']:
        url = "https://api.gdeltproject.org/api/v2/doc/doc?" + urllib.parse.urlencode({"query": q + " sourcecountry:IN", "mode": "artlist", "format": "json", "maxrecords": 250, "timespan": "18months", "sort": "datedesc"})
        try:
            time.sleep(5)
            r = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "uc-discovery-research/1.0"}), timeout=60))
        except Exception as e:
            print("gdelt failed", q, e); continue
        for a in r.get("articles", []):
            out.append({"title": a.get("title"), "url": a.get("url"), "source": a.get("domain"), "published_at": a.get("seendate"), "language": a.get("language")})
    seen, items = set(), []
    for a in out:
        if a["url"] in seen: continue
        seen.add(a["url"]); items.append(a)
    write_json(PRIVATE / "context" / "news.json", {"source_id": "C02_NEWS", "access_method": "GDELT 2.0 DOC API, public, no key", "collected_at": now_iso(), "items": items})
    print("news articles:", len(items))

if __name__ == "__main__":
    main()
