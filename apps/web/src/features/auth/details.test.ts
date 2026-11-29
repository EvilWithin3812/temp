import { describe, expect, it } from 'vitest';
import { batchLabel, initials, rideNameOptions } from './details';

describe('sign-in details', () => {
  it('derives the batch from the enrollment number', () => {
    expect(batchLabel('E23BBAU0107', 4)).toBe('2023 · 4th year');
    expect(batchLabel('E25CSEU0907', 1)).toBe('2025 · 1st year');
    expect(batchLabel('E22CSEU0451', 2)).toBe('2022 · 2nd year');
    expect(batchLabel('E21ECEU0213', 3)).toBe('2021 · 3rd year');
  });

  it('offers "Kabir" and "Kabir M." only when there is a surname', () => {
    expect(rideNameOptions('Kabir Malhotra').map((o) => o.label)).toEqual(['Kabir', 'Kabir M.']);
    expect(rideNameOptions(' Kabir ').map((o) => o.label)).toEqual(['Kabir']);
  });

  it('builds initials', () => {
    expect(initials('Kabir Malhotra')).toBe('KM');
    expect(initials('')).toBe('?');
  });
});
