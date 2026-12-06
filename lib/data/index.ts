import "server-only";

import { cacheLife } from "next/cache";
import { fileSource } from "./file-source";
import { pgSource } from "./pg-source";
import type { Act, ActListFilters, DataSource, Lang } from "./types";

// The only place that picks the implementation: DATA_SOURCE=pg reads the acts from PostgreSQL
// (DATABASE_URL, step 15), anything else the working set in public/data. Components keep
// importing from here.
const source: DataSource = process.env.DATA_SOURCE === "pg" ? pgSource : fileSource;

// The working set changes only when scripts/ republish public/data, so results are cached.

export async function getActList(filters?: ActListFilters) {
  "use cache";
  cacheLife("hours");
  return source.getActList(filters);
}

export async function getActFacets(lang?: Lang) {
  "use cache";
  cacheLife("hours");
  return source.getActFacets(lang);
}

export async function getAct(arlisId: number) {
  "use cache";
  cacheLife("hours");
  return source.getAct(arlisId);
}

export async function getArticle(address: string) {
  "use cache";
  cacheLife("hours");
  return source.getArticle(address);
}

export async function getEditions(arlisId: number) {
  "use cache";
  cacheLife("hours");
  return source.getEditions(arlisId);
}

export async function getPractice(address: string) {
  "use cache";
  cacheLife("hours");
  return source.getPractice(address);
}

export async function getPracticeIndex() {
  "use cache";
  cacheLife("hours");
  return source.getPracticeIndex();
}

export async function getPracticeByAct(actId: number) {
  "use cache";
  cacheLife("hours");
  return source.getPracticeByAct(actId);
}

export async function getDecision(id: string) {
  "use cache";
  cacheLife("hours");
  return source.getDecision(id);
}

export async function getDecisionPositions(id: string) {
  "use cache";
  cacheLife("hours");
  return source.getDecisionPositions(id);
}

export async function getPracticePositions() {
  "use cache";
  cacheLife("hours");
  return source.getPracticePositions();
}

export async function getPracticeActs() {
  "use cache";
  cacheLife("hours");
  return source.getPracticeActs();
}

export async function getFaqQuestions() {
  "use cache";
  cacheLife("hours");
  return source.getFaqQuestions();
}

export async function getFaqTree() {
  "use cache";
  cacheLife("hours");
  return source.getFaqTree();
}

export async function getFaqAnswer(id: string) {
  "use cache";
  cacheLife("hours");
  return source.getFaqAnswer(id);
}

export async function getFaqArticleIndex() {
  "use cache";
  cacheLife("hours");
  return source.getFaqArticleIndex();
}

export async function getFaqByArticle(article: string) {
  "use cache";
  cacheLife("hours");
  return source.getFaqByArticle(article);
}

export async function getRelatedActs(ids: number[]) {
  "use cache";
  cacheLife("hours");
  return source.getRelatedActs(ids);
}

export async function getAiTranslation(originalId: number, lang: Lang) {
  "use cache";
  cacheLife("hours");
  return source.getAiTranslation(originalId, lang);
}

export async function getTitleIndex() {
  "use cache";
  cacheLife("hours");
  return source.getTitleIndex();
}

/** Titles of an act (any id: the Armenian one, a translation's, an edition's base) in 3 languages. */
export async function getTitles(id: number) {
  const ix = await getTitleIndex();
  const key = String(ix.alias[String(id)] ?? id);
  return ix.titles[key] ?? null;
}

export async function getAiTranslationIndex() {
  "use cache";
  cacheLife("hours");
  return source.getAiTranslationIndex();
}

export async function getActBrief(originalId: number) {
  "use cache";
  cacheLife("hours");
  return source.getActBrief(originalId);
}

export async function getEditionHistory(actId: number) {
  "use cache";
  cacheLife("hours");
  return source.getEditionHistory(actId);
}

/** Not put through "use cache": an edition of a code is megabytes, rebuilt from the store. */
export function getEdition(editionId: number) {
  return source.getEdition(editionId);
}

/** A working-set act, or else an earlier edition from the editions store. */
export async function getActOrEdition(id: number) {
  return (await getAct(id)) ?? (await source.getEdition(id));
}

export async function getChanges() {
  "use cache";
  cacheLife("hours");
  return source.getChanges();
}

export async function getMonitoring() {
  "use cache";
  cacheLife("hours");
  return source.getMonitoring();
}

export async function getExplainedIndex() {
  "use cache";
  cacheLife("hours");
  return source.getExplainedIndex();
}

export async function getExplained(id: string) {
  "use cache";
  cacheLife("hours");
  return source.getExplained(id);
}

/** Explained changes of one edition (the act page block «Что изменилось»). */
export async function getExplainedForEdition(editionId: number) {
  "use cache";
  cacheLife("hours");
  const rows = await source.getExplainedIndex();
  return rows.filter((r) => r.edition_id === editionId);
}

export async function getRfConcordance() {
  "use cache";
  cacheLife("hours");
  return source.getRfConcordance();
}

/** Article numbers of an Armenian act (by base id) that have Russian counterparts (step 16). */
export async function getRfComparable(base: number): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  const map = await source.getRfConcordance();
  const prefix = `${base}:art`;
  return Object.entries(map)
    .filter(([k, v]) => k.startsWith(prefix) && v.rf_addresses.length)
    .map(([k]) => k.slice(prefix.length));
}

export async function getRfArticles() {
  "use cache";
  cacheLife("hours");
  return source.getRfArticles();
}

export async function getSpheres() {
  "use cache";
  cacheLife("hours");
  return source.getSpheres();
}

/**
 * The translation to show next to an Armenian act: the official one from ARLIS when the working
 * set has it, otherwise the AI translation, otherwise null.
 */
export async function getTranslationFor(original: Act, lang: Lang) {
  const officialId = original.translations?.[lang];
  const official = officialId ? await getAct(officialId) : null;
  if (official) return { act: official, kind: "official" as const };
  const ai = await getAiTranslation(original.arlis_id, lang);
  return ai ? { act: ai, kind: "ai" as const } : null;
}

/** Large and read once per process by the source itself, so not put through "use cache". */
export function getRefIndex() {
  return source.getRefIndex();
}

export { formatAddress, parseAddress } from "./address";
export type * from "./types";

/**
 * Uncached access for server-side batch work (building the search index). UI code uses the
 * cached functions above.
 */
export const dataSource: DataSource = source;

/**
 * The working set (public/data), whatever DATA_SOURCE says. The in-memory search index, the
 * backlinks and the AI lawyer's context are built from every act at once, which fits the working
 * set only; they move to PostgreSQL full-text search in step 15, stage 3.
 */
export const workingSet: DataSource = fileSource;
