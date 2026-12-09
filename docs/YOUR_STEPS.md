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

## Step 2b: Add YouTube comments (optional, about 10 minutes)
YouTube allows comment collection only through its official API. The key is free.
1. Go to https://console.cloud.google.com and sign in with any Google account.
2. At the top, click the project menu, then **New project**. Name it `uc-research` and click **Create**.
3. In the search bar, type **YouTube Data API v3**, open it, and click **Enable**.
4. In the left menu, click **Credentials**, then **Create credentials**, then **API key**. Copy the key.
5. Optional but safer: click **Edit API key**. Under "API restrictions", pick **YouTube Data API v3**, then **Save**.
6. In your GitHub repo, go to **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. For **Name**, type `YT_API_KEY`. For **Secret**, paste the key. Click **Add secret**.
7. Run the "Collect public feedback" workflow again (Step 2). YouTube comments are now included. The key stays secret and is never shown on the site.

## Step 2c: Comments you copy by hand (YouTube, Instagram, LinkedIn, X, Google Maps)
These sites don't allow automatic collection without a login, or they charge for it. You can still copy public comments yourself.
1. Download `templates/manual_comments_template.csv` from the repo.
2. Add one row per comment: the platform, the link, the date, the star rating if there is one, and the comment exactly as written. Leave out the person's name.
3. If there is no date, put what the site shows (like `2 months ago`) in the `age` column. Comments in Hindi or another language can stay as written.
4. Send the file in the chat, or paste the comments. Claude imports it with `scripts/import_manual_comments.py`, removes names and @handles, adds an English translation, and drops comments older than 18 months.

## Step 3: Blind golden-set labelling (about 40 minutes)
Do this on a laptop, after the site is live.
1. Open the site and click **Methodology** in the top menu, then the **AI evidence log** sub-tab, then open **Label the 20 golden-set items yourself**.
2. For each of the 20 items, choose *repeat status*, *primary theme* and *sentiment*, and tick any *secondary themes* and *alternatives* that apply. Use your own judgement. **Before you finish, don't open evidence drawers or Ask the Desk sources**, because they show the AI's labels.
3. When all 20 are done, click **Freeze my labels and reveal the engine's**. Labels cannot be changed after this.
4. Click **Download frozen labels (JSON)** and **Download comparison (CSV)**, then send both files in the project chat.
5. For every disagreement, tell Claude which answer you think is right and why. Those become the documented corrections.

Labelling guide:
- *Repeat status*: "completed repeat" only if they say they booked more than once. "Explicit non-repeat" only if they say they stopped or switched. Otherwise "unknown". Silence is not non-return.
- *Primary theme*: the main reason this feedback matters for a next booking.
- *Alternatives*: only providers they actually mention (local technician, other app, brand service centre, and so on).

## Step 3b: Real interviews (later, when you have them)
1. Interview 5 or 6 real customers who booked in the last six months. Include some who booked again within 90 days and some who didn't.
2. Download `templates/interviews_template.csv` from the repo. Add one row per quote, using the customer's exact words, and set `consent` to `yes`. Write no names.
3. Send the filled file in the chat. Claude runs `scripts/import_interviews.py`, which removes names, phone numbers and emails and rejects rows without consent or a real quote. They then appear under How it works → Survey and interviews, and in Ask the Desk.

## Step 4: Testing checklist (about 15 minutes)
Open the site in an **incognito window**. Tick each item and note anything odd.
- [ ] Desktop: 5 coloured tabs sit in one row: Summary, Ask the Desk, Insights, Opportunities, Methodology. Inside some tabs, small sub-tabs switch the part you see (for example Main points, Key questions, Journey, Groups).
- [ ] Summary: the tiles show real counts. "Pick what you want to see" switches the chart, one at a time.
- [ ] Old summary note: the dashboard tiles and panels show real counts. Each panel's link opens its tab, and a question chip opens Ask the Desk with an answer.
- [ ] Phone: everything is readable, nothing spills off the side, and the tab row scrolls sideways.
- [ ] Ask the Desk: click each suggestion. Every answer has a bold headline, purple source tags, a "Confidence" line and "See the full analysis".
- [ ] Ask the Desk: click a tag such as **S-WHY**. A side panel opens with the survey question and counts. **View sources** lists the public posts behind the answer. **Copy answer** copies plain text.
- [ ] Ask the Desk: type your own question, for example "how many reviews mention late arrival?". Then type nonsense such as "asdf". The Desk should say the data doesn't cover it rather than invent an answer.
- [ ] Ask the Desk on a laptop with Chrome or Edge: tick **Also write the answer with an in-browser AI model** and ask again. After a one-time download (about 1 GB) an AI-written version appears under the evidence answer. On a phone the box is greyed out, which is expected.
- [ ] Overview: switch **Core categories / All**. The numbers change.
- [ ] Journey: click a bar. A panel opens with real quotes.
- [ ] Opportunities: rate one opportunity and the score appears. Moving a weight slider re-ranks.
- [ ] Ask the Desk → Analyse your data: paste a review you write yourself (for example "My AC technician never came back for the follow-up, so I called the local guy") and click **Run the seven steps**. The model downloads (about 90 MB), then step 3 shows the review tagged and marked "live". Use Next to see each step.
- [ ] Ask the Desk → Analyse your data: upload a small CSV with a column named `review`. The columns are detected, and short or duplicate rows are removed.
- [ ] AI evidence log: before you label, the dots show "?" and the matrix shows dashes. After you freeze your labels, the dots, bars, kappa, matrix and "Where it failed" cards fill in from your answers.
- [ ] How it works: under "Survey and interviews" it says no interviews yet, with a template link.
- [ ] Footer downloads: each file opens (CSV in Excel or Sheets, JSON or Markdown in any editor). The evidence log link opens.

Automated tests also run on every push (Actions → *Test*): unit tests, plus a browser test that checks every section, asks the Desk every suggested question, and downloads the real in-browser model to tag an unseen review.
