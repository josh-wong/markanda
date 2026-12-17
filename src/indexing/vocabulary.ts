/**
 * Maps each term to a dense numeric id. The note cache owns one, which every scan interns into,
 * so ids stay valid across scans and for cached records; it only grows, until Clear cache
 * replaces it. Workers never see it: the main thread interns the plain-string counts each
 * batch returns.
 */
export class Vocabulary {
  private readonly idsByTerm = new Map<string, number>();
  private readonly terms: string[] = [];

  get size(): number {
    return this.terms.length;
  }

  /** Returns the term's id, assigning the next free one the first time the term is seen. */
  intern(term: string): number {
    let id = this.idsByTerm.get(term);
    if (id === undefined) {
      id = this.terms.length;
      this.idsByTerm.set(term, id);
      this.terms.push(term);
    }
    return id;
  }

  /** Undefined for a term no note has contained. */
  idOf(term: string): number | undefined {
    return this.idsByTerm.get(term);
  }

  /** Undefined for an id this vocabulary never assigned. */
  termOf(id: number): string | undefined {
    return this.terms[id];
  }

  /** The terms with ids from `firstId` up, in id order. Empty when `firstId` is at or past the end. */
  termsFrom(firstId: number): string[] {
    return this.terms.slice(firstId);
  }
}
