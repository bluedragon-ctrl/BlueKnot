import { testKnots3D } from './classicalKnots3D.ts';
import { CLASSICAL } from './handTying.ts';

testKnots3D(Object.keys(CLASSICAL).filter((name) => !name.includes('object')));
