import init, {
  convert_ultrahdr_with_web_gain_map_processor,
  extract_component,
  inspect_image_json,
} from "./engine/makebetterjpegs.js";
import { GmnetOnnxWebProcessor } from "./gmnet-onnx-web.js";

self.onmessage = async ({ data: { bytes, name, settings } }) => {
  try {
    await init();
    const processor = new GmnetOnnxWebProcessor({ backendOrder: ["wasm"] });
    const options = JSON.stringify({
      quality: settings.quality / 100,
      rotation: settings.rotation,
      strip_exif: settings.strip_exif,
      discard_gain_map: settings.discard_gain_map,
      max_content_boost_stops: settings.stops,
      gmnet_model: settings.synthetic ? "synthetic" : "realworld",
      force_imessage_compat: settings.imessage,
      reject_near_flat_gain_map: settings.reject_flat,
      bake_orientation: settings.bake_orientation,
      gmnet_checkpointing: "auto",
      gain_map_provider: "provided_callback",
      output_path_policy: "overwrite",
      gain_map_tile_size: 2048,
    });
    const output = await convert_ultrahdr_with_web_gain_map_processor(
      bytes, name, options, "convert",
      (context) => processor.prepare(context),
      (tile) => processor.processTile(tile),
      (json) => {
        const event = JSON.parse(json);
        if (event.type === "progress") self.postMessage(event);
      },
    );
    // The worker persists across images. Release the per-image sessions
    // before returning it to the queue. Errors terminate the worker.
    await processor.localSession?.release();
    await processor.globalSession?.release();
    const info = inspect_image_json(output, "output.jpg");
    const { is_ultrahdr, has_gain_map } = JSON.parse(info);
    if (!is_ultrahdr || !has_gain_map) throw new Error("The output has no UltraHDR gain map.");
    const gain = extract_component(output, "output.jpg", "gain_map");
    self.postMessage({ result: [output, gain, info] }, [output.buffer, gain.buffer]);
  } catch (error) {
    self.postMessage({ error: String(error) || "Could not convert this image." });
  }
};
