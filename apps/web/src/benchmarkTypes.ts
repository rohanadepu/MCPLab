export type BenchmarkTrial = {
  id: string;
  pair: string;
  task: string;
  title: string;
  mode: string;
  model: string;
  catalog: number;
  seed: number;
  condition?: string;
  complete: boolean;
  outcome: string;
  tokens: number | null;
  uncached: number | null;
  elapsedMs: number | null;
  requests: number | null;
  toolCalls?: number | null;
  route?: string;
  state?: boolean;
  verified?: boolean;
};

type Source = { title: string; url: string };

export type ModelPanel = {
  kind: "model";
  id: string;
  title: string;
  description: string;
  measure: "workflow" | "answer";
  cache: string;
  context?: number;
  trials: BenchmarkTrial[];
  sources: Source[];
};

export type ProbePanel = {
  kind: "probe";
  id: string;
  title: string;
  description: string;
  checks: { title: string; group: string; attempted: number; passed: number }[];
  sources: Source[];
};

export type BenchmarkPanel = ModelPanel | ProbePanel;
export type BenchmarkStudy = {
  id: string;
  title: string;
  category: "Read" | "Write" | "Mixed";
  panels: BenchmarkPanel[];
};

export type BenchmarkCatalog = { version: 1; studies: BenchmarkStudy[] };
