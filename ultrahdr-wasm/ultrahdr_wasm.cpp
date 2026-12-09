/*
 * Copyright 2024 The Android Open Source Project
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * \file ultrahdr_wasm.cpp
 *
 * \brief WASM wrapper implementation for libultrahdr encoder
 *
 * This file provides a simple C API for the libultrahdr encoder
 * that can be used from JavaScript via Emscripten.
 *
 * NOTE: This wrapper uses only the public libultrahdr API (ultrahdr_api.h).
 */

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include <emscripten.h>

#include "ultrahdr_api.h"
#include "ultrahdr_wasm.h"

// Constants for error codes
// Gain map is one quarter of the base image per dimension, matching
// libultrahdr's kMapDimensionScaleFactorAndroidDefault.
static const int GAIN_MAP_SCALE_FACTOR = 4;

static const int ERR_OK = 0;
static const int ERR_NULL_PTR = -1;
static const int ERR_INVALID_FORMAT = -2;
static const int ERR_INVALID_INTENT = -3;
static const int ERR_MEMORY_ALLOC = -4;
static const int ERR_ENCODE_FAILED = -5;
static const int ERR_BUFFER_TOO_SMALL = -6;

typedef void *uhdr_wasm_encoder_t;

// Internal encoder state
struct WasmEncoderState {
  uhdr_codec_private_t *enc;
  uint8_t *last_encoded_data;
  size_t last_encoded_size;
  char error_message[256];
};

/**
 * Create a new encoder instance
 */
