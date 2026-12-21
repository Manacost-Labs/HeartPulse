import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { replayEmbedBody } from '../apps/public-web/lib/embedBodies';
import { embedDocument } from '../apps/public-web/lib/embedDocument';
import type { PublicReplay } from '../apps/public-web/lib/publicReplay';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import type { BoardMinionCard } from '../src/shared/ui/minionBoardModel';

const SEVEN_MINIONS: BoardMinionCard[] = [
  { cardId: 'BGS_018', name: 'Голдринн, Великий волк', attack: 64, health: 88, baseAttack: 8, baseHealth: 8, golden: true, keywords: ['TAUNT', 'REBORN', 'DEATHRATTLE'] },
  { cardId: 'BG25_008', name: 'Элементаль-драконоид', attack: 1420, health: 1950, baseAttack: 4, baseHealth: 4, golden: false, keywords: ['DIVINE_SHIELD', 'WINDFURY'] },
  { cardId: 'BG26_172', name: 'Сварливый рокочун', attack: 124, health: 210, baseAttack: 10, baseHealth: 10, golden: true, keywords: ['VENOMOUS', 'STEALTH'] },
  { cardId: 'BG21_013', name: 'Бронированный змей', attack: 18, health: 7, baseAttack: 6, baseHealth: 12, damaged: true, golden: false, keywords: ['FROZEN'] },
  { cardId: 'BG26_817', name: 'Коллекционер мечей', attack: 240, health: 310, baseAttack: 6, baseHealth: 4, golden: true, keywords: ['MEGA_WINDFURY', 'TRIGGER'] },
  // Bottom-row slot on narrow viewports with Taunt + Divine Shield + Reborn + large stats.
  { cardId: 'BG27_084', name: 'Шустрый скарабей', attack: 1420, health: 1950, baseAttack: 3, baseHealth: 2, golden: false, keywords: ['TAUNT', 'DIVINE_SHIELD', 'REBORN', 'DEATHRATTLE'] },
  { cardId: 'BG26_135', name: 'Музыкант Южных Морей', attack: 4, health: 4, baseAttack: 4, baseHealth: 4, golden: false, keywords: ['IMMUNE', 'SILENCED'] },
];

function buildEmbedHtml(count: number): string {
  const replay: PublicReplay = {
    id: 'EmbedLay01',
    kind: 'battlegrounds',
    createdAt: '2026-12-21T18:00:00.000Z',
    summary: {
      mode: 'Поля сражений',
      result: '',
      resultKey: 'Win',
      turns: 14,
      placement: 1,
      heroName: 'Гафф Рунический Тотем',
      heroCardId: 'BG20_HERO_242',
      opponentHeroName: '',
      opponentHeroCardId: '',
      opponentArchetype: '',
      deckCode: '',
      finalBoard: SEVEN_MINIONS.slice(0, count),
    },
    turns: [],
  };
  return embedDocument({
    title: '1-е место: Гафф Рунический Тотем',
    body: replayEmbedBody(replay),
    back: 'https://hearthpulse.net/replay/EmbedLay01/',
    script: 'board',
  });
}

function chromeExecutable(): string | undefined {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH;
  const fallback = process.platform === 'win32'
    ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    : '/usr/bin/google-chrome';
  return existsSync(fallback) ? fallback : undefined;
}

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

test('BG replay embed keeps every minion and stat number visible above the footer from 320px to 600px', { timeout: 60_000 }, async () => {
  const publicRoot = resolve(process.cwd(), 'public');
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const match = /^\/embed\/(\d+)$/.exec(url.pathname);
    if (match) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(buildEmbedHtml(Number(match[1])));
      return;
    }
    if (url.pathname.startsWith('/api/card-image/')) {
      res.writeHead(200, { 'Content-Type': 'image/png' }).end(TINY_PNG);
      return;
    }
    const pubFile = resolve(join(publicRoot, url.pathname.replace(/^\/+/, '')));
    if (pubFile.startsWith(publicRoot) && existsSync(pubFile) && !url.pathname.endsWith('/')) {
      res.writeHead(200, { 'Content-Type': 'image/webp' }).end(readFileSync(pubFile));
      return;
    }
    res.writeHead(404).end();
  });

  let browser;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    browser = await launchBrowser({ executablePath: chromeExecutable(), headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();

    for (const width of [320, 360, 480, 600]) {
      await page.setViewport({ width, height: 360, deviceScaleFactor: 1 });
      for (const count of [1, 4, 7]) {
        await page.goto(`${origin}/embed/${count}`, { waitUntil: 'load' });
        const metrics = await page.evaluate(() => {
          const main = document.querySelector('main')!;
          const footer = document.querySelector('footer')!;
          const openBtn = document.querySelector('.hp-open')!;
          const buttons = [...document.querySelectorAll('.hp-mino-btn')].map(el => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          });
          const statTexts = [...document.querySelectorAll('.hp-mino-st')].map(el => {
            const r = el.getBoundingClientRect();
            return { bottom: r.bottom, top: r.top };
          });
          const mainRect = main.getBoundingClientRect();
          const footerRect = footer.getBoundingClientRect();
          const openRect = openBtn.getBoundingClientRect();
          return {
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            mainScrollOverflow: main.scrollHeight - main.clientHeight,
            mainTop: mainRect.top,
            mainBottom: mainRect.bottom,
            footerTop: footerRect.top,
            openBottom: openRect.bottom,
            buttons,
            statTexts,
          };
        });

        const tag = `${width}x360 count=${count}`;
        assert.ok(metrics.overflowX <= 1, `${tag}: horizontal overflow ${metrics.overflowX}`);
        assert.ok(metrics.mainScrollOverflow <= 1, `${tag}: main vertical scroll ${metrics.mainScrollOverflow}`);
        assert.equal(metrics.buttons.length, count, `${tag}: button count`);
        assert.equal(metrics.statTexts.length, count * 2, `${tag}: stat label count`);
        assert.ok(metrics.openBottom <= metrics.footerTop + 1, `${tag}: CTA clipped under footer (${metrics.openBottom} > ${metrics.footerTop})`);

        for (const [index, rect] of metrics.buttons.entries()) {
          assert.ok(rect.left >= -1 && rect.right <= width + 1, `${tag} minion #${index + 1} clipped horizontally: ${JSON.stringify(rect)}`);
          assert.ok(rect.top >= metrics.mainTop - 1 && rect.bottom <= metrics.footerTop + 1,
            `${tag} minion #${index + 1} clipped under footer: bottom=${rect.bottom} footerTop=${metrics.footerTop}`);
        }
        for (const [index, rect] of metrics.statTexts.entries()) {
          assert.ok(rect.bottom <= metrics.footerTop + 1, `${tag} stat #${index + 1} clipped under footer: ${rect.bottom} > ${metrics.footerTop}`);
        }

        const rows = new Map<number, number>();
        for (const rect of metrics.buttons) {
          const rowKey = Math.round(rect.top / 20);
          rows.set(rowKey, (rows.get(rowKey) ?? 0) + 1);
        }
        if (count === 7 && width < 480) {
          assert.deepEqual([...rows.values()], [4, 3], `${tag}: expected 4+3 two-row wrap, got ${[...rows.values()]}`);
        } else {
          assert.equal(rows.size, 1, `${tag}: expected single row, got ${rows.size}`);
        }
      }
    }
  } finally {
    await browser?.close();
    server.close();
  }
});
