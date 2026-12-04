export interface PaintingScene {
  title: string;
  regions: readonly { id: string; label: string; path: string }[];
  lines?: string;
  editControls?: boolean;
}

export const studioScenes = {
  kite: { title: 'Kite', regions: [
    { id: 'top', label: 'top of the kite', path: 'M80 12 126 51H34Z' },
    { id: 'bottom', label: 'bottom of the kite', path: 'M34 51h92L80 98Z' },
  ], lines: 'M80 98q16 4 8 15t12 10' },
  flower: { title: 'Flower', regions: [
    { id: 'petals', label: 'petals', path: 'M69 22C47 1 31 29 44 43c-25 0-24 33 1 32-5 22 26 26 34 9 11 20 40 11 36-8 24 1 25-28 5-34 15-23-14-42-28-21-5-19-19-19-23 1ZM97 53A17 17 0 1 1 63 53a17 17 0 1 1 34 0Z' },
    { id: 'middle', label: 'middle of the flower', path: 'M97 53A17 17 0 1 1 63 53a17 17 0 1 1 34 0Z' },
  ], lines: 'M80 89v25m0-8q-19-12-27 2l27 3' },
  butterfly: { title: 'Butterfly', regions: [
    { id: 'left', label: 'left wing', path: 'M74 59C60 25 15 12 14 37c0 19 13 24 25 30-27 21 0 48 25 21l10-17Z' },
    { id: 'right', label: 'right wing', path: 'M86 59c14-34 59-47 60-22 0 19-13 24-25 30 27 21 0 48-25 21L86 71Z' },
  ], lines: 'M80 52v43m-3-45-11-14m17 14 11-14' },
  balloon: { title: 'Balloon', regions: [
    { id: 'balloon', label: 'balloon', path: 'M80 10C18 10 35 83 76 91l-7 7h22l-7-7c41-8 58-81-4-81Z' },
  ], lines: 'M80 99c22 10-20 12 0 21' },
  umbrella: { title: 'Umbrella', regions: [
    { id: 'left', label: 'left of the umbrella', path: 'M16 62Q27 18 80 20q-24 12-29 42-18-16-35 0Z' },
    { id: 'middle', label: 'middle of the umbrella', path: 'M51 62q5-30 29-42 24 12 29 42-29-18-58 0Z' },
    { id: 'right', label: 'right of the umbrella', path: 'M109 62q-5-30-29-42 53-2 64 42-17-16-35 0Z' },
  ], lines: 'M80 55v45c0 12-17 12-17 0' },
  car: { title: 'Toy car', regions: [
    { id: 'body', label: 'body of the car', path: 'M19 69Q19 54 42 53l15-27h45l17 26q24 3 24 20v13H19Z' },
  ], lines: 'M59 35h40l10 18H48Zm-28 50a12 12 0 1 0 24 0m45 0a12 12 0 1 0 24 0' },
  boat: { title: 'Sailboat', regions: [
    { id: 'sail', label: 'sail', path: 'M76 14 27 68h49Z' },
    { id: 'hull', label: 'bottom of the boat', path: 'M14 76h133l-21 32H36Z' },
  ], lines: 'M78 16v60m-9 38q13-6 26 0m10 0q13-6 26 0' },
  apple: { title: 'Apple', regions: [
    { id: 'fruit', label: 'apple', path: 'M80 36c-30-18-59 0-52 33 5 23 22 40 36 35l16-5 16 5c14 5 31-12 36-35 7-33-22-51-52-33Z' },
    { id: 'leaf', label: 'leaf of the apple', path: 'M80 31q2-25 39-19-3 19-39 19Z' },
  ], lines: 'M80 34q0-18-12-23' },
  tree: { title: 'Tree', regions: [
    { id: 'crown', label: 'top of the tree', path: 'M47 82c-24 0-33-25-17-39 0-17 11-27 30-27C76 1 101 5 110 24c19 2 30 17 25 33 9 14-5 26-25 25Z' },
  ], lines: 'M72 82v23H59m32-23v23h15' },
  garden: { title: 'Studio garden', regions: [
    { id: 'sun', label: 'sun', path: 'M135 31a20 20 0 1 1-40 0 20 20 0 1 1 40 0Z' },
    { id: 'hill', label: 'hill', path: 'M13 112V92Q44 49 79 82q34-29 68 6v24Z' },
  ], lines: 'M115 5V1m25 7 5-5m-3 29h10' },
} as const satisfies Record<string, PaintingScene>;
