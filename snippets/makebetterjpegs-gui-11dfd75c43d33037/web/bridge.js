// The queue runs one job at a time. Terminating its worker also interrupts
// synchronous WASM codecs which cannot poll an AbortSignal mid-call.
let cancel;

export function stop() {
  cancel?.();
}

export function convert(bytes, name, settings, progress) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("convert.js", document.baseURI), { type: "module" });
    function finish(callback, value) {
      worker.terminate();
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
