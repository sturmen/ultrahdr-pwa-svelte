const ORT_VERSION = "1.31.1";
const DEFAULT_MODEL_BASE = new URL("./models", import.meta.url).href;
const CONTENT_EDGE = 1024;

export class GmnetOnnxWebProcessor {
  constructor(options = {}) {
    this.modelBase = options.modelBase ?? DEFAULT_MODEL_BASE;
    this.backendOrder = options.backendOrder ?? ["webgpu", "wasm"];
    this.globalSession = null;
    this.localSession = null;
    this.ort = null;
    this.backend = null;
    this.model = null;
    this.modelVersion = null;
    this.thumbnail = null;
    this.globalOutputs = null;
    this.contentEdge = CONTENT_EDGE;
  }

  async prepare(context) {
    this.model = context.model ?? "realworld";
    this.thumbnail = context.global_thumbnail_256;
    const globalModelUrl = `${this.modelBase}/gmnet-${this.model}-global-ort-web.onnx`;
    const localModelUrl = `${this.modelBase}/gmnet-${this.model}-local-ort-web.onnx`;
    const failures = [];

    for (const backend of this.backendOrder) {
      if (backend === "webgpu" && !("gpu" in navigator)) {
        failures.push("webgpu:navigator.gpu unavailable");
        continue;
      }
      try {
        const ort = await importOrt(backend);
        ort.env.wasm.wasmPaths = new URL("./ort/", import.meta.url).href;
        ort.env.wasm.numThreads = 1;
        const globalSession = await ort.InferenceSession.create(globalModelUrl, {
          executionProviders: [backend],
          graphOptimizationLevel: "all",
        });
        const localSession = await ort.InferenceSession.create(localModelUrl, {
          executionProviders: [backend],
          graphOptimizationLevel: "all",
        });
        this.ort = ort;
        this.globalSession = globalSession;
        this.localSession = localSession;
        this.backend = backend;
        const input = localSession.inputMetadata?.find?.(value => value.name === "local_input");
        this.contentEdge = inferContentEdge(localSession) ?? CONTENT_EDGE;
        this.useStrips = backend === "wasm" && this.contentEdge === CONTENT_EDGE &&
          input?.shape?.[2] === "height";
        this.globalOutputs = await this.runGlobal();
        try {
          // Dynamic WASM models accept the first real strip without a size probe.
          if (!this.useStrips) await this.warmup();
        } catch (error) {
          if (this.contentEdge !== 256 && /Expected:\s*256/.test(errorMessage(error))) {
            this.contentEdge = 256;
            await this.warmup();
          } else {
            throw error;
          }
        }
        this.modelVersion = `gmnet-${this.model}-ort-web-${ORT_VERSION}`;
        return {
          model_id: "gmnet",
          model_version: this.modelVersion,
          backend,
          detail: failures.length === 0 ? null : failures.join("; "),
        };
      } catch (error) {
        failures.push(`${backend}:${errorMessage(error)}`);
      }
    }

    throw new Error(`failed to initialize GMNet ONNX Runtime Web backend: ${failures.join("; ")}`);
  }

  async processTile(tile) {
    if (!this.globalSession || !this.localSession || !this.ort || !this.thumbnail || !this.globalOutputs) {
      throw new Error("GMNet ONNX Runtime Web processor was not prepared");
    }

    const content = resizeNchw(
      tile.pixels_nchw,
      tile.source_rect.width,
      tile.source_rect.height,
      this.contentEdge,
      this.contentEdge,
      3,
    );
    const { data: ingm, dims } = await this.runLocal(content);
    const qWidth = dims[dims.length - 1];
    const qHeight = dims[dims.length - 2];
    const values = resampleInnerRegionToOutput(ingm, qWidth, qHeight, tile);
    const qmax = this.globalOutputs.qmax;
    return {
      values,
      qmax,
      confidence: 1.0,
      detail: `backend=${this.backend} content_edge=${this.contentEdge}`,
    };
  }

  async infer(content, rows) {
    const feeds = {
      local_input: new this.ort.Tensor("float32", content, [1, 3, rows, this.contentEdge]),
      wker: this.globalOutputs.wker,
      wchn: this.globalOutputs.wchn,
    };
    const results = await this.localSession.run(feeds);
    const ingmTensor = results.ingm ?? results[Object.keys(results)[0]];
    if (!ingmTensor?.data) {
      throw new Error("GMNet ONNX output did not include ingm data");
    }

    return ingmTensor;
  }

  async runLocal(content) {
    const edge = this.contentEdge;
    if (!this.useStrips) return this.infer(content, edge);

    // Both bundled GMNet graphs have 39 local convolutions at up to
    // stride-two resolution. Keep 80 context rows on each side and align
    // every start to the downsampling grid. Crop, never blend, the overlap.
    const halo = 80;
    const rows = 256;
    const data = new Float32Array(edge * edge);
    for (let y = 0; y < edge; y += rows) {
      const start = Math.max(0, y - halo);
      const end = Math.min(edge, y + rows + halo);
      const plane = (end - start) * edge;
      const strip = new Float32Array(3 * plane);
      for (let c = 0; c < 3; c++) {
        const offset = (c * edge + start) * edge;
        strip.set(content.subarray(offset, offset + plane), c * plane);
      }
      const result = await this.infer(strip, end - start);
      const offset = (y - start) * edge;
      data.set(result.data.subarray(offset, offset + rows * edge), y * edge);
    }
    return { data, dims: [1, 1, edge, edge] };
  }

