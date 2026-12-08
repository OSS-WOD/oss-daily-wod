# OSS At Home Dry-Fire WOD

A free, static, phone-first workout app for the [Operator Syndicate Series](https://www.operator.fitness). OSS match day is live fire. This app is the at-home version: dry fire only, no range gear, no accounts, and no network after the page has loaded.

Everyone with the same local date, the same equipment, the same weapon, and the same session length gets the same workout. Nothing is generated on a server. The workout is built in the browser from the date.

## Preview

From this folder:

```bash
python3 -m http.server 8080
```

Open `http://127.0.0.1:8080`. Use a phone, or a phone-sized browser window. Do not open `index.html` as a file. Module scripts and the service worker need a web server.

Check the programming rules:

```bash
node tests/generator.test.mjs
```

That run walks 365 days across several equipment sets and session lengths. It checks round counts, the muscle-group rotation, dry-fire spacing, equipment, and that banned movements never appear.

## What you can do

- Pick equipment. Kettlebell and sandbag start checked. The choice is stored on the phone. The sixth box, Bodyweight, is always checked and locked; bodyweight exercises are always included.
- Switch between Yesterday, Today, and Tomorrow with the three buttons above the "Today's WOD" heading. Every open starts on Today, using the phone's local date. The day choice is not saved. If the app was left open past midnight, Today moves to the new day the next time the app is opened or brought back to the front.
- Tap Shuffle for a fresh random WOD with the same equipment, weapon, length, and difficulty. The summary says "Shuffled WOD". Tap a day button to go back to that day's standard WOD. The shuffle is not saved.
- Set the session length with a slider from 30 to 180 minutes, in 6-minute steps. The default is 60.
- Set the difficulty with a slider from 1 (Easiest) to 5 (Hardest). The default is 3 (Medium). Every round is a fixed 6-minute rotation, and difficulty sets the split: 1 = 1:00 work / 5:00 rest, 2 = 2:00 / 4:00, 3 = 3:00 / 3:00, 4 = 4:00 / 2:00, 5 = 5:00 / 1:00.
- Read today's rounds, then open any round for the standard, the clip art, and the exercise page on operator.fitness.
- Tick the dry-fire safety list. The timer will not start until every line is checked.
- Run the timer. It beeps and speaks the exercise, warns at 10 seconds, and asks the screen to stay awake while the timer is up.
- Hardcore, Casual, and Fem Casual rep lines are on every round. Hardcore Females use the Casual line.
- Share the day's text with the phone share sheet, if the browser has one.

Add it to the home screen from the browser menu (Add to Home Screen / Install app). The manifest and icons are included.

## Deploy free

The site is plain files. There is no build step and no API key.

### GitHub Pages

1. Push this repository to GitHub.
2. Settings → Pages → deploy from the branch you want, folder `/` (root).
3. The site is `https://<user>.github.io/<repo>/`.

If the repository is named `oss-daily-wod`, paths stay relative and work in that subfolder.

### Cloudflare Pages

1. Create a Pages project and connect the repository, or use Direct Upload of this folder.
2. Build command: none.
3. Output directory: `/` (the project root).

## Embed in Squarespace

Add a Code block:

```html
<iframe
  src="https://YOUR-PAGES-HOST/oss-daily-wod/"
  title="OSS At Home Dry-Fire WOD"
  style="width:100%;height:100vh;border:0;background:#10120e;"
  loading="lazy"></iframe>
```

Replace the `src` with the GitHub Pages or Cloudflare Pages URL. Also put a normal link under the frame ("Open the WOD app") that points at the same URL. Audio, speech, and the screen wake lock are more reliable in the full page than inside an embedded frame. The app shows that note when it detects a frame.

## How the workout is chosen

The seed is `YYYY-MM-DD|equipment|minutes`, using the phone's local date and the equipment names in alphabetical order. Choosing Carbine, Both, or None adds `|carbine`, `|both`, or `|none` to the seed. Pistol is the default and keeps the original seed, so pistol days did not change when the weapon choice was added.

## Weapon

The Weapon choice sits right below Equipment: Pistol, Carbine, Both, or None. The default is Pistol, and the pick is saved on the phone.

- **Pistol:** dry-fire rounds use pistol drills only.
- **Carbine:** dry-fire rounds use carbine drills only (low ready, mag changes, transitions), on the same free targets as the pistol drills.
- **Both:** dry-fire rounds alternate pistol and carbine, starting with pistol.
- **None:** there are no dry-fire rounds, and those rounds are normal exercise rounds. The safety check drops the weapon lines and keeps the clear-space and hydration lines. A seeded generator then:

1. Plans dry-fire rounds on round 3 or 4, then every 3 or 4 rounds after that.
2. Rotates upper, lower, core, and conditioning. A group is not repeated until the other groups have been used, and the same group is never back to back.
3. Picks the least-used legal exercise for that group.
4. On a dry-fire round, swaps in a short bodyweight exertion plus a named target from the [free target pack](https://www.operator.fitness/jwics/free-targets).

Rounds = session minutes ÷ 6. A 60-minute session is 10 rounds, and a 180-minute session is 30 rounds. Difficulty only changes the work/rest split inside each round, so the rounds stay the same when you move the difficulty slider. A different length is a different seed, so a 30-minute day is not just the start of the 60-minute day.

Saved settings from the older version are migrated: a 45-minute length snaps to 48, and the old work/rest seconds are dropped in favor of difficulty 3.

## Library

`data/exercises.json` is the exercise library: name, slug, operator.fitness URL, clip art when the owner supplied it, equipment, muscle group, movement type, Hardcore / Casual / Fem Casual counts, and a one-line standard taken from the live exercise page.

Clip art lives in `images/`. Exercises with no approved frame use a plain OSS placeholder. Alt text is "[Exercise] demonstration."

Movements that do not belong in a home dry-fire session are not in the file. That includes timed holds (plank, side plank, dead hang, front-rack hold, 90-degree holds), sleds, tires, battle ropes, dummy drags, ammo-can shuttles, jump rope, clubbells, dip bars, and easy-to-cheat rotations such as Russian twists. Ammo cans and handle-less boxes are never programmed overhead. A single kettlebell is assumed when kettlebell is checked. A pair of implements (renegade rows, devil's press, two-arm farmer's carry) asks for dumbbells.

## Targets

Dry-fire rounds name a page from the printable pack at <https://www.operator.fitness/jwics/free-targets>:

- OSS A-Zone
- OSS-1
- OSS-2
- 1 Inch Circles
- 1 Inch Square
- 1 Inch Squares
- 1.5 Inch Square
- 1.5 Inch Squares
- KYRL
- Indoor Dry Fire silhouette, 10 yards, shot from 9 feet
- Indoor Dry Fire silhouette sheet, 15–200 yards, shot from 9 feet
- Indoor Dry Fire IPSC, 10 yards, shot from 9 feet
- Indoor Dry Fire IPSC sheet, 15–200 yards, shot from 9 feet

Every drill is a dry press with dummy rounds or an empty magazine. The app never asks you to fire a live round.

## Privacy

There is no analytics, no account, and no request that sends workout choices anywhere. Equipment and timer settings stay in `localStorage` on the device. The service worker caches the app on this origin so a later visit can open after the first load.

## Gaps

- Some live pages left the rep line blank (American and Russian swings, one-arm press, two-hand kettlebell Romanian deadlift, bottom-up press). Those passes are filled in and marked `"source": "filled"` in the JSON. The Arnold Press page's technique line was copied from the suitcase deadlift; the standard here follows that page's Arnold Press description.
- The bottom-up press page lists an ammo can. This app allows a kettlebell only, because a single ammo can is not pressed over the face.
- Carry distances follow the exercise page, including 150 ft / 100 ft / 75 ft lines. One pass can fill the work window. Sandbag chest toss still asks for a clear 5-yard lane.
- Plank shoulder taps and commando up-downs stay in, because they are counted reps on the exercise pages, not a timed plank. The isometric plank and side plank pages are omitted.
- A lot of home-legal exercises have no clip art yet. They use the placeholder and still link to the live page.
- The supplied Glute Bridge (bodyweight) frame is not used. The live page is the weighted sandbag version.
- A few approved frames were flagged by the owner for a later redraw (commando up-downs, upright row, tuck jumps, and others). They are used as supplied.
- One kettlebell is assumed. If you own a pair, dumbbell movements cover the two-implement work.
- Install, audio, and the wake lock depend on the browser. iOS needs the first tap to unlock sound. Inside a Squarespace frame those features can be blocked. Open the app directly for the timer.
