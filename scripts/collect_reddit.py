"""Collect public Reddit posts + top-level comments mentioning Urban Company in Indian city / household subreddits,
using Reddit's public JSON listing (logged-out, rate-limited, 1 request / 2 s). Usernames are dropped."""
import json, time, urllib.request, urllib.parse
from common import RAW, write_json, now_iso

SUBS = ["bangalore", "mumbai", "delhi", "hyderabad", "pune", "chennai", "gurgaon", "noida", "kolkata", "india", "IndianHomes", "indianrealestate", "personalfinanceindia"]
QUERIES = ["urban company", "urbanclap"]
UA = {"User-Agent": "uc-discovery-research/1.0 (academic case study)"}

def get(url):
    time.sleep(2)
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))

def main():
    items, seen = [], set()
    for sub in SUBS:
        for q in QUERIES:
            url = f"https://www.reddit.com/r/{sub}/search.json?q={urllib.parse.quote(q)}&restrict_sr=1&sort=new&t=all&limit=100"
            try: posts = get(url)["data"]["children"]
            except Exception as e: print(sub, q, "failed", e); continue
            for p in posts:
                d = p["data"]
                if d["id"] in seen: continue
                seen.add(d["id"])
                items.append({"native_id": "t3_" + d["id"], "text": (d.get("title", "") + ". " + d.get("selftext", "")).strip(),
                              "published_at": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(d["created_utc"])),
                              "url": "https://www.reddit.com" + d["permalink"], "subreddit": sub, "kind": "post", "score": d.get("score")})
                if d.get("num_comments", 0) and len(items) < 4000:
                    try: thread = get("https://www.reddit.com" + d["permalink"] + ".json?limit=50&depth=1")
                    except Exception: continue
                    for c in thread[1]["data"]["children"]:
                        cd = c.get("data", {})
                        if c.get("kind") != "t1" or not cd.get("body") or cd["body"] in ("[deleted]", "[removed]"): continue
                        items.append({"native_id": "t1_" + cd["id"], "text": cd["body"],
                                      "published_at": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(cd["created_utc"])),
                                      "url": "https://www.reddit.com" + cd.get("permalink", d["permalink"]), "subreddit": sub, "kind": "comment", "parent": "t3_" + d["id"], "score": cd.get("score")})
    write_json(RAW / "reddit.json", {"source_id": "S03_REDDIT", "platform": "reddit", "url": "https://www.reddit.com/search/?q=urban+company",
               "access_method": "Reddit public JSON listing, logged out, 0.5 req/s", "collected_at": now_iso(), "items": items})
    print("reddit items:", len(items))

if __name__ == "__main__":
    main()
