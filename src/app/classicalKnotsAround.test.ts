import { testKnots } from './classicalKnots.ts';
import { CLASSICAL } from './handTying.ts';

// These take longest, so they have a file of their own.
testKnots(Object.keys(CLASSICAL).filter((name) => name.includes('object')));
