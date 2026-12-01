import { useMemo } from 'react';
import { buildConceptGraph, detectConceptGaps, type ConceptGap, type ConceptGraph } from '@core/graph';
import type { Course } from '@core/types';
import { useDbQuery } from '@data/hooks';

export interface ConceptGraphData {
  graph: ConceptGraph;
  gaps: ConceptGap[];
  courses: Map<string, Course>;
}

/** Live Concept Graph and Concept Gaps for the active workspace (design §5.10). */
export function useConceptGraph(): ConceptGraphData | undefined {
  const data = useDbQuery(async (d) => {
    const [notes, sources, topics, gapSignals, assessments, courses] = await Promise.all([
      d.notes.toArray(),
      d.sources.toArray(),
      d.topics.toArray(),
      d.gapSignals.toArray(),
      d.assessments.toArray(),
      d.courses.toArray(),
    ]);
    return { notes, sources, topics, gapSignals, assessments, courses };
  });
  return useMemo(() => {
    if (!data) return undefined;
    const graph = buildConceptGraph(data);
    const gaps = detectConceptGaps({ topics: data.topics, graph, gapSignals: data.gapSignals, assessments: data.assessments, now: new Date().toISOString() });
    return { graph, gaps, courses: new Map(data.courses.map((c) => [c.id, c])) };
  }, [data]);
}
