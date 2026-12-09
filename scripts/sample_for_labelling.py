"""Draw the run-2 labelling sample from the newly collected store reviews.
Why a sample: the brief asks for 500-1,000 analysed items; the collection returned ~2,600 new store reviews.
Method: seeded, stratified random sample, proportional to each (platform, star) group, so the sample has the
same star mix as what was collected. Items already labelled (run 1) are skipped. Output is the list of ids only.
The sample is frozen once labelling starts: rerunning needs --force, because items removed later
(pipeline/processed/removed_items.json) change the pool and so the draw."""
import sys
import json, random, collections, math
from common import PROC, ROOT, write_json, now_iso
N, SEED = 640, 20261210
if (PROC / "run2_sample.json").exists() and "--force" not in sys.argv: sys.exit("run2_sample.json exists (frozen). Use --force to redraw.")
items = json.load(open(PROC / "clean.json"))
done = set(json.load(open(PROC / "labels.json")))
pool = [i for i in items if i["evidence_id"] not in done and i["platform"] in ("google_play", "app_store")]
groups = collections.defaultdict(list)
for i in pool: groups[(i["platform"], i.get("rating"))].append(i["evidence_id"])
rng = random.Random(SEED)
quota = {g: len(v) * N / len(pool) for g, v in groups.items()}
take = {g: math.floor(q) for g, q in quota.items()}
for g in sorted(quota, key=lambda g: -(quota[g] - take[g]))[: N - sum(take.values())]: take[g] += 1
ids = []
for g in sorted(groups, key=str):
    ids += rng.sample(sorted(groups[g]), take[g])
out = {"run": "run2", "created_at": now_iso(), "seed": SEED, "n": len(ids), "pool_size": len(pool),
       "method": "stratified random by platform and star, proportional", "strata": [{"platform": g[0], "rating": g[1], "pool": len(groups[g]), "sampled": take[g]} for g in sorted(groups, key=str)],
       "evidence_ids": ids}
write_json(PROC / "run2_sample.json", out)
print(out["n"], out["pool_size"], out["strata"])
