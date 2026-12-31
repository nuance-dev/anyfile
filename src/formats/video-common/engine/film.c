// One small door to libavformat and libavcodec: read any film, copy its tracks into a file a browser plays, or make new ones (VP8, Opus, AAC).
// Bytes come and go through io_read, io_write and io_frame, which the page provides. See build.sh.
#include <math.h>
#include <string.h>
#include <libavcodec/avcodec.h>
#include <libavcodec/bsf.h>
#include <libavformat/avformat.h>
#include <libavutil/audio_fifo.h>
#include <libavutil/avstring.h>
#include <libavutil/bprint.h>
#include <libavutil/display.h>
#include <libavutil/imgutils.h>
#include <libavutil/opt.h>
#include <libavutil/pixdesc.h>
#include <libswresample/swresample.h>
#include <libswscale/swscale.h>

#define API(n) __attribute__((export_name(#n)))
#define JS(n) __attribute__((import_module("env"), import_name(#n)))
JS(io_read) int io_read(double at, uint8_t *to, int n);
JS(io_write) void io_write(double at, const uint8_t *from, int n);
JS(io_frame) void io_frame(const uint8_t *y, const uint8_t *u, const uint8_t *v, int sy, int suv, int w, int h, double us);

enum { NONE, COPY, MAKE, HAND };   // HAND: frames go to the page, which encodes them and calls put()
static AVFormatContext *in, *out;
static double in_size, in_at, out_at, out_size, zero, reached;
static int vi, ai, vmode, amode, W, H, turn, vcount, acount, failed;
static AVStream *vo, *ao;
static AVCodecContext *vd, *ad, *ve, *ae;
static AVBSFContext *fix;
static struct SwsContext *sws; static int sw_w, sw_h, sw_f = -1;
static struct SwrContext *swr; static AVAudioFifo *fifo; static int64_t anext, sw_layout; static int sw_rate, sw_ch, sw_af;
static AVFrame *got, *flat, *turned, *weave; static AVPacket *pkt, *enc;
static double vlast, vgap; static int64_t raw_n, last_dts[2];
static AVBPrint text;

API(alloc) void *film_alloc(int n) { return av_malloc(n); }
API(release) void film_release(void *p) { av_free(p); }

static int rd(void *o, uint8_t *b, int n) { if (in_at >= in_size) return AVERROR_EOF; n = io_read(in_at, b, n); if (n <= 0) return AVERROR_EOF; in_at += n; return n; }
static int64_t sk(void *o, int64_t p, int whence) { if (whence & AVSEEK_SIZE) return in_size; whence &= 3; if (whence == SEEK_CUR) p += in_at; if (whence == SEEK_END) p += in_size; if (p < 0) return AVERROR(EINVAL); return in_at = p; }
static int wr(void *o, const uint8_t *b, int n) { io_write(out_at, b, n); out_at += n; if (out_at > out_size) out_size = out_at; return n; }
static int64_t wsk(void *o, int64_t p, int whence) { if (whence & AVSEEK_SIZE) return out_size; whence &= 3; if (whence == SEEK_CUR) p += out_at; if (whence == SEEK_END) p += out_size; return out_at = p; }

static void str(const char *s) { av_bprint_chars(&text, '"', 1); for (; s && *s; s++) { unsigned char c = *s; if (c == '"' || c == '\\') av_bprintf(&text, "\\%c", c); else if (c < 32) av_bprint_chars(&text, ' ', 1); else av_bprint_chars(&text, c, 1); } av_bprint_chars(&text, '"', 1); }
static double sar_of(AVStream *s) { AVRational r = av_guess_sample_aspect_ratio(in, s, NULL); double v = r.num > 0 && r.den > 0 ? av_q2d(r) : 1; return v > .2 && v < 5 ? v : 1; }
static int turn_of(AVStream *s) { const AVPacketSideData *d = av_packet_side_data_get(s->codecpar->coded_side_data, s->codecpar->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX); if (!d || d->size < 36) return 0; double a = av_display_rotation_get((const int32_t *)d->data); if (isnan(a)) return 0; return ((int)lrint(-a / 90) % 4 + 4) % 4; }

