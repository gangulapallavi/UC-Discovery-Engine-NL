"""Collect App Store (India) reviews via Apple's official public customer-reviews RSS feed (max 10 pages x 50)."""
import json, urllib.request
from common import RAW, write_json, now_iso

def find_app_id():
    """Look the app up through Apple's public iTunes Search API instead of hard-coding an id."""
    url = "https://itunes.apple.com/search?term=urban+company&country=in&entity=software&limit=10"
    res = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "research-client"}), timeout=30))["results"]
    hit = next(r for r in res if r.get("sellerName", "").lower().startswith("urban") or "urban company" in r.get("trackName", "").lower())
    print("App Store app:", hit["trackName"], hit["trackId"], hit.get("sellerName"))
    return str(hit["trackId"])

def main():
    APP_ID = find_app_id()
    items = []
    for page in range(1, 11):
        url = f"https://itunes.apple.com/in/rss/customerreviews/page={page}/id={APP_ID}/sortby=mostrecent/json"
        try:
            data = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "research-client"}), timeout=30))
        except Exception as e:
            print("page", page, "failed:", e); break
        entries = data.get("feed", {}).get("entry", [])
        if isinstance(entries, dict): entries = [entries]
        entries = [e for e in entries if "im:rating" in e]
        if not entries: break
        for e in entries:
            items.append({"native_id": e["id"]["label"], "text": (e.get("title", {}).get("label", "") + ". " + e["content"]["label"]).strip(),
                          "rating": int(e["im:rating"]["label"]), "published_at": e.get("updated", {}).get("label"),
                          "app_version": e.get("im:version", {}).get("label")})
    write_json(RAW / "appstore_reviews.json", {"source_id": "S02_APPSTORE", "platform": "app_store",
               "url": f"https://apps.apple.com/in/app/id{APP_ID}", "access_method": "Apple public customer-reviews RSS (JSON)",
               "collected_at": now_iso(), "items": items})
    print("app store reviews:", len(items))

if __name__ == "__main__":
    main()
