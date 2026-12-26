// useLiveQuery yang menunggu selama tab tersembunyi (lihat tab.ts). Semua komponen memakai versi ini, bukan langsung dari dexie-react-hooks.
import Dexie from 'dexie';
import { useLiveQuery as base } from 'dexie-react-hooks';
import { asleep, awake } from './tab';

/** Dexie.Promise menjaga zona pelacakan liveQuery, sehingga query tetap ikut berubah setelah tab bangun. */
export const whenAwake = <T,>(q: () => Promise<T> | T) => (): Promise<T> | T =>
  asleep() ? (new Dexie.Promise<void>((ok) => { awake().then(ok); }).then(q) as unknown as Promise<T>) : q();

export function useLiveQuery<T>(q: () => Promise<T> | T, deps?: unknown[]): T | undefined {
  return base(whenAwake(q), deps);
}
