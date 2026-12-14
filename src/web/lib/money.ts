export { parseEuro } from '../../shared/fees.ts';

export const euroInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
