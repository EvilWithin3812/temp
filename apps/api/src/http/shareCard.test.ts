import { describe, expect, it } from 'vitest';
import { canDraw, drawCard, type CardContent } from './shareCard';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const card = (text: string): CardContent => ({ chip: 'Buy & Sell', text, colours: { fill: '#FAC775', text: '#633806' } });

describe('share card fonts', () => {
  it('can draw a Buy & Sell price, Latin Extended letters and common punctuation', () => {
    expect(canDraw('Cycle, barely used · ₹3,500')).toBe(true);
    expect(canDraw('Łódź “notes” – 50% off…')).toBe(true);
    expect(canDraw('ก')).toBe(false); // Thai: not in the bundled fonts
    expect(canDraw('Ѐ')).toBe(false); // Cyrillic
  });

  it('draws ₹ as a real glyph, not the missing-glyph box', async () => {
    const rupee = await drawCard(card('Cycle · ₹350'));
    expect(rupee.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    // Two characters missing from every font both draw as the same box, so their cards match...
    const missingA = await drawCard(card('Cycle · ก350'));
    const missingB = await drawCard(card('Cycle · ข350'));
    expect(missingA.equals(missingB)).toBe(true);
    // ...while ₹ (from the latin-ext font) draws something else.
    expect(rupee.equals(missingA)).toBe(false);
  });
});
