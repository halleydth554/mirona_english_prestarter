import { colorOf } from '../exercises/primitives';
import { exerciseFixtureContext } from './fixtures';

export function fixtureAsset(id: string) {
  const shapes: Record<string, string> = {
    circle: '<circle cx="32" cy="32" r="24"/>', square: '<rect x="10" y="10" width="44" height="44" rx="3"/>',
    triangle: '<path d="M32 5 58 55H6Z"/>', rectangle: '<rect x="5" y="16" width="54" height="32" rx="3"/>',
    star: '<path d="m32 5 7 18 20 1-15 13 5 20-17-11-17 11 5-20L5 24l20-1Z"/>',
    heart: '<path d="M32 55C4 36 5 16 17 13c7-2 12 2 15 7 4-5 9-9 16-7 12 3 13 23-16 42Z"/>',
    diamond: '<path d="m32 5 25 27-25 27-25-27Z"/>', oval: '<ellipse cx="32" cy="32" rx="26" ry="17"/>',
  };
  const isSwatch = id.startsWith('swatch-');
  const object = isSwatch ? '<rect x="4" y="4" width="56" height="56" rx="14"/>' : shapes[id.replace(/^shape-/, '')];
  if (!object || !exerciseFixtureContext.assets.some(asset => asset.id === id && asset.approved)) return undefined;
  const fill = isSwatch ? colorOf(id.slice(7)) : '#80b4a0';
  return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="' +
    fill + '" stroke="#21473b" stroke-width="2">' + object + '</svg>');
}
