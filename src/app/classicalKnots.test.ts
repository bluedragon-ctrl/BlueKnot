import { testKnots } from './classicalKnots.ts';
import { CLASSICAL } from './handTying.ts';

testKnots(
  Object.keys(CLASSICAL).filter((name) => !name.includes('object')),
  // The red rope passes through a blue one.
  ['cow hitch, 2, 1, 1', 'munter hitch, 2, 1, 1', 'munter hitch, 2, 1, 1.6'],
);
