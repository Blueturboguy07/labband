#ifndef INPUT_CHANNEL_H
#define INPUT_CHANNEL_H
#include <stdint.h>
/* The core hears one channel. A box with more sockets gives more, and the person chooses one: 1 = the first one, 2 = the second one ...
   0 = the first two together, each with half of its level, so the sum is never louder than the louder one of the two.
   INPUT_STEREO = the first two as the left and the right side of a stereo take: `input_to_mono` gives the left one here, `input_right` the right one.
   For the audio thread of both connectors: no lock, no allocation. */
enum { INPUT_CHANNELS = 8, INPUT_STEREO = -1 };

static inline float input_channel(const float *frame, uint32_t channels, int32_t choice) {
    if (choice == 0 && channels > 1) return .5f * frame[0] + .5f * frame[1];
    return frame[choice >= 1 && (uint32_t)choice <= channels ? choice - 1 : 0];
}

/* `from`: `frames` frames with `channels` samples each. `to` may be the same memory.
   When the choice changed (`old` is another one), the sound goes over in this block, so a take that runs gets no crack. */
static inline void input_to_mono(float *to, const float *from, uint32_t frames, uint32_t channels, int32_t old, int32_t choice) {
    for (uint32_t i = 0; i < frames; i++) {
        const float *frame = from + (uint64_t)i * channels;
        float x = input_channel(frame, channels, choice);
        if (old != choice) {
            const float part = (float)(i + 1) / (float)frames;
            x = x * part + input_channel(frame, channels, old) * (1 - part);
        }
        to[i] = x;
    }
}
/* The right side. Call it before `input_to_mono` when that one writes over `from`. */
static inline void input_right(float *to, const float *from, uint32_t frames, uint32_t channels) {
    for (uint32_t i = 0; i < frames; i++) to[i] = from[(uint64_t)i * channels + 1];
}
#endif