/** Opens the film and describes it as JSON. fmt "" lets the demuxers decide; opts is "key=value:key=value". Null when it is no film. */
API(film_open) const char *film_open(double size, const char *fmt, const char *opts, int probe) {
  av_log_set_level(AV_LOG_QUIET); in_size = size; in_at = 0;
  uint8_t *buf = av_malloc(1 << 16); AVIOContext *io = avio_alloc_context(buf, 1 << 16, 0, NULL, rd, NULL, sk); in = avformat_alloc_context(); in->pb = io; in->flags |= AVFMT_FLAG_CUSTOM_IO | AVFMT_FLAG_GENPTS;
  in->probesize = probe; in->max_analyze_duration = 12 * AV_TIME_BASE; in->max_probe_packets = 5000; AVDictionary *d = NULL; if (*opts) av_dict_parse_string(&d, opts, "=", ":", 0); av_dict_set(&d, "strict", "experimental", 0);
  if (avformat_open_input(&in, NULL, *fmt ? av_find_input_format(fmt) : NULL, &d) < 0) return NULL;
  avformat_find_stream_info(in, NULL); av_bprint_init(&text, 0, AV_BPRINT_SIZE_UNLIMITED); av_bprintf(&text, "{\"format\":"); str(in->iformat->name);
  av_bprintf(&text, ",\"seconds\":%f,\"start\":%f,\"title\":", in->duration > 0 ? in->duration / 1e6 : 0, in->start_time != AV_NOPTS_VALUE ? in->start_time / 1e6 : 0); AVDictionaryEntry *t = av_dict_get(in->metadata, "title", NULL, 0); str(t ? t->value : ""); av_bprintf(&text, ",\"tracks\":[");
  for (unsigned i = 0; i < in->nb_streams && i < 64; i++) { AVStream *s = in->streams[i]; AVCodecParameters *p = s->codecpar; const AVCodecDescriptor *c = avcodec_descriptor_get(p->codec_id); char lang[8] = ""; AVDictionaryEntry *l = av_dict_get(s->metadata, "language", NULL, 0); if (l) av_strlcpy(lang, l->value, 8);
    AVRational f = av_guess_frame_rate(in, s, NULL); int cover = (s->disposition & (AV_DISPOSITION_ATTACHED_PIC | AV_DISPOSITION_TIMED_THUMBNAILS)) != 0; const AVPixFmtDescriptor *pf = p->codec_type == AVMEDIA_TYPE_VIDEO ? av_pix_fmt_desc_get(p->format) : NULL;
    av_bprintf(&text, "%s{\"i\":%u,\"type\":\"%c\",\"codec\":", i ? "," : "", i, p->codec_type == AVMEDIA_TYPE_VIDEO ? (cover ? 'c' : 'v') : p->codec_type == AVMEDIA_TYPE_AUDIO ? 'a' : p->codec_type == AVMEDIA_TYPE_SUBTITLE ? 's' : 'd'); str(c ? c->name : ""); av_bprintf(&text, ",\"tag\":%u,\"lang\":", p->codec_tag); str(lang);
    av_bprintf(&text, ",\"can\":%d,\"main\":%d,\"profile\":%d,\"level\":%d,\"w\":%d,\"h\":%d,\"sar\":%f,\"turn\":%d,\"fps\":%f,\"bits\":%d,\"chroma\":%d,\"rate\":%d,\"channels\":%d,\"extra\":%d,\"seconds\":%f}", avcodec_find_decoder(p->codec_id) != NULL, (s->disposition & AV_DISPOSITION_DEFAULT) != 0, p->profile, p->level, p->width, p->height, p->codec_type == AVMEDIA_TYPE_VIDEO ? sar_of(s) : 1., p->codec_type == AVMEDIA_TYPE_VIDEO ? turn_of(s) : 0, f.den ? av_q2d(f) : 0., pf ? pf->comp[0].depth : 0, pf && pf->nb_components > 1 ? pf->log2_chroma_w * 10 + pf->log2_chroma_h : -1, p->sample_rate, p->ch_layout.nb_channels, p->extradata_size, s->duration > 0 ? s->duration * av_q2d(s->time_base) : 0.); }
  av_bprintf(&text, "]}"); return text.str;
}

