import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const projectDir = fileURLToPath(new URL("../", import.meta.url));
const migrationsDir = new URL("../drizzle/", import.meta.url);
const origin = "https://security-watch.test";
const feedUrl = "https://publisher.test/rss";
const feedName = "Fixture Publisher";
const dayStart = Date.parse("2026-12-30T00:00:00Z");
const minute = 60_000;
const bindings = { env: {}, pending: [] };

// Run the actual API route and collector with local replacements for the hosting APIs.
const bundle = await build({
  absWorkingDir: projectDir,
  stdin: {
    contents: 'export { GET } from "./app/api/news/route.ts"; export { readCollectionPlan, readCollectionSnapshot } from "./lib/news-collection.ts";',
    resolveDir: projectDir,
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  plugins: [{
    name: "worker-bindings",
    setup(builder) {
      builder.onResolve({ filter: /^(cloudflare:workers|next\/server)$/ }, ({ path }) => ({
        path, namespace: "test-bindings",
      }));
      builder.onLoad({ filter: /.*/, namespace: "test-bindings" }, ({ path }) => ({
        contents: path === "next/server" ? "export const NextResponse = Response;" : [
          "const bindings = globalThis.newsTestBindings;",
          "export const env = bindings.env;",
          "export const waitUntil = (promise) => bindings.pending.push(promise);",
        ].join("\n"),
      }));
    },
  }],
});
globalThis.newsTestBindings = bindings;
const { GET, readCollectionPlan, readCollectionSnapshot } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
delete globalThis.newsTestBindings;

function databaseBinding(sqlite) {
  function prepare(sql, values = []) {
    function execute() {
      const statement = sqlite.prepare(sql);
      return statement.columns().length
        ? { results: statement.all(...values) }
        : { meta: { changes: Number(statement.run(...values).changes) } };
    }
    return { bind: (...params) => prepare(sql, params), run: async () => execute(), execute };
  }

  return {
    prepare,
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function article(slug, time) {
  return { title: "해킹 보도 " + slug, url: origin + "/articles/" + slug, publishedAt: new Date(time).toISOString() };
}

function rss(articles = []) {
  const items = articles.map(({ title, url, publishedAt }) =>
    "<item><title>" + title + "</title><link>" + url + "</link><pubDate>" + publishedAt + "</pubDate></item>"
  );
  return new Response("<rss version='2.0'><channel>" + items.join("") + "</channel></rss>");
}

async function fixture(t, publisherResponse) {
  t.mock.timers.enable({ apis: ["Date"], now: dayStart });
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  for (const migration of readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(new URL(migration, migrationsDir), "utf8"));
  }
  sqlite.prepare("INSERT INTO feed_sources (name, url, category) VALUES (?, ?, ?)").run(feedName, feedUrl, "hacking");
  const db = databaseBinding(sqlite);
  const jobs = (await readCollectionPlan(db)).jobs;
  const feedKey = jobs.find(({ source }) => source.url === feedUrl).key;
  const fixtureUrls = new Set(jobs.map(({ source }) => source.url));
  bindings.env.DB = db;

  const calls = t.mock.method(globalThis, "fetch", async (input) => {
    const url = String(input);
    assert.ok(fixtureUrls.has(url), "Unexpected request to " + url);
    if (url === feedUrl) return publisherResponse();
    if (new URL(url).pathname === "/national/incident/") {
      return new Response('<script id="fusion-metadata">Fusion.contentCache = {"story-feed":{"fixture":{"data":{"content_elements":[{}]}}}}; Fusion.layout = {}</script>');
    }
    return rss();
  });
  const errors = t.mock.method(console, "error", () => {});
  t.mock.method(console, "info", () => {});
  t.mock.method(console, "warn", () => {});

  async function readNews(watch = false) {
    const response = await GET(new Request(origin + "/api/news" + (watch ? "?watch=1" : "")));
    assert.equal(response.status, 200);
    return response.json();
  }

  async function finishCollection() {
    await Promise.all(bindings.pending.splice(0));
    assert.equal(errors.mock.callCount(), 0, "Background collection failed");
  }

  return { calls, jobs, feedKey, readNews, finishCollection, sqlite, db };
}

test("simultaneous dashboard requests run only one RSS collection", { timeout: 5000 }, async (t) => {
  const saved = article("initial", dayStart - minute);
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const app = await fixture(t, async () => {
    started.resolve();
    await gate.promise;
    return rss([saved]);
  });

  try {
    const visitors = await Promise.all(Array.from({ length: 8 }, () => app.readNews(true)));
    const collectionStarted = await Promise.race([
      started.promise.then(() => true),
      Promise.all(bindings.pending).then(() => false),
    ]);
    assert.ok(collectionStarted, "No collection reached the fixture feed");
    const during = await app.readNews(true);
    for (const response of [...visitors, during]) {
      assert.deepEqual(response.articles, []);
      assert.ok(!response.checkedAt);
      assert.equal(response.refreshAfterMs, 5000);
    }
  } finally {
    gate.resolve();
    await app.finishCollection();
  }

  assert.equal(app.calls.mock.callCount(), app.jobs.length);
  const updated = await app.readNews(true);
  assert.equal(updated.checkedAt, new Date(dayStart).toISOString());
  assert.deepEqual(updated.articles.map(({ url }) => url), [saved.url]);
  await app.finishCollection();
  assert.equal(app.calls.mock.callCount(), app.jobs.length, "Fresh snapshots must not trigger another collection");
});

test("a failed RSS refresh preserves articles and the last successful collection time", async (t) => {
  const saved = article("retained", dayStart - minute);
  let fail = false;
  const app = await fixture(t, () => fail ? new Response(null, { status: 503 }) : rss([saved]));

  await app.readNews(true);
  await app.finishCollection();
  const before = await app.readNews();
  const previous = before.sources.find(({ name }) => name === feedName);
  assert.equal(previous.ok, true);
  assert.equal(previous.count, 1);
  assert.equal(previous.collectedAt, before.checkedAt);

  fail = true;
  t.mock.timers.tick(3 * minute);
  await app.readNews(true);
  await app.finishCollection();
  const after = await app.readNews();
  const source = after.sources.find(({ name }) => name === feedName);
  assert.deepEqual(after.articles, before.articles);
  assert.equal(source.ok, false);
  assert.equal(source.stale, true);
  assert.equal(source.httpStatus, 503);
  assert.equal(source.count, 1);
  assert.equal(source.collectedAt, previous.collectedAt);
  assert.equal(source.checkedAt, after.checkedAt);
  assert.ok(Date.parse(after.checkedAt) > Date.parse(before.checkedAt));
});

test("future publication times are excluded from snapshots and the dashboard", async (t) => {
  const past = article("past", dayStart - minute);
  const current = article("current", dayStart);
  const future = article("future", dayStart + minute);
  const app = await fixture(t, () => rss([future, current, past]));

  await app.readNews(true);
  await app.finishCollection();
  const snapshot = (await readCollectionSnapshot(app.db)).feeds.get(app.feedKey);
  assert.deepEqual(snapshot.articles.map(({ url }) => url), [current.url, past.url]);

  // Exercise the read-side check against an existing snapshot with a future date.
  const storedFuture = { ...snapshot.articles[0], ...future };
  app.sqlite.prepare("UPDATE news_collection_feeds SET result = ? WHERE feed_key = ?").run(
    JSON.stringify({ ...snapshot, articles: [storedFuture, ...snapshot.articles] }),
    app.feedKey,
  );
  const displayed = await app.readNews();
  assert.deepEqual(displayed.articles.map(({ url }) => url), [current.url, past.url]);
  assert.equal(displayed.sources.find(({ name }) => name === feedName).count, 2);
});