extern "C" {

EMSCRIPTEN_KEEPALIVE uhdr_wasm_encoder_t wasm_create_encoder(void) {
  WasmEncoderState *state = new WasmEncoderState();
  if (state == nullptr) {
    return nullptr;
  }

  state->enc = uhdr_create_encoder();
  if (state->enc == nullptr) {
    delete state;
    return nullptr;
  }

  state->last_encoded_data = nullptr;
  state->last_encoded_size = 0;
  std::strncpy(state->error_message, "OK", sizeof(state->error_message));

  return state;
}

/**
 * Release encoder instance and free all associated memory
 */
EMSCRIPTEN_KEEPALIVE void wasm_release_encoder(uhdr_wasm_encoder_t enc) {
  if (enc == nullptr) {
    return;
  }

  WasmEncoderState *state = static_cast<WasmEncoderState *>(enc);

  // Free any allocated encoded data
  if (state->last_encoded_data != nullptr) {
    std::free(state->last_encoded_data);
    state->last_encoded_data = nullptr;
    state->last_encoded_size = 0;
  }

  // Release the encoder
  if (state->enc != nullptr) {
    uhdr_release_encoder(state->enc);
    state->enc = nullptr;
  }

  delete state;
}

/**
 * Set SDR (base) image for encoding
 */

/**
 * Set HDR (optional) image for encoding
 */

EMSCRIPTEN_KEEPALIVE int wasm_enc_set_hdr_intent_image(uhdr_wasm_encoder_t enc,
                                                       const uint8_t *data,
                                                       int width, int height,
                                                       int stride, int fmt,
                                                       int cg, int ct,
                                                       int range) {
  if (enc == nullptr || data == nullptr) {
    if (enc != nullptr) {
      std::strncpy(static_cast<WasmEncoderState *>(enc)->error_message,
                   "null pointer provided",
                   sizeof(static_cast<WasmEncoderState *>(enc)->error_message));
    }
    return ERR_NULL_PTR;
  }

  if (width <= 0 || height <= 0) {
    std::strncpy(static_cast<WasmEncoderState *>(enc)->error_message,
                 "invalid image dimensions",
                 sizeof(static_cast<WasmEncoderState *>(enc)->error_message));
    return ERR_INVALID_FORMAT;
  }

  WasmEncoderState *state = static_cast<WasmEncoderState *>(enc);
  uhdr_img_fmt_t input_fmt = static_cast<uhdr_img_fmt_t>(fmt);

  if (input_fmt != UHDR_IMG_FMT_32bppRGBA1010102 &&
      input_fmt != UHDR_IMG_FMT_64bppRGBAHalfFloat) {
    std::strncpy(state->error_message,
                 "unsupported HDR intent format for wasm wrapper",
                 sizeof(state->error_message));
    return ERR_INVALID_FORMAT;
  }

  if (stride == 0) {
    stride = width * (input_fmt == UHDR_IMG_FMT_64bppRGBAHalfFloat ? 8 : 4);
  }

  uhdr_raw_image_t img = {};
  img.fmt = input_fmt;
  img.cg = static_cast<uhdr_color_gamut_t>(cg);
  img.ct = static_cast<uhdr_color_transfer_t>(ct);
  img.range = static_cast<uhdr_color_range_t>(range);
  img.w = static_cast<unsigned int>(width);
  img.h = static_cast<unsigned int>(height);
  img.planes[0] = const_cast<uint8_t *>(data);
  img.stride[0] = static_cast<unsigned int>(
      stride / (input_fmt == UHDR_IMG_FMT_64bppRGBAHalfFloat ? 8 : 4));

  uhdr_error_info_t status =
      uhdr_enc_set_raw_image(state->enc, &img, UHDR_HDR_IMG);

  if (status.error_code != UHDR_CODEC_OK) {
    std::snprintf(state->error_message, sizeof(state->error_message),
                  "failed to set HDR intent image: %s",
                  status.has_detail ? status.detail : "unknown error");
    return ERR_INVALID_FORMAT;
  }

  return ERR_OK;
}

/**
 * Set compressed base image (for stitching with gain map)
 */

/**
 * Set EXIF APP1 payload bytes for encoding.
 */
EMSCRIPTEN_KEEPALIVE int wasm_enc_set_exif_data(uhdr_wasm_encoder_t enc,
                                                const uint8_t *data, int size,
                                                int capacity) {
  if (enc == nullptr || data == nullptr) {
    if (enc != nullptr) {
      std::strncpy(static_cast<WasmEncoderState *>(enc)->error_message,
                   "null pointer provided",
                   sizeof(static_cast<WasmEncoderState *>(enc)->error_message));
    }
    return ERR_NULL_PTR;
  }

  if (size <= 0 || capacity < size) {
    std::strncpy(static_cast<WasmEncoderState *>(enc)->error_message,
                 "invalid EXIF size/capacity",
                 sizeof(static_cast<WasmEncoderState *>(enc)->error_message));
    return ERR_INVALID_FORMAT;
  }

  WasmEncoderState *state = static_cast<WasmEncoderState *>(enc);

  uhdr_mem_block_t exif = {};
  exif.data = const_cast<uint8_t *>(data);
  exif.data_sz = static_cast<size_t>(size);
  exif.capacity = static_cast<size_t>(capacity);

  uhdr_error_info_t status = uhdr_enc_set_exif_data(state->enc, &exif);
  if (status.error_code != UHDR_CODEC_OK) {
    std::snprintf(state->error_message, sizeof(state->error_message),
                  "failed to set EXIF data: %s",
                  status.has_detail ? status.detail : "unknown error");
    return ERR_INVALID_FORMAT;
  }

  return ERR_OK;
}

/**
 * Set pre-computed gain map image with metadata
 */

/**
 * Encode images to UltraHDR JPEG
 */
EMSCRIPTEN_KEEPALIVE int wasm_encode(uhdr_wasm_encoder_t enc, int quality) {
  if (enc == nullptr) {
    return ERR_NULL_PTR;
  }

  WasmEncoderState *state = static_cast<WasmEncoderState *>(enc);

  // Set quality for both base and gainmap images
  uhdr_error_info_t status =
      uhdr_enc_set_quality(state->enc, quality, UHDR_BASE_IMG);
  if (status.error_code != UHDR_CODEC_OK) {
    std::snprintf(state->error_message, sizeof(state->error_message),
                  "failed to set quality: %s",
                  status.has_detail ? status.detail : "unknown error");
    return ERR_INVALID_FORMAT;
  }

  status = uhdr_enc_set_quality(state->enc, quality, UHDR_GAIN_MAP_IMG);
  if (status.error_code != UHDR_CODEC_OK) {
    std::snprintf(state->error_message, sizeof(state->error_message),
                  "failed to set gainmap quality: %s",
                  status.has_detail ? status.detail : "unknown error");
    return ERR_INVALID_FORMAT;
  }

  status = uhdr_enc_set_gainmap_scale_factor(state->enc, GAIN_MAP_SCALE_FACTOR);
  if (status.error_code != UHDR_CODEC_OK) {
    std::snprintf(state->error_message, sizeof(state->error_message),
                  "failed to set gainmap scale factor: %s",
                  status.has_detail ? status.detail : "unknown error");
    return ERR_INVALID_FORMAT;
  }

  // Perform the encode
  status = uhdr_encode(state->enc);

  if (status.error_code != UHDR_CODEC_OK) {
    std::snprintf(state->error_message, sizeof(state->error_message),
                  "encoding failed: %s",
                  status.has_detail ? status.detail : "unknown error");
    return ERR_ENCODE_FAILED;
  }

  return ERR_OK;
}

/**
 * Get encoded JPEG data
 */
EMSCRIPTEN_KEEPALIVE const uint8_t *
wasm_get_encoded_data(uhdr_wasm_encoder_t enc, int *size) {
  if (enc == nullptr || size == nullptr) {
    return nullptr;
  }

  WasmEncoderState *state = static_cast<WasmEncoderState *>(enc);

  // Get the encoded stream from libultrahdr
  uhdr_compressed_image_t *output = uhdr_get_encoded_stream(state->enc);
  if (output == nullptr) {
    std::strncpy(state->error_message, "no encoded data available",
                 sizeof(state->error_message));
    return nullptr;
  }

  // Free any previously allocated data
  if (state->last_encoded_data != nullptr) {
    std::free(state->last_encoded_data);
  }

  // Allocate new buffer and copy the data
  state->last_encoded_size = output->data_sz;
  state->last_encoded_data =
      static_cast<uint8_t *>(std::malloc(state->last_encoded_size));

  if (state->last_encoded_data == nullptr) {
    state->last_encoded_size = 0;
    std::strncpy(state->error_message, "memory allocation failed",
                 sizeof(state->error_message));
    return nullptr;
  }

  std::memcpy(state->last_encoded_data, output->data, state->last_encoded_size);

  *size = static_cast<int>(state->last_encoded_size);
  return state->last_encoded_data;
}

/**
 * Free encoded data allocated by the encoder
 */
EMSCRIPTEN_KEEPALIVE void wasm_free_encoded_data(uhdr_wasm_encoder_t enc,
                                                 const uint8_t *data) {
  if (enc == nullptr) {
    return;
  }

  WasmEncoderState *state = static_cast<WasmEncoderState *>(enc);

  // Only free if it's the last encoded data we allocated
  if (data != nullptr && state->last_encoded_data != nullptr &&
      data == state->last_encoded_data) {
    std::free(state->last_encoded_data);
    state->last_encoded_data = nullptr;
    state->last_encoded_size = 0;
  }
}

/**
 * Get last error message
 */
EMSCRIPTEN_KEEPALIVE const char *
wasm_get_error_message(uhdr_wasm_encoder_t enc) {
  if (enc == nullptr) {
    return "invalid encoder handle";
  }

  WasmEncoderState *state = static_cast<WasmEncoderState *>(enc);
  return state->error_message;
}

/**
 * Reset encoder instance to initial state
 */
EMSCRIPTEN_KEEPALIVE void wasm_reset_encoder(uhdr_wasm_encoder_t enc) {
  if (enc == nullptr) {
    return;
  }

  WasmEncoderState *state = static_cast<WasmEncoderState *>(enc);

  // Reset the underlying encoder
  uhdr_reset_encoder(state->enc);

  // Clear any allocated encoded data
  if (state->last_encoded_data != nullptr) {
    std::free(state->last_encoded_data);
    state->last_encoded_data = nullptr;
    state->last_encoded_size = 0;
  }

  std::strncpy(state->error_message, "OK", sizeof(state->error_message));
}

} // extern "C"
