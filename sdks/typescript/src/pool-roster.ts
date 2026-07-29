import { Observable, type ReadonlyObservable } from "./emitter.js";
import type { PoolMember } from "./pool-types.js";

/**
 * Tracks the members of the currently-entered pool as a reactive list, keeping
 * membership bookkeeping out of the {@link Pool} protocol orchestration.
 */
export class PoolRoster {
  private members = new Map<string, PoolMember>();
  private readonly _members$ = new Observable<PoolMember[]>([]);

  /** Read-only view of the current pool's members. */
  get members$(): ReadonlyObservable<PoolMember[]> {
    return this._members$;
  }

  add(member: PoolMember): void {
    this.members.set(member.id, member);
    this.publish();
  }

  addAll(members: PoolMember[]): void {
    for (const member of members) {
      this.members.set(member.id, member);
    }
    this.publish();
  }

  remove(id: string): void {
    this.members.delete(id);
    this.publish();
  }

  clear(): void {
    this.members.clear();
    this._members$.set([]);
  }

  private publish(): void {
    this._members$.set([...this.members.values()]);
  }
}
