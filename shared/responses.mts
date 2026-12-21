import type { LearningInput, Source } from './contracts.mjs';

interface Link {
  id: string;
  fromId: string;
  toId: string;
  reason: string;
  source: Source;
  machine: string;
}
/** How often a learning was used, totaled over all days. Counts exclude the request that reads them. */
interface Usage {
  /** Times it was returned by search. */
  searchHits: number;
  /** Times it was fetched by id. */
  reads: number;
  /** The most recent UTC day (YYYY-MM-DD) it was used, or null if it never was. */
  lastUsedAt: string | null;
}
export interface Learning extends LearningInput {
  id: string;
  version: number;
  archived: boolean;
  note: string | null;
  machine: string;
  createdAt: string;
  updatedAt: string;
  links: Link[];
  usage: Usage;
}
/**
 * A linked learning as search shows it: who it is and why it is linked, never its content. A pair
 * linked both ways is one `mutual` entry carrying both reasons.
 */
type LinkSummary = { learningId: string; title: string } & (
  | {
      /** `outgoing` when this learning links to the other, `incoming` when the other links here. */
      direction: 'outgoing' | 'incoming';
      reason: string;
    }
  | {
      /** Each learning links to the other. */
      direction: 'mutual';
      /** `outgoing` is this learning's reason for its link, `incoming` the other's. */
      reasons: { outgoing: string; incoming: string };
    }
);
/** A search result: the description stands in for the Markdown, which `get` returns. */
export interface LearningSummary {
  id: string;
  repository: string;
  paths: string[];
  title: string;
  description: string;
  version: number;
  archived: boolean;
  /** null is the default branch; a name is a change not yet merged there. */
  branch: string | null;
  createdAt: string;
  updatedAt: string;
  /** The saved scopes that matched `paths` or `exactPaths`; empty without a path filter. */
  matchedPaths: string[];
  links: LinkSummary[];
  usage: Usage;
}
/** The ranking signals a search applied, in the order they were requested. */
export type Ranking = ('text' | 'semantic')[];
export interface SearchResponse {
  results: LearningSummary[];
  /** Pass as `cursor`, with the same filters, for the next page; null on the last page. */
  nextCursor: string | null;
  ranking: Ranking;
}

/** An active learning with scopes that match no file of the checkout the agent listed. */
export interface StaleLearning {
  id: string;
  repository: string;
  paths: string[];
  title: string;
  description: string;
  version: number;
  branch: string | null;
  createdAt: string;
  updatedAt: string;
  /** The saved scopes that match none of the listed files, in saved order. */
  staleScopes: string[];
  /** True when every saved scope is stale; false when only some are. */
  allStale: boolean;
  usage: Usage;
}
export interface Overview {
  active: number;
  archived: number;
  /** Active learnings per branch; `branch: null` is the default branch. */
  byBranch: { branch: string | null; active: number }[];
  /** Active learnings per folder, most first. A learning counts once in each folder it reaches. */
  folders: { folder: string; count: number }[];
}
