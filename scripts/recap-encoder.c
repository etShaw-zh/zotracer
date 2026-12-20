// Standalone, single-threaded encoder. One WebAssembly instance per export.
// Rebuild with scripts/build-recap-encoder.mjs. Both headers are CC0-1.0.
#define MINIH264_IMPLEMENTATION
#define H264E_SVC_API 0
#define H264E_MAX_THREADS 0
#define H264E_ENABLE_DENOISE 0
#include "minih264e.h"
// The two single-header implementations have two private names in common.
#define bs_t mp4_bs_t
#define nal_put_esc mp4_nal_put_esc
#define MINIMP4_IMPLEMENTATION
#include "minimp4.h"
#undef nal_put_esc
#undef bs_t

#define EXPORT(name) __attribute__((export_name(#name)))
#define MAX_FILE (16 * 1024 * 1024)
static MP4E_mux_t *mux;
static mp4_h26x_writer_t writer;
static H264E_persist_t *encoder;
static H264E_scratch_t *scratch;
static H264E_run_param_t options;
static H264E_io_yuv_t frame;
static int width, height, ticks, audio_id = -1;
static uint8_t *pixels, *file;
static size_t size, capacity;

// The muxer seeks back to complete the mdat header after the last frame.
static int write_mp4(int64_t offset, const void *data, size_t bytes, void *token) {
    if (offset < 0 || offset > MAX_FILE || bytes > MAX_FILE - offset) return 1;
    size_t end = (size_t)offset + bytes;
    if (end > capacity) {
        capacity = (end + 1048575) & ~1048575;
        uint8_t *next = realloc(file, capacity);
        if (!next) return 1;
        file = next;
    }
    memcpy(file + offset, data, bytes);
    if (end > size) size = end;
    return 0;
}

// The input pointer remains stable across memory growth. The JS caller must
// reacquire the typed view after each call that may allocate.
EXPORT(init) uint8_t *init(int w, int h, int fps, int bitrate, int music) {
    if (mux || w < 16 || h < 16 || w > 1280 || h > 1280 ||
        (w | h) & 1 || fps < 1 || fps > 60 || 90000 % fps || bitrate <= 0) return NULL;
    width = w;
    height = h;
    ticks = 90000 / fps;
    H264E_create_param_t config = {
        .width = w, .height = h, .gop = fps * 2, .const_input_flag = 1,
        .vbv_size_bytes = bitrate / 8
    };
    int persistent, temporary;
    if (H264E_sizeof(&config, &persistent, &temporary)) return NULL;
    encoder = malloc(persistent);
    scratch = malloc(temporary);
    int n = w * h;
    pixels = malloc(n * 4);
    uint8_t *y = malloc(n + n / 2);
    if (!pixels || !y || !encoder || !scratch || H264E_init(encoder, &config)) return NULL;
    frame = (H264E_io_yuv_t){{y, y + n, y + n + n / 4}, {w, w / 2, w / 2}};
    options.encode_speed = 7;
    options.desired_frame_bytes = bitrate / (8 * fps);
    options.qp_min = 18;
    options.qp_max = 42;

    mux = MP4E_open(0, 0, NULL, write_mp4);
    if (!mux || mp4_h26x_write_init(&writer, mux, w, h, 0) || writer.mux_track_id < 0)
        return NULL;
    if (music) {
        MP4E_track_t track = {
            .track_media_kind = e_audio, .language = "und",
            .object_type_indication = MP4_OBJECT_TYPE_AUDIO_ISO_IEC_14496_3,
            .time_scale = 48000, .default_duration = 1024,
            .u.a = {.channelcount = 1, .samplerate_hz = 48000}
        };
        const uint8_t asc[] = {0x11, 0x88}; // AAC-LC, 48 kHz, mono
        audio_id = MP4E_add_track(mux, &track);
        if (audio_id < 0 || MP4E_set_dsi(mux, audio_id, asc, sizeof(asc))) return NULL;
    }
    return pixels;
}

// Recap canvases are opaque. Convert to limited-range BT.601 I420, averaging
// each 2x2 group before chroma subsampling to preserve fine coloured edges.
EXPORT(video) int video(void) {
    uint8_t *y = frame.yuv[0], *u = frame.yuv[1], *v = frame.yuv[2];
    for (int row = 0; row < height; row += 2) {
        for (int col = 0; col < width; col += 2) {
            int r = 0, g = 0, b = 0;
            for (int dy = 0; dy < 2; ++dy) {
                for (int dx = 0; dx < 2; ++dx) {
                    int i = (row + dy) * width + col + dx;
                    const uint8_t *p = pixels + 4 * i;
                    y[i] = ((66*p[0] + 129*p[1] + 25*p[2] + 128) >> 8) + 16;
                    r += p[0]; g += p[1]; b += p[2];
                }
            }
            *u++ = ((-38*r - 74*g + 112*b + 512) >> 10) + 128;
            *v++ = ((112*r - 94*g - 18*b + 512) >> 10) + 128;
        }
    }
    unsigned char *nal;
    int length;
    if (H264E_encode(encoder, scratch, &options, &frame, &nal, &length) || length <= 0) return -1;
    return mp4_h26x_write_nal(&writer, nal, length, ticks);
}

// The pixel buffer doubles as a staging area for one raw AAC access unit.
EXPORT(audio) int audio(int length, int samples) {
    if (audio_id < 0 || length <= 0 || length > width * height * 4 ||
        samples <= 0 || samples > 1024) return -1;
    return MP4E_put_sample(mux, audio_id, pixels, length, samples, MP4E_SAMPLE_RANDOM_ACCESS);
}

EXPORT(finish) size_t finish(void) {
    mp4_h26x_write_close(&writer);
    return MP4E_close(mux) ? 0 : size;
}

EXPORT(output) uint8_t *output(void) { return file; }
