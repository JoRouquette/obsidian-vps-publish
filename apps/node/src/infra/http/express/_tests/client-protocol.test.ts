import { isClientProtocolSupported } from '../client-protocol';

describe('isClientProtocolSupported', () => {
  it('counts an absent version as 1', () => {
    expect(isClientProtocolSupported(undefined, 1)).toBe(true);
    expect(isClientProtocolSupported(undefined, 2)).toBe(false);
  });

  it('accepts the minimum and anything newer', () => {
    expect(isClientProtocolSupported(2, 2)).toBe(true);
    expect(isClientProtocolSupported(3, 2)).toBe(true);
    expect(isClientProtocolSupported(1, 2)).toBe(false);
  });
});
