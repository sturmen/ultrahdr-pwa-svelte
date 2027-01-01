// The queue runs one job at a time. Terminating its worker also interrupts
// synchronous WASM codecs which cannot poll an AbortSignal mid-call.
let idleWorker;
let cancel;

export function stop() {
  cancel?.();
}

export function convert(bytes, name, settings, progress) {
  return new Promise((resolve, reject) => {
    const worker = idleWorker ?? new Worker(new URL("convert.js", document.baseURI), { type: "module" });
    idleWorker = undefined;
    function finish(callback, value) {
      worker.onmessage = worker.onerror = null;
      // Safari can retain a terminated worker's shared WASM memory. Reuse
      // the same heap across successful jobs, discarding interrupted state.
      if (callback === resolve) idleWorker = worker;
      else worker.terminate();
      cancel = undefined;
      callback(value);
    }
    cancel = () => finish(reject, "Cancelled");
    worker.onerror = (event) => finish(reject, event.message || "Cannot load conversion worker.");
    worker.onmessage = ({ data }) => {
      if (data.stage) progress(data.stage, data.current, data.total ?? 0);
      else if (data.error) finish(reject, data.error);
      else finish(resolve, data.result);
    };
    worker.postMessage({ bytes, name, settings: JSON.parse(settings) }, [bytes.buffer]);
  });
}
