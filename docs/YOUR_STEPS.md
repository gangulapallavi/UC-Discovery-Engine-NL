# What Pallavi needs to do (about 1 hour in total)

## Step 1: Turn on the public website (2 minutes)
1. Open https://github.com/gangulapallavi/UC-Discovery-Engine-NL
2. Click **Settings** (the gear tab at the top of the repo, at the far right).
3. In the left menu, under *Code and automation*, click **Pages**.
4. Under **Build and deployment** → **Source**, choose **Deploy from a branch**.
5. Under **Branch**, choose **main**, leave the folder as **/ (root)**, and click **Save**.
6. Wait 1 to 2 minutes and refresh. A box appears: "Your site is live at https://gangulapallavi.github.io/UC-Discovery-Engine-NL/".

## Step 2: Collect more public reviews (3 clicks, then about 15 minutes of waiting)
1. In the repo, click the **Actions** tab.
2. If GitHub asks, click **I understand my workflows, go ahead and enable them**.
3. In the left list, click **Collect public feedback**.
4. On the right, click **Run workflow** → keep the defaults → click the green **Run workflow** button.
5. When the run shows a green tick, tell Claude "collection done". Claude then cleans, labels and adds the new reviews to the site.

## Step 3: Blind golden-set labelling (about 40 minutes)
Do this on a laptop, after the site is live.
1. Open the site → **Validation**.
2. For each of the 20 items, choose *repeat status*, *primary theme* and *sentiment*, and tick any *secondary themes* and *alternatives* that apply. Use your own judgement. **Do not open the Evidence page for these items before you finish**, because it shows the AI's labels.
3. When all 20 are done, click **Freeze my labels and reveal AI**. Labels cannot be changed after this.
4. Click **Download frozen labels (JSON)** and **Download comparison (CSV)**, then send both files in the project chat.
5. For every disagreement, tell Claude which answer you think is right and why. Those become the documented corrections.

Labelling guide:
- *Repeat status*: "completed repeat" only if they say they booked more than once. "Explicit non-repeat" only if they say they stopped or switched. Otherwise "unknown". Silence is not non-return.
- *Primary theme*: the main reason this feedback matters for a next booking.
- *Alternatives*: only providers they actually mention (local technician, other app, brand service centre, and so on).

## Step 4: Testing checklist (about 15 minutes)
Open the site in an **incognito window**. Tick each item and note anything odd.
- [ ] Desktop: every tab loads (Overview, Evidence, Journey, Who's different, Opportunities, Ask the engine, AI lab, Validation, Evidence log, Export).
- [ ] Phone: the site is readable and the tabs scroll sideways.
- [ ] Evidence: search "damage" and the list shrinks. Filter Theme = "Wants the same professional" and the counts change. "Clear" resets them.
- [ ] Opportunities: rate one opportunity's four judgement columns and the score appears. Moving a weight slider re-ranks.
- [ ] AI lab: paste a new review you write yourself (for example "My AC technician never came back for the follow-up, so I called the local guy"), choose **Zero-shot classifier**, click **Analyse**. The models load with a progress bar, then a result appears marked "live" with "quote verified".
- [ ] AI lab: upload a small CSV with a column named `review`. The rows are previewed and duplicates are rejected.
- [ ] Ask the engine (Chrome or Edge on a laptop): choose **Qwen2.5 1.5B**, ask "Why do people switch to local providers?". After the one-time download, the answer cites [E…] IDs and the checks show green.
- [ ] Ask the engine on a phone: evidence-only mode works and says no generative AI was used.
- [ ] Export: each download opens (CSV in Excel or Sheets, Markdown in any editor).
- [ ] Evidence log: the link to docs/EVIDENCE_LOG.md opens.

Automated tests also run on every push (Actions → *Test*): unit tests, plus a browser test that downloads the real in-browser models and classifies an unseen review.
