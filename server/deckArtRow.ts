import { existsSync } from 'node:fs';
import sharp from 'sharp';

/**
 * The deck-builder row of a card Kolodahs keeps without a deck tile (a
 * catalog-only card such as the event reward BE_EVENT_103): the same 400x80
 * layout drawn here, mana gem and name over a band of the card's own art.
 */
export type DeckRowCard = { cost: number; name: string; legendary: boolean };

const WIDTH = 400;
const HEIGHT = 80;
// The art fills the right part; the fade under the name starts at its left edge.
const ART_LEFT = 100;
const ART_WIDTH = WIDTH - ART_LEFT;
// Faces sit a little above the middle of HearthstoneJSON art.
const ART_FOCUS = 0.42;
const NAME_LEFT = 70;
const NAME_BOX = { width: 290, height: 30 };
const COST_BOX = { width: 44, height: 40 };
const GEM_CENTER_X = 34;
const BACKGROUND = '#24170e';

const markup = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** One line of white (or shadow) text, shrunk to fit the box when the name is long. */
async function textLayer(
  text: string, color: string, box: { width: number; height: number }, fontFile?: string,
): Promise<{ data: Buffer; width: number; height: number }> {
  const font = fontFile && existsSync(fontFile) ? fontFile : null;
  const { data, info } = await sharp({ text: {
    text: `<span foreground="${color}">${markup(text)}</span>`,
    // The trailing comma ends Pango's family list: the family name itself contains spaces and brackets.
    font: font ? 'Belwe Bd BT [Rus by me],' : 'sans bold',
    ...(font ? { fontfile: font } : {}),
    rgba: true, wrap: 'none', ...box,
  } }).png().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** White text with a dark outline and drop shadow, as Kolodahs draws it; `left: null` centres it on the mana gem. */
async function outlinedText(text: string, left: number | null, box: { width: number; height: number }, fontFile?: string) {
  const [face, shadow] = await Promise.all([textLayer(text, '#ffffff', box, fontFile), textLayer(text, '#000000', box, fontFile)]);
  const top = Math.max(0, Math.round(HEIGHT / 2 - face.height / 2));
  const x = left ?? Math.max(0, Math.round(GEM_CENTER_X - face.width / 2));
  const blurred = await sharp(shadow.data).blur(1.6).png().toBuffer();
  const outline = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => ({
    input: shadow.data, left: Math.max(0, x + dx), top: Math.min(HEIGHT - shadow.height, Math.max(0, top + dy)),
  }));
  return [
    { input: blurred, left: x, top: Math.min(HEIGHT - shadow.height, top + 2) },
    ...outline,
    { input: face.data, left: x, top },
  ];
}

const overlay = (legendary: boolean) => Buffer.from(`
  <svg width="${WIDTH}" height="${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="fade" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0.25" stop-color="${BACKGROUND}"/>
        <stop offset="0.62" stop-color="${BACKGROUND}" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="gem" cx="0.38" cy="0.32" r="0.8">
        <stop offset="0" stop-color="#9fd4ff"/><stop offset="0.45" stop-color="#2f6fc4"/><stop offset="1" stop-color="#0d2a5c"/>
      </radialGradient>
    </defs>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#fade)"/>
    <polygon points="34,10 58,24 58,56 34,70 10,56 10,24" fill="url(#gem)" stroke="#d9ecff" stroke-width="2.5"/>
    ${legendary ? `<polygon points="382,26 386,36 397,36 388,43 391,54 382,47 373,54 376,43 367,36 378,36"
      fill="#f3a634" stroke="#5a3000" stroke-width="1.5"/>` : ''}
  </svg>`);

/**
 * Composes the row from the card's square art (`crop`: the art without
 * HearthstoneJSON's white padding). Returns a 400x80 PNG.
 */
export async function composeDeckRow(
  card: DeckRowCard,
  art: Buffer,
  crop: { left: number; top: number; size: number },
  fontFile?: string,
): Promise<Buffer> {
  const bandHeight = Math.max(1, Math.round(crop.size * HEIGHT / ART_WIDTH));
  const bandTop = Math.min(crop.top + crop.size - bandHeight, Math.max(crop.top, Math.round(crop.top + crop.size * ART_FOCUS - bandHeight / 2)));
  const band = await sharp(art).extract({ left: crop.left, top: bandTop, width: crop.size, height: bandHeight })
    .resize({ width: ART_WIDTH, height: HEIGHT, fit: 'cover' }).png().toBuffer();
  const [cost, name] = await Promise.all([
    outlinedText(String(card.cost), null, COST_BOX, fontFile),
    outlinedText(card.name, NAME_LEFT, NAME_BOX, fontFile),
  ]);
  return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4, background: BACKGROUND } })
    .composite([{ input: band, left: ART_LEFT, top: 0 }, { input: overlay(card.legendary), left: 0, top: 0 }, ...cost, ...name])
    .png()
    .toBuffer();
}
