export const learningColors = {
  red: '#DF4144', green: '#43964B', blue: '#3683D8', yellow: '#F6D52D', purple: '#9356C8',
  pink: '#F48BBD', black: '#252528', white: '#FFFFFF', brown: '#744632', gray: '#919497', orange: '#F58228',
} as const;
export type LearningColor = keyof typeof learningColors;
export const studioColorIds = ['red', 'green', 'blue', 'yellow', 'purple'] as const;
export const gardenColorIds = ['pink', 'black', 'white', 'brown', 'gray', 'orange'] as const;
export const learningColorIds = [...studioColorIds, ...gardenColorIds];
export const isLearningColor = (value: unknown): value is LearningColor =>
  typeof value === 'string' && Object.hasOwn(learningColors, value);
