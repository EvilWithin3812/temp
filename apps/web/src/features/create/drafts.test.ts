import { describe, expect, it } from 'vitest';
import { checkLost, initialLostDraft, lostSummary, whenIso } from './lostDraft';
import { checkMatch, initialMatchDraft, matchSummary, playersNeeded, withSport, withTotal } from './matchDraft';
import { checkRide, initialRideDraft, MAX_SEATS_FOR_OTHERS, rideSummary } from './rideDraft';
import { checkSell, cleanPrice, initialSellDraft, sellSummary } from './sellDraft';

const now = new Date(2026, 10, 29, 10, 7);

describe('ride draft', () => {
  const base = initialRideDraft(now);

  it('starts an hour out, on a 30-min window, with 3 seats', () => {
    expect(base).toMatchObject({ direction: 'leaving', slot: { dayOffset: 0, minutes: 11 * 60 + 15 }, timing: 'window', seatsForOthers: 3 });
  });

  it('names what is missing', () => {
    expect(checkRide(base, now)).toEqual({ ok: false, missing: 'Add a destination' });
    expect(checkRide({ ...base, destination: 'Pari Chowk', slot: { dayOffset: 0, minutes: 300 } }, now)).toEqual({ ok: false, missing: 'Pick a later time' });
  });

  it('builds departAt / windowEnd and counts the organizer in seatsTotal', () => {
    const check = checkRide({ ...base, destination: '  IGI Airport T3 ', note: ' Small bags ' }, now);
    expect(check).toEqual({
      ok: true,
      input: {
        direction: 'leaving',
        destination: 'IGI Airport T3',
        departAt: new Date(2026, 10, 29, 11, 15).toISOString(),
        windowEnd: new Date(2026, 10, 29, 11, 45).toISOString(),
        seatsTotal: 4,
        note: 'Small bags',
      },
    });
    const exact = checkRide({ ...base, destination: 'Pari Chowk', timing: 'exact', seatsForOthers: MAX_SEATS_FOR_OTHERS }, now);
    expect(exact.ok && exact.input.windowEnd).toBeUndefined();
    expect(exact.ok && exact.input.seatsTotal).toBe(6);
  });

  it('summarises live', () => {
    expect(rideSummary(base, now)).toBe("Pick where you're headed to continue");
    expect(rideSummary({ ...base, destination: 'IGI Airport T3' }, now)).toBe('To IGI Airport T3 · Today · 11:15–11:45 AM · 3 seats');
    expect(rideSummary({ ...base, direction: 'returning', destination: 'Pari Chowk', timing: 'exact', seatsForOthers: 1, slot: { dayOffset: 6, minutes: 330 } }, now))
      .toBe('From Pari Chowk · Sat 5 Dec · 5:30 AM · 1 seat');
  });
});

describe('sell draft', () => {
  it('names what is missing, in order', () => {
    let d = initialSellDraft;
    expect(checkSell(d)).toEqual({ ok: false, missing: 'Add a title' });
    d = { ...d, title: 'Casio calculator' };
    expect(checkSell(d)).toEqual({ ok: false, missing: 'Set a price' });
    d = { ...d, price: '900' };
    expect(checkSell(d)).toEqual({ ok: false, missing: 'Pick a category' });
    d = { ...d, category: 'Electronics' };
    expect(checkSell(d)).toEqual({ ok: false, missing: 'Pick the condition' });
    d = { ...d, condition: 'Like new' };
    expect(checkSell(d, { ok: false, missing: 'Uploading…' })).toEqual({ ok: false, missing: 'Uploading…' });
    const ids = ['0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60', '7c1e2d3f-5b6a-4d7e-8f90-a1b2c3d4e5f6'];
    expect(checkSell(d, { ok: true, ids })).toEqual({
      ok: true,
      input: {
        title: 'Casio calculator', pricePaise: 90_000, category: 'Electronics', condition: 'Like new', details: undefined,
        photoLabels: ['Casio calculator', 'Casio calculator, photo 2'], photoIds: ids,
      },
    });
    expect(checkSell(d)).toMatchObject({ ok: true, input: { photoLabels: [], photoIds: undefined } });
  });

  it('keeps the price numeric', () => {
    expect(cleanPrice('₹3,200')).toBe('3200');
    expect(cleanPrice('007')).toBe('7');
    expect(cleanPrice('0')).toBe('0');
    expect(cleanPrice('12345678')).toBe('123456');
  });

  it('summarises live', () => {
    expect(sellSummary(initialSellDraft)).toBe('Add a title and a price to list it');
    expect(sellSummary({ ...initialSellDraft, title: 'Lamp', price: '3200', category: 'Hostel', condition: 'Good' }, 1))
      .toBe('₹3,200 · Hostel stuff · Good · 1 photo');
  });
});

