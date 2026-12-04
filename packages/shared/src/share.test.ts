import { describe, expect, it } from 'vitest';
import { shareMessage, SHARE_MESSAGE_MAX } from './share';

describe('share message', () => {
  it('quotes the post, cut to fit at a word', () => {
    expect(shareMessage('Is the library open past midnight?')).toBe('On Cirxle: "Is the library open past midnight?"');
    const long = shareMessage(`${'word '.repeat(40)}end`);
    expect(long.startsWith('On Cirxle: "word word')).toBe(true);
    expect(long.endsWith('…"')).toBe(true);
    expect([...long].length).toBeLessThanOrEqual('On Cirxle: ""…'.length + SHARE_MESSAGE_MAX);
  });

  it('keeps it on one line', () => {
    expect(shareMessage('Line one\n\nline two')).toBe('On Cirxle: "Line one line two"');
  });
});
