import { describe, expect, it } from 'vitest';
import { publicAuthor } from './authors';
import { createMatchInput, createPostInput, POST_MAX_LENGTH } from './index';

describe('publicAuthor', () => {
  it('rejects anything carrying an email', () => {
    expect(publicAuthor.safeParse({ kind: 'email', email: 'a@bennett.edu.in' }).success).toBe(false);
  });
  it('strips unknown keys so identity cannot leak through content', () => {
    const parsed = publicAuthor.parse({ kind: 'anonymous', email: 'a@bennett.edu.in' });
    expect(parsed).toEqual({ kind: 'anonymous' });
  });
  it('a named author is a first name with optional course and year, never an enrollment number', () => {
    expect(publicAuthor.safeParse({ kind: 'named', name: 'Aarav', course: 'CSE', year: 3 }).success).toBe(true);
    expect(publicAuthor.safeParse({ kind: 'named', name: 'Aarav' }).success).toBe(true);
    expect(publicAuthor.safeParse({ kind: 'enrollment', enrollment: 'E22CSEU0451' }).success).toBe(false);
    expect(publicAuthor.parse({ kind: 'named', name: 'Aarav', enrollment: 'E22CSEU0451' })).toEqual({ kind: 'named', name: 'Aarav' });
  });
  it('has no per-thread labels: anonymous is always just Anonymous', () => {
    expect(publicAuthor.options.map((o) => o.shape.kind.value)).toEqual(['anonymous', 'named']);
    expect(publicAuthor.parse({ kind: 'anonymous', label: 1 })).toEqual({ kind: 'anonymous' });
  });
});

describe('createPostInput', () => {
  it(`caps text at ${POST_MAX_LENGTH} characters`, () => {
    const r = createPostInput.safeParse({ flair: 'discussion', text: 'x'.repeat(POST_MAX_LENGTH + 1), anonymous: true });
    expect(r.success).toBe(false);
  });
  it('requires 2–4 poll options', () => {
    expect(createPostInput.safeParse({ flair: 'food', text: 'q', anonymous: true, pollOptions: ['a'] }).success).toBe(false);
    expect(createPostInput.safeParse({ flair: 'food', text: 'q', anonymous: true, pollOptions: ['a', 'b'] }).success).toBe(true);
  });
});

describe('createMatchInput', () => {
  it('needs at least one open spot', () => {
    expect(createMatchInput.safeParse({ sport: 'Badminton', startsAt: 'x', playersTotal: 4, playersAlreadyIn: 4 }).success).toBe(false);
  });
});
