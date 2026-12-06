import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { excerpt } from '@circle/shared';
import satori from 'satori';

/**
 * The picture behind a shared link (docs/TECH.md decision 42): a 1200 × 630 PNG drawn on the server,
 * dark like the app, with a coloured chip, big text and "cirxle." at the bottom. Pure drawing: the
 * caller decides what may be shown (never a name or anything about a person).
 *
 * `satori` lays it out as SVG with the Inter font; `@resvg/resvg-wasm` turns that into a PNG. Both run
 * as WebAssembly, so the same code works on a laptop and on the ARM Lambda. In the Lambda bundle the
 * wasm and font files sit in `share-card/` next to the code (infra copies them); locally they come
 * from node_modules.
 *
 * Inter comes in two subsets: "latin" (ASCII, U+00A0-00FF, punctuation U+2000-206F) and "latin-ext"
 * (U+0100-024F and currency signs such as ₹). Satori only falls back to a font of another family, so
 * latin-ext is loaded as "Inter Ext" and listed after "Inter".
 */

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

/** A chip's colours: a light fill and its dark text. */
export interface ChipColours {
  fill: string;
  text: string;
}

export interface CardContent {
  /** The chip at the top, e.g. "Question". */
  chip: string;
  colours: ChipColours;
  /** The big text: the post, or a ride / game line. Already checked by `canDraw`. */
  text: string;
}

const INK = '#121212';
const PAPER = '#F6F5F2';
const COBALT = '#2B44FF';
const PAD_X = 76;
const TEXT_WIDTH = CARD_WIDTH - 2 * PAD_X;
/** Characters of text a card holds (cut at a word with "…" beyond). */
export const CARD_TEXT_MAX = 170;

const require = createRequire(import.meta.url);

function asset(bundled: string, fromPackage: string): Buffer {
  const inBundle = fileURLToPath(new URL(`./share-card/${bundled}`, import.meta.url));
  return readFileSync(existsSync(inBundle) ? inBundle : require.resolve(fromPackage));
}

type Font = Parameters<typeof satori>[1]['fonts'][number];

let ready: Promise<Font[]> | null = null;

/** Loads the wasm and the fonts once per server. */
function load(): Promise<Font[]> {
  ready ??= (async () => {
    await initWasm(asset('resvg.wasm', '@resvg/resvg-wasm/index_bg.wasm'));
    const font = (name: string, weight: 400 | 600, bundled: string, file: string): Font => ({
      name, weight, style: 'normal', data: asset(bundled, `@fontsource/inter/files/${file}`),
    });
    return [
      font('Inter', 400, 'inter-400.woff', 'inter-latin-400-normal.woff'),
      font('Inter', 600, 'inter-600.woff', 'inter-latin-600-normal.woff'),
      font('Inter Ext', 400, 'inter-ext-400.woff', 'inter-latin-ext-400-normal.woff'),
      font('Inter Ext', 600, 'inter-ext-600.woff', 'inter-latin-ext-600-normal.woff'),
    ];
  })();
  return ready;
}

/**
 * Text the bundled fonts can draw: ASCII and Latin letters with accents (U+00A0-024F, latin +
 * latin-ext), general punctuation (U+2010-2027, U+2030-205E: dashes, “”, …, ‰) and ₹ (U+20B9,
 * latin-ext). Anything else (another script, an emoji) would show as empty boxes, so the caller falls back to
 * the logo card. Emoji are removed first by `forCard`.
 */
export function canDraw(text: string): boolean {
  return /^[\u0020-\u007E\u00A0-\u024F\u2010-\u2027\u2030-\u205E\u20B9\n]*$/.test(text);
}

/** The text as the card shows it: emoji and joiners removed, whitespace collapsed. */
export function forCard(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u200D|\uFE0F/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Shorter text gets bigger type, so a one-liner fills the card and a long post still fits. */
function fontSize(text: string): number {
  const n = [...text].length;
  if (n <= 50) return 72;
  if (n <= 110) return 58;
  if (n <= 180) return 48;
  return 42;
}

/** The PNG for `content`. */
export async function drawCard(content: CardContent): Promise<Buffer> {
  const fonts = await load();
  // Long posts are cut at a word with "…" before drawing, so they always fit in four lines.
  const text = excerpt(content.text, CARD_TEXT_MAX);
  const size = fontSize(text);
  const tree = {
    type: 'div',
    props: {
      style: {
        width: CARD_WIDTH, height: CARD_HEIGHT, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
        padding: `64px ${PAD_X}px 56px`, background: INK, fontFamily: "Inter, 'Inter Ext'",
      },
      children: [
        {
          type: 'div',
          props: {
            style: {
              display: 'flex', alignSelf: 'flex-start', padding: '10px 26px', borderRadius: 999,
              background: content.colours.fill, color: content.colours.text, fontSize: 30, fontWeight: 600,
            },
            children: content.chip,
          },
        },
        {
          type: 'div',
          props: {
            style: { display: 'flex', flexGrow: 1, alignItems: 'center', width: TEXT_WIDTH, padding: '24px 0' },
            children: {
              type: 'div',
              props: {
                style: { display: 'flex', width: TEXT_WIDTH, color: PAPER, fontSize: size, fontWeight: 600, lineHeight: 1.2, letterSpacing: -1 },
                children: text,
              },
            },
          },
        },
        {
          type: 'div',
          props: {
            style: { display: 'flex', alignItems: 'flex-end', color: PAPER, fontSize: 44, fontWeight: 600, letterSpacing: -1.5 },
            children: [
              { type: 'span', props: { children: 'cirxle' } },
              { type: 'span', props: { style: { color: COBALT }, children: '.' } },
            ],
          },
        },
      ],
    },
  };
  const svg = await satori(tree as Parameters<typeof satori>[0], {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    fonts,
  });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: CARD_WIDTH } }).render().asPng());
}
