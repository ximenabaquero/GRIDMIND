import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BossPortrait } from "@/app/features/boss/BossPortrait";
import { getBossForWeek, getMonsterForWeek } from "@/app/features/boss/bosses";
import { MONSTER_ART, MONSTER_PALETTE, MONSTER_SWEAT } from "@/app/features/boss/monsterArt";
import { MONSTER_IDS, MONSTER_SIZE, MonsterSprite } from "@/app/features/boss/MonsterSprite";

const known = new Set([".", ...Object.keys(MONSTER_PALETTE)]);
const drawnWith = (rows: readonly string[]) => rows.every((row) => [...row].every((char) => known.has(char)));

describe("the art of the bosses", () => {
  it("has ten creatures, each a 32×32 bitmap drawn with the palette", () => {
    expect(MONSTER_IDS).toHaveLength(10);
    for (const id of MONSTER_IDS) {
      const { body } = MONSTER_ART[id];
      expect(body, id).toHaveLength(MONSTER_SIZE);
      expect(body.every((row) => row.length === MONSTER_SIZE), id).toBe(true);
      expect(drawnWith(body), id).toBe(true);
    }
  });

  it("no two of them are the same drawing", () => {
    expect(new Set(MONSTER_IDS.map((id) => MONSTER_ART[id].body.join("\n"))).size).toBe(10);
  });

  it("each one has its shut eyes and its hurt face: pieces that fit in the bitmap and change it", () => {
    for (const id of MONSTER_IDS) {
      const art = MONSTER_ART[id];
      for (const piece of [art.blink, art.hurt]) {
        expect(piece.rows.length, id).toBeGreaterThan(0);
        expect(new Set(piece.rows.map((row) => row.length)).size, id).toBe(1);
        expect(piece.x >= 0 && piece.x + piece.rows[0].length <= MONSTER_SIZE, id).toBe(true);
        expect(piece.y >= 0 && piece.y + piece.rows.length <= MONSTER_SIZE, id).toBe(true);
        expect(drawnWith(piece.rows), id).toBe(true);
        // Every pixel it paints is another colour than the body's there.
        const changes = piece.rows.flatMap((row, dy) =>
          [...row].map((char, dx) => char === "." || char !== art.body[piece.y + dy][piece.x + dx])
        );
        expect(changes.every(Boolean), id).toBe(true);
        expect(piece.rows.join("").replaceAll(".", "").length, id).toBeGreaterThan(3);
      }
      expect(art.hurt.rows.join("\n"), id).not.toBe(art.blink.rows.join("\n"));
    }
  });

  it("the drop of sweat fits next to each one", () => {
    for (const id of MONSTER_IDS) {
      const [x, y] = MONSTER_ART[id].sweat;
      expect(x >= 0 && x + MONSTER_SWEAT[0].length <= MONSTER_SIZE, id).toBe(true);
      expect(y >= 0 && y + MONSTER_SWEAT.length <= MONSTER_SIZE, id).toBe(true);
    }
  });
});

describe("which creature each boss is", () => {
  const weeks = Array.from({ length: 10 }, (_, i) => `2026-W${String(40 + i).padStart(2, "0")}`);

  it("ten weeks in a row meet the ten of them, each with its own name", () => {
    expect(new Set(weeks.map(getMonsterForWeek)).size).toBe(10);
    expect(new Set(weeks.map((week) => getBossForWeek(week).name)).size).toBe(10);
  });

  it("the name and the creature go together", () => {
    const pairs = Object.fromEntries(weeks.map((week) => [getBossForWeek(week).name, getMonsterForWeek(week)]));
    expect(pairs).toEqual({
      "El Procrastinador": "procrastinador",
      "La Distracción": "distraccion",
      "El Agotamiento": "agotamiento",
      "La Pereza": "pereza",
      "El Caos": "caos",
      "La Duda": "duda",
      "El Perfeccionismo": "perfeccionismo",
      "El Olvido": "olvido",
      "La Comodidad": "comodidad",
      "El Miedo": "miedo",
    });
  });
});

