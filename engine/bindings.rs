//! Browser bindings for the dependency's codec operations. Conversion policy
//! stays in the host; JPEG/container algorithms stay in makebetterjpegs.
use js_sys::{Function, Uint8Array};
use image::ImageDecoder;
use jpeg_encoder::{Encoder, ImageBuffer, JpegColorType};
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

struct CallbackRows {
    rows: Vec<Uint8Array>,
    width: u16,
    height: u16,
    grayscale: bool,
}

impl ImageBuffer for CallbackRows {
    fn get_jpeg_color_type(&self) -> JpegColorType {
        if self.grayscale { JpegColorType::Luma } else { JpegColorType::Ycbcr }
    }

    fn width(&self) -> u16 { self.width }
    fn height(&self) -> u16 { self.height }

    fn fill_buffers(&self, y: u16, buffers: &mut [Vec<u8>; 4]) {
        let row_bytes = usize::from(self.width) * 4;
        let rows_per_chunk = 16usize;
        let chunk = &self.rows[usize::from(y) / rows_per_chunk];
        let row_offset = (usize::from(y) % rows_per_chunk) * row_bytes;
        let bytes = chunk.subarray(row_offset as u32, (row_offset + row_bytes) as u32);
        let mut rgba = vec![0; row_bytes];
        bytes.copy_to(&mut rgba);
        for pixel in rgba.chunks_exact(4) {
            if self.grayscale {
                buffers[0].push(pixel[0]);
            } else {
                let (luma, cb, cr) = jpeg_encoder::rgb_to_ycbcr(pixel[0], pixel[1], pixel[2]);
                buffers[0].push(luma);
                buffers[1].push(cb);
                buffers[2].push(cr);
            }
        }
    }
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
    if width == 0 || height == 0 || width > 65535 || height > 65535 {
        return Err(error("JPEG dimensions must be between 1 and 65535"));
    }
    let row_bytes = (width as usize).checked_mul(4).ok_or_else(|| error("JPEG row size overflow"))?;
    let mut rows = Vec::with_capacity((height as usize).div_ceil(16));
    for y in (0..height).step_by(16) {
        let length = row_bytes * (height - y).min(16) as usize;
        // JS owns the staging buffer so a yielding producer never holds a
        // borrowed WASM view that memory growth could detach.
        let output = Uint8Array::new_with_length(length as u32);
        let view = output.subarray(0, length as u32);
        let pending = read_rows.call2(&JsValue::NULL, &JsValue::from(y), &view)?;
        wasm_bindgen_futures::JsFuture::from(js_sys::Promise::resolve(&pending)).await?;
        rows.push(output);
    }
    let callback_rows = CallbackRows { rows, width: width as u16, height: height as u16, grayscale };
    let mut jpeg = Vec::new();
    Encoder::new(&mut jpeg, quality.clamp(1, 100))
        .encode_image(callback_rows).map_err(error)?;
    if let Some(icc) = icc.filter(|bytes| !bytes.is_empty()) {
        jpeg = crate::exif::insert_icc_profile_owned(jpeg, &icc);
    }
    Ok(jpeg)
}

#[wasm_bindgen]
pub struct Raster {
    pub width: u32,
    pub height: u32,
    pixels: Vec<u8>,
    channels: u8,
}

#[wasm_bindgen]
impl Raster {
    pub fn rgba(&self) -> Uint8Array {
        if self.channels == 4 { return Uint8Array::from(self.pixels.as_slice()); }
        let output = Uint8Array::new_with_length((self.width * self.height * 4) as u32);
        let source_row_bytes = self.width as usize * usize::from(self.channels);
        let mut row_rgba = Vec::with_capacity(self.width as usize * 4);
        for row_index in 0..self.height as usize {
            row_rgba.clear();
            for pixel in self.pixels[row_index * source_row_bytes..(row_index + 1) * source_row_bytes]
                .chunks_exact(usize::from(self.channels))
            {
                let (red, green, blue) = if self.channels == 1 {
                    (pixel[0], pixel[0], pixel[0])
                } else {
                    (pixel[0], pixel[1], pixel[2])
                };
                row_rgba.extend_from_slice(&[red, green, blue, 255]);
            }
            let row = Uint8Array::from(row_rgba.as_slice());
            output.set(row.as_ref(), (row_index * self.width as usize * 4) as u32);
        }
        output
    }
}

