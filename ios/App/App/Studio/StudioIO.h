#ifndef STUDIO_IO_H
#define STUDIO_IO_H
#include <AudioToolbox/AudioToolbox.h>
#include <stdbool.h>
#include "studio_core.h"

/* One RemoteIO audio unit for the mic and the speaker, connected to the sound core.
   Call all functions from one queue, never from the audio thread. */
typedef struct StudioIO StudioIO;

/* Makes and prepares the unit. `input` false gives silence as the mic (the self test uses it).
   Returns NULL on failure and writes the reason to `error`. Does not own `engine`. */
StudioIO * _Nullable studio_io_create(ScEngine * _Nonnull engine, bool input, OSStatus * _Nonnull error);
OSStatus studio_io_start(StudioIO * _Nonnull io);
/* Stops the unit, waits for the last callback and frees all memory. The engine stays. */
void studio_io_destroy(StudioIO * _Nonnull io);
/* The time from the microphone to a block (`AVAudioSession.inputLatency`). The time of the first sample of a take needs it. */
void studio_io_set_input_latency(StudioIO * _Nonnull io, double seconds);
/* The number of callbacks since the start. It stands still when the stream is dead. */
uint64_t studio_io_callbacks(const StudioIO * _Nonnull io);
/* The last error of the input pull, 0 when the input is good. */
OSStatus studio_io_input_error(const StudioIO * _Nonnull io);
#endif
