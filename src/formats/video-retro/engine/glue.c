// A small door into the decoders: bytes in, RGBA pictures and float sound out. See build.sh.
#include <stdlib.h>
#include <string.h>
#include "libavcodec/avcodec.h"
#include "libavformat/avformat.h"
#include "libavutil/channel_layout.h"
#include "libavutil/display.h"
#include "libavutil/pixdesc.h"

static struct { uint8_t *b; int64_t n, at; } file;
static AVFormatContext *fc;
static AVCodecContext *vc, *ac;
static AVPacket *pk;
static AVFrame *fr;
static int vi = -1, ai = -1, held, draining, broken;
static uint8_t *out; static size_t room; static int64_t last[2];
static double info[16];   // w h aspect fps rate channels length | time duration size

static int rd(void *o, uint8_t *d, int n) { int64_t l = file.n - file.at; if (l <= 0) return AVERROR_EOF; if (n > l) n = l; memcpy(d, file.b + file.at, n); file.at += n; return n; }
static int64_t sk(void *o, int64_t p, int w) { if (w & AVSEEK_SIZE) return file.n; w &= 3; if (w == SEEK_CUR) p += file.at; if (w == SEEK_END) p += file.n; if (p < 0) return -1; return file.at = p; }
static int grow(size_t n) { if (n <= room) return 1; if (n > 400u << 20) return 0; free(out); out = malloc(n); room = out ? n : 0; return !!out; }

uint8_t *vr_alloc(int n) { file.n = n; return file.b = calloc(1, (size_t)n + 64); }
double *vr_info(void) { return info; }
uint8_t *vr_data(void) { return out; }

static AVCodecContext *codec(AVStream *s) {
  const AVCodec *c = avcodec_find_decoder(s->codecpar->codec_id); if (!c) return NULL;
  AVCodecContext *x = avcodec_alloc_context3(c); if (!x) return NULL;
  x->max_pixels = 4096 * 4096; x->pkt_timebase = s->time_base;
  if (avcodec_parameters_to_context(x, s->codecpar) < 0 || avcodec_open2(x, c, NULL) < 0) { avcodec_free_context(&x); return NULL; }
  return x;
}
int vr_open(const char *kind) {
  const AVInputFormat *f = av_find_input_format(kind); if (!f) return -1;
  fc = avformat_alloc_context(); uint8_t *io = av_malloc(32768); fc->pb = avio_alloc_context(io, 32768, 0, NULL, rd, NULL, sk); fc->flags |= AVFMT_FLAG_CUSTOM_IO; fc->max_streams = 64;
  if (avformat_open_input(&fc, NULL, f, NULL) < 0) return -2;
  pk = av_packet_alloc(); fr = av_frame_alloc();
  return 0;
}
static void streams(void) {   // some files only tell what they hold once their packets are read
  for (unsigned i = 0; i < fc->nb_streams; i++) {
    AVStream *s = fc->streams[i]; enum AVMediaType t = s->codecpar->codec_type;
    if (t == AVMEDIA_TYPE_VIDEO && vi < 0 && (vc = codec(s))) vi = i;
    if (t == AVMEDIA_TYPE_AUDIO && ai < 0 && s->codecpar->codec_id && (ac = codec(s))) ai = i;
  }
}

