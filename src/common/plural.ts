/** "1 asset", "2 assets". */
export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** The pronoun for that many things: "it" for one, "them" for more. */
export function itOrThem(count: number): string {
  return count === 1 ? 'it' : 'them';
}
