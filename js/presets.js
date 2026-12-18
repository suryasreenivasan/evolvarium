/*
 * The experiments. Each one sets up a world, says which genes may evolve,
 * and can script changes over time (the timeline), which show up as
 * labelled markers on the charts.
 *
 * Every experiment was checked on many seeds with dev/lab.html; the seed
 * given here is just the one it opens with.
 */
(function () {
  "use strict";
  const Evo = (window.Evo = window.Evo || {});

  const ALL = { speed: true, size: true, sense: true, hue: true };

  Evo.PRESETS = [
    {
      id: "sandbox",
      title: "Sandbox",
      short: "Everything evolves",
      seed: "maple-482",
      simSpeed: 8,
      colourBy: "family",
      histogram: "speed",
      lead: "Every gene can evolve at once, with a couple of hunters around.",
      body:
        "Each creature carries genes for speed, size, sensing range and colour. Moving fast, having a big body and sensing far all cost energy every second; eating food pays it back. Creatures that bank enough energy split into two, and the baby's genes are copied with small random mistakes. Nobody picks the winners: genes that leave more babies just become more common.",
      watch: "The gene chart: speed, size and sensing settle where the costs and benefits balance.",
      tryThis: "Drag the food slider down to make life hard, or add hunters and watch size climb.",
      params: { foodRate: 30, mutationRate: 0.25, mutationStrength: 0.1, hunters: 2, evolve: ALL },
      init: { count: 80, food: 250, genes: { speed: [1, 0.2], size: [1, 0.2], sense: [1, 0.2], hue: "rainbow" } },
      timeline: [],
    },
    {
      id: "speed",
      title: "Fast isn't free",
      short: "Speed vs energy",
      seed: "comet-117",
      simSpeed: 8,
      colourBy: "speed",
      histogram: "speed",
      lead: "Everyone starts out very fast. Is that a good thing?",
      body:
        "Fast creatures reach food first, but speed is expensive: the energy cost grows with speed squared, so running twice as fast costs four times as much. At the start every creature is a sprinter and most of them burn out before they can breed. The ones that happen to be born a little slower waste less energy and leave more babies, so the average speed drops until it reaches a sweet spot where finding food and saving energy balance out.",
      watch: "The speed line falls from 2.6× and levels off around 1.5× (still faster than normal, because winning races to food pays). On the map the deep red fades to a paler red, and the population grows as less energy is wasted.",
      tryThis: "Press “Start slow instead”: a slow population speeds up to the same sweet spot.",
      params: { foodRate: 30, mutationRate: 0.3, mutationStrength: 0.1, hunters: 0, evolve: { speed: true, size: false, sense: false, hue: true } },
      init: { count: 80, food: 250, genes: { speed: [2.6, 0.06], size: 1, sense: 1, hue: "rainbow" } },
      timeline: [],
      variants: [
        { label: "Start slow instead", init: { genes: { speed: [0.35, 0.06] } } },
      ],
    },
    {
      id: "mutation",
      title: "Mutation: the fuel of evolution",
      short: "Too little, too much",
      seed: "fern-305",
      simSpeed: 12,
      colourBy: "size",
      histogram: "size",
      lead: "Identical clones, hungry hunters, and a mutation dial that the timeline turns for you.",
      body:
        "The creatures start as identical clones, small enough for hunters to swallow, and mutation is switched off. With no differences between them there is nothing for natural selection to choose from, so they just keep getting eaten. After a minute mutation switches on: babies now differ a little from their parents, the slightly bigger ones wriggle free more often, and the average size climbs. Later the mutation dial is cranked way up, so babies come out wildly different from their parents. Selection can't keep up: lots of babies are born small and get eaten, others are born huge and starve, and the population loses the size it worked so hard for.",
      watch: "Flat lines at first. After “Mutation on” the size line climbs, because bigger creatures are harder to swallow. After “Mutation cranked up” the size histogram smears out and the size line falls back.",
      tryThis: "Once the size line has fallen back, set mutation size to 10% again: within a few minutes size climbs back up.",
      params: { foodRate: 30, mutationRate: 0, mutationStrength: 0.1, hunters: 8, evolve: { speed: false, size: true, sense: false, hue: true } },
      init: { count: 100, food: 250, genes: { speed: 1, size: 0.85, sense: 1, hue: [200, 10] } },
      timeline: [
        { t: 60, set: { mutationRate: 0.3, mutationStrength: 0.12 }, label: "Mutation on" },
        { t: 480, set: { mutationRate: 0.9, mutationStrength: 0.6 }, label: "Mutation cranked up" },
      ],
    },
    {
      id: "hunters",
      title: "Hunters",
      short: "Predator pressure",
      seed: "ember-764",
      simSpeed: 12,
      colourBy: "size",
      histogram: "size",
      lead: "Eight hunters that can only swallow creatures smaller than their bite.",
      body:
        "The hunters (dark spiky shapes) chase anything small enough to swallow. Being big costs energy every second, so at the start everyone is small and the hunters feast. But every baby that mutates a little bigger is a little harder to swallow, and once a creature passes the bite limit it is completely safe. Those big creatures survive to breed, so the average size climbs until many of them are too big to eat. Later the hunters leave: now being big is pure cost with no benefit, so size slowly shrinks again.",
      watch: "The size line climbs from 0.8× to about 1.3×, and the size histogram moves right toward the dashed bite limit. After the “Hunters leave” marker, size drifts back toward 1×.",
      tryThis: "After they leave, drag the hunters slider back up: size climbs again within a few minutes. With 16 hunters it climbs about twice as fast.",
      params: { foodRate: 30, mutationRate: 0.3, mutationStrength: 0.12, hunters: 8, evolve: { speed: false, size: true, sense: false, hue: true } },
      init: { count: 100, food: 250, genes: { speed: 1, size: [0.8, 0.05], sense: 1, hue: "rainbow" } },
      timeline: [{ t: 480, set: { hunters: 0 }, label: "Hunters leave" }],
    },
    {
      id: "drift",
      title: "Lucky colours",
      short: "Genetic drift",
      seed: "coral-251",
      simSpeed: 16,
      colourBy: "family",
      histogram: "hue",
      lead: "Sixty families, each a different colour. Colour does nothing at all. Which family wins?",
      body:
        "Here every creature is identical except for its colour, and colour has no effect on survival. So which family wins is pure luck: a family that happens to find a bit more food early has a few more babies, which gives it more chances next time. Small random wobbles add up, and one by one the colours disappear until a single family fills the world. This is genetic drift. It is strongest in small populations, and it is why isolated groups can end up different from each other without any selection at all.",
      watch: "The families line on the population chart drops; the colour histogram goes from a flat rainbow to a few tall bars.",
      tryThis: "Press the dice for a new seed and run it again: usually a different colour wins. Lower the food rate to shrink the population and drift speeds up.",
      params: { foodRate: 12, mutationRate: 0.2, mutationStrength: 0.04, hunters: 0, evolve: { speed: false, size: false, sense: false, hue: true } },
      init: { count: 60, food: 150, genes: { speed: 1, size: 1, sense: 1, hue: "spectrum" } },
      timeline: [],
    },
  ];

  /** Build the World setup for a preset (and optional variant), as a fresh copy. */
  Evo.presetSetup = function (preset, variantIndex, seed) {
    const copy = (x) => JSON.parse(JSON.stringify(x));
    const setup = { seed: seed == null ? preset.seed : seed, params: copy(preset.params), init: copy(preset.init), timeline: copy(preset.timeline || []) };
    const v = variantIndex == null ? null : (preset.variants || [])[variantIndex];
    if (v) {
      if (v.params) Object.assign(setup.params, copy(v.params));
      if (v.init) {
        const genes = Object.assign({}, setup.init.genes, copy(v.init.genes || {}));
        Object.assign(setup.init, copy(v.init));
        setup.init.genes = genes;
      }
      if (v.timeline) setup.timeline = copy(v.timeline);
    }
    return setup;
  };
})();
