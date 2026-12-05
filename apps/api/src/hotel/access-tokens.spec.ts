import {
  hashQrToken,
  newRoomQrToken,
  newStayAccessCode,
} from './access-tokens.js';

describe('Hotel access tokens', () => {
  it('creates distinct opaque QR tokens and stable hashes', () => {
    const first = newRoomQrToken();
    const second = newRoomQrToken();

    expect(first).not.toBe(second);
    expect(hashQrToken(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashQrToken(first)).toBe(hashQrToken(first));
    expect(hashQrToken(first)).not.toBe(first);
  });

  it('creates distinct stay access codes', () => {
    expect(newStayAccessCode()).not.toBe(newStayAccessCode());
  });
});
