import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { collectGames, safeUrl } from "../scripts/catalog.mjs";
import { esc, page, notFoundPage } from "../scripts/render.mjs";
import { COPY, LOCALES } from "../scripts/content.mjs";

const curated = JSON.parse(readFileSync(new URL("../data/games.json", import.meta.url), "utf8"));
const quiet = () => {};

test("offline build includes Oasis and every existing catalog entry without requests", async () => {
  const games = await collectGames({ curated, offline: true, request: () => assert.fail("offline request") });
  assert.deepEqual(games.map((game) => game.name), ["plot42", "vazante", "sitio", "urbe-oasis", "neo-urbe", "urbe", "mineboss", "dead-sector", "void-frontier", "void-dominion", "afterfall", "porco", "mata-fechada", "wakalaki", "paiol", "retomada"]);
  assert.equal(games.find((game) => game.name === "urbe-oasis").play, "https://gamestudio42.github.io/urbe-oasis/");
});

test("GitHub outage preserves complete local metadata and does not invent live statistics", async () => {
  const games = await collectGames({ curated, request: async () => { throw new Error("network unavailable"); }, warn: quiet });
  assert.equal(games.length, curated.length);
  for (const game of games) {
    assert.equal(game.title, curated.find((saved) => saved.name === game.name).title);
    assert.equal(game.stars, undefined);
    assert.equal(game.pushedAt, undefined);
  }
});

test("Oasis is fetched even without the discovery topic and keeps its real local screenshot", async () => {
  const calls = [];
  const request = async (path) => {
    calls.push(path);
    if (path.startsWith("/orgs/")) return [{ name: "urbe", topics: ["gs42-game"] }];
    if (path.includes("/urbe-oasis/")) return { title: "Urbe Oasis", cover: "apps/oasis/public/favicon.svg", tagline: { pt: "Uma nova descrição." }, genre: "city-builder", order: 99 };
    throw new Error("404");
  };
  const games = await collectGames({ curated, request, warn: quiet });
  const oasis = games.find((game) => game.name === "urbe-oasis");
  assert.ok(calls.includes("/repos/gamestudio42/urbe-oasis/contents/gs42.json"));
  assert.equal(oasis.order, 1);
  assert.equal(oasis.cover, "/assets/games/urbe-oasis-full.webp");
  assert.equal(oasis.tagline.pt, "Uma nova descrição.");
  assert.equal(oasis.tagline.en, curated.find((game) => game.name === "urbe-oasis").tagline.en);
  assert.equal(games.length, curated.length);
});

test("discovery paginates, adds valid new games and rejects malformed manifests", async () => {
  const filler = Array.from({ length: 99 }, (_, i) => ({ name: `tool-${i}`, topics: [] }));
  const request = async (path) => {
    if (path.endsWith("&page=1")) return [...filler, { name: "new-world", topics: ["gs42-game"], homepage: "javascript:alert(1)", default_branch: "main" }];
    if (path.endsWith("&page=2")) return [{ name: "broken-world", topics: ["gs42-game"] }];
    if (path.includes("/new-world/")) return { title: "New world", cover: "docs/city.jpg", genre: "collection", tech: ["TypeScript", 42] };
    if (path.includes("/broken-world/")) return { title: null };
    throw new Error("404");
  };
  const games = await collectGames({ curated, request, warn: quiet });
  assert.equal(games.length, curated.length + 1);
  const added = games.find((game) => game.name === "new-world");
  assert.equal(added.play, "https://gamestudio42.github.io/new-world/");
  assert.deepEqual(added.tech, ["TypeScript"]);
  assert.equal(added.cover, "https://raw.githubusercontent.com/gamestudio42/new-world/main/docs/city.jpg");
  assert.ok(page(LOCALES[0], games).includes('id="game-new-world"'));
});

test("unsafe or malformed outgoing URLs are not emitted", () => {
  assert.equal(safeUrl("javascript:alert(1)", "safe"), "safe");
  assert.equal(safeUrl("data:text/html,hello", "safe"), "safe");
  assert.equal(safeUrl("relative", "safe"), "safe");
  assert.equal(safeUrl("https://example.com/play"), "https://example.com/play");
});