#[wasm_bindgen]
pub fn decode_raster(input: &[u8]) -> Result<Raster, JsValue> {
    if input.starts_with(&[0xff, 0xd8]) {
        let decoder = image::codecs::jpeg::JpegDecoder::new(std::io::Cursor::new(input)).map_err(error)?;
        let (width, height) = decoder.dimensions();
        let pixel_count = (width as usize).checked_mul(height as usize)
            .ok_or_else(|| error("Image is too large"))?;
        let channels = usize::from(decoder.color_type().channel_count());
        let source_length = pixel_count.checked_mul(channels).ok_or_else(|| error("Image is too large"))?;
        let mut pixels = vec![0; source_length];
        decoder.read_image(&mut pixels).map_err(error)?;
        if !matches!(channels, 1 | 3 | 4) { return Err(error("Unsupported JPEG color type")); }
        return Ok(Raster { width, height, pixels, channels: channels as u8 });
    }
    let image = image::load_from_memory(input).map_err(error)?.into_rgba8();
    Ok(Raster { width: image.width(), height: image.height(), pixels: image.into_raw(), channels: 4 })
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
        let mut metadata = self.decoded.metadata.clone();
        if (metadata.alternate_hdr_headroom - metadata.base_hdr_headroom).abs()
            <= 2.0 * f64::from(f32::EPSILON)
        {
            metadata.alternate_hdr_headroom = metadata.base_hdr_headroom;
        }
        crate::engine::gain_map_metadata_to_json(&metadata).to_string()
    }
}

#[wasm_bindgen]
pub fn is_ultrahdr(input: &[u8]) -> bool {
    matches!(crate::uhdr::decode(input), Ok(Some(_)))
        || crate::uhdr::has_gain_map_metadata_marker(input)
        || (input.windows(4).any(|window| window == b"MPF\0")
            && input.windows(2).filter(|window| *window == [0xff, 0xd8]).count() >= 2)
}

#[wasm_bindgen]
pub fn extract_ultrahdr(input: &[u8]) -> Result<UltraHdrComponents, JsValue> {
    let mut decoded = crate::uhdr::decode(input).map_err(error)?
        .ok_or_else(|| error("JPEG has no interpretable gain-map metadata"))?;
    // MPF may list other secondaries before the gain map (Sigma BF writes a full-HD
    // thumbnail as image 2), so prefer the first secondary carrying its own hdrgm or
    // ISO 21496-1 marker. Untagged legacy gain maps keep what upstream extracted.
    if !crate::uhdr::has_gain_map_metadata_marker(&decoded.gain_map_jpeg) {
        if let Some(&(start, end)) = crate::uhdr::jpeg_image_ranges(input).iter().skip(1)
            .find(|&&(start, end)| crate::uhdr::has_gain_map_metadata_marker(&input[start..end]))
        {
            decoded.gain_map_jpeg = input[start..end].to_vec();
        }
    }
    if let Some(metadata) = crate::uhdr::metadata_from_xmp(input) {
        decoded.metadata = metadata;
    } else if is_synthesized_compatibility_metadata(&decoded.metadata) {
        return Err(error("Invalid gain-map metadata in source image"));
    }
    Ok(UltraHdrComponents { width: decoded.width, height: decoded.height, decoded })
}

fn is_synthesized_compatibility_metadata(metadata: &crate::uhdr::GainMapMetadata) -> bool {
    metadata.gain_map_max == [2.0; 3]
        && metadata.gain_map_min == [0.0; 3]
        && metadata.gamma == [1.0; 3]
        && metadata.base_offset == [1.0 / 64.0; 3]
        && metadata.alternate_offset == [1.0 / 64.0; 3]
        && metadata.base_hdr_headroom == 0.0
        && metadata.alternate_hdr_headroom == 2.0
}

#[wasm_bindgen]
pub fn assemble_ultrahdr(
    base: &[u8],
    gain_map: &[u8],
    metadata_json: &str,
    exif: Option<Vec<u8>>,
) -> Result<Vec<u8>, JsValue> {
    let input: Metadata = serde_json::from_str(metadata_json).map_err(error)?;
    let metadata = crate::uhdr::GainMapMetadata {
        gain_map_min: input.gain_map_min,
        gain_map_max: input.gain_map_max,
        gamma: input.gamma,
        base_offset: input.base_offset,
        alternate_offset: input.alternate_offset,
        base_hdr_headroom: input.base_hdr_headroom,
        alternate_hdr_headroom: input.alternate_hdr_headroom,
        use_base_color_space: input.use_base_color_space,
        backward_direction: input.backward_direction,
    };
    let icc = crate::exif::extract_icc_profile_payload(base);
    let mut base = crate::exif::strip_non_image_metadata_segments_owned(base.to_vec());
    let gain_map = crate::exif::strip_non_image_metadata_segments_owned(gain_map.to_vec());
    if let Some(icc) = icc {
        base = crate::exif::insert_icc_profile_owned(base, &icc);
    }
    if let Some(exif) = exif.filter(|bytes| !bytes.is_empty() && bytes.len() + 2 <= 65535) {
        let normalized = crate::exif::normalize_exif_orientation_to_1(&exif);
        base = crate::exif::insert_exif_payload_owned(base, &normalized);
    }
    let encode_metadata = if metadata.alternate_hdr_headroom <= metadata.base_hdr_headroom {
        let linear_min = 2.0_f64.powf(metadata.base_hdr_headroom)
            .max(f64::from(f32::MIN_POSITIVE)) as f32;
        let linear_next = f32::from_bits(linear_min.to_bits().saturating_add(1));
        crate::uhdr::GainMapMetadata {
            alternate_hdr_headroom: f64::from(linear_next).log2(),
            ..metadata
        }
    } else {
        metadata
    };
    crate::uhdr::encode_compressed_gain_map(
        &base,
        &gain_map,
        &encode_metadata,
        crate::uhdr::ColorGamut::Bt709,
    ).map_err(|cause| error(format!("Invalid gain-map metadata: {cause}")))
}