static AVCodecContext *decoder(AVStream *s) { const AVCodec *c = avcodec_find_decoder(s->codecpar->codec_id); if (!c) return NULL; AVCodecContext *x = avcodec_alloc_context3(c); avcodec_parameters_to_context(x, s->codecpar); x->pkt_timebase = s->time_base; x->max_pixels = 45000000; x->strict_std_compliance = FF_COMPLIANCE_EXPERIMENTAL; if (s->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) x->framerate = av_guess_frame_rate(in, s, NULL); if (avcodec_open2(x, c, NULL) < 0) { avcodec_free_context(&x); return NULL; } return x; }
static double when(int64_t t, AVStream *s) { return t == AV_NOPTS_VALUE ? NAN : t * av_q2d(s->time_base) - zero; }
/** Safari shows nothing of an MP4 whose pictures start after its clock does, so copied films wait here until their first picture is known, and that one is shown from the start. */
static struct { AVPacket *p; int v; } early[4000]; static int nearly, vearly, settled; static int64_t vback, aback;
static int put(AVPacket *p, int v) { int64_t b = v ? vback : aback; p->pts -= b; p->dts -= b; return av_interleaved_write_frame(out, p); }
static int settle(void) {
  AVPacket *a = NULL, *m = NULL; int r = 0; settled = 1; for (int i = 0; i < nearly; i++) if (early[i].v) { AVPacket *p = early[i].p; if (!a) a = p; if (!m || p->pts < m->pts) m = p; }
  if (m && m->pts > 0) { if (a == m) { a->dts -= a->pts; a->pts = 0; } else { vback = m->pts; if (ao) aback = av_rescale_q(vback, vo->time_base, ao->time_base); } }
  for (int i = 0; i < nearly; i++) { if (r >= 0) r = put(early[i].p, early[i].v); av_packet_free(&early[i].p); } nearly = 0; return r;
}
static int mux(AVPacket *p, AVStream *o, AVRational from) { av_packet_rescale_ts(p, from, o->time_base); p->stream_index = o->index; p->pos = -1; int64_t *l = &last_dts[o == ao];
  if (p->dts == AV_NOPTS_VALUE) p->dts = p->pts; if (p->pts == AV_NOPTS_VALUE) p->pts = p->dts; if (p->dts == AV_NOPTS_VALUE) return AVERROR_INVALIDDATA; if (*l != AV_NOPTS_VALUE && p->dts <= *l) { p->dts = *l + 1; if (p->pts < p->dts) p->pts = p->dts; } *l = p->dts; if (o == vo) vcount++; else acount++;
  if (settled) return put(p, o == vo); if (!(early[nearly].p = av_packet_clone(p))) return AVERROR(ENOMEM); early[nearly++].v = o == vo; return (o == vo && ++vearly == 40) || nearly == 4000 ? settle() : 0; }
/** Matroska says when a picture is shown, never when it is decoded. The reader works that out only after the first few, so those wait here and are counted back from the first one that knows. */
static AVPacket *held[40]; static int nheld;
static int unhold(int64_t dts, AVStream *s) {
  AVRational f = av_guess_frame_rate(in, s, NULL); int64_t gap = f.num > 0 && f.den > 0 ? av_rescale_q(1, av_inv_q(f), s->time_base) : 1; int r = 0; if (gap < 1) gap = 1;
  for (int i = 0; i < nheld; i++) { AVPacket *p = held[i]; if (dts != AV_NOPTS_VALUE) { p->dts = dts - (nheld - i) * gap; if (p->pts != AV_NOPTS_VALUE && p->dts > p->pts) p->dts = p->pts; } if (r >= 0) r = mux(p, vo, s->time_base); av_packet_free(&held[i]); }
  nheld = 0; return r;
}
static void drain(AVCodecContext *e, AVStream *o) { while (avcodec_receive_packet(e, enc) >= 0) { if (mux(enc, o, e->time_base) < 0) failed++; av_packet_unref(enc); } }