test("every locale contains the full portfolio, valid anchors and SEO alternates", () => {
  for (const locale of LOCALES) {
    const html = page(locale, curated);
    assert.ok(html.includes(`<html lang="${locale.htmlLang}">`));
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    assert.equal((html.match(/<article /g) || []).length, curated.filter((game) => !game.hidden).length - 1);
    assert.equal((html.match(/rel="alternate"/g) || []).length, 6);
    assert.ok(html.includes('id="oasis"'));
    assert.ok(html.includes('id="game-vazante"'));
    assert.ok(!html.includes("Sítio") && !html.includes("sitio/") && !html.includes('"name":"sitio"'));
    assert.ok(html.includes('id="game-void-dominion"'));
    assert.ok(html.includes('id="game-afterfall"'));
    assert.ok(html.includes(COPY[locale.id].genres["real-time-tactics"]));
    assert.ok(html.includes(COPY[locale.id].genres["real-time-strategy"]));
    assert.ok(html.includes(COPY[locale.id].genres["colony-builder"]));
    assert.ok(html.includes('/assets/games/void-dominion-full.webp'));
    assert.ok(html.includes('/assets/games/afterfall-full.webp'));
    assert.ok(!html.includes('apps/web/public/favicon.svg'));
    assert.ok(!html.includes('apps/game/public/favicon.svg'));
    assert.ok(!/id="game-(afterfall|void-dominion)"[\s\S]*?favicon\.svg/.test(html));
    assert.ok(html.includes('href="https://gamestudio42.github.io/plot42/"'));
    assert.ok(html.includes('href="https://gamestudio42.github.io/urbe-oasis/"'));
    assert.ok(html.includes('application/ld+json'));
    assert.ok(html.includes('"@type":"Organization"'));
    const patreon = "https://www.patreon.com/c/GameStudio42";
    assert.equal((html.match(new RegExp(patreon.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length, 6);
    const patreonAnchors = [...html.matchAll(new RegExp(`<a\\b[^>]*href="${patreon.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`, "g"))];
    assert.equal(patreonAnchors.length, 5);
    for (const [anchor] of patreonAnchors) {
      assert.match(anchor, /target="_blank"/);
      assert.match(anchor, /rel="noopener noreferrer"/);
    }
    assert.ok(html.includes(COPY[locale.id].supportCtaTitle));
    for (const reward of COPY[locale.id].supportCtaRewards) assert.ok(html.includes(esc(reward)), reward);
    for (const url of html.match(/https?:\/\/(?:www\.)?youtube\.com\/[^"'<\s]*/g) || []) assert.equal(url, "https://www.youtube.com/@gamestudio42br");
    assert.ok(html.includes(COPY[locale.id].title.split(" — ")[0]));
    assert.ok(!html.includes("to play in your browser and make your own"));
    assert.ok(!html.includes("undefined"));
    for (const [, anchor] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${anchor}"`), `${locale.id} missing ${anchor}`);
    assert.deepEqual(Object.keys(COPY[locale.id]).sort(), Object.keys(COPY.en).sort());
    assert.deepEqual(Object.keys(COPY[locale.id].platformLabels).sort(), Object.keys(COPY.en.platformLabels).sort());
  }
});

test("repository text cannot break out of HTML or embedded JSON", () => {
  const malicious = structuredClone(curated);
  malicious[1].title = '</script><img src=x onerror="alert(1)">';
  malicious[1].tagline.pt = '<svg onload="alert(1)">';
  const html = page(LOCALES[1], malicious);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<svg onload='));
  const payload = html.match(/<script id="games-data" type="application\/json">(.*?)<\/script>/s)[1];
  assert.equal(JSON.parse(payload)[1].title, malicious[1].title);
});

test("bundled covers and their responsive variants exist", () => {
  for (const game of curated) {
    for (const path of [game.cover, game.coverSmall]) assert.ok(existsSync(new URL(`..${path}`, import.meta.url)), path);
  }
});

test("the latest games are grouped first, with one banner and no source link for closed games", () => {
  for (const locale of LOCALES) {
    const html = page(locale, curated);
    const group = html.match(/<section class="featured-group"[\s\S]*?<\/section>/)[0];
    assert.deepEqual([...group.matchAll(/id="game-([^"]+)"/g)].map((match) => match[1]), ["porco", "mata-fechada", "wakalaki", "paiol", "retomada"]);
    assert.equal((html.match(/featured-banner/g) || []).length, 1);
    assert.ok(group.includes(COPY[locale.id].latestGames));
    const porco = group.match(/<article [^>]*id="game-porco"[\s\S]*?<\/article>/)[0];
    assert.ok(!porco.includes("code-link"));
    assert.ok(!html.includes('<option value="porco"'));
    for (const game of curated.filter((item) => item.featured)) assert.ok(COPY[locale.id].genres[game.genre], game.genre);
  }
  const withoutGroup = page(LOCALES[0], curated.filter((game) => !game.featured));
  assert.ok(!withoutGroup.includes("featured-group"));
});

test("404 has recovery links for all five languages and is not indexed", () => {
  const html = notFoundPage();
  assert.ok(html.includes('content="noindex"'));
  for (const locale of LOCALES) assert.ok(html.includes(`href="${locale.path}"`));
});

test("Snap Store and platform badges are optional, localized and retained across catalog refreshes", async () => {
  const request = async (path) => {
    if (path.startsWith("/orgs/")) return [];
    if (path.includes("/vazante/")) return { title: "Vazante", genre: "real-time-tactics", tagline: {} };
    throw new Error("404");
  };
  const withSnap = curated.filter((game) => game.snapStore).map((game) => game.name).sort();
  assert.deepEqual(withSnap, ["dead-sector", "neo-urbe", "urbe-oasis", "vazante", "void-frontier"]);
  for (const offline of [true, false]) {
    const games = await collectGames({ curated, request, offline, warn: quiet });
    assert.deepEqual(games.filter((game) => game.snapStore).map((game) => game.name).sort(), withSnap);
    for (const locale of LOCALES) {
      const html = page(locale, games);
      assert.equal((html.match(/class="snap-store-link"/g) || []).length, withSnap.length);
      assert.ok(html.includes('href="https://snapcraft.io/vazante"'));
      assert.ok(html.includes('href="https://snapcraft.io/neo-urbe"'));
      assert.ok(html.includes('src="https://snapcraft.io/en/dark/install.svg" width="182" height="56"'));
      assert.ok(html.includes(COPY[locale.id].installLinux));
      assert.ok(html.includes(COPY[locale.id].snapStoreLabel.replace("{title}", "Vazante")));
      assert.ok(html.includes(COPY[locale.id].platformLabels.browser));
      assert.ok(html.includes(COPY[locale.id].platformLabels.snap));
      assert.equal((html.match(new RegExp(COPY[locale.id].platformLabels.snap.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length, withSnap.length);
    }
  }
  const withoutStore = curated.map(({ snapStore, platforms, ...game }) => ({ ...game, platforms: ["browser"] }));
  assert.ok(!page(LOCALES[0], withoutStore).includes('class="snap-store-link"'));
  assert.ok(!page(LOCALES[0], withoutStore).includes(COPY.en.platformLabels.snap));
  const futureGame = structuredClone(withoutStore);
  const urbe = futureGame.find((game) => game.name === "urbe");
  urbe.snapStore = "https://snapcraft.io/another-game";
  urbe.platforms = ["browser", "snap"];
  assert.ok(page(LOCALES[0], futureGame).includes('href="https://snapcraft.io/another-game"'));
  assert.ok(page(LOCALES[0], futureGame).includes(COPY.en.platformLabels.snap));
  urbe.platforms = ["browser", "godot", "mobile-soon", "unknown"];
  const futureHtml = page(LOCALES[0], futureGame);
  assert.ok(futureHtml.includes(COPY.en.platformLabels.godot));
  assert.ok(futureHtml.includes(COPY.en.platformLabels["mobile-soon"]));
  assert.ok(!futureHtml.includes("unknown"));
});


test("new games keep gameplay covers and translations across discovery and outages", async () => {
  for (const offline of [true, false]) {
    const request = async path => {
      if (path.startsWith('/orgs/')) return [];
      if (path.includes('/dead-sector/')) return { title: 'Dead Sector', cover: 'apps/web/public/icon.svg', genre: 'tactics', tagline: {} };
      throw new Error('404'); // Void Frontier has no gs42.json yet.
    };
    const games = await collectGames({ curated, request, offline, warn: quiet });
    for (const name of ['dead-sector', 'void-frontier']) {
      const game = games.find(item => item.name === name);
      assert.equal(game.cover, `/assets/games/${name}-full.webp`);
      assert.equal(game.coverSmall, `/assets/games/${name}-800.webp`);
      assert.equal(game.play, `https://gamestudio42.github.io/${name}/`);
      for (const locale of LOCALES) {
        assert.ok(game.description[locale.id]);
        assert.ok(COPY[locale.id].genres[game.genre]);
        assert.ok(page(locale, games).includes(`id="game-${name}"`));
      }
    }
    for (const name of ['void-dominion', 'afterfall']) {
      const game = games.find(item => item.name === name);
      assert.equal(game.cover, `/assets/games/${name}-full.webp`);
      assert.equal(game.coverSmall, `/assets/games/${name}-800.webp`);
      assert.equal(game.play, `https://gamestudio42.github.io/${name}/`);
      assert.ok(!game.cover.includes('favicon'));
      for (const locale of LOCALES) {
        assert.ok(game.tagline[locale.id]);
        assert.ok(COPY[locale.id].genres[game.genre]);
        assert.ok(page(locale, games).includes(`id="game-${name}"`));
        assert.ok(page(locale, games).includes(game.cover));
      }
    }
  }
});
