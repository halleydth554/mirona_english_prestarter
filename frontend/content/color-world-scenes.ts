import type { PaintingScene } from './studio-scenes';

export const colorWorldScenes = {
  'garden-wings': { title: 'Garden butterfly', regions: [
    { id: 'left-wing', label: 'left wing', path: 'M75 65C49 20 8 11 12 42c1 13 12 22 31 29-28 19-17 34 1 33 18-1 27-16 31-34Z' },
    { id: 'right-wing', label: 'right wing', path: 'M85 65c26-45 67-54 63-23-1 13-12 22-31 29 28 19 17 34-1 33-18-1-27-16-31-34Z' },
  ], lines: 'M80 103V50m0 1-12-12m12 12 12-12' },
  'garden-bloom': { title: 'Pond flower', regions: [
    { id: 'petals', label: 'petals', path: 'M64 36q-15-32 11-29 13 2 15 22 20-24 35-11 14 13-4 29 30 7 25 24-7 17-35 11-1 22-20 24-18 1-23-22-24 14-37-2-11-19 11-31-8-19 22-15Zm36 22a17 17 0 1 0-34 0 17 17 0 1 0 34 0Z' },
    { id: 'middle', label: 'middle', path: 'M100 58a17 17 0 1 0-34 0 17 17 0 1 0 34 0Z' },
  ], lines: 'M81 103v16m0-6q15-13 25-12m-25 14q-15-12-26-10' },
  'safari-bird': { title: 'Safari bird', editControls: true, regions: [
    { id: 'body', label: 'body', path: 'M11 44 50 64q20-21 29-36c19-29 42-17 50 1l17 11-16 11c-4 32-33 47-63 43L24 83 40 73Z M102 61q-11 32-43 12 19-14 43-12Z' },
    { id: 'wing', label: 'wing', path: 'M102 61q-11 32-43 12 19-14 43-12Z' },
  ], lines: 'M78 94l-6 18H62m35-20-3 20h12m13-78h1' },
  'safari-jeep': { title: 'Safari jeep', editControls: true, regions: [
    { id: 'door', label: 'door', path: 'M56 58h48v36H56Z' },
    { id: 'hood', label: 'hood', path: 'M105 59h31l12 13v22h-43Z' },
  ], lines: 'M56 94H13V61h43m-24-1 15-32h56l13 29m-40-29v29m-15 39a13 13 0 0 1-26 0m98 0a13 13 0 0 1-26 0' },
  'safari-ball': { title: 'Camp ball', editControls: true, regions: [
    { id: 'upper', label: 'top of the ball', path: 'M31 65a49 49 0 0 1 98 0Z' },
    { id: 'lower', label: 'bottom of the ball', path: 'M31 65h98a49 49 0 0 1-98 0Z' },
  ] },
} as const satisfies Record<string, PaintingScene>;

export type ColorWorldScene = keyof typeof colorWorldScenes;
export const colorWorldSceneId = (name: ColorWorldScene) => name + '.v1';