#[wasm_bindgen]
pub fn transform_raster(
    pixels: Vec<u8>, width: u32, height: u32,
    target_width: u32, target_height: u32, rotation: u16,
) -> Result<Raster, JsValue> {
    if width == 0 || height == 0 || target_width == 0 || target_height == 0 {
        return Err(error("Raster dimensions must be positive"));
    }
    let image = image::RgbaImage::from_raw(width, height, pixels)
        .ok_or_else(|| error("RGBA pixels do not match dimensions"))?;
    let image = image::DynamicImage::ImageRgba8(image);
    let resized = if width == target_width && height == target_height { image } else {
        image.resize_exact(target_width, target_height, image::imageops::FilterType::Triangle)
    };
    let output = crate::processing::apply_rotation(resized, rotation).map_err(error)?.into_rgba8();
    Ok(Raster { width: output.width(), height: output.height(), pixels: output.into_raw(), channels: 4 })
}

#[wasm_bindgen]
pub fn resize_raster16(
    pixels: &[u8], width: u32, height: u32, stride: usize,
    target_width: u32, target_height: u32,
) -> Result<Vec<u8>, JsValue> {
    let row_bytes = (width as usize).checked_mul(8).ok_or_else(|| error("Raster row overflow"))?;
    let length = stride.checked_mul(height as usize).ok_or_else(|| error("Raster size overflow"))?;
    if width == 0 || height == 0 || target_width == 0 || target_height == 0
        || stride < row_bytes || pixels.len() < length {
        return Err(error("Invalid RGBA16 dimensions, stride or buffer"));
    }
    let mut samples = Vec::with_capacity(width as usize * height as usize * 4);
    for row in pixels[..length].chunks_exact(stride) {
        samples.extend(row[..row_bytes].chunks_exact(2).map(|bytes| u16::from_le_bytes([bytes[0], bytes[1]])));
    }
    let image = image::ImageBuffer::<image::Rgba<u16>, Vec<u16>>::from_raw(width, height, samples)
        .ok_or_else(|| error("RGBA16 pixels do not match dimensions"))?;
    let output = image::imageops::resize(&image, target_width, target_height, image::imageops::FilterType::Triangle);
    Ok(output.into_raw().into_iter().flat_map(u16::to_le_bytes).collect())
}

#[wasm_bindgen]
pub fn prepare_gmnet_input(pixels: Vec<u8>, width: u32, height: u32) -> Result<Vec<f32>, JsValue> {
    let rgba = image::RgbaImage::from_raw(width, height, pixels)
        .ok_or_else(|| error("RGBA pixels do not match dimensions"))?;
    let rgb = image::DynamicImage::ImageRgba8(rgba).into_rgb8();
    Ok(crate::gainmap_processor::rgb_image_to_nchw(&rgb))
}

#[wasm_bindgen]
pub fn quantize_gain_map(values: &[f32], width: u32, height: u32, on_warning: &Function) -> Result<Raster, JsValue> {
    if values.len() != width as usize * height as usize {
        return Err(error("GMNet output shape mismatch"));
    }
    let mut diagnostics = |event: crate::DiagnosticEvent| {
        let _ = on_warning.call2(&JsValue::NULL, &JsValue::from_str(&event.code), &JsValue::from_str(&event.message));
    };
    let luma = crate::gainmap_processor::validate_and_quantize_gain_map(values, false, &mut diagnostics).map_err(error)?;
    let image = image::GrayImage::from_raw(width, height, luma)
        .ok_or_else(|| error("Gain map does not match dimensions"))?;
    let pixels = image::DynamicImage::ImageLuma8(image).into_rgba8().into_raw();
    Ok(Raster { width, height, pixels, channels: 4 })
}

use crate::processing::hdr_stream::{
    ffi as heif_sys, ffi_aux as heif_aux, heif_context::{Context as HeifContext, ok as heif_ok},
    heif_handle::Handle as HeifHandle, heif_image::{Channel as HeifChannel, Image as HeifImage},
};

