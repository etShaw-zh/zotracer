const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, statSync } = require("node:fs");
const sharp = require("sharp");

for (const [readme, imageSuffix, videoSuffix] of [
  ["README.md", "", "-en"],
  ["README-zhCN.md", "-zhCN", ""],
]) {
  test(
    readme + " offers both demo formats and a reduced-motion cover",
    async () => {
      const text = readFileSync(readme, "utf8");
      const links = [
        ...text.matchAll(
          /href="https:\/\/zotracer\.xiaojianjun\.cn\/media\/(promo-[^"]+\.mp4)"/g,
        ),
      ].map((m) => m[1]);
      const movies = ["landscape", "portrait"].map(
        (layout) => `promo-${layout}${videoSuffix}.mp4`,
      );
      assert.deepEqual(new Set(links), new Set(movies));
      for (const name of movies) {
        assert.ok(statSync("site/media/" + name).size > 0);
        const { width, height } = await sharp(
          "site/media/" + name.replace(".mp4", ".jpg"),
        ).metadata();
        assert.equal(width > height, name.includes("landscape"));
      }
      const preview = `doc/imgs/readme/promo-preview${imageSuffix}.webp`;
      const cover = `doc/imgs/readme/promo-cover${imageSuffix}.jpg`;
      const picture = text.match(/<picture>[\s\S]*?<\/picture>/)[0];
      assert.match(picture, /prefers-reduced-motion: no-preference/);
      assert.ok(picture.includes(`srcset="${preview}"`));
      assert.ok(picture.includes(`src="${cover}"`));
      const animation = await sharp(preview).metadata();
      const fallback = await sharp(cover).metadata();
      assert.ok(animation.pages > 1);
      const expectedHeight =
        (animation.width * fallback.height) / fallback.width;
      assert.ok(Math.abs(animation.height - expectedHeight) < 1);
    },
  );
}

test("the demo loads on demand and offers matching bilingual subtitle timings", () => {
  const hero = readFileSync("site/partials/hero.html", "utf8");
  const player = hero.match(/<video\b[\s\S]*?<\/video>/)[0];
  assert.match(player, /<video[^>]*preload="none"/);
  assert.doesNotMatch(player, /<video[^>]*\bsrc=|<source\b|\bautoplay\b/);
  const cues = ["en", "zh"].map((lang) => {
    const name = `promo-${lang}.vtt`;
    assert.ok(player.includes(`src="./media/${name}"`));
    const vtt = readFileSync("site/media/" + name, "utf8");
    assert.match(vtt, /^WEBVTT/);
    return vtt.match(/^\d{2}:\d{2}:\d{2}\.\d{3} --> .+$/gm);
  });
  assert.ok(cues[0]?.length);
  assert.deepEqual(cues[0], cues[1]);
});