/** Before film_start: the new file is watched while it is written, so it comes in fragments and keeps the clock of the old one. Begins at the last whole picture before t. */
static int live;
API(film_live) int film_live(int v, double t) { live = 1; if (t <= 0) return 0; AVStream *s = in->streams[v]; for (unsigned i = 0; i < in->nb_streams; i++) if ((int)i != v) in->streams[i]->discard = AVDISCARD_ALL; int64_t at = av_rescale_q(llrint(t * 1e6) + (in->start_time != AV_NOPTS_VALUE ? in->start_time : 0), AV_TIME_BASE_Q, s->time_base); int r = av_seek_frame(in, v, at, AVSEEK_FLAG_BACKWARD); for (unsigned i = 0; i < in->nb_streams; i++) in->streams[i]->discard = AVDISCARD_DEFAULT; return r; }

/** Picks tracks, says what to do with each, opens the new file. w and h are the size of new pictures, upright and with square pixels. */
API(film_start) int film_start(int v, int vm, int a, int am, const char *kind, int w, int h, int bits, int speed) {
  vi = v; ai = a; vmode = v < 0 ? NONE : vm; amode = a < 0 ? NONE : am; W = w; H = h; zero = in->start_time != AV_NOPTS_VALUE ? in->start_time / 1e6 : 0; vlast = -1; reached = 0; last_dts[0] = last_dts[1] = AV_NOPTS_VALUE; while (nheld) av_packet_free(&held[--nheld]); while (nearly) av_packet_free(&early[--nearly].p); vearly = 0; vback = aback = 0; settled = vmode != COPY || live; got = av_frame_alloc(); pkt = av_packet_alloc(); enc = av_packet_alloc();
  for (unsigned i = 0; i < in->nb_streams; i++) if ((int)i != v && (int)i != a) in->streams[i]->discard = AVDISCARD_ALL;
  if (avformat_alloc_output_context2(&out, NULL, kind, NULL) < 0) return -1; uint8_t *buf = av_malloc(1 << 16); out->pb = avio_alloc_context(buf, 1 << 16, 1, NULL, NULL, wr, wsk); out->flags |= AVFMT_FLAG_CUSTOM_IO | AVFMT_FLAG_BITEXACT; out->strict_std_compliance = FF_COMPLIANCE_EXPERIMENTAL; out->max_interleave_delta = 0;
  if (vmode) { AVStream *s = in->streams[v]; AVRational f = av_guess_frame_rate(in, s, NULL); vgap = f.num > 0 && f.den > 0 && av_q2d(f) < 1000 ? 1 / av_q2d(f) : .04; vo = avformat_new_stream(out, NULL); turn = turn_of(s); vo->avg_frame_rate = f.num > 0 && f.den > 0 ? f : (AVRational){ 25, 1 };   // a film of one picture needs a length to be shown in Safari
    if (vmode == COPY) { avcodec_parameters_copy(vo->codecpar, s->codecpar); vo->codecpar->codec_tag = s->codecpar->codec_id == AV_CODEC_ID_HEVC ? MKTAG('h','v','c','1') : 0; vo->time_base = s->time_base; vo->sample_aspect_ratio = av_guess_sample_aspect_ratio(in, s, NULL);
      int id = s->codecpar->codec_id; if ((id == AV_CODEC_ID_H264 || id == AV_CODEC_ID_HEVC) && (in->iformat->flags & AVFMT_NOTIMESTAMPS || !strcmp(in->iformat->name, "avi") || !strcmp(in->iformat->name, "h264") || !strcmp(in->iformat->name, "hevc"))) { if (av_bsf_alloc(av_bsf_get_by_name("dts2pts"), &fix) < 0) return -2; avcodec_parameters_copy(fix->par_in, s->codecpar); fix->time_base_in = AV_TIME_BASE_Q; if (av_bsf_init(fix) < 0) return -2; } }
    else { if (!(vd = decoder(s))) return -3; AVCodecParameters *p = vo->codecpar, *q = s->codecpar; const AVPixFmtDescriptor *pf = av_pix_fmt_desc_get(q->format); int rgb = pf && pf->flags & AV_PIX_FMT_FLAG_RGB; p->codec_type = AVMEDIA_TYPE_VIDEO; p->codec_id = AV_CODEC_ID_VP8; p->width = W; p->height = H; p->format = AV_PIX_FMT_YUV420P; vo->time_base = (AVRational){ 1, 1000 };
      p->color_range = AVCOL_RANGE_MPEG; int known = !rgb && q->color_space != AVCOL_SPC_UNSPECIFIED && q->color_space != AVCOL_SPC_RGB; p->color_space = known ? q->color_space : !rgb && q->height >= 720 ? AVCOL_SPC_BT709 : AVCOL_SPC_SMPTE170M; if (known && q->color_primaries != AVCOL_PRI_UNSPECIFIED) p->color_primaries = q->color_primaries; else p->color_primaries = p->color_space == AVCOL_SPC_SMPTE170M ? AVCOL_PRI_SMPTE170M : AVCOL_PRI_BT709; p->color_trc = known && q->color_trc != AVCOL_TRC_UNSPECIFIED ? q->color_trc : p->color_space == AVCOL_SPC_SMPTE170M ? AVCOL_TRC_SMPTE170M : AVCOL_TRC_BT709;
      if (vmode == MAKE) { const AVCodec *c = avcodec_find_encoder(AV_CODEC_ID_VP8); ve = avcodec_alloc_context3(c); ve->width = W; ve->height = H; ve->pix_fmt = AV_PIX_FMT_YUV420P; ve->time_base = (AVRational){ 1, 1000 }; ve->framerate = f.num > 0 && f.den > 0 ? f : (AVRational){ 25, 1 }; ve->bit_rate = bits; ve->gop_size = 48; ve->qmin = 4; ve->qmax = 44; ve->rc_buffer_size = bits * 2; ve->rc_max_rate = bits * 2; av_opt_set(ve->priv_data, "deadline", "realtime", 0); av_opt_set_int(ve->priv_data, "lag-in-frames", 0, 0); av_opt_set_int(ve->priv_data, "cpu-used", speed, 0); if (avcodec_open2(ve, c, NULL) < 0) return -4; } } }
  if (amode) { AVStream *s = in->streams[a]; ao = avformat_new_stream(out, NULL);
    if (amode == COPY) { avcodec_parameters_copy(ao->codecpar, s->codecpar); ao->codecpar->codec_tag = 0; ao->time_base = s->time_base; }
    else { if (!(ad = decoder(s))) return -5; const AVCodec *c = avcodec_find_encoder(strcmp(kind, "mp4") ? AV_CODEC_ID_OPUS : AV_CODEC_ID_AAC); ae = avcodec_alloc_context3(c); ae->sample_rate = 48000; av_channel_layout_default(&ae->ch_layout, 2); ae->sample_fmt = c->id == AV_CODEC_ID_OPUS ? AV_SAMPLE_FMT_FLT : AV_SAMPLE_FMT_FLTP; ae->bit_rate = 160000; ae->time_base = (AVRational){ 1, 48000 }; if (out->oformat->flags & AVFMT_GLOBALHEADER) ae->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
      if (c->id == AV_CODEC_ID_OPUS) av_opt_set_int(ae->priv_data, "compression_level", 3, 0); if (avcodec_open2(ae, c, NULL) < 0) return -6; avcodec_parameters_from_context(ao->codecpar, ae); ao->time_base = ae->time_base; fifo = av_audio_fifo_alloc(ae->sample_fmt, 2, 48000); anext = AV_NOPTS_VALUE; } }
  AVDictionary *o = NULL; if (live && !strcmp(kind, "mp4")) { out->avoid_negative_ts = AVFMT_AVOID_NEG_TS_MAKE_NON_NEGATIVE; av_dict_set(&o, "movflags", "frag_keyframe+delay_moov+default_base_moof+frag_discont+skip_trailer", 0); av_dict_set(&o, "use_editlist", "0", 0); av_dict_set(&o, "frag_duration", "2000000", 0); }
  return avformat_write_header(out, &o) < 0 ? -7 : 0;
}

