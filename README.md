# Evolvarium

**Watch natural selection happen, live in your browser.**

[![Evolvarium in 22 seconds: the Hunters experiment, with the average size at 1.34× and climbing](docs/trailer-preview.webp)](https://suryasreenivasan.github.io/#trailer-evolvarium)

**[▶ Watch the trailer with sound](https://suryasreenivasan.github.io/#trailer-evolvarium)** (22 seconds)

*What Evolvarium is, and two experiments running live.*

Hundreds of little creatures share a petri dish. Each one carries genes for speed, size, sensing range and colour. Food appears over time, and moving fast, being big and sensing far all cost energy. A creature that collects enough energy splits in two, and the baby's genes are copied with small random mistakes. Nobody designs anything: the genes of whoever leaves more babies simply become more common, and you can watch the averages shift on live charts.

![Time-lapse of the Hunters experiment: over eight minutes the small blue-grey creatures turn into bigger, redder ones as the hunters eat the small ones, while the population chart and the average-size line draw alongside](docs/demo.gif)

![The full app: the world with creatures, food and hunters, the experiment card, playback controls and the population chart](docs/screenshot.png)

**Live demo:** https://suryasreenivasan.github.io/evolvarium/

## The experiments

Each experiment opens with a fixed seed, so everyone sees the same run. Each one has a one-paragraph explanation in plain language, a "Watch" line saying which chart to look at, and a "Try this" idea.

| Experiment | What it shows |
|---|---|
| **Sandbox** | Everything evolves at once, with two hunters around. Free play. |
| **Fast isn't free** | Speed costs energy (speed²). A population of sprinters slows down to a sweet spot. *Start slow instead* shows a slow population speeding up to the same spot. |
| **Mutation: the fuel of evolution** | Identical clones can't evolve, so hunters keep eating them. Switch mutation on and they grow out of reach; crank it way up and they lose it again. |
| **Hunters** | Hunters can only swallow small creatures, so the average size climbs. When the hunters leave, being big is pure cost and size shrinks again. |
| **Lucky colours** | Colour does nothing at all, yet one family takes over by pure luck: genetic drift. |

The timeline changes things during a run ("Mutation on", "Hunters leave") and marks them on every chart. Your own changes are marked too.

## What you can do

- **Run it:** play, pause, step a tenth of a second, choose a speed from ¼× to 64×, or fast-forward as fast as your computer can go.
- **Change the world:** sliders for food rate, number of hunters, mutation chance and mutation size, and a switch per gene to lock it (stop it from evolving).
- **Repeat it:** type a seed, roll a new one, or copy a link to the exact run (experiment, variant and seed go in the URL).
- **Colour creatures** by family (their colour gene) or by speed, size or sensing on a blue–grey–red scale (grey = normal).
- **Read the charts:** population and founding families still alive, the average of each gene with a ±1 SD band, and a histogram of any gene. Hover, or focus a chart and use the arrow keys, to read exact values. A data table and a CSV download are underneath.
- **Inspect a creature:** click one (or press `I`) to see its genes next to the population average, its energy and burn rate, food eaten and babies, and its family line back to the first creatures. Click an ancestor to jump to it; rings on the map show all of its living descendants.

## What I found

These numbers come from runs on several seeds per experiment. `dev/check_presets.py` checks each experiment's main trend on six seeds, and each "Try this" idea was tried on three.

- **There is a best speed, and evolution finds it from both sides.** Sprinters that start at 2.6× slow down to about 1.5×, and a population that starts at 0.35× speeds up to about 1.55×. It doesn't settle at "normal" (1×) because food goes to whoever gets there first: a creature slightly faster than its neighbours wins more races, until the speed² cost stops paying off.
- **Evolution doesn't make the population as big as possible.** In the slow start, the population falls from about 400 to about 155 while speed rises: each creature does better by being a bit faster than the others, but together they burn more energy on the same food. From the fast start it goes the other way (about 113 up to 170).
- **No variation, no evolution.** Clones with mutation switched off stayed at exactly 0.85× size for the first minute while the hunters ate them. With mutation on, size climbed to about 1.3× in seven minutes. Cranking mutation to a 90% chance of big jumps pulled size back to about 1.0×, and the hunters caught about twice as many creatures per minute. Turning mutation size back to 10% let size climb again.
- **Predators shape bodies.** With eight hunters, size climbed from 0.8× to 1.23–1.37× in eight minutes, then shrank back to about 1.0× once they left. Bring them back and it climbs again; with 16 hunters it climbs about twice as fast.
- **Luck alone picks winners.** In *Lucky colours*, 60 founding families shrank to 2–3 within 15 minutes even though colour has no effect. Over six seeds, five different families won.
- **Hunger is the main killer.** Food is the real bottleneck: there are usually only 15–25 pellets lying around. In a 15-minute *Hunters* run (eight hunters for the first eight minutes), about 7,500 creatures starved and about 520 were eaten.
- **With everything free to evolve** (*Sandbox*, two hunters), the averages settle near speed 1.25×, size 0.9× and sensing 0.8×, and after 15 minutes only about three of the 80 founding families are left.

## How it works

| File | What it does |
|---|---|
| [`js/sim.js`](js/sim.js) | The world: creatures, hunters, food, energy, reproduction, mutation and the history the charts read. No drawing, so it also runs headless. |
| [`js/rng.js`](js/rng.js) | Seeded random numbers (sfc32 with a string hash), so a seed always replays the same run. |
| [`js/presets.js`](js/presets.js) | The experiments: starting genes, which genes may evolve, timeline events and the explanations. |
| [`js/render.js`](js/render.js) | Canvas drawing of the world, with smooth movement between simulation steps. |
| [`js/charts.js`](js/charts.js) | Line chart and histogram with hover and keyboard reading. No chart library. |
| [`js/colors.js`](js/colors.js) | Reads the theme's colours from CSS and builds the family and blue–grey–red scales. |
| [`js/app.js`](js/app.js) | The page: experiments, controls, main loop, inspector, URL and keyboard shortcuts. |

The rules, with genes as multipliers (1 = normal):

- **Energy cost per second** = 0.05·speed² + 0.02·size³ + 0.03·sensing. Each food pellet gives 1 energy.
- **Babies:** at 2.2 energy a creature splits. It pays 1.2, and the baby starts with 1.0. Each of the baby's genes has a *mutation chance* of changing; a change multiplies it by e^(mutation size × a normal random number), so with 10% mutation size most changes are within about ±10%. The colour gene moves around the colour wheel instead.
- **Behaviour:** creatures head for the nearest food they can sense and wander when they sense none. A creature that a hunter could swallow runs away from the nearest hunter it senses. Creatures live about 60 seconds (±15%).
- **Hunters** are 1.6× as fast and see 1.8× as far. They can swallow creatures below size 1.3, and smaller ones more easily: the chance is 100% at size 0.5 or less and drops in a straight line to 0 at 1.3. They rest after a meal, give up a chase after 6 seconds and never evolve.
- **Fixed time step:** the simulation runs 30 steps per simulated second whatever the speed setting, and drawing happens separately. A seed therefore gives the same run at 1× and at 64×: the page and the headless lab agree to the creature.
- **Spatial grid:** food is stored in 40-unit cells, so finding the nearest pellet only checks nearby cells. A step takes about 0.03–0.15 ms with 300 creatures.

## Run it locally

Plain HTML, CSS and JavaScript (classic scripts, no modules), with no build step and no dependencies. Open `index.html` directly, or serve the folder:

```bash
cd evolvarium
python -m http.server 8000
# open http://localhost:8000
```

## Developer tools

The `dev/` folder has the scripts I used to tune and check the experiments. They need Python 3 (standard library only) and Microsoft Edge; set `BROWSER` to the path of another Chromium browser to use that instead.

```bash
python dev/check_presets.py        # every experiment on 6 seeds, checked against its explanation
python dev/run_lab.py '{"runs":[{"preset":"speed","seed":"preset","T":600,"every":60}]}'
python dev/capture.py shot "http://localhost:8000/?exp=hunters" out.png --js "return evolvarium.advance(300)"
```

`dev/lab.html` runs simulations without drawing and prints the results as JSON. `dev/capture.py` takes screenshots and records GIFs of the real page in headless Edge (GIFs also need ffmpeg).

## Deploy to GitHub Pages

1. Create an empty public repo named `evolvarium` on GitHub.
2. Push this folder:
   ```bash
   git remote add origin https://github.com/suryasreenivasan/evolvarium.git
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pick `main` and `/ (root)`, then **Save**.
4. After a minute the site is live at `https://suryasreenivasan.github.io/evolvarium/`.

The `.nojekyll` file tells Pages to serve the files as they are.

## Keyboard shortcuts

`Space` pause/play · `.` step · `F` fast-forward · `R` restart · `N` new seed · `I` inspect a random creature · `Esc` clear · `1`–`5` experiments. On a chart, `←`/`→` read the values (`Shift` for bigger jumps, `Home`/`End` for the ends).

## Accessibility

Real buttons, tabs, sliders and radio groups with labels, and a visible focus ring. The map has a text description that keeps up with the simulation, and you can inspect creatures from the keyboard. Every chart can be read with the arrow keys and has a data table. Lines are labelled directly, so colour is never the only clue, and the chart colours were checked for colour-blind readers in both themes. Light and dark mode follow your system setting, with a toggle. With `prefers-reduced-motion` set, the eat and escape flashes are turned off.

## License

[MIT](LICENSE)
