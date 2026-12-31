/* The small part of LAME and libvorbis that the export needs (src/encode.rs), and the way back for the recorded instruments (src/sampler.rs). */
#include <stdlib.h>
#include <string.h>
#include "lame.h"
#include "vorbis/vorbisenc.h"

/* Gives bytes to the file. 0 = the file took them. */
typedef int (*Put)(void *file, const unsigned char *bytes, size_t n);

typedef struct { vorbis_info vi; vorbis_dsp_state v; vorbis_block vb; ogg_stream_state os; int packets; } Ogg;

static int pages(Ogg *o, int all, Put put, void *file) {
  ogg_page p;
  while (all ? ogg_stream_flush(&o->os, &p) : ogg_stream_pageout(&o->os, &p))
    if (put(file, p.header, p.header_len) || put(file, p.body, p.body_len)) return -1;
  return 0;
}

Ogg *lb_ogg_open(int rate, float quality, int serial, const char *title, const char *artist, Put put, void *file) {
  Ogg *o = calloc(1, sizeof *o);
  vorbis_comment c;
  ogg_packet a, b, d;
  int bad;
  if (!o) return 0;
  vorbis_info_init(&o->vi);
  if (vorbis_encode_init_vbr(&o->vi, 2, rate, quality)) { vorbis_info_clear(&o->vi); free(o); return 0; }
  vorbis_analysis_init(&o->v, &o->vi);
  vorbis_block_init(&o->v, &o->vb);
  ogg_stream_init(&o->os, serial);
  vorbis_comment_init(&c);
  if (*title) vorbis_comment_add_tag(&c, "TITLE", title);
  if (*artist) vorbis_comment_add_tag(&c, "ARTIST", artist);
  bad = vorbis_analysis_headerout(&o->v, &c, &a, &b, &d);
  if (!bad) { ogg_stream_packetin(&o->os, &a); ogg_stream_packetin(&o->os, &b); ogg_stream_packetin(&o->os, &d); bad = pages(o, 1, put, file); }
  vorbis_comment_clear(&c);
  if (bad) { extern void lb_ogg_close(Ogg *); lb_ogg_close(o); return 0; }
  return o;
}

/* `n` = 0 ends the stream. The first page ends after two packets: from its place ffmpeg learns that the first packet has no sound.
   Else a file with one page loses its last 128 frames there. */
int lb_ogg_write(Ogg *o, const float *l, const float *r, int n, Put put, void *file) {
  ogg_packet p;
  if (n) { float **x = vorbis_analysis_buffer(&o->v, n); memcpy(x[0], l, n * sizeof *l); memcpy(x[1], r, n * sizeof *r); }
  vorbis_analysis_wrote(&o->v, n);
  while (vorbis_analysis_blockout(&o->v, &o->vb) == 1) {
    vorbis_analysis(&o->vb, 0);
    vorbis_bitrate_addblock(&o->vb);
    while (vorbis_bitrate_flushpacket(&o->v, &p)) { ogg_stream_packetin(&o->os, &p); if (pages(o, ++o->packets == 2, put, file)) return -1; }
  }
  return n ? 0 : pages(o, 1, put, file);
}

void lb_ogg_close(Ogg *o) { ogg_stream_clear(&o->os); vorbis_block_clear(&o->vb); vorbis_dsp_clear(&o->v); vorbis_info_clear(&o->vi); free(o); }

/* Takes the next frames, one row of numbers for each side. 0 = go on. */
typedef int (*Take)(void *to, float **sides, int frames);

/* Reads a whole OGG file from the memory. 0 = all of it is good. */
int lb_ogg_read(const unsigned char *bytes, long n, int rate, int channels, Take take, void *to) {
  ogg_sync_state oy; ogg_stream_state os; ogg_page page; ogg_packet p;
  vorbis_info vi; vorbis_comment vc; vorbis_dsp_state v; vorbis_block vb;
  int heads = 0, open = 0, bad = 0, r, k;
  float **pcm;
  char *room;
  ogg_sync_init(&oy); vorbis_info_init(&vi); vorbis_comment_init(&vc);
  if ((room = ogg_sync_buffer(&oy, n))) { memcpy(room, bytes, n); ogg_sync_wrote(&oy, n); } else bad = 1;
  while (!bad && (r = ogg_sync_pageout(&oy, &page))) {
    if (r < 0) { bad = 1; break; }
    if (!open) { ogg_stream_init(&os, ogg_page_serialno(&page)); open = 1; }
    if (ogg_stream_pagein(&os, &page)) { bad = 1; break; }
    while (!bad && (r = ogg_stream_packetout(&os, &p))) {
      if (r < 0) { bad = 1; break; }
      if (heads < 3) {
        if (vorbis_synthesis_headerin(&vi, &vc, &p) < 0) { bad = 1; break; }
        if (heads == 2 && (vi.rate != rate || vi.channels != channels || vorbis_synthesis_init(&v, &vi))) { bad = 1; break; }
        if (++heads == 3) vorbis_block_init(&v, &vb);
        continue;
      }
      if (vorbis_synthesis(&vb, &p) || vorbis_synthesis_blockin(&v, &vb)) { bad = 1; break; }
      while (!bad && (k = vorbis_synthesis_pcmout(&v, &pcm)) > 0) { bad = take(to, pcm, k); vorbis_synthesis_read(&v, k); }
    }
  }
  if (heads == 3) { vorbis_block_clear(&vb); vorbis_dsp_clear(&v); }
  if (open) ogg_stream_clear(&os);
  vorbis_comment_clear(&vc); vorbis_info_clear(&vi); ogg_sync_clear(&oy);
  return bad || heads < 3;
}

lame_t lb_mp3_open(int rate, int kbps) {
  lame_t g = lame_init();
  if (!g) return 0;
  lame_set_in_samplerate(g, rate); lame_set_out_samplerate(g, rate); lame_set_num_channels(g, 2);
  lame_set_brate(g, kbps); lame_set_mode(g, JOINT_STEREO); lame_set_quality(g, 2);
  lame_set_bWriteVbrTag(g, 1); lame_set_write_id3tag_automatic(g, 0);
  if (lame_init_params(g) < 0) { lame_close(g); return 0; }
  return g;
}
