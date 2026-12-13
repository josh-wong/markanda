import { describe, expect, it } from 'vitest';
import { buildModeFor, contentSecurityPolicy } from './contentSecurityPolicy';

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split('; ').map((directive) => {
      const [name = '', ...sources] = directive.split(' ');
      return [name, sources];
    }),
  );
}

describe('buildModeFor', () => {
  it('returns offline when the measurement ID is unset or empty', () => {
    expect(buildModeFor(undefined)).toBe('offline');
    expect(buildModeFor('')).toBe('offline');
  });

  it('returns hosted for a GA4 measurement ID', () => {
    expect(buildModeFor('G-ABC123XYZ')).toBe('hosted');
  });

  it('throws when the measurement ID is malformed', () => {
    expect(() => buildModeFor('UA-12345-1')).toThrow(/GA_MEASUREMENT_ID/);
    expect(() => buildModeFor('G-abc"; script-src *')).toThrow(/GA_MEASUREMENT_ID/);
  });
});

describe('contentSecurityPolicy', () => {
  it('blocks every connection and names no Google domain in the offline build', () => {
    const policy = contentSecurityPolicy('offline');

    expect(directives(policy).get('connect-src')).toEqual(["'none'"]);
    expect(policy).not.toMatch(/google/i);
  });

  it('allows only Google analytics domains beyond self in the hosted build', () => {
    const hosted = directives(contentSecurityPolicy('hosted'));

    expect(hosted.get('script-src')).toEqual(["'self'", 'https://*.googletagmanager.com']);
    expect(hosted.get('img-src')).toEqual(["'self'", 'https://*.google-analytics.com', 'https://*.googletagmanager.com']);
    expect(hosted.get('connect-src')).toEqual([
      "'self'",
      'https://*.google-analytics.com',
      'https://*.analytics.google.com',
      'https://*.googletagmanager.com',
    ]);
  });

  it.each(['hosted', 'offline'] as const)('keeps the shared lockdown directives in the %s build', (mode) => {
    const policy = directives(contentSecurityPolicy(mode));

    expect(policy.get('default-src')).toEqual(["'self'"]);
    expect(policy.get('worker-src')).toEqual(['blob:']);
    expect(policy.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy.get('form-action')).toEqual(["'none'"]);
    expect(policy.get('base-uri')).toEqual(["'none'"]);
    expect(policy.get('object-src')).toEqual(["'none'"]);
  });

  it.each(['hosted', 'offline'] as const)('never allows inline or evaluated scripts in the %s build', (mode) => {
    const policy = contentSecurityPolicy(mode);

    expect(policy).not.toContain("'unsafe-eval'");
    expect(directives(policy).get('script-src') ?? []).not.toContain("'unsafe-inline'");
  });

  it('lists self in every hosted directive that overrides default-src', () => {
    const hosted = directives(contentSecurityPolicy('hosted'));

    for (const name of ['script-src', 'img-src', 'connect-src', 'style-src']) {
      expect(hosted.get(name), name).toContain("'self'");
    }
  });
});