  async warmup() {
    await this.runLocal(new Float32Array(3 * this.contentEdge * this.contentEdge));
  }

  async runGlobal() {
    const thumb = this.thumbnail ?? new Float32Array(3 * 256 * 256);
    const results = await this.globalSession.run({
      global_input: new this.ort.Tensor("float32", thumb, [1, 3, 256, 256]),
    });
    const wker = results.wker;
    const wchn = results.wchn;
    const qmaxTensor = results.qmax;
    if (!wker?.data || !wchn?.data || !qmaxTensor?.data) {
      throw new Error("GMNet global ONNX output did not include wker, wchn, and qmax");
    }
    return {
      wker,
      wchn,
      qmax: Number(qmaxTensor.data[0]) || 1.0,
    };
  }
}

async function importOrt(backend) {
  if (backend === "webgpu") {
    return import("./ort/ort.webgpu.min.mjs");
  }
  if (backend === "wasm") {
    return import("./ort/ort.wasm.min.mjs");
  }
  throw new Error(`unsupported ORT backend: ${backend}`);
}

function inferContentEdge(session) {
  const metadata = session.inputMetadata;
  let dims = metadata?.local_input?.dimensions;
  if (!dims && metadata instanceof Map) {
    dims = metadata.get("local_input")?.dimensions;
  }
  if (!dims && Array.isArray(metadata)) {
    dims = metadata.find((input) => input.name === "local_input")?.dimensions ?? metadata[0]?.dimensions;
  }
  if (!Array.isArray(dims) || dims.length !== 4) {
    return null;
  }
  const height = Number(dims[2]);
  const width = Number(dims[3]);
  return Number.isFinite(height) && height > 0 && height === width ? height : null;
}

function resizeNchw(input, srcWidth, srcHeight, dstWidth, dstHeight, channels) {
  if (srcWidth === dstWidth && srcHeight === dstHeight) {
    return new Float32Array(input);
  }
  const output = new Float32Array(channels * dstWidth * dstHeight);
  const srcPlane = srcWidth * srcHeight;
  const dstPlane = dstWidth * dstHeight;
  for (let channel = 0; channel < channels; channel++) {
    const srcBase = channel * srcPlane;
    const dstBase = channel * dstPlane;
    for (let y = 0; y < dstHeight; y++) {
      const sy = sampleCoord(y, dstHeight, srcHeight);
      const y0 = Math.floor(sy);
      const y1 = Math.min(y0 + 1, srcHeight - 1);
      const fy = sy - y0;
      for (let x = 0; x < dstWidth; x++) {
        const sx = sampleCoord(x, dstWidth, srcWidth);
        const x0 = Math.floor(sx);
        const x1 = Math.min(x0 + 1, srcWidth - 1);
        const fx = sx - x0;
        const top = lerp(input[srcBase + y0 * srcWidth + x0], input[srcBase + y0 * srcWidth + x1], fx);
        const bottom = lerp(input[srcBase + y1 * srcWidth + x0], input[srcBase + y1 * srcWidth + x1], fx);
        output[dstBase + y * dstWidth + x] = lerp(top, bottom, fy);
      }
    }
  }
  return output;
}

function resampleInnerRegionToOutput(qgain, qWidth, qHeight, tile) {
  const output = new Float32Array(tile.output_rect.width * tile.output_rect.height);
  const source = tile.source_rect;
  const inner = tile.inner_source_rect;
  const cropX = ((inner.x - source.x) / source.width) * qWidth;
  const cropY = ((inner.y - source.y) / source.height) * qHeight;
  const cropWidth = (inner.width / source.width) * qWidth;
  const cropHeight = (inner.height / source.height) * qHeight;
  for (let y = 0; y < tile.output_rect.height; y++) {
    const sy = cropY + sampleCoord(y, tile.output_rect.height, cropHeight);
    const y0 = clamp(Math.floor(sy), 0, qHeight - 1);
    const y1 = clamp(y0 + 1, 0, qHeight - 1);
    const fy = sy - Math.floor(sy);
    for (let x = 0; x < tile.output_rect.width; x++) {
      const sx = cropX + sampleCoord(x, tile.output_rect.width, cropWidth);
      const x0 = clamp(Math.floor(sx), 0, qWidth - 1);
      const x1 = clamp(x0 + 1, 0, qWidth - 1);
      const fx = sx - Math.floor(sx);
      const top = lerp(qgain[y0 * qWidth + x0], qgain[y0 * qWidth + x1], fx);
      const bottom = lerp(qgain[y1 * qWidth + x0], qgain[y1 * qWidth + x1], fx);
      output[y * tile.output_rect.width + x] = lerp(top, bottom, fy);
    }
  }
  return output;
}

function sampleCoord(index, dstSize, srcSize) {
  if (dstSize <= 1 || srcSize <= 1) {
    return 0;
  }
  return (index * (srcSize - 1)) / (dstSize - 1);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