// Lines of two moments in one picture show as combs: mix each line with its neighbours.
static AVFrame *calm(AVFrame *f) {
  const AVPixFmtDescriptor *d = av_pix_fmt_desc_get(f->format); if (!(f->flags & AV_FRAME_FLAG_INTERLACED) || !d || d->comp[0].depth != 8 || !(d->flags & AV_PIX_FMT_FLAG_PLANAR) || d->flags & AV_PIX_FMT_FLAG_RGB || d->nb_components < 3) return f;
  if (!weave || weave->width != f->width || weave->height != f->height || weave->format != f->format) { av_frame_free(&weave); weave = av_frame_alloc(); weave->width = f->width; weave->height = f->height; weave->format = f->format; if (av_frame_get_buffer(weave, 32) < 0) { av_frame_free(&weave); return f; } }
  for (int p = 0; p < 3; p++) { int w = p ? AV_CEIL_RSHIFT(f->width, d->log2_chroma_w) : f->width, h = p ? AV_CEIL_RSHIFT(f->height, d->log2_chroma_h) : f->height; for (int y = 0; y < h; y++) { const uint8_t *b = f->data[p] + y * f->linesize[p], *a = y ? b - f->linesize[p] : b, *c = y + 1 < h ? b + f->linesize[p] : b; uint8_t *o = weave->data[p] + y * weave->linesize[p]; for (int x = 0; x < w; x++) o[x] = (a[x] + 2 * b[x] + c[x] + 2) >> 2; } }
  weave->color_range = f->color_range; weave->colorspace = f->colorspace; return weave;
}
static AVFrame *sheet(AVFrame **f, int w, int h) { if (!*f) { *f = av_frame_alloc(); (*f)->width = w; (*f)->height = h; (*f)->format = AV_PIX_FMT_YUV420P; if (av_frame_get_buffer(*f, 32) < 0) return NULL; } return av_frame_make_writable(*f) < 0 ? NULL : *f; }
static void picture(AVFrame *f) {
  double t = f->best_effort_timestamp != AV_NOPTS_VALUE ? when(f->best_effort_timestamp, in->streams[vi]) : NAN; if (isnan(t) || t > vlast + 3600 * 12) t = vlast < 0 ? 0 : vlast + vgap; if (t < 0) { if (t < -1) return; t = 0; } if (vlast >= 0 && t <= vlast) { if (t < vlast - 2) t = vlast + vgap; else return; }   // clocks that jump back start again from here
  if (vlast >= 0 && t - vlast < .0155) return; int iw = turn & 1 ? H : W, ih = turn & 1 ? W : H; f = calm(f); AVFrame *o = f;
  if (f->format != AV_PIX_FMT_YUV420P || f->width != iw || f->height != ih) { if (!sheet(&flat, iw, ih)) return; if (!sws || sw_w != f->width || sw_h != f->height || sw_f != f->format) { sws_freeContext(sws); sw_w = f->width; sw_h = f->height; sw_f = f->format; sws = sws_getContext(sw_w, sw_h, sw_f, iw, ih, AV_PIX_FMT_YUV420P, (iw < sw_w || ih < sw_h ? SWS_AREA : SWS_BICUBIC) | SWS_ACCURATE_RND, NULL, NULL, NULL); if (!sws) { failed++; return; } const int *k = sws_getCoefficients(SWS_CS_ITU601); int full = f->color_range == AVCOL_RANGE_JPEG || sw_f == AV_PIX_FMT_YUVJ420P || sw_f == AV_PIX_FMT_YUVJ422P || sw_f == AV_PIX_FMT_YUVJ444P; sws_setColorspaceDetails(sws, k, full, k, 0, 0, 1 << 16, 1 << 16); }
    sws_scale(sws, (const uint8_t *const *)f->data, f->linesize, 0, f->height, flat->data, flat->linesize); o = flat; }
  if (turn) { AVFrame *r = sheet(&turned, W, H); if (!r) return; for (int p = 0; p < 3; p++) { int w = p ? (W + 1) >> 1 : W, h = p ? (H + 1) >> 1 : H, ls = o->linesize[p]; const uint8_t *s = o->data[p]; for (int y = 0; y < h; y++) { uint8_t *q = r->data[p] + y * r->linesize[p]; for (int x = 0; x < w; x++) q[x] = turn == 1 ? s[(w - 1 - x) * ls + y] : turn == 2 ? s[(h - 1 - y) * ls + w - 1 - x] : s[x * ls + h - 1 - y]; } } o = r; }
  vlast = t; if (t > reached) reached = t;
  if (vmode == HAND) { io_frame(o->data[0], o->data[1], o->data[2], o->linesize[0], o->linesize[1], W, H, t * 1e6); return; }
  int64_t keep = o->pts; o->pts = llrint(t * 1000); o->pict_type = AV_PICTURE_TYPE_NONE; if (avcodec_send_frame(ve, o) < 0) failed++; o->pts = keep; drain(ve, vo);
}
static void sound(int end) {
  int n = ae->frame_size > 0 ? ae->frame_size : 960; while (av_audio_fifo_size(fifo) >= n || (end && av_audio_fifo_size(fifo) > 0)) { AVFrame *f = av_frame_alloc(); f->nb_samples = n; f->format = ae->sample_fmt; f->sample_rate = 48000; av_channel_layout_copy(&f->ch_layout, &ae->ch_layout); if (av_frame_get_buffer(f, 0) < 0) { av_frame_free(&f); return; } int r = av_audio_fifo_read(fifo, (void **)f->data, n); if (r < n) av_samples_set_silence(f->data, FFMAX(r, 0), n - FFMAX(r, 0), 2, ae->sample_fmt); f->pts = anext; anext += n; if (avcodec_send_frame(ae, f) < 0) failed++; av_frame_free(&f); drain(ae, ao); }
}
static void heard(AVFrame *f) {
  if (f->sample_rate < 1000 || f->nb_samples <= 0 || f->ch_layout.nb_channels < 1) return; if (f->ch_layout.order == AV_CHANNEL_ORDER_UNSPEC) av_channel_layout_default(&f->ch_layout, f->ch_layout.nb_channels);
  if (!swr || sw_rate != f->sample_rate || sw_ch != f->ch_layout.nb_channels || sw_af != f->format) { swr_free(&swr); if (swr_alloc_set_opts2(&swr, &ae->ch_layout, ae->sample_fmt, 48000, &f->ch_layout, f->format, f->sample_rate, 0, NULL) < 0 || swr_init(swr) < 0) { swr_free(&swr); failed++; return; } sw_rate = f->sample_rate; sw_ch = f->ch_layout.nb_channels; sw_af = f->format; }
  double t = f->best_effort_timestamp != AV_NOPTS_VALUE ? when(f->best_effort_timestamp, in->streams[ai]) : NAN; if (anext == AV_NOPTS_VALUE) anext = isnan(t) || t < 0 || (t > 3600 && !live) ? 0 : llrint(t * 48000);
  else if (!isnan(t)) { double gap = t * 48000 - (anext + av_audio_fifo_size(fifo) + swr_get_delay(swr, 48000)); if (gap > 9600 && gap < 48000 * 3600.) { sound(1); anext += FFMAX(0, llrint(t * 48000) - anext); } }
  int n = swr_get_out_samples(swr, f->nb_samples); if (n <= 0) return; uint8_t *b[8] = { 0 }; if (av_samples_alloc(b, NULL, 2, n, ae->sample_fmt, 0) < 0) return; n = swr_convert(swr, b, n, (const uint8_t **)f->extended_data, f->nb_samples); if (n > 0) av_audio_fifo_write(fifo, (void **)b, n); av_freep(&b[0]); sound(0); if (!vmode && anext / 48000. > reached) reached = anext / 48000.;
}
static void feed(AVCodecContext *d, AVPacket *p, void (*to)(AVFrame *)) { for (int go = 0; go < 2; go++) { int r = avcodec_send_packet(d, p); for (int k = 0; k < 4096 && avcodec_receive_frame(d, got) >= 0; k++) { to(got); av_frame_unref(got); } if (r != AVERROR(EAGAIN)) break; } }
static int fixed(void) { while (av_bsf_receive_packet(fix, enc) >= 0) { int r = mux(enc, vo, fix->time_base_out); av_packet_unref(enc); if (r < 0) return r; } return 0; }

