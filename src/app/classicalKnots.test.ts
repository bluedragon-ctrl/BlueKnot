import { testKnots } from './classicalKnots.ts';
import { CLASSICAL } from './handTying.ts';

testKnots(Object.keys(CLASSICAL).filter((name) => !name.includes('object')));
