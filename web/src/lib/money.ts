/** An amount in the smallest unit of a currency that has hundredths, as people read it. */
export const money = (amount: number, currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount / 100);
export const day = (date: string) => new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
export const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** What n projects cost, given that very small amounts cannot be charged. The server decides in the end. */
export const totalOf = (unit: number, n: number, minimum: number) => Math.max(unit, Math.ceil(minimum / n)) * n;
