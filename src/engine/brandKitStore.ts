import type { BrandKitSettings } from '../types/project';

const BRAND_KIT_STORAGE_KEY = 'chalkcut_brand_kit_v1';

export const DEFAULT_BRAND_KIT: BrandKitSettings = {
  enabled: false,
  channelName: '',
  teacherName: '',
  primaryColor: '#4F46E5',
  accentColor: '#059669',
  logoDataUrl: undefined,
  watermarkPosition: 'top-right',
  watermarkOpacity: 0.78,
  defaultYoutubeFooter: 'Like, Share & Subscribe for upcoming lectures and study notes!',
};

export function loadBrandKit(): BrandKitSettings {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_BRAND_KIT;
    const raw = localStorage.getItem(BRAND_KIT_STORAGE_KEY);
    if (!raw) return DEFAULT_BRAND_KIT;
    const parsed = JSON.parse(raw) as Partial<BrandKitSettings>;
    return { ...DEFAULT_BRAND_KIT, ...parsed };
  } catch {
    return DEFAULT_BRAND_KIT;
  }
}

export function saveBrandKit(kit: BrandKitSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(BRAND_KIT_STORAGE_KEY, JSON.stringify(kit));
  } catch {
    // ignore quota errors
  }
}

export function resetBrandKit(): BrandKitSettings {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(BRAND_KIT_STORAGE_KEY);
  } catch {
    // ignore
  }
  return DEFAULT_BRAND_KIT;
}
