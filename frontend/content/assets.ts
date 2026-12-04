import type { AssetKind, AssetRef } from '../domain/catalog';
import mark from '../assets/branding/mark.svg';
import milo from '../assets/mascot/milo.svg';
import letters from '../assets/world/letters.svg';
import landscape from '../assets/world/landscape.webp';

export interface Asset extends AssetRef {
  url: string;
  status: 'pilot' | 'approved' | 'prototype';
  format: 'svg' | 'webp' | 'png' | 'sprite' | 'audio';
}

export const assets: Readonly<Record<string, Asset>> = {
  mark: { id: 'mark', kind: 'branding', alt: '', url: mark, status: 'pilot', format: 'svg' },
  milo: { id: 'milo', kind: 'mascot', alt: 'Milo the fox', url: milo, status: 'pilot', format: 'svg' },
  letters: { id: 'letters', kind: 'world', alt: '', url: letters, status: 'pilot', format: 'svg' },
  landscape: { id: 'landscape', kind: 'world', alt: '', url: landscape, status: 'pilot', format: 'webp' },
};

export function asset(id: string, kind: AssetKind): AssetRef {
  return { id, kind, alt: assets[id]?.alt ?? '' };
}

export function studentAsset(ref: AssetRef | undefined): Asset | undefined {
  const entry = ref && assets[ref.id];
  return entry && entry.kind === ref.kind && entry.status !== 'prototype' ? entry : undefined;
}