/// `heif_chroma_interleaved_RRGGBBAA_LE`; upstream declares it for its tests only.
const HEIF_CHROMA_INTERLEAVED_RRGGBBAA_LE: heif_sys::heif_chroma = 15;

unsafe extern "C" {
    fn heif_image_handle_get_list_of_thumbnail_IDs(
        handle: *const heif_sys::heif_image_handle, ids: *mut heif_sys::heif_item_id, count: core::ffi::c_int,
    ) -> core::ffi::c_int;
    fn heif_image_handle_get_thumbnail(
        handle: *const heif_sys::heif_image_handle, id: heif_sys::heif_item_id,
        out: *mut *mut heif_sys::heif_image_handle,
    ) -> heif_sys::heif_error;
}

fn heif_raster(width: u32, height: u32, rgba: Vec<u8>) -> Raster {
    Raster { width, height, pixels: rgba, channels: 4 }
}

/// The HEIF primary image as RGBA8, with libheif's item transformations applied.
#[wasm_bindgen]
pub fn decode_heif(input: &[u8]) -> Result<Raster, JsValue> {
    let decoded = crate::decode_heif::decode_heif_bytes(input).map_err(error)?;
    Ok(heif_raster(decoded.width, decoded.height, decoded.rgba))
}

/// The gain map of a gain-map HEIF as RGBA8, or `undefined` if it has none.
#[wasm_bindgen]
pub fn decode_heif_gain_map(input: &[u8]) -> Option<Raster> {
    let source = crate::decode_heif::decode_heif_gain_map_source(input).ok()?;
    Some(heif_raster(source.gain_map.width, source.gain_map.height, source.gain_map.rgba))
}

/// The primary image's first thumbnail as RGBA8, else the primary image.
#[wasm_bindgen]
pub fn decode_heif_preview(input: &[u8]) -> Result<Raster, JsValue> {
    let context = HeifContext::read(input).ok_or_else(|| error("libheif: could not read the file"))?;
    let primary = context.primary().ok_or_else(|| error("libheif: no primary image"))?;
    let mut id = 0;
    let mut thumbnail = std::ptr::null_mut();
    // SAFETY: valid handle; libheif writes at most one ID and an owned handle on success.
    let found = unsafe {
        heif_image_handle_get_list_of_thumbnail_IDs(primary.raw(), &mut id, 1) == 1
            && heif_ok(heif_image_handle_get_thumbnail(primary.raw(), id, &mut thumbnail)).is_some()
    };
    let handle = if found { HeifHandle::from_raw(thumbnail) } else { None }.unwrap_or(primary);
    let image = handle.decode_rgba8().ok_or_else(|| error("libheif: could not decode the image to RGBA"))?;
    Ok(heif_raster(image.width, image.height, image.rgba))
}

/// Tightly packed little-endian RGBA16 rows and their significant bits.
#[wasm_bindgen]
pub struct HeifRgba16 {
    pub width: u32,
    pub height: u32,
    pub bits_per_pixel: u8,
    pixels: Vec<u8>,
}

#[wasm_bindgen]
impl HeifRgba16 {
    pub fn rgba16(&self) -> Uint8Array { Uint8Array::from(self.pixels.as_slice()) }
}

/// The HEIF primary image as RGBA16, with libheif's item transformations applied.
#[wasm_bindgen]
pub fn decode_heif_rgba16(input: &[u8]) -> Result<HeifRgba16, JsValue> {
    let context = HeifContext::read(input).ok_or_else(|| error("libheif: could not read the file"))?;
    let handle = context.primary().ok_or_else(|| error("libheif: no primary image"))?;
    let mut raw = std::ptr::null_mut();
    // SAFETY: valid handle; null options select the defaults.
    heif_ok(unsafe {
        heif_aux::heif_decode_image(
            handle.raw(), &mut raw, heif_sys::COLORSPACE_RGB,
            HEIF_CHROMA_INTERLEAVED_RRGGBBAA_LE, std::ptr::null(),
        )
    }).ok_or_else(|| error("libheif: could not decode the primary image to RGBA16"))?;
    let image = HeifImage::from_raw(raw).ok_or_else(|| error("libheif: no decoded image"))?;
    let plane = image.plane(HeifChannel::Interleaved)
        .ok_or_else(|| error("libheif: no interleaved RGBA16 plane"))?;
    let row_bytes = plane.width as usize * 8;
    if plane.stride < row_bytes {
        return Err(error("libheif: RGBA16 stride is shorter than a row"));
    }
    let mut pixels = Vec::with_capacity(row_bytes * plane.height as usize);
    for row in plane.data.chunks(plane.stride).take(plane.height as usize) {
        pixels.extend_from_slice(&row[..row_bytes]);
    }
    Ok(HeifRgba16 { width: plane.width, height: plane.height, bits_per_pixel: plane.bits.unwrap_or(16), pixels })
}
