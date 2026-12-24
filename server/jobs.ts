// Long operations (backup, import). Only one at a time; the screen asks where it is.
import { randomUUID } from "node:crypto";
import { ApiError } from "./http/errors.ts";
import type { Logger } from "./logger.ts";
import { friendly } from "./problems.ts";

export type Progress = (step: string, done?: number, total?: number) => void;
export type Job = {
  id: string;
  kind: "backup" | "import";
  state: "running" | "done" | "error";
  step: string;
  done: number;
  total: number;
  result?: unknown;
  error?: string;
};

export class Jobs {
  private current: Job | null = null;
  private ended: Promise<void> = Promise.resolve();
  private readonly log: Logger;
  constructor(log: Logger) {
    this.log = log;
  }

  get busy(): boolean {
    return this.current?.state === "running";
  }

  start(kind: Job["kind"], work: (progress: Progress) => Promise<unknown>): Job {
    if (this.busy) throw new ApiError(409, "Une opération est déjà en cours. Attendez qu'elle se termine.");
    const job: Job = { id: randomUUID(), kind, state: "running", step: "Préparation", done: 0, total: 0 };
    this.current = job;
    this.ended = work((step, done = 0, total = 0) => void Object.assign(job, { step, done, total })).then(
      (result) => void Object.assign(job, { state: "done", result }),
      (e) => {
        this.log.error(`job.${kind}`, e);
        Object.assign(job, { state: "error", error: friendly(e) });
      },
    );
    return job;
  }

  /** The identifier cannot be guessed: knowing it proves that this person started the job, even if the import ended their session. */
  find(id: string): Job | null {
    return this.current?.id === id ? this.current : null;
  }

  /** Waits for the job in progress. */
  idle = () => this.ended;
}