describe("MonsterSprite", () => {
  it("draws the creature at the size asked, hidden from screen readers", () => {
    const html = renderToStaticMarkup(<MonsterSprite monster="caos" size={128} />);
    expect(html).toContain('<svg aria-hidden="true" data-monster="caos" data-monster-face="idle" width="128" height="128" viewBox="0 0 32 32"');
    expect(html).not.toContain("boss-blink");
    expect(html).not.toContain("boss-sweat");
  });

  it("the hurt face goes over the body, in place of the blinking", () => {
    const idle = renderToStaticMarkup(<MonsterSprite monster="miedo" blinks />);
    const hurt = renderToStaticMarkup(<MonsterSprite monster="miedo" face="hurt" blinks />);
    const { blink, hurt: piece } = MONSTER_ART.miedo;
    expect(idle).toContain(`<g transform="translate(${blink.x} ${blink.y})"><g class="boss-blink">`);
    expect(hurt).toContain(`<g transform="translate(${piece.x} ${piece.y})">`);
    expect(hurt).not.toContain("boss-blink");
    expect(hurt.length).toBeGreaterThan(renderToStaticMarkup(<MonsterSprite monster="miedo" />).length);
  });

  it("sweats where its drop goes", () => {
    const [x, y] = MONSTER_ART.duda.sweat;
    expect(renderToStaticMarkup(<MonsterSprite monster="duda" sweats />)).toContain(
      `<g transform="translate(${x} ${y})"><g class="boss-sweat">`
    );
  });
});

describe("BossPortrait", () => {
  const portrait = (props: Partial<Parameters<typeof BossPortrait>[0]> = {}) =>
    renderToStaticMarkup(<BossPortrait monster="agotamiento" {...props} />);

  it("alive and well: its creature, floating and blinking", () => {
    const html = portrait();
    expect(html).toContain('data-boss-state="idle"');
    expect(html).toContain('data-monster="agotamiento" data-monster-face="idle" width="64"');
    expect(html).toContain("pixel-bob");
    expect(html).toContain("boss-blink");
    expect(html).not.toContain("data-boss-hit");
    expect(html).not.toContain("boss-sweat");
  });

  it("a task done: it flinches with its hurt face", () => {
    const html = portrait({ hit: "task" });
    expect(html).toContain('data-boss-hit="task"');
    expect(html).toContain('data-monster-face="hurt"');
    expect(html).toMatch(/class="flex boss-hit"/);
    expect(html).not.toContain("pixel-bob");
    expect(html).not.toContain("boss-blink");
  });

  it("a whole day: the blow is the hard one", () => {
    const html = portrait({ hit: "day" });
    expect(html).toContain('data-boss-hit="day"');
    expect(html).toMatch(/class="flex boss-hit-hard"/);
  });

  it("with half its HP gone it sweats; with a quarter left it also shakes", () => {
    expect(portrait({ strain: 1 })).toContain("boss-sweat");
    expect(portrait({ strain: 1 })).toContain("pixel-bob");
    const worst = portrait({ strain: 2 });
    expect(worst).toContain("boss-sweat");
    expect(worst).toContain("boss-tremble");
    expect(worst).not.toContain("pixel-bob");
  });

  it("a beaten or wounded boss keeps its hurt face; one that escaped or is still to come doesn't", () => {
    expect(portrait({ state: "defeated" })).toContain('data-monster-face="hurt"');
    expect(portrait({ state: "wounded" })).toContain('data-monster-face="hurt"');
    expect(portrait({ state: "escaped" })).toContain('data-monster-face="idle"');
    expect(portrait({ state: "hidden" })).toContain('data-monster-face="idle"');
  });

  it("only a boss that is alive feels a blow, sweats or blinks", () => {
    for (const state of ["defeated", "wounded", "escaped", "hidden"] as const) {
      const html = portrait({ state, hit: "day", strain: 2 });
      expect(html, state).not.toContain("data-boss-hit");
      expect(html, state).not.toContain("boss-hit");
      expect(html, state).not.toContain("boss-sweat");
      expect(html, state).not.toContain("boss-tremble");
      expect(html, state).not.toContain("boss-blink");
    }
  });

  it("is bigger in the result of the week", () => {
    expect(portrait({ size: 128 })).toContain('width="128" height="128"');
  });
});
