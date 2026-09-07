//! Browser bindings for the dependency's codec operations. Conversion policy
//! stays in the host; JPEG/container algorithms stay in makebetterjpegs.
use js_sys::{Function, Uint8Array};
use wasm_bindgen::prelude::*;

#[derive(serde::Deserialize)]
struct Metadata {
    gain_map_min: [f64; 3],
    gain_map_max: [f64; 3],
    gamma: [f64; 3],
    base_offset: [f64; 3],
    alternate_offset: [f64; 3],
    base_hdr_headroom: f64,
    alternate_hdr_headroom: f64,
    use_base_color_space: bool,
    backward_direction: bool,
}

fn error(message: impl std::fmt::Display) -> JsValue {
    js_sys::Error::new(&message.to_string()).into()
}

#[wasm_bindgen]
pub async fn encode_jpeg(
    width: u32,
    height: u32,
    quality: u8,
    grayscale: bool,
    read_rows: &Function,
    icc: Option<Vec<u8>>,
) -> Result<Vec<u8>, JsValue> {
    use zenjpeg::encoder::{ChromaSubsampling, EncoderConfig, PixelLayout};
    if width == 0 || height == 0 || width > 65535 || height > 65535 {
        return Err(error("JPEG dimensions must be between 1 and 65535"));
    }
    let config = if grayscale {
        EncoderConfig::grayscale(quality.clamp(1, 100) as i32)
    } else {
        EncoderConfig::ycbcr(quality.clamp(1, 100) as i32,
            if quality >= 90 { ChromaSubsampling::None } else { ChromaSubsampling::Quarter })
    }.progressive(false).huffman(false);
    let mut request = config.request();
    if let Some(icc) = icc.filter(|bytes| !bytes.is_empty()) {
        request = request.icc_profile_owned(icc);
    }
    let mut encoder = request
        .encode_from_bytes(width, height, if grayscale { PixelLayout::Gray8Srgb } else { PixelLayout::Rgba8Srgb })
        .map_err(error)?;
    let stride = width as usize * 4;
    let mut rows = vec![0u8; stride * 16.min(height as usize)];
    let output = Uint8Array::new_with_length(rows.len() as u32);
    for y in (0..height).step_by(16) {
        let length = stride * (height - y).min(16) as usize;
        // JS owns the staging buffer so a yielding producer never holds a
        // borrowed WASM view that memory growth could detach.
        let view = output.subarray(0, length as u32);
        let pending = read_rows.call2(&JsValue::NULL, &JsValue::from(y), &view)?;
        wasm_bindgen_futures::JsFuture::from(js_sys::Promise::resolve(&pending)).await?;
        view.copy_to(&mut rows[..length]);
        let encoded_length = if grayscale {
            for pixel in 0..length / 4 { rows[pixel] = rows[pixel * 4]; }
            length / 4
        } else { length };
        encoder.push_packed(&rows[..encoded_length], crate::CancelToken::default()).map_err(error)?;
    }
    encoder.finish().map_err(error)
}

#[wasm_bindgen]
pub struct Raster {
    pub width: u32,
    pub height: u32,
    pixels: Vec<u8>,
}

#[wasm_bindgen]
impl Raster {
    pub fn rgba(&self) -> Uint8Array { Uint8Array::from(self.pixels.as_slice()) }
}

#[wasm_bindgen]
pub fn decode_raster(input: &[u8]) -> Result<Raster, JsValue> {
    if input.starts_with(&[0xff, 0xd8]) {
        let decoder = zenjpeg::decoder::Decoder::new().max_pixels(0);
        let dimensions = decoder.read_info(input).map_err(error)?.dimensions;
        let (width, height) = (dimensions.width, dimensions.height);
        let length = (width as usize).checked_mul(height as usize)
            .and_then(|pixels| pixels.checked_mul(4)).ok_or_else(|| error("Image is too large"))?;
        let mut pixels = Vec::with_capacity(length);
        decoder.decode_rows(input, zenjpeg::decoder::PixelFormat::Rgba, |row| {
            pixels.extend_from_slice(row.as_bytes());
            Ok(())
        }, crate::CancelToken::default()).map_err(error)?;
        return Ok(Raster { width, height, pixels });
    }
    let image = image::load_from_memory(input).map_err(error)?.into_rgba8();
    Ok(Raster { width: image.width(), height: image.height(), pixels: image.into_raw() })
}

#[wasm_bindgen]
pub struct UltraHdrComponents {
    pub width: u32,
    pub height: u32,
    decoded: crate::uhdr::DecodedUltraHdr,
}

#[wasm_bindgen]
impl UltraHdrComponents {
    pub fn base_jpeg(&self) -> Uint8Array { Uint8Array::from(self.decoded.primary_jpeg.as_slice()) }
    pub fn gain_map_jpeg(&self) -> Uint8Array { Uint8Array::from(self.decoded.gain_map_jpeg.as_slice()) }
    pub fn metadata(&self) -> String {
        crate::engine::gain_map_metadata_to_json(&self.decoded.metadata).to_string()
    }
}

#[wasm_bindgen]
pub fn is_ultrahdr(input: &[u8]) -> bool {
    matches!(crate::uhdr::decode(input), Ok(Some(_)))
}

#[wasm_bindgen]
pub fn extract_ultrahdr(input: &[u8]) -> Result<UltraHdrComponents, JsValue> {
    let mut decoded = crate::uhdr::decode(input).map_err(error)?
        .ok_or_else(|| error("JPEG has no interpretable gain map"))?;
    if decoded.metadata.gain_map_max.iter().all(|value| *value == 0.0)
        && decoded.metadata.alternate_hdr_headroom <= decoded.metadata.base_hdr_headroom {
        decoded.metadata = crate::uhdr::compatibility_gain_map_metadata(input)
            .ok_or_else(|| error("Invalid gain-map metadata in source image"))?;
    }
    decoded.metadata.validate().map_err(error)?;
    Ok(UltraHdrComponents { width: decoded.width, height: decoded.height, decoded })
}

#[wasm_bindgen]
pub fn assemble_ultrahdr(
    base: &[u8],
    gain_map: &[u8],
    metadata_json: &str,
    exif: Option<Vec<u8>>,
) -> Result<Vec<u8>, JsValue> {
    let input: Metadata = serde_json::from_str(metadata_json).map_err(error)?;
    let mut metadata = zenjpeg::ultrahdr::GainMapMetadata::new();
    metadata.gain_map_min = input.gain_map_min;
    metadata.gain_map_max = input.gain_map_max;
    metadata.gamma = input.gamma;
    metadata.base_offset = input.base_offset;
    metadata.alternate_offset = input.alternate_offset;
    metadata.base_hdr_headroom = input.base_hdr_headroom;
    metadata.alternate_hdr_headroom = input.alternate_hdr_headroom;
    metadata.use_base_color_space = input.use_base_color_space;
    metadata.backward_direction = input.backward_direction;
    metadata.validate().map_err(error)?;
    let source = crate::engine::SourceMetadata {
        icc: crate::exif::extract_icc_profile_payload(base),
        ..Default::default()
    };
    let mut output = crate::engine::assemble_ultrahdr_jpeg_lossless(base, gain_map, &metadata, &source, false)
        .map_err(error)?;
    if let Some(exif) = exif.filter(|bytes| !bytes.is_empty() && bytes.len() + 2 <= 65535) {
        let normalized = crate::exif::normalize_exif_orientation_to_1(&exif);
        output = crate::exif::insert_exif_payload(&output, &normalized);
        crate::uhdr::patch_mpf_primary_size(&mut output);
    }
    Ok(output)
}
