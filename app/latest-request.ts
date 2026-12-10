// Cancels obsolete client work and distinguishes A -> B -> A requests.
export class LatestRequest {
  private generation = 0;
  private controller: AbortController | null = null;
  invalidate() { this.generation++; this.controller?.abort(); this.controller = null; }
  snapshot() { const generation = this.generation; return () => this.generation === generation; }
  begin() {
    this.invalidate();
    this.controller = new AbortController();
    return { signal: this.controller.signal, isCurrent: this.snapshot() };
  }
}
