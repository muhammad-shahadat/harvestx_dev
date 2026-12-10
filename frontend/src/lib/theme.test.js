import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, readTheme, saveTheme } from './theme';

function mockSystemDark(matches) {
  window.matchMedia = vi.fn().mockReturnValue({ matches, addEventListener: vi.fn() });
}

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    mockSystemDark(false);
  });

  it('defaults to system and ignores bad saved values', () => {
    expect(readTheme()).toBe('system');
    localStorage.setItem('harvestx.theme', 'purple');
    expect(readTheme()).toBe('system');
  });

  it('saves and reads the theme', () => {
    saveTheme('dark');
    expect(readTheme()).toBe('dark');
  });

  it('sets the dark class for dark, removes it for light', () => {
    applyTheme('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    applyTheme('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('follows the OS for system', () => {
    mockSystemDark(true);
    applyTheme('system');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });
});
