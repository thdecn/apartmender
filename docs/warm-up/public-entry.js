import { mountWarmUpEntry, readWarmUpRoute } from "./entry.js";

export const readPublicWarmUpRoute = (hash) => readWarmUpRoute(hash, "public");

export function mountPublicWarmUp({ home, pieceList, practice }) {
  return mountWarmUpEntry({ origin: "public", home, pieceList,
    beforeOpen() { void practice.stop(); return true; } });
}