static inline uint8_t clip(int v) { return v < 0 ? 0 : v > 255 ? 255 : v; }
static int paint(void) {
  int w = fr->width, h = fr->height; if (w < 1 || h < 1 || !grow((size_t)w * h * 4)) return 0;
  const AVPixFmtDescriptor *d = av_pix_fmt_desc_get(fr->format); if (!d) return 0; uint8_t *o = out; int f = fr->format;
  if (f == AV_PIX_FMT_PAL8) { const uint32_t *p = (const uint32_t *)fr->data[1]; for (int y = 0; y < h; y++) { const uint8_t *s = fr->data[0] + y * fr->linesize[0]; for (int x = 0; x < w; x++, o += 4) { uint32_t c = p[s[x]]; o[0] = c >> 16; o[1] = c >> 8; o[2] = c; o[3] = 255; } } }
  else if (d->flags & AV_PIX_FMT_FLAG_RGB) {
    if (d->flags & AV_PIX_FMT_FLAG_PLANAR || d->flags & AV_PIX_FMT_FLAG_BITSTREAM) return 0;
    uint16_t line[4]; (void)line; int be = !!(d->flags & AV_PIX_FMT_FLAG_BE);
    for (int y = 0; y < h; y++) { const uint8_t *s = fr->data[0] + y * fr->linesize[0]; for (int x = 0; x < w; x++, o += 4) { const uint8_t *q = s + x * d->comp[0].step; for (int c = 0; c < 3; c++) { int k = d->comp[c].depth; if (k == 8) o[c] = q[d->comp[c].offset]; else { int at = d->comp[c].offset & ~1, v = be ? q[at] << 8 | q[at + 1] : q[at + 1] << 8 | q[at]; int sh = d->comp[c].shift; if (d->comp[c].offset & 1) sh += 8; v = v >> sh & ((1 << k) - 1); o[c] = v * 255 / ((1 << k) - 1); } } o[3] = 255; } }
  } else if (d->comp[0].depth == 8) {
    int full = fr->color_range == AVCOL_RANGE_JPEG || f == AV_PIX_FMT_YUVJ420P || f == AV_PIX_FMT_YUVJ422P || f == AV_PIX_FMT_YUVJ444P || d->nb_components < 3, col = d->nb_components >= 3, cw = d->log2_chroma_w, ch = d->log2_chroma_h;
    for (int y = 0; y < h; y++) {
      const uint8_t *Y = fr->data[0] + y * fr->linesize[0] + d->comp[0].offset, *U = col ? fr->data[d->comp[1].plane] + (y >> ch) * fr->linesize[d->comp[1].plane] + d->comp[1].offset : 0, *V = col ? fr->data[d->comp[2].plane] + (y >> ch) * fr->linesize[d->comp[2].plane] + d->comp[2].offset : 0;
      for (int x = 0; x < w; x++, o += 4) {
        int l = Y[x * d->comp[0].step], u = col ? U[(x >> cw) * d->comp[1].step] - 128 : 0, v = col ? V[(x >> cw) * d->comp[2].step] - 128 : 0;
        if (full) { l = l * 65536 + 32768; o[0] = clip((l + 91881 * v) >> 16); o[1] = clip((l - 22554 * u - 46802 * v) >> 16); o[2] = clip((l + 116130 * u) >> 16); }
        else { l = (l - 16) * 76309 + 32768; o[0] = clip((l + 104597 * v) >> 16); o[1] = clip((l - 25675 * u - 53279 * v) >> 16); o[2] = clip((l + 132201 * u) >> 16); }
        o[3] = 255;
      }
    }
  } else return 0;
  info[9] = (double)w * h * 4; info[0] = w; info[1] = h; return 1;
}
static int sound(void) {
  int c = fr->ch_layout.nb_channels, n = fr->nb_samples; if (c < 1 || c > 8 || n < 1 || !grow((size_t)n * c * 4)) return 0;
  float *o = (float *)out; int f = fr->format, planar = av_sample_fmt_is_planar(f), b = av_get_bytes_per_sample(f); f = av_get_packed_sample_fmt(f);
  for (int k = 0; k < c; k++) { const uint8_t *s = planar ? fr->extended_data[k] : fr->data[0] + k * b; int step = planar ? b : b * c; for (int i = 0; i < n; i++, s += step) *o++ = f == AV_SAMPLE_FMT_U8 ? (*s - 128) / 128.f : f == AV_SAMPLE_FMT_S16 ? *(int16_t *)s / 32768.f : f == AV_SAMPLE_FMT_S32 ? *(int32_t *)s / 2147483648.f : f == AV_SAMPLE_FMT_FLT ? *(float *)s : f == AV_SAMPLE_FMT_DBL ? *(double *)s : 0; }
  info[9] = (double)n * c * 4; info[4] = fr->sample_rate; info[5] = c; return 1;
}
static double secs(int64_t t, AVStream *s) { return t == AV_NOPTS_VALUE ? -1 : t * av_q2d(s->time_base); }

// 1: a picture, 2: sound (one channel after the other), 0: the end, below 0: unreadable
int vr_next(void) {
  for (int guard = 0; guard < 200000; guard++) {
    AVCodecContext *x = held == 1 ? vc : held == 2 ? ac : NULL;
    if (x) {
      int r = avcodec_receive_frame(x, fr);
      if (r >= 0) {
        AVStream *s = fc->streams[held == 1 ? vi : ai]; int ok = held == 1 ? paint() : sound();
        info[7] = secs(fr->best_effort_timestamp, s); { int64_t d = fr->duration > 0 ? fr->duration : last[held - 1]; info[8] = d > 0 ? d * av_q2d(s->time_base) : 0; }
        if (held == 1) { AVRational a = fr->sample_aspect_ratio.num ? fr->sample_aspect_ratio : s->sample_aspect_ratio; info[2] = a.num && a.den ? av_q2d(a) : 0; AVRational q = s->avg_frame_rate.num ? s->avg_frame_rate : s->r_frame_rate; info[3] = q.num && q.den ? av_q2d(q) : 1 / av_q2d(s->time_base); }
        info[6] = secs(s->duration, s); av_frame_unref(fr); if (ok) return held; continue;
      }
      if (draining) { if (held == 1 && ac) { held = 2; continue; } return 0; }
      held = 0;
    }
    if (draining && !held) return 0;
    int r = av_read_frame(fc, pk);
    if (r == AVERROR(EAGAIN) && broken++ < 1000) continue;
    if (r < 0) { draining = 1; if (vc) avcodec_send_packet(vc, NULL); if (ac) avcodec_send_packet(ac, NULL); held = vc ? 1 : ac ? 2 : 0; if (!held) return -1; continue; }
    if (vi < 0 || ai < 0) streams();
    held = pk->stream_index == vi ? 1 : pk->stream_index == ai ? 2 : 0;
    if (held) last[held - 1] = pk->duration;
    if (held && avcodec_send_packet(held == 1 ? vc : ac, pk) < 0) { if (broken++ > 2000) { av_packet_unref(pk); return -3; } }
    av_packet_unref(pk);
  }
  return -4;
}
