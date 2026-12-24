import "server-only";
import { cache } from "react";
import type { Movement } from "./flows";
import { listCredits } from "./credit-store";
import { creditStatuses } from "./credits";
import { listOneOffTags, listTagCategories, loadTagStore } from "./tag-store";
import { resolveTags } from "./tags";
import { adjustMoves } from "./analysis";
import { todayRome } from "./history";

/**
 * I movimenti per budget, medie e report (vedi analysis.ts): quota netta delle spese divise, senza le
 * restituzioni, con le spese una tantum segnate. Una volta per richiesta per ogni elenco di movimenti.
 */
export const analysisMoves = cache(async function analysisMoves(moves: Movement[]): Promise<Movement[]> {
  if (!moves.length) return moves;
  const [credits, store, oneOff, cats] = await Promise.all([listCredits().catch(() => []), loadTagStore().catch(() => ({})), listOneOffTags().catch(() => []), listTagCategories()]);
  if (!credits.length && !Object.keys(store).length) return moves;
  return adjustMoves(moves, creditStatuses(credits, moves, todayRome()), resolveTags(moves, store), oneOff, cats);
});
