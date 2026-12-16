import { describe, expect, it } from 'vitest';

import { matchesSection, resolveSection } from './settings-sections';

describe('resolveSection', () => {
  it('keeps known sections', () => {
    expect(resolveSection('whatsapp')).toBe('whatsapp');
    expect(resolveSection('messaging')).toBe('messaging');
  });

  it('sends the legacy tabs to their merged home', () => {
    expect(resolveSection('tags')).toBe('data');
    expect(resolveSection('custom-fields')).toBe('data');
    expect(resolveSection('fields')).toBe('data');
    expect(resolveSection('deals')).toBe('data');
    expect(resolveSection('api')).toBe('data');
    expect(resolveSection('templates')).toBe('messaging');
    expect(resolveSection('inbox')).toBe('messaging');
    expect(resolveSection('quick-replies')).toBe('messaging');
  });

  it('sends the retired appearance tab to the profile', () => {
    expect(resolveSection('appearance')).toBe('profile');
  });

  it('falls back to the landing for anything unknown', () => {
    expect(resolveSection(null)).toBe('overview');
    expect(resolveSection('')).toBe('overview');
    expect(resolveSection('nope')).toBe('overview');
  });
});

describe('matchesSection', () => {
  const appearance = {
    label: 'Appearance',
    keywords: 'theme dark mode light mode color',
  };

  it('shows everything for an empty query', () => {
    expect(matchesSection('', appearance.label, appearance.keywords)).toBe(
      true
    );
    expect(matchesSection('   ', appearance.label, appearance.keywords)).toBe(
      true
    );
  });

  it('matches on the label', () => {
    expect(
      matchesSection('appear', appearance.label, appearance.keywords)
    ).toBe(true);
  });

  it('matches on a keyword the label never mentions', () => {
    expect(
      matchesSection('dark mode', appearance.label, appearance.keywords)
    ).toBe(true);
  });

  it('requires every term, so two ideas do not find one section', () => {
    expect(
      matchesSection('dark api', appearance.label, appearance.keywords)
    ).toBe(false);
  });

  it('ignores case and diacritics on both sides', () => {
    expect(
      matchesSection('CONTRASEÑA', 'Seguridad', 'contraseña sesiones')
    ).toBe(true);
    expect(
      matchesSection('contrasena', 'Seguridad', 'contraseña sesiones')
    ).toBe(true);
  });
});
