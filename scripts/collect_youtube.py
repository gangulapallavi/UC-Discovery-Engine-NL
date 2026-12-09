"""Collect public YouTube comments on videos about Urban Company, using the official YouTube Data API v3.
Needs a free API key in the YT_API_KEY environment variable (a GitHub Actions secret; never committed).
Only public comments are read. Author names and channel links are dropped."""
import json, os, sys, time, datetime, urllib.request, urllib.parse
from common import RAW, write_json, now_iso

API = "https://www.googleapis.com/youtube/v3/"
QUERIES = ["Urban Company review", "Urban Company service experience", "Urban Company AC service", "Urban Company cleaning review", "UrbanClap experience"]

def get(endpoint, **params):
    time.sleep(0.2)
    url = API + endpoint + "?" + urllib.parse.urlencode(params)
    return json.load(urllib.request.urlopen(url, timeout=30))

def main(months=18, max_videos=60, per_video=100):
    key = os.environ.get("YT_API_KEY")
    if not key:
        print("YT_API_KEY not set: skipping YouTube"); return
    after = (datetime.datetime.utcnow() - datetime.timedelta(days=30 * months)).strftime("%Y-%m-%dT%H:%M:%SZ")
    videos = {}
    for q in QUERIES:
        try:
            r = get("search", part="snippet", q=q, type="video", regionCode="IN", relevanceLanguage="en", maxResults=25, order="relevance", publishedAfter=after, key=key)
        except Exception as e:
            print("search failed", q, e); continue
        for it in r.get("items", []):
            videos.setdefault(it["id"]["videoId"], it["snippet"]["title"])
        if len(videos) >= max_videos: break
    items = []
    for vid, title in list(videos.items())[:max_videos]:
        token = None
        while True:
            try:
                r = get("commentThreads", part="snippet", videoId=vid, maxResults=100, order="relevance", textFormat="plainText", key=key, **({"pageToken": token} if token else {}))
            except Exception as e:
                print("comments off or failed", vid, e); break
            for t in r.get("items", []):
                c = t["snippet"]["topLevelComment"]["snippet"]
                items.append({"native_id": t["id"], "text": c.get("textOriginal", ""), "published_at": c.get("publishedAt"),
                              "url": f"https://www.youtube.com/watch?v={vid}&lc={t['id']}", "video_title": title, "likes": c.get("likeCount")})
            token = r.get("nextPageToken")
            if not token or sum(1 for i in items if vid in i["url"]) >= per_video: break
    write_json(RAW / "youtube.json", {"source_id": "S08_YOUTUBE", "platform": "youtube", "url": "https://www.youtube.com/results?search_query=urban+company+review",
               "access_method": "YouTube Data API v3 (official, API key), public comments only", "collected_at": now_iso(), "n_videos": len(videos), "items": items})
    print("youtube videos:", len(videos), "comments:", len(items))

if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 18)
