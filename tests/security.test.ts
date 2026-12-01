import { describe, expect, it, vi } from 'vitest';

// Unit tests never touch the database or the auth system
vi.mock('@/lib/prisma', () => ({ default: {} }));
vi.mock('@/lib/access', () => ({ requireUser: vi.fn() }));

const { encryptSecret, decryptSecret, safeEqual } = await import('@/lib/suite/server');
const { isChatWebhook } = await import('@/lib/suite/integrations');

describe('token encryption (AES-256-GCM)', () => {
  it('round-trips and never stores the plain value', () => {
    const sealed = encryptSecret('ghp_example_token_value');
    expect(sealed).not.toContain('ghp_example_token_value');
    expect(sealed.startsWith('v1.')).toBe(true);
    expect(decryptSecret(sealed)).toBe('ghp_example_token_value');
  });

  it('uses a fresh IV each time', () => {
    expect(encryptSecret('same')).not.toBe(encryptSecret('same'));
  });

  it('detects tampering', () => {
    const [v, iv, tag, data] = encryptSecret('secret').split('.');
    const flipped = data.slice(0, -1) + (data.endsWith('A') ? 'B' : 'A');
    expect(() => decryptSecret([v, iv, tag, flipped].join('.'))).toThrow();
    expect(() => decryptSecret('not-a-secret')).toThrow();
  });

  it('compares signatures in constant time', () => {
    expect(safeEqual('sha256=abc', 'sha256=abc')).toBe(true);
    expect(safeEqual('sha256=abc', 'sha256=abd')).toBe(false);
    expect(safeEqual('short', 'longer-value')).toBe(false);
  });
});

describe('chat webhook allowlist (prevents requests to internal addresses)', () => {
  it('accepts only the providers’ own HTTPS webhook URLs', () => {
    expect(isChatWebhook('slack', 'https://hooks.slack.com/services/T0/B0/xyz')).toBe(true);
    expect(isChatWebhook('discord', 'https://discord.com/api/webhooks/1/abc')).toBe(true);
    expect(isChatWebhook('teams', 'https://acme.webhook.office.com/webhookb2/abc')).toBe(true);
  });

  it('rejects other hosts, plain HTTP and look-alikes', () => {
    for (const [p, url] of [
      ['slack', 'http://hooks.slack.com/services/x'],
      ['slack', 'https://hooks.slack.com.evil.com/services/x'],
      ['slack', 'https://169.254.169.254/latest/meta-data'],
      ['discord', 'https://discord.com/channels/1'],
      ['teams', 'https://evil.com/webhook.office.com'],
      ['slack', 'not a url'],
    ] as const) {
      expect(isChatWebhook(p, url), url).toBe(false);
    }
  });
});
