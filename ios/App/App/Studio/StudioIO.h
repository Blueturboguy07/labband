#ifndef STUDIO_IO_H
#define STUDIO_IO_H
#include <AudioToolbox/AudioToolbox.h>
#include <stdbool.h>
#include "studio_core.h"

/* One RemoteIO audio unit for the mic and the speaker, connected to the sound core.
   Call all functions from one queue, never from the audio thread. */
typedef struct StudioIO StudioIO;

/* Makes and prepares the unit. `input` false gives silence as the mic (the self test uses it).
   `channels`: so many does the microphone have (up to 8). `channel`: the one that the core hears, see input_channel.h.
   Returns NULL on failure and writes the reason to `error`. Does not own `engine`. */
StudioIO * _Nullable studio_io_create(ScEngine * _Nonnull engine, bool input, UInt32 channels, int32_t channel, OSStatus * _Nonnull error);
OSStatus studio_io_start(StudioIO * _Nonnull io);
/* The song that plays goes on in the next unit: it goes down to silence here in 4 ms and stands still at that place. Comes back when it is there.
   `studio_io_rise` before the start of the next unit: the song comes up from silence. A hard edge cracks. */
void studio_io_soften(StudioIO * _Nonnull io);
void studio_io_rise(StudioIO * _Nonnull io);
/* Stops the unit, waits for the last callback and frees all memory. The engine stays. */
void studio_io_destroy(StudioIO * _Nonnull io);
/* The time from the microphone to a block (`AVAudioSession.inputLatency`). The time of the first sample of a take needs it. */
void studio_io_set_input_latency(StudioIO * _Nonnull io, double seconds);
/* Another channel from the next block on, also in a take. */
void studio_io_set_channel(StudioIO * _Nonnull io, int32_t channel);
/* The channels that the unit gives. 1 when the unit did not take all that `studio_io_create` got. */
UInt32 studio_io_channels(const StudioIO * _Nonnull io);
/* The number of callbacks since the start. It stands still when the stream is dead. */
uint64_t studio_io_callbacks(const StudioIO * _Nonnull io);
/* The last error of the input pull, 0 when the input is good. */
OSStatus studio_io_input_error(const StudioIO * _Nonnull io);
/* ci only: numbers of the callback over all units */
typedef struct { uint64_t calls; double last, gap; } StudioProbe;
StudioProbe studio_io_probe(bool reset);
#endif