/** One packet. 1 more to come, 0 the end, less than 0 a track that cannot be copied. */
API(film_step) int film_step(void) {
  int r = av_read_frame(in, pkt); if (r < 0) return r == AVERROR(EAGAIN) ? 1 : 0; int i = pkt->stream_index; AVStream *s = in->streams[i]; r = 0; double t = when(pkt->pts != AV_NOPTS_VALUE ? pkt->pts : pkt->dts, s);
  if (i == vi && vmode == COPY) { if (t > reached) reached = t;
    if (fix) { if (pkt->dts == AV_NOPTS_VALUE) pkt->dts = pkt->pts; if (!strcmp(in->iformat->name, "avi") && pkt->dts != AV_NOPTS_VALUE) pkt->dts = av_rescale_q(pkt->dts, s->time_base, AV_TIME_BASE_Q); else pkt->dts = llrint(raw_n * vgap * 1e6); raw_n++; pkt->pts = AV_NOPTS_VALUE; pkt->duration = llrint(vgap * 1e6); if (av_bsf_send_packet(fix, pkt) < 0) r = -1; else r = fixed(); }
    else { int64_t z = av_rescale_q(llrint(zero * 1e6), AV_TIME_BASE_Q, s->time_base); if (pkt->pts != AV_NOPTS_VALUE) pkt->pts -= z; if (pkt->dts != AV_NOPTS_VALUE) pkt->dts -= z;
      if (pkt->dts == AV_NOPTS_VALUE && !vcount && nheld < 40 && (held[nheld] = av_packet_clone(pkt))) { nheld++; av_packet_unref(pkt); return 1; }
      if (nheld) r = unhold(pkt->dts, s); if (r >= 0) r = mux(pkt, vo, s->time_base); } }
  else if (i == vi && vd) feed(vd, pkt, picture);
  else if (i == ai && amode == COPY) { if (!vmode && t > reached) reached = t; int64_t z = av_rescale_q(llrint(zero * 1e6), AV_TIME_BASE_Q, s->time_base); if (pkt->pts != AV_NOPTS_VALUE) pkt->pts -= z; if (pkt->dts != AV_NOPTS_VALUE) pkt->dts -= z; r = mux(pkt, ao, s->time_base); }
  else if (i == ai && ad) feed(ad, pkt, heard);
  av_packet_unref(pkt); return r < 0 ? r : 1;
}
/** A picture the page has encoded. */
API(film_put) int film_put(uint8_t *b, int n, double us, int key) { AVPacket *p = av_packet_alloc(); if (av_new_packet(p, n) < 0) return -1; memcpy(p->data, b, n); p->pts = p->dts = llrint(us); if (key) p->flags |= AV_PKT_FLAG_KEY; int r = mux(p, vo, AV_TIME_BASE_Q); av_packet_free(&p); return r; }
/** No more packets: hands out what the decoders and encoders still hold. */
API(film_flush) void film_flush(void) { if (fix) { av_bsf_send_packet(fix, NULL); fixed(); } if (vd) feed(vd, NULL, picture); if (ve) { avcodec_send_frame(ve, NULL); drain(ve, vo); } if (ad) { feed(ad, NULL, heard); if (anext != AV_NOPTS_VALUE) sound(1); } if (ae) { avcodec_send_frame(ae, NULL); drain(ae, ao); } }
API(film_end) int film_end(void) { if (nheld) unhold(AV_NOPTS_VALUE, in->streams[vi]); if (!settled) settle(); int r = av_write_trailer(out); avio_flush(out->pb); return r; }
API(film_reached) double film_reached(void) { return reached; }
API(film_pictures) int film_pictures(void) { return vcount; }
API(film_sounds) int film_sounds(void) { return acount; }
