"""Collect public Google Play reviews for the Urban Company app (com.urbanclap.urbanclap).
Access method: google-play-scraper reads the public, logged-out review listing (no UC login, no app scraping).
Stores the raw page of results with collection metadata in data/raw/play_*.json."""
import argparse, datetime
from google_play_scraper import reviews, Sort, app
from common import RAW, write_json, now_iso

APP_ID = "com.urbanclap.urbanclap"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=3000, help="max reviews to page through (newest first)")
    ap.add_argument("--months", type=int, default=18)
    args = ap.parse_args()
    cutoff = datetime.datetime.now() - datetime.timedelta(days=30 * args.months)
    out, token = [], None
    while len(out) < args.max:
        batch, token = reviews(APP_ID, lang="en", country="in", sort=Sort.NEWEST, count=200, continuation_token=token)
        if not batch:
            break
        for r in batch:
            if r["at"] < cutoff:
                token = None
                break
            out.append({"native_id": r["reviewId"], "text": r["content"], "rating": r["score"],
                        "published_at": r["at"].isoformat(), "thumbs_up": r.get("thumbsUpCount", 0),
                        "app_version": r.get("reviewCreatedVersion"),
                        "has_reply": bool(r.get("replyContent"))})
        if token is None:
            break
    meta = app(APP_ID, lang="en", country="in")
    write_json(RAW.parent / "context" / "play_rating_histogram.json", {"collected_at": now_iso(), "app_id": APP_ID,
               "histogram_1_to_5": meta.get("histogram"), "ratings": meta.get("ratings"), "score": meta.get("score"),
               "installs": meta.get("installs"), "note": "Population of ALL star ratings; used to re-weight review mix for negativity bias."})
    write_json(RAW / "play_reviews.json", {"source_id": "S01_PLAY", "platform": "google_play",
               "url": f"https://play.google.com/store/apps/details?id={APP_ID}&hl=en_IN",
               "access_method": "google-play-scraper 1.2.7 (public logged-out review endpoint)",
               "collected_at": now_iso(), "items": out})
    print("play reviews:", len(out))

if __name__ == "__main__":
    main()