describe('lost/found draft', () => {
  it('is anonymous by default', () => {
    expect(initialLostDraft.anonymous).toBe(true);
  });

  it('names what is missing, including the check question for found items', () => {
    expect(checkLost(initialLostDraft, now)).toEqual({ ok: false, missing: 'Say what it is' });
    const lost = { ...initialLostDraft, what: 'Grey hoodie' };
    expect(checkLost(lost, now)).toEqual({ ok: false, missing: 'Say where you last had it' });
    const found = { ...lost, kind: 'found' as const, where: 'Library' };
    expect(checkLost(found, now)).toEqual({ ok: false, missing: 'Write the check question' });
    expect(checkLost({ ...found, askCheck: false }, now).ok).toBe(true);
  });

  it('only sends a check question for found items', () => {
    const lost = checkLost({ ...initialLostDraft, what: 'Bottle', where: 'Mess', checkQuestion: 'Colour?' }, now);
    expect(lost.ok && lost.input.checkQuestion).toBeUndefined();
    const found = checkLost({ ...initialLostDraft, kind: 'found', what: 'ID card', where: 'Mess', checkQuestion: ' Which course? ', anonymous: false }, now);
    expect(found).toEqual({
      ok: true,
      input: { kind: 'found', what: 'ID card', where: 'Mess', when: now.toISOString(), checkQuestion: 'Which course?', anonymous: false, photoIds: undefined },
    });
  });

  it('waits for the photo to upload, then sends its id', () => {
    const d = { ...initialLostDraft, what: 'Bottle', where: 'Mess' };
    expect(checkLost(d, now, { ok: false, missing: 'Uploading…' })).toEqual({ ok: false, missing: 'Uploading…' });
    expect(checkLost(d, now, { ok: false, missing: 'Retry or remove photo' })).toEqual({ ok: false, missing: 'Retry or remove photo' });
    const ids = ['0b9f3c2e-4a1d-4c55-9f0e-1d2c3b4a5f60'];
    expect(checkLost(d, now, { ok: true, ids })).toMatchObject({ ok: true, input: { photoIds: ids } });
    expect(checkLost(d, now)).toMatchObject({ ok: true, input: { photoIds: undefined } });
  });

  it('turns when chips into ISO times', () => {
    expect(whenIso('Yesterday', now)).toBe(new Date(now.getTime() - 86_400_000).toISOString());
  });

  it('summarises live', () => {
    expect(lostSummary(initialLostDraft)).toBe('Describe the item to continue');
    expect(lostSummary({ ...initialLostDraft, kind: 'found', what: 'Earbuds', where: 'Library' })).toBe('Found: Earbuds · Library · today');
  });
});

describe('match draft', () => {
  const base = initialMatchDraft(now);

  it('defaults to badminton tonight at 7, needing 2', () => {
    expect(base).toEqual({ sport: 'Badminton', slot: { dayOffset: 0, minutes: 19 * 60 }, playersTotal: 4, playersAlreadyIn: 2 });
    expect(playersNeeded(base)).toBe(2);
    expect(matchSummary(base, now)).toBe('Badminton · Today 7:00 PM · need 2');
  });

  it('resets the group size per sport and keeps at least one spot open', () => {
    const football = withSport(base, 'Football');
    expect(football.playersTotal).toBe(10);
    const tt = withSport({ ...football, playersAlreadyIn: 6 }, 'Table tennis');
    expect(tt).toMatchObject({ playersTotal: 2, playersAlreadyIn: 1 });
    expect(withTotal({ ...base, playersAlreadyIn: 3 }, 3).playersAlreadyIn).toBe(2);
  });

  it('validates against the shared schema', () => {
    expect(checkMatch(base, now)).toEqual({
      ok: true,
      input: { sport: 'Badminton', startsAt: new Date(2026, 10, 29, 19, 0).toISOString(), playersTotal: 4, playersAlreadyIn: 2 },
    });
    expect(checkMatch({ ...base, slot: { dayOffset: 0, minutes: 60 } }, now)).toEqual({ ok: false, missing: 'Pick a later time' });
  });
});
