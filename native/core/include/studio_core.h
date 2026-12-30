#ifndef STUDIO_CORE_H
#define STUDIO_CORE_H
#include <stdbool.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/* The core always runs at 48000 Hz: mono float input, interleaved stereo float output. */
typedef struct ScEngine ScEngine;

/* Opens (or creates) the project in `dir`. Returns NULL on failure. */
ScEngine *sc_create(const char *dir);
/* Stop the audio stream before this call. */
void sc_destroy(ScEngine *engine);
/* Runs one JSON command: {"cmd":"...", ...}. Returns JSON {"ok":true,...} or {"ok":false,"error":"..."}.
   It can block for seconds (export, calibrate). Never call it on the UI thread or the audio thread.
   Free the result with sc_string_free. */
char *sc_command(ScEngine *engine, const char *json);
/* A finger on a pad or key (`vel` 0 = up), without the queue of the commands. It plays in the next block. Never blocks: call it from
   any thread but the audio thread. False = not taken: send the command "live.touch". */
bool sc_touch(ScEngine *engine, const char *track, int32_t note, float vel);
/* Live state as JSON. Cheap and lock-free. Call it from any thread but the audio thread, 30 Hz or less. */
char *sc_poll(ScEngine *engine);
void sc_string_free(char *text);
/* Audio callback. Any `frames`. `input` may be NULL (silence). No allocation, no lock. One thread at a time. */
void sc_process(ScEngine *engine, const float *input, float *output, uint32_t frames);
/* A microphone with two sides: `input` of the next sc_process or sc_hear is the left one, and this is the right one with the
   same number of frames (up to 4096). A take that starts then has two sides. Call it on the audio thread, just before. */
void sc_input_right(ScEngine *engine, const float *right, uint32_t frames);
/* In place of sc_process, when the phone is too late for this part of the song: a take gets `frames` of input and the
   song goes on, but there is no output. It costs almost nothing. The same thread as sc_process. */
void sc_hear(ScEngine *engine, const float *input, uint32_t frames);
/* Adds stream glitches that the phone reported. Safe on the audio thread. */
void sc_add_xruns(ScEngine *engine, uint32_t count);
/* The next `frames` of the input are silence that makes the input cushion larger: a take leaves them out.
   Call it on the audio thread, just before sc_process. */
void sc_skip_input(ScEngine *engine, uint32_t frames);
/* The clock of the phone when the microphone heard the first frame of the next input, in ns (Android: CLOCK_MONOTONIC, iPhone: the host
   time). 0 = not known. `record.stop` gives the time of the first sample of the take. Call it on the audio thread, just before sc_process. */
void sc_input_time(ScEngine *engine, int64_t nanos);
#ifdef __cplusplus
}
#endif
#endif
