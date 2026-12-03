import { generateCandidates, evaluateCandidates, type TrainConfig } from "../sim/training";
import { buildReport, type ReportCard } from "../sim/report";
import type { Template } from "../sim/types";

export interface WorkerTrainRequest {
  type: "train";
  requestId: number;
  config: TrainConfig;
  serial: number;
}

export interface WorkerProgress {
  type: "progress";
  requestId: number;
  done: number;
  total: number;
}

export interface WorkerDone {
  type: "done";
  requestId: number;
  report: ReportCard;
  templates: Template[];
  elapsedMs: number;
}

export interface WorkerError {
  type: "error";
  requestId: number;
  message: string;
}

type InMsg = WorkerTrainRequest;

self.onmessage = (ev: MessageEvent<InMsg>) => {
  const msg = ev.data;
  if (!msg || msg.type !== "train") return;
  try {
    const candidates = generateCandidates(msg.config);
    const out = evaluateCandidates(msg.config, candidates, (done, total) => {
      const p: WorkerProgress = { type: "progress", requestId: msg.requestId, done, total };
      self.postMessage(p);
    });
    const report = buildReport(msg.config, out, msg.serial);
    const templates = out.candidates.map((c) => c.template);
    const done: WorkerDone = {
      type: "done",
      requestId: msg.requestId,
      report,
      templates,
      elapsedMs: out.elapsedMs,
    };
    self.postMessage(done);
  } catch (err) {
    const e: WorkerError = {
      type: "error",
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(e);
  }
};
