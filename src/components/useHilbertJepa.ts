import { useSyncExternalStore } from 'react';
import {
  hilbertJepaController,
  type HilbertJepaSnapshot,
} from '../engine/hilbertJepaController';

export function useHilbertJepaSnapshot(): HilbertJepaSnapshot {
  return useSyncExternalStore(
    hilbertJepaController.subscribe,
    hilbertJepaController.getSnapshot,
    hilbertJepaController.getSnapshot,
  );
}
